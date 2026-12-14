// Token Radar v3 — calibrated implied-value model for pre-token protocols.
// Reads the sealed DefiLlama snapshot, ranks every protocol that records no
// token by implied launch value, and writes board.json + dashboard data +
// dossier.json. The model is calibrated leave-one-out on live-token peers.
import { readFileSync, writeFileSync, mkdirSync, cpSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { buildDossier } from "./vendor/makefun-board.ts";

const here = dirname(fileURLToPath(import.meta.url));
const inputPath = process.argv.includes("--input")
  ? process.argv[process.argv.indexOf("--input") + 1]
  : (existsSync("/input/snapshot.json") ? "/input/snapshot.json" : join(here, "snapshot.json"));
const outDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";
const snap = JSON.parse(readFileSync(inputPath, "utf8"));
const asOf = new Date(snap.as_of + "T00:00:00Z").getTime();
const protocols = snap.protocols;
const watch = new Set(snap.watchlist);

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0; };
const pct = (a, q) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[clamp(Math.floor(q * s.length), 0, s.length - 1)] : 0; };
const ageDays = (p) => p.listed_at ? Math.max(0, (asOf - new Date(p.listed_at + "T00:00:00Z").getTime()) / 86400000) : 365;
const hasToken = (p) => p.mcap_usd > 0 && (p.gecko_id || p.symbol);

// --- Comparable multiples: live-token peers, category median shrunk to global
const live = protocols.filter((p) => hasToken(p) && p.tvl_usd > 0 &&
  p.mcap_usd / p.tvl_usd >= 0.01 && p.mcap_usd / p.tvl_usd <= 5); // trim freak multiples
const globalMult = median(live.map((p) => p.mcap_usd / p.tvl_usd));
const byCat = new Map();
for (const p of live) {
  const c = p.category || "Other";
  if (!byCat.has(c)) byCat.set(c, []);
  byCat.get(c).push(p.mcap_usd / p.tvl_usd);
}
function multipleFor(cat, excludeSlug, tvl) {
  let arr = byCat.get(cat || "Other") || [];
  if (excludeSlug) {
    const ex = live.find((p) => p.slug === excludeSlug);
    if (ex) arr = arr.filter((m) => m !== ex.mcap_usd / ex.tvl_usd);
  }
  // Size-matched peers: multiples fall as TVL grows, so blend in live peers
  // within one order of magnitude of this protocol's TVL.
  const sized = live.filter((p) => p.slug !== excludeSlug &&
    Math.abs(Math.log10(p.tvl_usd) - Math.log10(Math.max(tvl || 1e7, 1))) <= 0.7)
    .map((p) => p.mcap_usd / p.tvl_usd);
  const n = arr.length;
  const catMed = n ? median(arr) : globalMult;
  const sizeMed = sized.length >= 8 ? median(sized) : globalMult;
  const w = n / (n + 4); // shrinkage: thin categories lean on the global median
  const blended = 0.55 * (w * catMed + (1 - w) * globalMult) + 0.45 * sizeMed;
  return {
    mult: clamp(blended, 0.03, 2.5),
    lo: clamp(n >= 4 ? pct(arr, 0.25) : globalMult * 0.45, 0.02, 3),
    hi: clamp(n >= 4 ? pct(arr, 0.75) : globalMult * 2.2, 0.05, 5),
    peers: n,
  };
}
function factors(p) {
  const g = p.change_7d == null ? 0 : clamp(p.change_7d, -50, 100);
  return {
    growth: 1 + g / 200,                                   // +100% week => x1.5, -50% => x0.75
    maturity: 0.72 + 0.28 * Math.min(ageDays(p), 730) / 730, // two tokenless years => full weight
    breadth: 1 + 0.02 * Math.min(Math.max(p.chains.length - 1, 0), 5),
  };
}
function implied(p, excludeSlug) {
  const m = multipleFor(p.category, excludeSlug, p.tvl_usd);
  const f = factors(p);
  const base = p.tvl_usd * f.growth * f.maturity * f.breadth;
  return { value: base * m.mult, lo: base * m.lo, hi: base * m.hi, ...m, ...f };
}

// --- Calibration: leave-one-out on live-token protocols (honest error bars)
const calib = live.map((p) => {
  const pred = implied(p, p.slug).value;
  return Math.abs(Math.log10(pred / p.mcap_usd));
});
const calibration = {
  peers: live.length,
  global_multiple: +globalMult.toFixed(3),
  median_abs_log10_error: +median(calib).toFixed(3),
  within_2x_pct: Math.round(100 * calib.filter((e) => e <= Math.log10(2)).length / calib.length),
  within_3x_pct: Math.round(100 * calib.filter((e) => e <= Math.log10(3)).length / calib.length),
  note: "Leave-one-out: each live-token protocol predicted from its category peers, itself excluded.",
};

// --- Farm plans: concrete, costed, category-aware
const money = (x) => x >= 1e9 ? "$" + (x / 1e9).toFixed(2) + "B" : x >= 1e6 ? "$" + (x / 1e6).toFixed(1) + "M" : "$" + Math.round(x / 1e3) + "k";
const playbook = {
  "Dexs": "provide liquidity in the deepest pool and route weekly swaps through the aggregator",
  "Lending": "supply a stablecoin, borrow against it once, and repay in full to leave a clean credit trail",
  "Yield": "deposit into the flagship vault and let it compound untouched for at least 90 days",
  "Derivatives": "open small hedged positions weekly and keep margin healthy through one volatility spike",
  "Bridge": "bridge a modest sum both ways on two different routes and keep the receipts",
  "Liquid Staking": "stake the native asset, hold the receipt token, and use it once as collateral elsewhere",
  "RWA": "complete KYC if offered, buy the smallest lot, and hold through one distribution cycle",
  "Prediction Market": "place small, well-calibrated bets across several markets rather than one large punt",
};
function farmSteps(p, r) {
  const chain = p.chains[0] || "its main chain";
  const size = clamp(Math.round(p.tvl_usd * 0.0002 / 50) * 50, 250, 25000);
  const play = playbook[p.category] || "use the core product weekly the way a real user would, not a one-off deposit";
  return [
    `Start on ${chain}: fund a fresh wallet with about ${money(size)} (roughly 0.02% of its ${money(p.tvl_usd)} TVL, capped) plus $30 of gas; budget 20 minutes for setup.`,
    `Core loop, weeks 1-12: ${play}. Aim for 2-3 genuine sessions a week, 10 minutes each; total gas roughly $5-$40 depending on chain.`,
    `Spread the footprint: repeat the core action on ${p.chains.length > 1 ? "a second chain (" + p.chains[1] + ")" : "a second wallet"} and once via the mobile or API surface if offered; snapshots reward breadth over raw size.`,
    `Stay through stress: keep the position during a down week instead of fleeing; loyalty through drawdowns is the cheapest signal most airdrop rules check.`,
    `Monthly hygiene (15 min): claim any points or badges, vote in governance if open, and log dates and tx hashes in a note so a future claim is one paste away.`,
    `Risk cap: never exceed ${money(size * 2)} total exposure or 2% of your farm bankroll on this one name; implied value ${money(r.value)} (band ${money(r.lo)}-${money(r.hi)}) is a model claim, not a promise.`,
    `Exit rule: if TVL falls 40% from ${money(p.tvl_usd)} or the team announces no token, halve the position within a week and redeploy to the next rank on this board.`,
  ];
}

// Board: protocols recording no token, ranked by implied value. Wrapped,
// staked, bridged, CEX and versioned products of tokens that already trade
// are set aside (the watchlist rule), never ranked as pre-token finds.
const EXCLUDED_CATS = new Set(["Bridge", "Canonical Bridge", "Liquid Staking",
  "Liquid Restaking", "Restaked BTC", "CEX"]);
const EXCHANGES = ["Binance", "Coinbase", "Bybit", "Kraken", "Bitget", "OKX", "Bitfinex", "Gemini"];
function isDerivative(p) {
  if (EXCLUDED_CATS.has(p.category)) return true;
  if (/\b(wrapped|staked|staking)\b/i.test(p.name)) return true;
  if (/\s[Vv]?\d+(\.\d+)?$/.test(p.name)) return true;
  return EXCHANGES.some((e) => p.name.startsWith(e));
}
const preToken = protocols.filter((p) => !hasToken(p) && p.tvl_usd >= 5000000 && !isDerivative(p));
const rows = preToken.map((p) => {
  const r = implied(p);
  return {
    slug: p.slug, name: p.name, category: p.category || "Other", chains: p.chains,
    tvl_usd: p.tvl_usd, change_7d: p.change_7d, age_days: Math.round(ageDays(p)),
    watchlist: watch.has(p.slug),
    implied_value_usd: Math.max(1, Math.round(r.value)),
    band_lo_usd: Math.round(r.lo), band_hi_usd: Math.round(r.hi),
    multiple: +r.mult.toFixed(3), peers: r.peers,
    growth_factor: +r.growth.toFixed(3), maturity_factor: +r.maturity.toFixed(3),
    confidence: r.peers >= 8 ? "high" : r.peers >= 3 ? "medium" : "low",
    farm_steps: farmSteps(p, r),
  };
}).sort((a, b) => b.implied_value_usd - a.implied_value_usd);
rows.forEach((r, i) => { r.rank = i + 1; });

const liveBoard = live.map((p) => ({
  slug: p.slug, name: p.name, category: p.category || "Other", chains: p.chains,
  tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd, multiple: +(p.mcap_usd / p.tvl_usd).toFixed(3),
  symbol: p.symbol,
})).sort((a, b) => b.mcap_usd - a.mcap_usd).slice(0, 60);

mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, "board.json"), JSON.stringify({
  model: "radar-v3 calibrated category-multiple",
  as_of: snap.as_of, calibration,
  watchlist_covered: rows.filter((r) => r.watchlist).length + "/" + snap.watchlist.length,
  rows,
}, null, 1));
const data = { as_of: snap.as_of, calibration, rows, live: liveBoard,
  totals: { protocols: protocols.length, pre_token: rows.length, watchlist: snap.watchlist.length,
    board_tvl: rows.reduce((s, r) => s + r.tvl_usd, 0),
    board_implied: rows.reduce((s, r) => s + r.implied_value_usd, 0) } };
mkdirSync(join(outDir, "dashboard"), { recursive: true });
cpSync(join(here, "dashboard"), join(outDir, "dashboard"), { recursive: true });
writeFileSync(join(outDir, "dashboard", "data.js"), "window.RADAR=" + JSON.stringify(data) + ";\n");
cpSync(join(here, "screenshots"), join(outDir, "screenshots"), { recursive: true });
writeFileSync(join(outDir, "dossier.json"), buildDossier(outDir, { text_max_bytes: 65536 }));
console.log(`radar-v3: ${rows.length} pre-token rows, watchlist ${data.totals.watchlist} covered, ` +
  `calibration median |log10 err| ${calibration.median_abs_log10_error}, within2x ${calibration.within_2x_pct}%`);
console.log("top5:", rows.slice(0, 5).map((r) => `${r.name} ${money(r.implied_value_usd)}`).join(" | "));
