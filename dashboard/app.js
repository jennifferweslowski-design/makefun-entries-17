const D = window.RADAR, $ = (s) => document.querySelector(s);
const money = (x) => x >= 1e9 ? "$" + (x / 1e9).toFixed(2) + "B"
  : x >= 1e6 ? "$" + (x / 1e6).toFixed(1) + "M" : "$" + Math.round(x / 1e3) + "k";
let sortKey = "rank", sortDir = 1, liveMode = false, selected = null;

$("#asof").textContent = D.as_of;
$("#stats").innerHTML = [
  [D.totals.pre_token, "pre-token ranked"], [D.totals.watchlist + "/" + D.totals.watchlist, "watchlist covered"],
  [money(D.totals.board_tvl), "board TVL"], [money(D.totals.board_implied), "total implied value"],
  [D.calibration.peers, "live-token peers"],
].map(([v, l]) => `<div class="stat"><b>${v}</b><span>${l}</span></div>`).join("");
const c = D.calibration;
$("#calib").textContent = `Calibration (leave-one-out on ${c.peers} live-token peers): median error ` +
  `${c.median_abs_log10_error} log10 · ${c.within_2x_pct}% of predictions within 2x · ` +
  `${c.within_3x_pct}% within 3x · global multiple ${c.global_multiple}x. Bands are category p25-p75.`;

const cats = [...new Set(D.rows.map((r) => r.category))].sort();
$("#cat").innerHTML = '<option value="">All categories</option>' +
  cats.map((x) => `<option>${x}</option>`).join("");

function bandBar(r) {
  const lo = Math.log10(Math.max(r.band_lo_usd, 1)), hi = Math.log10(r.band_hi_usd);
  const v = Math.log10(r.implied_value_usd), span = Math.max(hi - lo, .1);
  const left = Math.max(0, (v - lo) / span * 100 - 4);
  return `<div class="bandbar" title="${money(r.band_lo_usd)} – ${money(r.band_hi_usd)}">` +
    `<i style="left:${left}%;width:8%"></i></div>`;
}
function view() {
  if (liveMode) return D.live.map((r, i) => ({ ...r, rank: i + 1, implied_value_usd: r.mcap_usd,
    band_lo_usd: r.mcap_usd, band_hi_usd: r.mcap_usd, confidence: "live", change_7d: null }));
  const q = $("#q").value.toLowerCase(), cat = $("#cat").value,
    conf = $("#conf").value, watch = $("#watch").checked;
  return D.rows.filter((r) =>
    (!q || (r.name + r.category + r.chains.join(" ")).toLowerCase().includes(q)) &&
    (!cat || r.category === cat) && (!conf || r.confidence === conf) &&
    (!watch || r.watchlist));
}
function render() {
  const rows = view().sort((a, b) => {
    const x = a[sortKey], y = b[sortKey];
    return (typeof x === "string" ? x.localeCompare(y) : (x ?? -1) - (y ?? -1)) * sortDir;
  });
  $("#rows").innerHTML = rows.slice(0, 120).map((r) => `<tr data-slug="${r.slug}" class="${selected === r.slug ? "sel" : ""}">
    <td>${r.rank}</td><td><b>${r.name}</b> ${r.watchlist ? '<span class="watch" title="watchlist">★</span>' : ""}</td>
    <td><span class="tag">${r.category}</span></td>
    <td class="num">${money(r.tvl_usd)}</td>
    <td class="num ${r.change_7d >= 0 ? "up" : "down"}">${r.change_7d == null ? "—" : (r.change_7d >= 0 ? "+" : "") + r.change_7d.toFixed(1) + "%"}</td>
    <td class="num">${r.multiple}x</td><td class="num val">${money(r.implied_value_usd)}</td>
    <td>${bandBar(r)}</td><td>${r.confidence}</td></tr>`).join("");
  $("#count").textContent = `Showing ${Math.min(rows.length, 120)} of ${rows.length} ` +
    (liveMode ? "live-token peers at market value — separated from the pre-token board."
              : "pre-token protocols. Click a row for its breakdown and farm plan.");
  document.querySelectorAll("#rows tr").forEach((tr) =>
    tr.onclick = () => { selected = tr.dataset.slug; render(); detail(); });
}
function detail() {
  const r = D.rows.find((x) => x.slug === selected);
  if (!r) return;
  $("#detail").innerHTML = `<h2>#${r.rank} ${r.name}</h2>
    <div class="meta">${r.category} · ${r.chains.join(", ")} · ${r.age_days} days tokenless${r.watchlist ? " · ★ watchlist" : ""}</div>
    <div class="kv"><span>Implied value</span><b>${money(r.implied_value_usd)}</b></div>
    <div class="kv"><span>Uncertainty band</span><b>${money(r.band_lo_usd)} – ${money(r.band_hi_usd)}</b></div>
    <div class="kv"><span>TVL</span><b>${money(r.tvl_usd)}</b></div>
    <div class="kv"><span>Category multiple (${r.peers} peers)</span><b>${r.multiple}x</b></div>
    <div class="kv"><span>Growth factor</span><b>${r.growth_factor}</b></div>
    <div class="kv"><span>Maturity factor</span><b>${r.maturity_factor}</b></div>
    <div class="kv"><span>Confidence</span><b>${r.confidence}</b></div>
    <h3>Farm plan — costed</h3><ol>${r.farm_steps.map((s) => `<li>${s}</li>`).join("")}</ol>`;
}
document.querySelectorAll("th").forEach((th) => th.onclick = () => {
  if (sortKey === th.dataset.k) sortDir *= -1; else { sortKey = th.dataset.k; sortDir = 1; }
  render();
});
["q", "cat", "conf", "watch"].forEach((id) => $("#" + id).oninput = render);
$("#tabLive").onclick = () => { liveMode = !liveMode;
  $("#tabLive").textContent = liveMode ? "Back to pre-token board" : "Live-token peers"; render(); };
selected = D.rows[0].slug; render(); detail();
