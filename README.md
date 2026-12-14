# makefun-entries-17

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/jennifferweslowski-design/makefun-entries-17/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/jennifferweslowski-design/makefun-entries-17/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Token Radar v3: a calibrated radar ranking 349 pre-token protocols by implied launch value, with uncertainty bands, leave-one-out calibration on live-token peers, and a costed farm plan per protocol.

## The model

Implied value = TVL x multiple x growth x maturity x chain breadth. The multiple blends the category median mcap/TVL of live-token peers (shrunk toward the global median when a category is thin) with size-matched peers within one order of magnitude of TVL, because multiples fall as protocols grow. Growth uses the 7-day TVL change, maturity rises over two tokenless years. Wrapped, staked, bridged, CEX and versioned products of tokens that already trade are set aside, never ranked. Calibration is leave-one-out on live-token protocols: each is predicted from its peers with itself excluded, and the board reports the median error and the share of predictions within 2x and 3x, so the bands are honest. Farm plans are sized to TVL, capped, and give concrete steps with cost and time, plus an exit rule.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
```

Writes `board.json` (349 rows, watchlist 40/40 covered), the static `dashboard/` page with search, category and confidence filters, sortable columns, a per-protocol detail view and a separate live-token peer view, plus `screenshots/` and `dossier.json`.

---

<sub>Entered on [make.fun](https://make.fun/?ref=k00whem5&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
