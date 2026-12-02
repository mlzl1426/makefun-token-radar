// Token Radar dashboard: renders window.RADAR (written by main.ts beside dashboard/).
// Three views share one data file: the ranked board with filters, a per-protocol detail view with
// the model breakdown and farm plan, and the live-token calibration set shown apart from the board.
// No network: every byte shown comes from data.js.
(function () {
  'use strict';
  var D = window.RADAR;
  var app = document.getElementById('app');
  var SHOW_LIMIT = 60;
  var state = { seg: 'all', q: '', cat: '', chain: '', conf: '', sort: 'rank', dir: 1, showAll: false };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function usd(n) {
    if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (n >= 1e6) return '$' + (n / 1e6).toFixed(n >= 1e8 ? 0 : 1) + 'M';
    if (n >= 1e3) return '$' + Math.round(n / 1e3) + 'k';
    return '$' + Math.round(n);
  }
  function usdFull(n) { return '$' + Math.round(n).toLocaleString('en-US'); }
  function pct(v) {
    if (v === null || v === undefined) return '<span class="pslug">n/a</span>';
    var cls = v > 0 ? 'pos' : v < 0 ? 'neg' : '';
    return '<span class="' + cls + '">' + (v > 0 ? '+' : '') + v.toFixed(1) + '%</span>';
  }
  function ageText(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return days + 'd';
  }
  function mult(v) { return '×' + Number(v).toFixed(2); }
  function segBadge(seg) {
    if (seg === 'watchlist') return '<span class="badge wl">Watchlist</span>';
    if (seg === 'above-floor') return '<span class="badge above">Above floor</span>';
    return '<span class="badge early">Early find</span>';
  }
  function bySlug(slug) {
    for (var i = 0; i < D.rows.length; i++) if (D.rows[i].slug === slug) return D.rows[i];
    return null;
  }
  function categories() {
    var seen = {};
    D.rows.forEach(function (r) { seen[r.category || 'Uncategorized'] = 1; });
    return Object.keys(seen).sort();
  }
  function chains() {
    var seen = {};
    D.rows.forEach(function (r) { r.chains.forEach(function (c) { seen[c] = 1; }); });
    return Object.keys(seen).sort();
  }

  function filteredRows() {
    var q = state.q.trim().toLowerCase();
    var rows = D.rows.filter(function (r) {
      if (state.seg !== 'all' && r.segment !== state.seg) return false;
      if (state.cat && (r.category || 'Uncategorized') !== state.cat) return false;
      if (state.chain && r.chains.indexOf(state.chain) === -1) return false;
      if (state.conf && r.confidence !== state.conf) return false;
      if (q && (r.name + ' ' + r.slug + ' ' + (r.category || '')).toLowerCase().indexOf(q) === -1) return false;
      return true;
    });
    var key = {
      rank: function (r) { return r.rank; },
      implied: function (r) { return -r.implied_value_usd; },
      tvl: function (r) { return -r.tvl_usd; },
      growth: function (r) { return -(r.change_7d === null ? -999 : r.change_7d); },
      age: function (r) { return -(r.age_days === null ? -1 : r.age_days); },
      ratio: function (r) { return -r.implied_per_tvl; }
    }[state.sort] || function (r) { return r.rank; };
    rows.sort(function (a, b) { return (key(a) - key(b)) * state.dir || a.rank - b.rank; });
    return rows;
  }

  function sortHead(label, keyName) {
    var arrow = state.sort === keyName ? (state.dir === 1 ? ' ↑' : ' ↓') : '';
    return '<th><button data-sort="' + keyName + '" title="Sort by ' + label + '">' + label + arrow + '</button></th>';
  }

  function boardRowsHtml(rows) {
    var maxImp = D.rows.length ? D.rows[0].implied_value_usd : 1;
    var limit = state.showAll ? rows.length : Math.min(rows.length, SHOW_LIMIT);
    var html = '';
    for (var i = 0; i < limit; i++) {
      var r = rows[i];
      html += '<tr data-slug="' + esc(r.slug) + '" tabindex="0">' +
        '<td><span class="rank">' + r.rank + '</span></td>' +
        '<td><span class="pname">' + esc(r.name) + '</span> ' + segBadge(r.segment) + '<br><span class="pslug">' + esc(r.slug) + '</span></td>' +
        '<td class="cat">' + esc(r.category || 'Uncategorized') + '</td>' +
        '<td>' + usd(r.tvl_usd) + '</td>' +
        '<td>' + pct(r.change_7d) + '</td>' +
        '<td>' + ageText(r.age_days) + '</td>' +
        '<td>' + mult(r.model.category_multiple) + '</td>' +
        '<td><div class="implied">' + usd(r.implied_value_usd) + '</div><div class="bar"><i style="width:' + Math.max(2, Math.round((r.implied_value_usd / maxImp) * 100)) + '%"></i></div></td>' +
        '<td><span class="conf ' + r.confidence + '">' + r.confidence + '</span></td></tr>';
    }
    return html;
  }

  function calibrationHtml() {
    var cal = D.calibration.filter(function (c) { return c.live_n > 0; }).sort(function (a, b) { return b.live_n - a.live_n; }).slice(0, 10);
    var maxM = 0;
    cal.forEach(function (c) { if (c.multiple > maxM) maxM = c.multiple; });
    var html = '';
    cal.forEach(function (c) {
      html += '<div class="cal-row"><span>' + esc(c.category) + '<div class="cal-bar"><i style="width:' + Math.round((c.multiple / maxM) * 100) + '%"></i></div></span>' +
        '<span class="n">n=' + c.live_n + '</span><span class="m">×' + c.multiple.toFixed(2) + '</span></div>';
    });
    return html;
  }

  function railHtml() {
    return '<aside class="rail">' +
      '<section class="panel"><div class="panel-h"><h2>How the value is built</h2><span class="sub">model ' + esc(D.model_version) + '</span></div><div class="rail-body">' +
      '<div class="formula">implied = TVL <span class="hl">× category multiple</span><br>&nbsp;&nbsp;× scale × momentum × longevity</div>' +
      '<p><b>Category multiple</b> — the median market-cap / TVL of live protocols in the same category (n=' + D.live_used + ' priced), shrunk toward the global median <b>×' + D.global_median.toFixed(2) + '</b>. Categories with no live sample use the global median and say so.</p>' +
      '<p><b>Scale</b> — live multiples fall as TVL grows (log-log slope ≈ −0.32), so the multiple is scaled by (TVL / $100M)<sup>−0.30</sup>, clamped ×0.35–×2.20.</p>' +
      '<p><b>Momentum</b> — seven-day TVL change measured against the market median of <b>' + D.market_median_7d.toFixed(1) + '%</b> this snapshot week, not against zero.</p>' +
      '<p><b>Longevity</b> — ×0.75 for a newcomer rising to ×1.20 at three years run while recording no token.</p>' +
      '<p>Confidence <span class="conf A">A</span> needs a calibrated category (n≥4) plus known age and growth; <span class="conf B">B</span> is partial; <span class="conf C">C</span> is thin. Click any row for its full breakdown.</p>' +
      '</div></section>' +
      '<section class="panel"><div class="panel-h"><h2>Calibration set</h2><span class="sub">live mcap / TVL medians</span></div><div class="rail-body">' + calibrationHtml() +
      '<p>Multiples above are after shrinkage toward ×' + D.global_median.toFixed(2) + '. The live protocols behind them are listed under the <b>Live tokens</b> tab — priced by the market, never ranked here.</p>' +
      '</div></section>' +
      '<section class="panel"><div class="panel-h"><h2>What the radar covers</h2></div><div class="rail-body">' +
      '<p><b>' + D.board_size + ' ranked</b> of ' + D.snapshot_size + ' snapshot protocols: all <b>' + D.watchlist_size + ' watchlist</b> protocols, ' + D.segments['above-floor'] + ' finds above the $50M floor the watchlist rule leaves out, and ' + D.segments.early + ' early finds below it.</p>' +
      '<p>Kept off the board: ' + D.excluded.live_token + ' whose token already trades, ' + D.excluded.product_of_live + ' wrapped / staked / bridged products of live tokens, and ' + D.excluded.exchange + ' exchanges. A protocol here <b>records no token</b> in the snapshot; that is a statement about the record, not a promise about the future.</p>' +
      '</div></section></aside>';
  }

  function controlsHtml(count) {
    var segBtn = function (seg, label) {
      return '<button data-seg="' + seg + '" aria-pressed="' + (state.seg === seg) + '">' + label + '</button>';
    };
    var opts = function (list, cur, allLabel) {
      var h = '<option value="">' + allLabel + '</option>';
      list.forEach(function (v) { h += '<option value="' + esc(v) + '"' + (v === cur ? ' selected' : '') + '>' + esc(v) + '</option>'; });
      return h;
    };
    return '<div class="controls">' +
      '<div class="tabs" role="group" aria-label="Segment">' + segBtn('all', 'All ranked') + segBtn('watchlist', 'Watchlist') + segBtn('above-floor', 'Above floor') + segBtn('early', 'Early finds') + '<button data-golive="1">Live tokens</button></div>' +
      '<div class="field"><label for="q">Search</label><input id="q" type="search" placeholder="name, slug, category…" value="' + esc(state.q) + '"></div>' +
      '<div class="field"><label for="cat">Category</label><select id="cat">' + opts(categories(), state.cat, 'All categories') + '</select></div>' +
      '<div class="field"><label for="chain">Chain</label><select id="chain">' + opts(chains(), state.chain, 'All chains') + '</select></div>' +
      '<div class="field"><label for="conf">Confidence</label><select id="conf">' + opts(['A', 'B', 'C'], state.conf, 'Any') + '</select></div>' +
      '<div class="field"><label for="sort">Sort</label><select id="sort">' +
      [['rank', 'Rank (implied value)'], ['tvl', 'TVL'], ['growth', '7-day growth'], ['age', 'Age'], ['ratio', 'Implied per TVL']].map(function (o) {
        return '<option value="' + o[0] + '"' + (state.sort === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
      }).join('') + '</select></div>' +
      '<div class="count"><b>' + count + '</b> protocols</div></div>';
  }

  function renderBoard() {
    var rows = filteredRows();
    var top = D.rows[0];
    var kpis = '<section class="kpis">' +
      '<div class="kpi"><div class="v">' + D.board_size + '</div><div class="k">Protocols ranked</div></div>' +
      '<div class="kpi"><div class="v">' + D.watchlist_size + '<small> / ' + D.watchlist_size + '</small></div><div class="k">Watchlist covered</div></div>' +
      '<div class="kpi"><div class="v">×' + D.global_median.toFixed(2) + '</div><div class="k">Global live mcap / TVL</div></div>' +
      '<div class="kpi"><div class="v">' + D.market_median_7d.toFixed(1) + '%</div><div class="k">Market median 7-day TVL</div></div>' +
      '<div class="kpi"><div class="v">' + usd(top.implied_value_usd) + '</div><div class="k">Top implied · ' + esc(top.name) + '</div></div></section>';
    var table = '<section class="panel"><div class="panel-h"><h2>Ranked board</h2><span class="sub">implied value if a token were issued on today\'s record · click a row for its farm plan</span></div>' +
      controlsHtml(rows.length) +
      '<div class="table-wrap"><table><thead><tr>' + sortHead('Rank', 'rank') + '<th>Protocol</th><th>Category</th>' + sortHead('TVL', 'tvl') + sortHead('7-day', 'growth') + sortHead('Age', 'age') + '<th>Cat. ×</th>' + sortHead('Implied value', 'implied') + '<th>Conf.</th></tr></thead><tbody id="tbody">' +
      (rows.length ? boardRowsHtml(rows) : '<tr><td colspan="9"><div class="empty">No protocol matches these filters. Loosen the search or clear a filter.</div></td></tr>') +
      '</tbody></table></div>' +
      (!state.showAll && rows.length > SHOW_LIMIT ? '<button class="showall" id="showAll">Show all ' + rows.length + ' protocols</button>' : '') +
      '</section>';
    app.innerHTML = kpis + '<div class="layout"><div>' + table + '</div>' + railHtml() + '</div>';
    bindBoard();
  }

  function bindBoard() {
    var q = document.getElementById('q');
    if (q) q.addEventListener('input', function () { state.q = q.value; state.showAll = false; refreshTable(); syncHash(); });
    [['cat', 'cat'], ['chain', 'chain'], ['conf', 'conf'], ['sort', 'sort']].forEach(function (pair) {
      var el = document.getElementById(pair[0]);
      if (el) el.addEventListener('change', function () { state[pair[1]] = el.value; state.showAll = false; refreshTable(); syncHash(); });
    });
    app.querySelectorAll('[data-seg]').forEach(function (b) {
      b.addEventListener('click', function () { state.seg = b.getAttribute('data-seg'); state.showAll = false; renderBoard(); syncHash(); });
    });
    var live = app.querySelector('[data-golive]');
    if (live) live.addEventListener('click', function () { location.hash = '#/live'; });
    app.querySelectorAll('[data-sort]').forEach(function (b) {
      b.addEventListener('click', function () {
        var k = b.getAttribute('data-sort');
        if (state.sort === k) state.dir = -state.dir; else { state.sort = k; state.dir = 1; }
        renderBoard(); syncHash();
      });
    });
    bindRows();
    var sa = document.getElementById('showAll');
    if (sa) sa.addEventListener('click', function () { state.showAll = true; renderBoard(); });
  }

  function bindRows() {
    app.querySelectorAll('tbody tr[data-slug]').forEach(function (tr) {
      var go = function () { location.hash = '#/p/' + tr.getAttribute('data-slug'); };
      tr.addEventListener('click', go);
      tr.addEventListener('keydown', function (e) { if (e.key === 'Enter') go(); });
    });
  }

  function refreshTable() {
    var rows = filteredRows();
    var tb = document.getElementById('tbody');
    if (tb) tb.innerHTML = rows.length ? boardRowsHtml(rows) : '<tr><td colspan="9"><div class="empty">No protocol matches these filters.</div></td></tr>';
    var c = app.querySelector('.count');
    if (c) c.innerHTML = '<b>' + rows.length + '</b> protocols';
    var sa = document.getElementById('showAll');
    if (sa) sa.style.display = (!state.showAll && rows.length > SHOW_LIMIT) ? '' : 'none';
    bindRows();
  }

  function bdRow(label, valueText, frac) {
    return '<div class="bd-row"><span class="lab">' + label + '</span><span class="bd-track"><i style="width:' + Math.round(Math.max(3, Math.min(100, frac * 100))) + '%"></i></span><span class="val">' + valueText + '</span></div>';
  }

  function renderDetail(r) {
    var m = r.model;
    var basisText = m.category_basis === 'category'
      ? 'median ×' + m.category_median_ratio.toFixed(2) + ' over n=' + m.category_live_n + ' live protocols, shrunk toward ×' + D.global_median.toFixed(2)
      : 'no live protocol in this category; global median ×' + D.global_median.toFixed(2) + ' used';
    var steps = r.farm_steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('');
    var prev = D.rows[r.rank - 2];
    var next = D.rows[r.rank];
    app.innerHTML =
      '<button class="back" id="backBtn">← Back to the board</button>' +
      '<section class="panel" style="margin-top:14px"><div class="rail-body">' +
      '<div class="detail-head"><div><span class="rank">Rank #' + r.rank + '</span> ' + segBadge(r.segment) + ' <span class="badge">records no token</span> <span class="conf ' + r.confidence + '">confidence ' + r.confidence + '</span>' +
      '<h2>' + esc(r.name) + '</h2><div class="pslug">' + esc(r.slug) + ' · ' + esc(r.category || 'Uncategorized') + ' · ' + r.chains.map(esc).join(', ') + '</div></div>' +
      '<div class="big-implied"><div class="v">' + usdFull(r.implied_value_usd) + '</div><div class="k">implied value · ' + r.implied_per_tvl.toFixed(2) + '× TVL</div></div></div>' +
      '<div class="grid2"><div><h3>How the model prices it</h3><div class="breakdown">' +
      bdRow('TVL', usd(r.tvl_usd), Math.min(1, Math.log10(r.tvl_usd) / 10)) +
      bdRow('Category multiple', mult(m.category_multiple), m.category_multiple / 1.6) +
      bdRow('Scale adjustment', mult(m.scale_multiplier), m.scale_multiplier / 2.2) +
      bdRow('Momentum (vs market)', mult(m.momentum_multiplier), m.momentum_multiplier / 1.32) +
      bdRow('Longevity', mult(m.longevity_multiplier), m.longevity_multiplier / 1.2) +
      bdRow('Implied value', usd(r.implied_value_usd), r.implied_value_usd / D.rows[0].implied_value_usd) +
      '</div><p style="color:var(--muted);font-size:13px">' + usd(r.tvl_usd) + ' TVL × ' + m.category_multiple.toFixed(2) + ' (' + esc(r.category || 'Uncategorized') + ': ' + basisText + ') × ' + m.scale_multiplier.toFixed(2) + ' scale × ' + m.momentum_multiplier.toFixed(2) + ' momentum' + (m.excess_growth_pct === null ? ' (growth unreported, counted neutral)' : ' (' + (m.excess_growth_pct > 0 ? '+' : '') + m.excess_growth_pct.toFixed(1) + ' pts vs the market median)') + ' × ' + m.longevity_multiplier.toFixed(2) + ' longevity = <b style="color:var(--accent)">' + usdFull(r.implied_value_usd) + '</b>.</p>' +
      '<div class="facts">' +
      '<div class="fact"><span>TVL</span><b>' + usdFull(r.tvl_usd) + '</b></div>' +
      '<div class="fact"><span>7-day TVL change</span><b>' + (r.change_7d === null ? 'unreported' : r.change_7d.toFixed(1) + '%') + '</b></div>' +
      '<div class="fact"><span>Tracked since</span><b>' + (r.listed_at || 'unknown') + '</b></div>' +
      '<div class="fact"><span>Age on snapshot</span><b>' + ageText(r.age_days) + (r.age_days === null ? '' : ' (' + r.age_days + ' days)') + '</b></div>' +
      '<div class="fact"><span>Chains</span><b>' + r.chains.length + '</b></div>' +
      '<div class="fact"><span>Segment</span><b>' + (r.segment === 'watchlist' ? 'Watchlist' : r.segment === 'above-floor' ? 'Above-floor find' : 'Early find') + '</b></div>' +
      '</div>' +
      '<h3 style="margin-top:20px">Calibration provenance</h3><div class="facts">' +
      '<div class="fact"><span>Category</span><b>' + esc(r.category || 'Uncategorized') + '</b></div>' +
      '<div class="fact"><span>Live sample</span><b>n=' + m.category_live_n + '</b></div>' +
      '<div class="fact"><span>Category median mcap/TVL</span><b>' + (m.category_median_ratio === null ? 'none' : '×' + m.category_median_ratio.toFixed(2)) + '</b></div>' +
      '<div class="fact"><span>Multiple used</span><b>×' + m.category_multiple.toFixed(2) + '</b></div>' +
      '<div class="fact"><span>Global median (prior)</span><b>×' + D.global_median.toFixed(2) + '</b></div>' +
      '<div class="fact"><span>Basis</span><b>' + (m.category_basis === 'category' ? 'category, shrunk' : 'global fallback') + '</b></div>' +
      '<div class="fact"><span>Market median week</span><b>' + D.market_median_7d.toFixed(1) + '%</b></div>' +
      '<div class="fact"><span>Excess growth</span><b>' + (m.excess_growth_pct === null ? 'unreported' : (m.excess_growth_pct > 0 ? '+' : '') + m.excess_growth_pct.toFixed(1) + ' pts') + '</b></div>' +
      '</div><p style="color:var(--muted);font-size:13px">Every input above is a snapshot field or a statistic of the snapshot\'s live set — no name is special-cased, and the same function prices all ' + D.board_size + ' rows. Protocols whose token already trades sit in the calibration set, never on this board.</p></div>' +
      '<div><h3>Farm plan</h3><div class="chips"><span class="chip">Capital <b>$' + r.farm_capital_usd + '</b></span><span class="chip">Hold <b>' + r.farm_hold_days + ' days</b></span><span class="chip">Steps <b>' + r.farm_steps.length + '</b></span><span class="chip">Chain <b>' + esc(r.chains[0] || '—') + '</b></span></div>' +
      '<ol class="steps">' + steps + '</ol>' +
      '<div class="note" style="margin-top:12px">This plan positions for yield, fees and a usage record. ' + esc(r.name) + ' records no token in the snapshot and may never issue one — the implied value above is this radar\'s claim about what a token would be worth on today\'s record, not a prediction that one is coming.</div>' +
      '</div></div>' +
      '<div class="pager">' + (prev ? '<button data-go="' + esc(prev.slug) + '">← #' + prev.rank + ' ' + esc(prev.name) + '</button>' : '<span></span>') + (next ? '<button data-go="' + esc(next.slug) + '">#' + next.rank + ' ' + esc(next.name) + ' →</button>' : '<span></span>') + '</div>' +
      '</div></section>';
    document.getElementById('backBtn').addEventListener('click', function () { location.hash = '#/board'; });
    app.querySelectorAll('[data-go]').forEach(function (b) {
      b.addEventListener('click', function () { location.hash = '#/p/' + b.getAttribute('data-go'); });
    });
    window.scrollTo(0, 0);
  }

  function renderLive() {
    var maxRatio = 0;
    D.live.forEach(function (r) { if (r.ratio > maxRatio) maxRatio = r.ratio; });
    var rows = D.live.map(function (r, i) {
      return '<tr><td><span class="rank">' + (i + 1) + '</span></td><td><span class="pname">' + esc(r.name) + '</span> <span class="badge live">token trades</span><br><span class="pslug">' + esc(r.slug) + '</span></td><td>' + esc(r.category || 'Uncategorized') + '</td><td>' + usd(r.tvl_usd) + '</td><td>' + usd(r.mcap_usd) + '</td><td>' + pct(r.change_7d) + '</td><td><div class="implied">×' + r.ratio.toFixed(2) + '</div><div class="bar"><i style="width:' + Math.max(2, Math.round((r.ratio / maxRatio) * 100)) + '%"></i></div></td></tr>';
    }).join('');
    app.innerHTML = '<button class="back" id="backBtn">← Back to the board</button>' +
      '<section class="panel" style="margin-top:14px"><div class="panel-h"><h2>Live tokens — the calibration set</h2><span class="sub">priced by the market, shown apart, never ranked</span></div>' +
      '<div class="rail-body"><p style="color:var(--muted);margin-top:0">These protocols\' tokens already trade, so the radar does not rank them. Their market-cap / TVL ratios are the evidence the board\'s category multiples are calibrated from: global median <b style="color:var(--accent)">×' + D.global_median.toFixed(2) + '</b> over n=' + D.live_used + ' protocols with a usable ratio. The ' + D.live.length + ' largest by market cap are listed; the separation is the point — a live price is a fact, an implied value is a claim.</p></div>' +
      '<div class="table-wrap"><table><thead><tr><th>#</th><th>Protocol</th><th>Category</th><th>TVL</th><th>Market cap</th><th>7-day</th><th>mcap / TVL</th></tr></thead><tbody>' + rows + '</tbody></table></div></section>';
    document.getElementById('backBtn').addEventListener('click', function () { location.hash = '#/board'; });
    window.scrollTo(0, 0);
  }

  function syncHash() {
    var parts = [];
    if (state.seg !== 'all') parts.push('seg=' + state.seg);
    if (state.cat) parts.push('cat=' + encodeURIComponent(state.cat));
    if (state.chain) parts.push('chain=' + encodeURIComponent(state.chain));
    if (state.conf) parts.push('conf=' + state.conf);
    if (state.q) parts.push('q=' + encodeURIComponent(state.q));
    if (state.sort !== 'rank') parts.push('sort=' + state.sort);
    var h = '#/board' + (parts.length ? '?' + parts.join('&') : '');
    if (location.hash !== h) history.replaceState(null, '', h);
  }

  function route() {
    var hash = location.hash.replace(/^#/, '') || '/board';
    if (hash.indexOf('/p/') === 0) {
      var r = bySlug(decodeURIComponent(hash.slice(3)));
      if (r) { renderDetail(r); return; }
    }
    if (hash.indexOf('/live') === 0) { renderLive(); return; }
    var qi = hash.indexOf('?');
    if (qi >= 0) {
      var params = new URLSearchParams(hash.slice(qi + 1));
      state.seg = params.get('seg') || 'all';
      state.cat = params.get('cat') || '';
      state.chain = params.get('chain') || '';
      state.conf = params.get('conf') || '';
      state.q = params.get('q') || '';
      state.sort = params.get('sort') || 'rank';
      state.dir = 1;
      state.showAll = false;
    }
    renderBoard();
  }

  document.getElementById('topMeta').innerHTML =
    'Snapshot <b>' + esc(D.as_of) + '</b> · ' + D.snapshot_size + ' protocols<br>Model <b>' + esc(D.model_version) + '</b> · calibrated on ' + D.live_used + ' live tokens';
  document.getElementById('foot').innerHTML =
    'Source: ' + esc(D.source) + ' · Watchlist floor ' + usdFull(D.floor_usd) + ' · Implied values are this entry\'s claims from the model above, not make.fun\'s. A protocol listed here records no token in the snapshot; the record is not proof about any token it may have or issue.';
  window.addEventListener('hashchange', route);
  route();
})();
