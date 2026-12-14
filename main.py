"""Deterministic paper-trading bot for the pumpfun-replay/v2 protocol.

Protocol: newline-delimited JSON on stdin. The harness sends one hello,
then batch messages (seq, slot, events, marks, fills, account), then done.
For every batch we answer one reply line echoing the batch seq with our
orders for that slot. No randomness, no network, no clock reads: the same
batch stream always produces byte-identical orders.

Strategy, in one paragraph: buy established momentum, not launches. A mint
must already hold real SOL reserves, show several distinct recent buyers,
buy-side SOL flow dominating sell flow, and a rising mark that has not yet
run away from where we first saw it. Positions are small (a fraction of one
percent of the pool's real reserve, well under the order cap), at most five
at once, with a hard stop-loss, a take-profit, a trailing exit after a good
run, and a time stop so capital keeps rotating into fresh mints. That
rotation is also what clears the twenty-distinct-mints round-trip bar.
"""

import json
import sys
from collections import deque

LAMPORTS = 1_000_000_000
MIN_BUY = int(0.012 * LAMPORTS)      # round-trip bar is 0.01 SOL; stay above
MAX_BUY = int(0.35 * LAMPORTS)       # small positions, many shots
RESERVE_BPS = 80                     # 0.80% of real reserve; cap is 100bps
MAX_POSITIONS = 5
MAX_ORDERS = 8                       # cap is 16 per batch
STOP_LOSS = 0.82                     # sell at -18% versus cost
TAKE_PROFIT = 1.50                   # sell at +50% versus cost
TRAIL_ARM = 1.28                     # trailing exit arms after +28%
TRAIL_GIVEBACK = 0.86                # ...and fires 14% below the peak mark
MAX_HOLD_SLOTS = 6000                # roughly forty minutes of slots
CASH_FLOOR = int(0.4 * LAMPORTS)     # never spend the last of the cash
EQUITY_HALT = 6.0                    # stop opening below 6 SOL equity
EQUITY_FLATTEN = 5.4                 # sell everything below 5.4 SOL equity
HISTORY = 240                        # marks kept per mint


def as_int(value, default=0):
    try:
        return int(value)
    except (TypeError, ValueError):
        return default


class MintState:
    """Everything we remember about one coin between batches."""

    __slots__ = (
        "mint", "first_slot", "first_price", "price", "real_quote",
        "prices", "buys", "sells", "buyers", "completed", "traded",
    )

    def __init__(self, mint, slot):
        self.mint = mint
        self.first_slot = slot
        self.first_price = None
        self.price = None
        self.real_quote = 0
        self.prices = deque(maxlen=HISTORY)
        self.buys = deque(maxlen=HISTORY)    # (slot, quote lamports)
        self.sells = deque(maxlen=HISTORY)
        self.buyers = deque(maxlen=HISTORY)  # (slot, user)
        self.completed = False
        self.traded = False

    def note_mark(self, slot, virtual_quote, virtual_token, real_quote):
        if virtual_token > 0 and virtual_quote > 0:
            self.price = virtual_quote / virtual_token
            if self.first_price is None:
                self.first_price = self.price
            self.prices.append((slot, self.price))
        self.real_quote = real_quote

    def flow(self, slot, window=900):
        """Buy/sell SOL and distinct buyers inside the recent window."""
        cutoff = slot - window
        buy_sol = sum(amount for when, amount in self.buys if when >= cutoff)
        sell_sol = sum(amount for when, amount in self.sells if when >= cutoff)
        buyers = {user for when, user in self.buyers if when >= cutoff}
        return buy_sol, sell_sol, len(buyers)

    def momentum(self, slot, window=900):
        """Mark now versus the oldest mark inside the window."""
        cutoff = slot - window
        old = None
        for when, price in self.prices:
            if when >= cutoff:
                old = price
                break
        if old is None or self.price is None or old <= 0:
            return 1.0
        return self.price / old


class Bot:
    def __init__(self):
        self.caps = {}
        self.capital = 10 * LAMPORTS
        self.mints = {}
        self.pending = {}        # mint -> [side, batch sent] awaiting a fill
        self.cooldown_until = {}  # mint -> slot; no rebuy after a stop-out
        self.entry_slot = {}     # mint -> slot we first saw the position
        self.peak_ratio = {}     # mint -> best mark/cost ratio while held
        self.distinct_traded = set()
        self.order_counter = 0
        self.batches = 0

    # -- inbound ---------------------------------------------------------
    def state(self, mint, slot):
        found = self.mints.get(mint)
        if found is None:
            found = MintState(mint, slot)
            self.mints[mint] = found
        return found

    def on_hello(self, message):
        self.caps = message.get("caps") or {}
        capital = message.get("capital") or {}
        self.capital = as_int(capital.get("lamports"), self.capital)

    def absorb(self, batch):
        slot = as_int(batch.get("slot"))
        for event in batch.get("events") or []:
            kind = event.get("event")
            mint = event.get("mint")
            if not mint:
                continue
            state = self.state(mint, slot)
            if kind == "CompleteEvent":
                state.completed = True
            elif kind == "TradeEvent":
                amount = as_int(event.get("quote_amount")) or as_int(
                    event.get("sol_amount"))
                if event.get("is_buy"):
                    state.buys.append((slot, amount))
                    if event.get("user"):
                        state.buyers.append((slot, event["user"]))
                else:
                    state.sells.append((slot, amount))
                state.note_mark(
                    slot,
                    as_int(event.get("virtual_quote_reserves"))
                    or as_int(event.get("virtual_sol_reserves")),
                    as_int(event.get("virtual_token_reserves")),
                    as_int(event.get("real_quote_reserves"))
                    or as_int(event.get("real_sol_reserves")),
                )
        for mark in batch.get("marks") or []:
            mint = mark.get("mint")
            if not mint:
                continue
            self.state(mint, slot).note_mark(
                slot,
                as_int(mark.get("virtual_quote_reserves")),
                as_int(mark.get("virtual_token_reserves")),
                as_int(mark.get("real_quote_reserves")),
            )
        for fill in batch.get("fills") or []:
            mint = fill.get("mint")
            self.pending.pop(mint, None)
            if fill.get("status") == "filled" and mint:
                self.distinct_traded.add(mint)
                state = self.mints.get(mint)
                if state is not None:
                    state.traded = True

    # -- decisions -------------------------------------------------------
    def next_id(self, tag):
        self.order_counter += 1
        return f"{tag}-{self.order_counter}"

    def exits(self, batch, positions, equity_sol):
        slot = as_int(batch.get("slot"))
        orders = []
        for mint in sorted(positions):
            if mint in self.pending:
                continue
            held = positions[mint]
            state = self.mints.get(mint)
            ratio = None
            if state is not None and state.price and held["token_amount"] > 0:
                cost_each = held["cost_lamports"] / held["token_amount"]
                if cost_each > 0:
                    ratio = state.price / cost_each
            if ratio is not None:
                peak = max(self.peak_ratio.get(mint, ratio), ratio)
                self.peak_ratio[mint] = peak
            since = slot - self.entry_slot.get(mint, slot)
            reason = None
            if equity_sol < EQUITY_FLATTEN:
                reason = "flatten"
            elif state is not None and state.completed:
                reason = "complete"
            elif ratio is not None and ratio <= STOP_LOSS:
                reason = "stop"
            elif ratio is not None and ratio >= TAKE_PROFIT:
                reason = "target"
            elif (ratio is not None
                  and self.peak_ratio.get(mint, 1.0) >= TRAIL_ARM
                  and ratio <= self.peak_ratio[mint] * TRAIL_GIVEBACK):
                reason = "trail"
            elif since >= MAX_HOLD_SLOTS and (ratio is None or ratio < 1.12):
                reason = "stale"
            if reason and held["token_amount"] > 0:
                orders.append({
                    "side": "sell",
                    "client_id": self.next_id("sell"),
                    "mint": mint,
                    "token_amount": str(held["token_amount"]),
                    "max_slippage_bps": 1500,
                })
                self.pending[mint] = ["sell", self.batches]
                if reason in ("stop", "flatten"):
                    self.cooldown_until[mint] = slot + 3600
        return orders

    def candidate_score(self, state, slot, relaxed):
        """Higher is better; None means the mint fails a hard filter."""
        if state.completed or state.price is None or state.first_price is None:
            return None
        real_sol = state.real_quote / LAMPORTS
        min_real = 2.0 if relaxed else 4.0
        if real_sol < min_real:
            return None
        if slot - state.first_slot < 40:
            return None  # let a launch prove it is not a one-block wonder
        run = state.price / state.first_price
        if run > 3.2:
            return None  # already vertical; late buyers fund the exit
        buy_sol, sell_sol, buyers = state.flow(slot)
        min_buyers = 2 if relaxed else 3
        if buyers < min_buyers:
            return None
        if buy_sol < int(0.6 * LAMPORTS):
            return None
        if buy_sol < sell_sol * (1.1 if relaxed else 1.4):
            return None
        momentum = state.momentum(slot)
        if momentum < (0.98 if relaxed else 1.03):
            return None
        flow_edge = buy_sol / max(sell_sol, 1)
        freshness = 0.0 if state.traded else 0.35
        return (momentum - 1.0) * 2.0 + min(flow_edge, 4.0) * 0.25 \
            + min(real_sol, 60.0) / 120.0 + freshness

    def entries(self, batch, positions, cash, equity_sol, slots_taken):
        if equity_sol < EQUITY_HALT:
            return []
        slot = as_int(batch.get("slot"))
        room = MAX_POSITIONS - slots_taken
        if room <= 0:
            return []
        # If the distinct-mint bar is still far away late in the run,
        # loosen the filters rather than finish below twenty mints.
        relaxed = len(self.distinct_traded) < 20 and self.batches > 1500
        scored = []
        for mint, state in self.mints.items():
            if mint in positions or mint in self.pending:
                continue
            if slot < self.cooldown_until.get(mint, 0):
                continue  # a mint that just stopped us out gets no rematch
            score = self.candidate_score(state, slot, relaxed)
            if score is not None:
                scored.append((-score, mint))
        scored.sort()
        orders = []
        spendable = cash - CASH_FLOOR
        for _neg_score, mint in scored:
            if len(orders) >= room or spendable < MIN_BUY:
                break
            state = self.mints[mint]
            size = min(MAX_BUY, state.real_quote * RESERVE_BPS // 10000,
                       spendable)
            if size < MIN_BUY:
                continue
            orders.append({
                "side": "buy",
                "client_id": self.next_id("buy"),
                "mint": mint,
                "quote_lamports": str(size),
                "max_slippage_bps": 900,
            })
            self.pending[mint] = ["buy", self.batches]
            spendable -= size
        return orders

    def on_batch(self, batch):
        self.batches += 1
        self.absorb(batch)
        # An order whose fill never arrives must not block its mint forever.
        for mint in list(self.pending):
            if self.batches - self.pending[mint][1] > 60:
                self.pending.pop(mint, None)
        account = batch.get("account") or {}
        cash = as_int(account.get("cash_lamports"), self.capital)
        positions = {}
        for row in account.get("positions") or []:
            mint = row.get("mint")
            if not mint:
                continue
            positions[mint] = {
                "token_amount": as_int(row.get("token_amount")),
                "cost_lamports": as_int(row.get("cost_lamports")),
            }
            self.entry_slot.setdefault(mint, as_int(batch.get("slot")))
        for mint in list(self.entry_slot):
            if mint not in positions:
                self.entry_slot.pop(mint, None)
                self.peak_ratio.pop(mint, None)
        equity = cash
        for mint, held in positions.items():
            state = self.mints.get(mint)
            if state is not None and state.price:
                equity += int(state.price * held["token_amount"])
            else:
                equity += held["cost_lamports"]
        equity_sol = equity / LAMPORTS
        orders = self.exits(batch, positions, equity_sol)
        selling = {order["mint"] for order in orders}
        slots_taken = len(positions) + sum(
            1 for side, _sent in self.pending.values() if side == "buy")
        if len(orders) < MAX_ORDERS:
            orders += self.entries(batch, positions, cash, equity_sol,
                                   slots_taken)
        return {
            "type": "reply",
            "seq": as_int(batch.get("seq")),
            "orders": orders[:MAX_ORDERS],
        }


def main():
    bot = Bot()
    out = sys.stdout
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            message = json.loads(line)
        except json.JSONDecodeError:
            continue
        kind = message.get("type")
        if kind == "hello":
            bot.on_hello(message)
        elif kind == "batch":
            reply = bot.on_batch(message)
            out.write(json.dumps(reply, separators=(",", ":")) + "\n")
            out.flush()
        elif kind == "done":
            break


if __name__ == "__main__":
    main()
