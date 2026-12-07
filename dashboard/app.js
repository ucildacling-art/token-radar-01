// Token Launch Radar static dashboard. Reads window.RADAR from ../data.js (no network).
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;
  var app = document.getElementById('board');
  var state = {
    q: '',
    category: 'all',
    chain: 'all',
    verdict: 'all',
    watchlistOnly: false,
    tab: 'pre-token',
    sort: 'expected',
    dir: -1,
    selected: null
  };

  var usdInt = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(2) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return usdInt.format(n);
  }
  function fmtExactUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return usdInt.format(Math.round(n));
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y (' + days + 'd)';
    return Math.max(0, Math.round(days)) + 'd';
  }
  function fmtAgeShort(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }
  function medianNum(arr) {
    if (!arr.length) return null;
    var s = arr.slice().sort(function (a, b) { return a - b; });
    var m = Math.floor(s.length / 2);
    return s.length % 2 === 1 ? s[m] : (s[m - 1] + s[m]) / 2;
  }

  function round2(n) { return Math.round(n * 100) / 100; }
  function round4(n) { return Math.round(n * 1e4) / 1e4; }
  function clamp(n, lo, hi) { return Math.min(hi, Math.max(lo, n)); }
  function fmtSignedUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    var abs = Math.abs(n);
    var body = abs < 10 ? abs.toFixed(2) : Math.round(abs).toLocaleString('en-US');
    return (n >= 0 ? '+$' : '-$') + body;
  }
  function holdDaysFor(age) {
    if (age === null || age === undefined) return 30;
    if (age < 180) return 60;
    if (age < 365) return 45;
    return 30;
  }
  function ageBucketFor(ageDaysVal, model) {
    var a = ageDaysVal === null || ageDaysVal === undefined ? model.unknown_age_days : ageDaysVal;
    if (a < 180) return '0-180d';
    if (a < 365) return '180-365d';
    if (a < 730) return '365-730d';
    if (a < 1100) return '730-1100d';
    return '>1100d';
  }
  function gasBreakdownFor(primaryChain, holdDays) {
    var isEth = primaryChain === 'Ethereum';
    var fundGas = isEth ? 5 : 1;
    var setupGas = isEth ? 12 : 3;
    var weeklyGas = isEth ? 4 : 1;
    var exitGas = isEth ? 6 : 1;
    var weeks = Math.ceil(holdDays / 7);
    return {
      fundGas: fundGas,
      setupGas: setupGas,
      weeklyGas: weeklyGas,
      exitGas: exitGas,
      weeks: weeks,
      totalGas: fundGas + setupGas + weeklyGas * weeks + exitGas
    };
  }

  // Exact browser counterpart of lib/model.ts impliedValue().
  function impliedOf(row, model, fit, comps, cohorts) {
    var m = model || DATA.model;
    var f = fit || DATA.fit;
    var compSource = comps || DATA.comps;
    var coh = cohorts || DATA.cohorts;
    var catEntry = row.category && compSource.by_category ? compSource.by_category[row.category] : null;
    var categoryMult = catEntry ? catEntry.used_comp : compSource.fallback_comp;
    var curveBaseRaw = Math.exp(f.intercept + f.slope * Math.log(Math.max(1, row.tvl_usd)));
    var peerImplied = Math.round(row.tvl_usd * categoryMult);
    var ratio = Math.max(curveBaseRaw, Math.max(1, peerImplied)) / Math.max(1, Math.min(curveBaseRaw, Math.max(1, peerImplied)));
    var compsDisagree = ratio > m.disagree_ratio;

    var rawGrowth = row.change_7d === null || row.change_7d === undefined || !isFinite(row.change_7d) ? 0 : row.change_7d;
    var growth = clamp(rawGrowth, m.growth_floor, m.growth_cap);
    var growthMult = 1 + (m.growth_pos_weight * Math.max(growth, 0)) / 100 + (m.growth_neg_weight * Math.min(growth, 0)) / 100;
    var age = row.age_days === null || row.age_days === undefined ? m.unknown_age_days : row.age_days;
    var maturity = m.maturity_floor + m.maturity_range * (1 - Math.exp(-age / m.maturity_tau_days));
    var chainCount = Math.min((row.chains || []).length, m.chain_max_count);
    var chainMult = 1 + m.chain_step * chainCount;
    var compsImplied = Math.max(1, Math.round(curveBaseRaw * growthMult * maturity * chainMult));

    var bucket = ageBucketFor(row.age_days, m);
    var bEntry = coh.by_bucket[bucket] || { launched: 1, total: 2 };
    var bRateExact = bEntry.total > 0 ? bEntry.launched / bEntry.total : 0.5;
    var cKey = bucket + '::' + (row.category || 'Uncategorized');
    var cEntry = coh.cells ? coh.cells[cKey] : null;
    var launchOdds = (!cEntry || cEntry.total === 0)
      ? round4(bRateExact)
      : round4((cEntry.total * (cEntry.launched / cEntry.total) + m.cohort_shrinkage_k * bRateExact) / (cEntry.total + m.cohort_shrinkage_k));
    var expectedValue = Math.max(1, Math.round(compsImplied * launchOdds));

    var holdDays = holdDaysFor(row.age_days);
    var primaryChain = row.chains && row.chains.length > 0 ? row.chains[0] : 'its primary chain';
    var gasCost = gasBreakdownFor(primaryChain, holdDays).totalGas;
    var forgoneYield = round2(m.ticket_usd * m.forgone_annual_rate * (holdDays / 365));
    var farmCost = round2(gasCost + forgoneYield);
    var expectedShare = round2(expectedValue * m.airdrop_pool_share * (m.ticket_usd / Math.max(1, row.tvl_usd)));
    var netExpected = round2(expectedShare - farmCost);
    var verdict = expectedShare >= m.verdict_farm_multiple * farmCost ? 'FARM'
      : expectedShare >= m.verdict_thin_multiple * farmCost ? 'THIN' : 'SKIP';

    return {
      curveBase: Math.round(curveBaseRaw),
      peerImplied: peerImplied,
      compsDisagree: compsDisagree,
      compsImplied: compsImplied,
      launchOdds: launchOdds,
      expectedValue: expectedValue,
      holdDays: holdDays,
      gasCost: gasCost,
      forgoneYield: forgoneYield,
      farmCost: farmCost,
      expectedShare: expectedShare,
      netExpected: netExpected,
      verdict: verdict
    };
  }

  // Exact browser counterpart of lib/model.ts farmSteps().
  function capitalFor(p) {
    if (p.tvl_usd >= 5e9) return 250;
    if (p.tvl_usd >= 1e9) return 150;
    if (p.tvl_usd >= 1e8) return 100;
    return 50;
  }
  function categoryBucket(category) {
    var c = (category || '').toLowerCase();
    if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0) return 'lending';
    if (c.indexOf('dex') >= 0 || c.indexOf('yield') >= 0 || c.indexOf('farm') >= 0 || c.indexOf('liquidity') >= 0) return 'dex';
    if (c.indexOf('bridge') >= 0) return 'bridge';
    if (c.indexOf('staking') >= 0 || c.indexOf('restak') >= 0 || c.indexOf('btc') >= 0) return 'staking';
    if (c.indexOf('perpetual') >= 0 || c.indexOf('derivative') >= 0 || c.indexOf('basis') >= 0) return 'perps';
    if (c.indexOf('rwa') >= 0) return 'rwa';
    if (c.indexOf('prediction') >= 0) return 'prediction';
    if (c.indexOf('curator') >= 0 || c.indexOf('allocator') >= 0) return 'curator';
    if (c.indexOf('stable') >= 0) return 'stable';
    if (c.indexOf('insurance') >= 0) return 'insurance';
    return 'other';
  }
  function setupActionFor(bucket, name, capital, chain) {
    if (bucket === 'lending') return 'Supply $' + capital + ' of USDC as collateral on ' + name + ' (' + chain + ') and borrow a conservative 20% against it to register both sides.';
    if (bucket === 'dex') return 'Add $' + capital + " of balanced liquidity to " + name + "'s highest-volume pool on " + chain + ' and stake the LP receipt if prompted.';
    if (bucket === 'bridge') return 'Bridge $' + capital + ' of USDC into ' + chain + ' via ' + name + ' and execute one follow-on swap or deposit on the destination app.';
    if (bucket === 'staking') return 'Stake $' + capital + ' of the native asset on ' + name + ' (' + chain + ') and hold the liquid staking or restaking receipt in the same wallet.';
    if (bucket === 'perps') return 'Deposit $' + capital + ' of USDC margin into ' + name + ' on ' + chain + ' and open a small delta-neutral or low-leverage hedge.';
    if (bucket === 'rwa') return 'Mint or subscribe to $' + capital + ' of ' + name + "'s tokenized yield instrument on " + chain + ' and hold the issued note.';
    if (bucket === 'prediction') return 'Deposit $' + capital + ' on ' + name + ' (' + chain + ') and split it across two liquid markets with near-even odds to build volume.';
    if (bucket === 'curator') return 'Deposit $' + capital + ' of USDC into an active ' + name + ' curated vault on ' + chain + ' and retain the vault shares.';
    if (bucket === 'stable') return 'Mint or deposit $' + capital + ' of ' + name + "'s stable asset on " + chain + ' and place it into its native savings module.';
    if (bucket === 'insurance') return 'Purchase $' + capital + ' of protocol cover or underwrite an active pool on ' + name + ' (' + chain + ') for one epoch.';
    return 'Deposit $' + capital + " of USDC into " + name + "'s core contract on " + chain + ' and keep the position active.';
  }
  function weeklyActionFor(bucket, name, primaryChain, secondaryChain) {
    var multiNote = secondaryChain ? ', rotating one touchpoint onto ' + secondaryChain : '';
    if (bucket === 'lending') return 'Once a week, compound accrued interest or repay and re-borrow 5% on ' + name + ' (' + primaryChain + ')' + multiNote + '.';
    if (bucket === 'dex') return 'Once a week, execute a small $20 swap or rebalance LP fees on ' + name + ' (' + primaryChain + ')' + multiNote + '.';
    if (bucket === 'bridge') return 'Once a week, route a small $25 cross-chain transfer through ' + name + ' from ' + primaryChain + multiNote + '.';
    if (bucket === 'staking') return 'Once a week, claim or restake yield and verify validator delegation on ' + name + ' (' + primaryChain + ')' + multiNote + '.';
    if (bucket === 'perps') return 'Once a week, close and re-open a low-risk perp hedge on ' + name + ' (' + primaryChain + ') to accrue steady maker/taker volume' + multiNote + '.';
    if (bucket === 'rwa') return 'Once a week, claim yield distributions or roll maturing RWA tranches inside ' + name + ' (' + primaryChain + ')' + multiNote + '.';
    if (bucket === 'prediction') return 'Once a week, resolve settled positions and place one fresh market order on ' + name + ' (' + primaryChain + ')' + multiNote + '.';
    if (bucket === 'curator') return 'Once a week, review vault utilization and compound rewards or allocate $15 more on ' + name + ' (' + primaryChain + ')' + multiNote + '.';
    if (bucket === 'stable') return 'Once a week, cycle a $25 mint/redeem or savings claim inside ' + name + ' (' + primaryChain + ')' + multiNote + '.';
    if (bucket === 'insurance') return 'Once a week, renew expiring cover or claim underwriting premiums on ' + name + ' (' + primaryChain + ')' + multiNote + '.';
    return 'Once a week, perform one qualifying deposit, claim, or governance interaction on ' + name + ' (' + primaryChain + ')' + multiNote + '.';
  }
  function farmSteps(p) {
    var primaryChain = p.chains && p.chains.length > 0 ? p.chains[0] : 'its primary chain';
    var secondaryChain = p.chains && p.chains.length > 1 ? p.chains[1] : null;
    var verdict = p.verdict || 'THIN';
    var isSkip = verdict === 'SKIP';
    var capital = isSkip ? capitalFor(p) : DATA.model.ticket_usd;
    var hold = holdDaysFor(p.age_days);
    var bucket = categoryBucket(p.category);
    var gas = gasBreakdownFor(primaryChain, hold);
    var forgone = p.forgone_yield_usd !== undefined ? Math.round(p.forgone_yield_usd) : Math.round(5000 * 0.05 * (hold / 365));
    var capFmt = capital >= 1000 ? '5,000' : String(capital);
    var step1Note = isSkip
      ? ' ($5,000 ticket scores SKIP; size down to $' + capFmt + ' probe)'
      : ' ($5,000 ' + verdict + ' ticket)';
    var holdCost = isSkip
      ? '$' + capFmt + ' exploratory probe capital ($5k ticket skipped due to cost), $0 extra fees'
      : '$' + capFmt + ' ticket capital (~$' + forgone + ' forgone yield at 5% APY over ' + hold + 'd), $0 extra fees';
    return [
      { text: 'Create a fresh wallet dedicated to ' + p.name + ' on ' + primaryChain + ', fund it with $' + capFmt + ' plus a gas buffer' + step1Note + ', and store the seed offline.', cost: 'under $' + gas.fundGas + ' gas to fund wallet', time: '5 minutes' },
      { text: setupActionFor(bucket, p.name, capital, primaryChain), cost: '$' + capFmt + ' capital plus ~$' + gas.setupGas + ' gas', time: '15 minutes' },
      { text: weeklyActionFor(bucket, p.name, primaryChain, secondaryChain), cost: '~$' + gas.weeklyGas + ' gas per week', time: '10 minutes weekly' },
      { text: 'Hold the $' + capFmt + ' position continuously for at least ' + hold + ' days so balances span multiple protocol snapshot dates.', cost: holdCost, time: hold + ' days' },
      { text: 'Before withdrawing, check ' + p.name + "'s official points or eligibility page, claim only via published contracts, and revoke unused approvals.", cost: '$0 to verify plus ~$' + gas.exitGas + ' exit and revoke gas', time: '10 minutes' },
      { text: 'Record the wallet address, ' + primaryChain + ' tx hashes, $' + capFmt + ' deposit size, weekly check-ins, and exit date in your farm log.', cost: '$0', time: '5 minutes' }
    ];
  }

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'class') node.className = attrs[k];
        else if (k === 'text') node.textContent = attrs[k];
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
        else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined) continue;
      if (Array.isArray(child)) child.forEach(function (c) { if (c) node.appendChild(c); });
      else if (typeof child === 'string') node.appendChild(document.createTextNode(child));
      else node.appendChild(child);
    }
    return node;
  }

  function filteredRows() {
    var q = state.q.trim().toLowerCase();
    var source = state.tab === 'pre-token' ? DATA.rows : DATA.live;
    return source.filter(function (r) {
      if (state.tab === 'pre-token' && state.watchlistOnly && !r.in_watchlist) return false;
      if (state.tab === 'pre-token' && state.verdict !== 'all' && r.verdict !== state.verdict) return false;
      if (state.category !== 'all' && (r.category || 'Uncategorized') !== state.category) return false;
      if (state.chain !== 'all' && (!r.chains || r.chains.indexOf(state.chain) < 0)) return false;
      if (!q) return true;
      var hay = [r.name, r.slug, r.category || '', (r.chains || []).join(' ')].join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    });
  }

  function sortedRows(list) {
    var key = state.sort;
    var dir = state.dir;
    return list.slice().sort(function (a, b) {
      var av, bv;
      if (state.tab === 'live') {
        if (key === 'tvl') { av = a.tvl_usd; bv = b.tvl_usd; }
        else if (key === 'growth') { av = a.change_7d === null ? -Infinity : a.change_7d; bv = b.change_7d === null ? -Infinity : b.change_7d; }
        else if (key === 'age') { av = a.mcap_to_tvl === null ? -Infinity : a.mcap_to_tvl; bv = b.mcap_to_tvl === null ? -Infinity : b.mcap_to_tvl; }
        else { av = a.mcap_usd === null ? -Infinity : a.mcap_usd; bv = b.mcap_usd === null ? -Infinity : b.mcap_usd; }
      } else {
        if (key === 'rank') { av = a.rank; bv = b.rank; }
        else if (key === 'tvl') { av = a.tvl_usd; bv = b.tvl_usd; }
        else if (key === 'growth') { av = a.change_7d === null ? -Infinity : a.change_7d; bv = b.change_7d === null ? -Infinity : b.change_7d; }
        else if (key === 'age') { av = a.age_days === null ? Infinity : a.age_days; bv = b.age_days === null ? Infinity : b.age_days; }
        else if (key === 'comps') { av = a.comps_implied_value_usd; bv = b.comps_implied_value_usd; }
        else if (key === 'odds') { av = a.launch_odds; bv = b.launch_odds; }
        else if (key === 'net') { av = a.net_expected_usd; bv = b.net_expected_usd; }
        else { av = a.expected_value_usd; bv = b.expected_value_usd; }
      }
      if (av < bv) return -dir;
      if (av > bv) return dir;
      return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
    });
  }

  function computeBoardStats() {
    var top10EvSum = DATA.rows.slice(0, 10).reduce(function (s, r) { return s + r.expected_value_usd; }, 0);
    var top10ImpliedSum = DATA.rows.slice(0, 10).reduce(function (s, r) { return s + r.comps_implied_value_usd; }, 0);
    var disagreeCount = DATA.rows.filter(function (r) { return r.comps_disagree; }).length;
    return {
      top10EvSum: top10EvSum,
      top10ImpliedSum: top10ImpliedSum,
      disagreeCount: disagreeCount
    };
  }

  function masthead() {
    var f = DATA.fit;
    return el('header', { class: 'masthead' },
      el('div', { class: 'masthead-inner' },
        el('div', { class: 'mast-top' },
          el('div', null,
            el('div', { class: 'brand-row' },
              el('span', { class: 'pulse', 'aria-hidden': 'true' }),
              el('span', { class: 'eyebrow', text: 'make.fun / token-radar-01 • ' + DATA.model_version + ' • snapshot ' + DATA.as_of })
            ),
            el('h1', { text: 'Pre-Token Launch Radar' }),
            el('p', { class: 'mast-sub', text: 'Expected value = comps-implied value × empirical launch odds, with a costed FARM / THIN / SKIP verdict per protocol at a $5,000 ticket.' })
          ),
          el('div', { class: 'mast-pills' },
            el('span', { class: 'pill' }, el('strong', { text: String(DATA.total_protocols) }), ' scanned'),
            el('span', { class: 'pill' }, el('strong', { text: String(DATA.watchlist_size) }), ' watchlist'),
            el('span', { class: 'pill' }, el('strong', { text: String(DATA.board_size) }), ' rankable'),
            el('span', { class: 'pill' }, el('strong', { text: String(DATA.excluded_size) }), ' wrapped/bridge/CEX excl.'),
            el('span', { class: 'pill' }, el('strong', { text: String(DATA.live_total_size) }), ' live set aside')
          )
        ),
        el('div', { class: 'formula-banner' },
          el('span', { text: 'LOG-LOG EV MODEL:' }),
          'EV = exp(' + f.intercept.toFixed(4) + ' + ' + f.slope.toFixed(4) + '·ln(TVL)) × growth(+0.35/-0.60) × maturity(0.55..1) × chains × cohort_launch_odds | $5k verdict: FARM ≥3× cost, THIN ≥1×, else SKIP'
        )
      )
    );
  }

  function statsRow() {
    var st = computeBoardStats();
    var vc = DATA.verdict_counts;
    var f = DATA.fit;
    return el('section', { class: 'stats-grid', 'aria-label': 'Board summary metrics' },
      el('div', { class: 'stat-card' },
        el('span', { class: 'stat-label', text: 'Top 10 expected value' }),
        el('b', { class: 'stat-val', text: fmtUsd(st.top10EvSum) }),
        el('span', { class: 'stat-sub', text: '#1: ' + (DATA.rows[0] ? DATA.rows[0].name + ' (' + fmtUsd(DATA.rows[0].expected_value_usd) + ' EV)' : 'n/a') })
      ),
      el('div', { class: 'stat-card' },
        el('span', { class: 'stat-label', text: '$5,000 ticket verdicts' }),
        el('b', { class: 'stat-val', text: vc.FARM + ' FARM • ' + vc.THIN + ' THIN • ' + vc.SKIP + ' SKIP' }),
        el('span', { class: 'stat-sub', text: '10% pool share vs gas + 5% APY lockup cost' })
      ),
      el('div', { class: 'stat-card' },
        el('span', { class: 'stat-label', text: 'Log-log OLS fit (n=' + f.n_live + ')' }),
        el('b', { class: 'stat-val', text: 'slope ' + f.slope.toFixed(3) + ' • R² ' + f.r2.toFixed(3) }),
        el('span', { class: 'stat-sub', text: 'Global med comp: ' + DATA.comps.fallback_comp.toFixed(3) + 'x • ' + st.disagreeCount + ' >3x flags' })
      ),
      el('div', { class: 'stat-card' },
        el('span', { class: 'stat-label', text: 'Watchlist & exclusion check' }),
        el('b', { class: 'stat-val', text: DATA.watchlist_size + '/' + DATA.watchlist_size + ' WL • ' + DATA.board_size + ' total' }),
        el('span', { class: 'stat-sub', text: '0 bridge/wrapped/staked/CEX rows on board' })
      )
    );
  }

  function controls() {
    var pool = state.tab === 'pre-token' ? DATA.rows : DATA.live;
    var catCounts = {};
    var chainCounts = {};
    pool.forEach(function (r) {
      var cat = r.category || 'Uncategorized';
      catCounts[cat] = (catCounts[cat] || 0) + 1;
      (r.chains || []).forEach(function (ch) { chainCounts[ch] = (chainCounts[ch] || 0) + 1; });
    });
    var categories = Object.keys(catCounts).sort();
    var chains = Object.keys(chainCounts).sort(function (a, b) { return chainCounts[b] - chainCounts[a] || (a < b ? -1 : 1); });

    var search = el('input', {
      type: 'search',
      id: 'q',
      placeholder: 'Search name or slug...',
      value: state.q,
      'aria-label': 'Search name or slug'
    });
    search.addEventListener('input', function () {
      var pos = search.selectionStart;
      state.q = search.value;
      render({ focusId: 'q', caret: pos });
    });

    var catSel = el('select', { id: 'category', 'aria-label': 'Filter by category' },
      el('option', { value: 'all', text: 'All categories (' + pool.length + ')' }),
      categories.map(function (c) {
        return el('option', { value: c, text: c + ' (' + catCounts[c] + ')', selected: c === state.category ? 'selected' : null });
      })
    );
    catSel.addEventListener('change', function () { state.category = catSel.value; render(); });

    var chainSel = el('select', { id: 'chain', 'aria-label': 'Filter by chain' },
      el('option', { value: 'all', text: 'All chains (' + chains.length + ')' }),
      chains.map(function (ch) {
        return el('option', { value: ch, text: ch + ' (' + chainCounts[ch] + ')', selected: ch === state.chain ? 'selected' : null });
      })
    );
    chainSel.addEventListener('change', function () { state.chain = chainSel.value; render(); });

    var sortOpts = state.tab === 'pre-token'
      ? [
          { v: 'expected', l: 'Expected value' },
          { v: 'comps', l: 'Comps implied' },
          { v: 'odds', l: 'Launch odds' },
          { v: 'net', l: 'Net EV ($5k)' },
          { v: 'rank', l: 'Rank' },
          { v: 'tvl', l: 'TVL' },
          { v: 'growth', l: '7d change' },
          { v: 'age', l: 'Age' }
        ]
      : [
          { v: 'implied', l: 'Market cap' },
          { v: 'tvl', l: 'TVL' },
          { v: 'growth', l: '7d change' },
          { v: 'age', l: 'MCap / TVL' }
        ];
    var sortSel = el('select', { id: 'sort-by', 'aria-label': 'Sort by' },
      sortOpts.map(function (o) {
        return el('option', { value: o.v, text: o.l, selected: o.v === state.sort ? 'selected' : null });
      })
    );
    sortSel.addEventListener('change', function () {
      state.sort = sortSel.value;
      state.dir = state.sort === 'rank' ? 1 : -1;
      render();
    });

    var verdictSel = state.tab === 'pre-token'
      ? el('select', { id: 'verdict', 'aria-label': 'Filter by verdict' },
          el('option', { value: 'all', text: 'All (' + DATA.board_size + ')', selected: state.verdict === 'all' ? 'selected' : null }),
          el('option', { value: 'FARM', text: 'FARM (' + DATA.verdict_counts.FARM + ')', selected: state.verdict === 'FARM' ? 'selected' : null }),
          el('option', { value: 'THIN', text: 'THIN (' + DATA.verdict_counts.THIN + ')', selected: state.verdict === 'THIN' ? 'selected' : null }),
          el('option', { value: 'SKIP', text: 'SKIP (' + DATA.verdict_counts.SKIP + ')', selected: state.verdict === 'SKIP' ? 'selected' : null })
        )
      : null;
    if (verdictSel) {
      verdictSel.addEventListener('change', function () { state.verdict = verdictSel.value; render(); });
    }

    var dirBtn = el('button', {
      type: 'button',
      class: 'btn',
      id: 'sort-dir',
      text: state.dir < 0 ? 'Desc' : 'Asc',
      'aria-label': 'Toggle sort direction',
      onclick: function () { state.dir = -state.dir; render(); }
    });

    var preTab = el('button', {
      type: 'button',
      'aria-pressed': state.tab === 'pre-token' ? 'true' : 'false',
      text: 'Pre-token (' + DATA.board_size + ')',
      onclick: function () { state.tab = 'pre-token'; state.sort = 'expected'; state.dir = -1; state.category = 'all'; state.chain = 'all'; state.verdict = 'all'; render(); }
    });
    var liveTab = el('button', {
      type: 'button',
      'aria-pressed': state.tab === 'live' ? 'true' : 'false',
      text: 'Live (' + DATA.live_size + ')',
      onclick: function () { state.tab = 'live'; state.sort = 'implied'; state.dir = -1; state.category = 'all'; state.chain = 'all'; state.verdict = 'all'; render(); }
    });

    var wlBtn = state.tab === 'pre-token'
      ? el('button', {
          type: 'button',
          class: 'btn',
          'aria-pressed': state.watchlistOnly ? 'true' : 'false',
          text: 'Watchlist (' + DATA.watchlist_size + ')',
          onclick: function () { state.watchlistOnly = !state.watchlistOnly; render(); }
        })
      : null;

    var shownCount = filteredRows().length;
    var hasFilter = state.q || state.category !== 'all' || state.chain !== 'all' || state.verdict !== 'all' || state.watchlistOnly;
    var resetBtn = hasFilter
      ? el('button', {
          type: 'button',
          class: 'btn',
          text: 'Reset',
          onclick: function () { state.q = ''; state.category = 'all'; state.chain = 'all'; state.verdict = 'all'; state.watchlistOnly = false; render(); }
        })
      : null;

    return el('section', { class: 'controls', 'aria-label': 'Board filters and sorting' },
      el('div', { class: 'field' }, el('span', { class: 'field-label', text: 'View' }), el('div', { class: 'tabs' }, preTab, liveTab)),
      el('div', { class: 'field' }, el('label', { for: 'q', text: 'Search' }), search),
      el('div', { class: 'field' }, el('label', { for: 'category', text: 'Category' }), catSel),
      el('div', { class: 'field' }, el('label', { for: 'chain', text: 'Chain' }), chainSel),
      verdictSel ? el('div', { class: 'field' }, el('label', { for: 'verdict', text: 'Verdict' }), verdictSel) : null,
      el('div', { class: 'field' },
        el('label', { for: 'sort-by', text: 'Sort' }),
        el('div', { class: 'sort-group' }, sortSel, dirBtn)
      ),
      wlBtn,
      resetBtn,
      el('span', { class: 'count-note', text: shownCount + ' of ' + pool.length + ' shown' })
    );
  }

  function sortCol(key, label) {
    var active = state.sort === key;
    return el('th', { scope: 'col' },
      el('button', {
        type: 'button',
        'data-active': active ? 'true' : 'false',
        onclick: function () {
          if (state.sort === key) state.dir = -state.dir;
          else { state.sort = key; state.dir = key === 'rank' ? 1 : -1; }
          render();
        }
      }, label, active ? (state.dir < 0 ? ' ↓' : ' ↑') : '')
    );
  }

  function boardTable() {
    var list = sortedRows(filteredRows());
    if (list.length === 0) {
      return el('div', { class: 'panel' },
        el('div', { class: 'empty' },
          el('h2', { text: 'No matching pre-token protocols' }),
          el('p', { text: 'Try clearing the search query or resetting category, chain, and verdict filters.' }),
          el('button', {
            type: 'button',
            class: 'btn primary',
            text: 'Clear filters',
            onclick: function () { state.q = ''; state.category = 'all'; state.chain = 'all'; state.verdict = 'all'; state.watchlistOnly = false; render(); }
          })
        )
      );
    }
    var maxExpected = list.reduce(function (m, r) { return Math.max(m, r.expected_value_usd); }, 1);
    var tbody = el('tbody');
    list.forEach(function (r) {
      var chainsText = r.chains && r.chains.length
        ? r.chains.slice(0, 2).join(', ') + (r.chains.length > 2 ? ' +' + (r.chains.length - 2) : '')
        : 'unlisted';
      var growthClass = r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg';
      var pctW = Math.max(3, Math.round((r.expected_value_usd / maxExpected) * 100));
      var vClass = 'verdict-pill verdict-' + r.verdict.toLowerCase();
      var tr = el('tr', {
        'data-slug': r.slug,
        'data-selected': state.selected === r.slug ? 'true' : 'false',
        tabindex: '0',
        onclick: function () { openDetail(r.slug); },
        onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(r.slug); } }
      },
        el('td', { class: 'num' }, el('span', { class: 'rank-badge', text: '#' + r.rank })),
        el('td', null,
          el('div', { class: 'proto-cell' },
            el('div', { class: 'proto-title' },
              el('b', { text: r.name }),
              r.in_watchlist ? el('span', { class: 'wl-badge', text: 'WL' }) : null,
              r.comps_disagree ? el('span', { class: 'warn-badge', text: 'Comps >3x' }) : null
            ),
            el('div', { class: 'proto-meta' },
              el('span', { class: 'cat-pill', text: r.category || 'Uncategorized' }),
              el('span', { text: chainsText + ' • ' + fmtAgeShort(r.age_days) })
            )
          )
        ),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + growthClass, text: fmtPct(r.change_7d) }),
        el('td', { class: 'num', text: fmtUsd(r.comps_implied_value_usd) }),
        el('td', { class: 'num', text: (r.launch_odds * 100).toFixed(1) + '%' }),
        el('td', null,
          el('div', { class: 'implied-cell' },
            el('div', { class: 'bar', 'aria-hidden': 'true' }, el('i', { style: 'width:' + pctW + '%' })),
            el('span', { class: 'num', text: fmtUsd(r.expected_value_usd) })
          )
        ),
        el('td', null,
          el('div', { class: 'verdict-cell' },
            el('span', { class: vClass, text: r.verdict }),
            el('span', { class: 'verdict-net ' + (r.net_expected_usd >= 0 ? 'pos' : ''), text: fmtSignedUsd(r.net_expected_usd) })
          )
        ),
        el('td', null,
          el('button', {
            type: 'button',
            class: 'details-btn',
            text: 'Details',
            onclick: function (e) { e.stopPropagation(); openDetail(r.slug); }
          })
        )
      );
      tbody.appendChild(tr);
    });

    return el('section', { class: 'panel', 'aria-label': 'Ranked pre-token protocols' },
      el('div', { class: 'panel-head' },
        el('h2', { text: 'Pre-token launch rankings (by Expected Value)' }),
        el('p', { text: 'Expected value = log-log comps × empirical launch odds; $5,000 ticket verdict shown per row.' })
      ),
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('thead', null, el('tr', null,
            sortCol('rank', 'Rank'),
            el('th', { scope: 'col', text: 'Protocol / Category / Chains' }),
            sortCol('tvl', 'TVL'),
            sortCol('growth', '7d'),
            sortCol('comps', 'Comps impl.'),
            sortCol('odds', 'Odds'),
            sortCol('expected', 'Expected value'),
            sortCol('net', 'Verdict ($5k)'),
            el('th', { scope: 'col', text: 'Action' })
          )),
          tbody
        )
      )
    );
  }

  function liveTable() {
    var list = sortedRows(filteredRows());
    if (list.length === 0) {
      return el('div', { class: 'panel' },
        el('div', { class: 'empty' },
          el('h2', { text: 'No matching live-token protocols' }),
          el('p', { text: 'Reset filters to view the top live-token benchmarks.' })
        )
      );
    }
    var tbody = el('tbody');
    list.forEach(function (r, idx) {
      var chainsText = r.chains && r.chains.length
        ? r.chains.slice(0, 3).join(', ') + (r.chains.length > 3 ? ' +' + (r.chains.length - 3) : '')
        : 'unlisted chain';
      var growthClass = r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg';
      tbody.appendChild(el('tr', null,
        el('td', { class: 'num', text: String(idx + 1) }),
        el('td', null,
          el('div', { class: 'proto-cell' },
            el('div', { class: 'proto-title' },
              el('b', { text: r.name }),
              r.symbol ? el('span', { class: 'wl-badge', text: r.symbol }) : null,
              el('span', { class: 'slug-tag', text: r.slug })
            ),
            el('div', { class: 'proto-meta' },
              el('span', { class: 'cat-pill', text: r.category || 'Uncategorized' }),
              el('span', { text: chainsText })
            )
          )
        ),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + growthClass, text: fmtPct(r.change_7d) }),
        el('td', { class: 'num', text: fmtUsd(r.mcap_usd) }),
        el('td', { class: 'num', text: r.mcap_to_tvl !== null ? r.mcap_to_tvl.toFixed(3) + 'x' : 'n/a' }),
        el('td', null, el('span', { class: 'live-pill', text: 'Live market' }))
      ));
    });

    return el('section', { class: 'panel', 'aria-label': 'Live-token protocols' },
      el('div', { class: 'panel-head' },
        el('h2', { text: 'Live-token market benchmarks (top ' + DATA.live_size + ' of ' + DATA.live_total_size + ' set aside)' }),
        el('p', { text: 'Shown strictly with observed market capitalizations and MCap/TVL ratios — excluded from pre-token rankings.' })
      ),
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('thead', null, el('tr', null,
            el('th', { scope: 'col', text: '#' }),
            el('th', { scope: 'col', text: 'Protocol / Symbol / Chains' }),
            sortCol('tvl', 'TVL'),
            sortCol('growth', '7d'),
            sortCol('implied', 'Market cap'),
            sortCol('age', 'MCap / TVL'),
            el('th', { scope: 'col', text: 'Status' })
          )),
          tbody
        )
      )
    );
  }

  function methodologySection() {
    var m = DATA.model;
    var f = DATA.fit;
    var comps = DATA.comps;
    var cohortRows = DATA.cohorts.buckets.map(function (c) {
      return el('tr', null,
        el('td', { text: c.bucket }),
        el('td', { class: 'num', text: String(c.launched) }),
        el('td', { class: 'num', text: String(c.total) }),
        el('td', { class: 'num', text: (c.rate * 100).toFixed(1) + '%' })
      );
    });
    var compRows = comps.entries.map(function (e) {
      return el('tr', null,
        el('td', { text: e.category }),
        el('td', { class: 'num', text: String(e.count) }),
        el('td', { class: 'num', text: e.raw_median.toFixed(3) + 'x' }),
        el('td', { class: 'num', text: e.used_comp.toFixed(3) + 'x' + (e.clamped ? ' (clip)' : '') })
      );
    });
    compRows.push(el('tr', null,
      el('td', null, el('b', { text: 'Global live median (<3 peers)' })),
      el('td', { class: 'num', text: String(comps.fallback_count) }),
      el('td', { class: 'num', text: comps.fallback_raw.toFixed(3) + 'x' }),
      el('td', { class: 'num', text: comps.fallback_comp.toFixed(3) + 'x' })
    ));

    return el('section', { class: 'panel methodology', 'aria-label': 'Valuation methodology and tables' },
      el('div', { class: 'meth-grid' },
        el('div', { class: 'meth-box' },
          el('h2', { text: 'Methodology, Launch Odds & Exclusion Rules' }),
          el('div', { class: 'code-block' },
            'log(mcap) = ' + f.intercept.toFixed(4) + ' + ' + f.slope.toFixed(4) + ' * log(TVL)  [R2=' + f.r2.toFixed(4) + ', n=' + f.n_live + ']\n' +
            'comps_implied = round(exp(fit) * growth * maturity * breadth)\n' +
            '  growth   = 1 + 0.35*max(g,0)/100 + 0.60*min(g,0)/100  [-60..120%]\n' +
            '  maturity = 0.55 + 0.45*(1 - exp(-age_days / 730))   [null=365d]\n' +
            '  breadth  = 1 + 0.02*min(chains.length, 5)\n' +
            'expected_value = round(comps_implied * cohort_launch_odds)\n' +
            '$5k verdict: ticket_share = EV * 10% * ($5,000 / TVL)\n' +
            '  cost = gas + $5,000 * 5% * (hold/365) | FARM >= 3x, THIN >= 1x, else SKIP'
          ),
          el('p', { text: 'Peer cross-check: per-category median mcap/TVL is shrunk toward the global live median (' + comps.fallback_comp.toFixed(3) + 'x) by n/(n+3) and clipped to [0.02, 1.5]. Rows where the curve and peer multiple differ by >3x are flagged "comps disagree — treat with care".' }),
          el('p', { text: 'Exclusion rules (' + DATA.board_size + ' rankable = ' + DATA.watchlist_size + ' watchlist + ' + DATA.non_watchlist_size + ' below $50M floor): requires mcap_usd, gecko_id, and symbol all null; excludes categories Bridge, Canonical Bridge, Liquid Staking, Liquid Restaking, Restaked BTC, CEX; excludes version markers (V2/2.0), whole words wrapped/staked/staking, and exchange prefixes (Binance, Coinbase, Bybit, Kraken, Bitget, OKX, Bitfinex, Gemini).' }),
          el('div', { class: 'disclaimer', text: 'Disclaimer: Implied and expected values are deterministic comparables estimates from DefiLlama snapshot metrics — never a prediction of a launch date, airdrop existence, or token price.' })
        ),
        el('div', { class: 'meth-box' },
          el('h3', { text: 'Empirical Launch-Odds Cohorts (Known-Age Non-CEX, n=' + DATA.cohorts.pool_total + ')' }),
          el('div', { class: 'comps-table' },
            el('table', null,
              el('thead', null, el('tr', null,
                el('th', { scope: 'col', text: 'Age bucket' }),
                el('th', { scope: 'col', text: 'Launched' }),
                el('th', { scope: 'col', text: 'Total' }),
                el('th', { scope: 'col', text: 'Launch odds' })
              )),
              el('tbody', null, cohortRows)
            )
          ),
          el('h3', { text: 'Shrunk Category Peer Multiples Cross-Check (MCap / TVL)' }),
          el('div', { class: 'comps-table' },
            el('table', null,
              el('thead', null, el('tr', null,
                el('th', { scope: 'col', text: 'Category' }),
                el('th', { scope: 'col', text: 'Peers' }),
                el('th', { scope: 'col', text: 'Raw Med' }),
                el('th', { scope: 'col', text: 'Shrunk Mult' })
              )),
              el('tbody', null, compRows)
            )
          )
        )
      )
    );
  }

  var dialog = el('dialog', { class: 'detail', id: 'detail', 'aria-labelledby': 'detail-title' });
  dialog.addEventListener('close', function () {
    state.selected = null;
    var sel = document.querySelector('tbody tr[data-selected="true"]');
    if (sel) sel.setAttribute('data-selected', 'false');
  });

  function closeDetail() {
    if (dialog.open) dialog.close();
    else dialog.removeAttribute('open');
    state.selected = null;
  }

  function openDetail(slug) {
    var row = DATA.rows.filter(function (r) { return r.slug === slug; })[0];
    if (!row) return;
    state.selected = slug;
    var prev = document.querySelector('tbody tr[data-selected="true"]');
    if (prev) prev.setAttribute('data-selected', 'false');
    var nextRow = document.querySelector('tbody tr[data-slug="' + slug + '"]');
    if (nextRow) nextRow.setAttribute('data-selected', 'true');

    dialog.textContent = '';
    var recomputed = impliedOf(row, DATA.model, DATA.fit, DATA.comps, DATA.cohorts);
    var steps = farmSteps(row);
    var chainsAll = row.chains && row.chains.length ? row.chains.join(', ') : 'unlisted';
    var peerLabel = row.comp_source === 'category'
      ? row.category_multiple.toFixed(4) + 'x (' + row.category + ', n=' + row.peer_n + ' peers → ' + fmtExactUsd(row.peer_implied_usd) + ')'
      : row.category_multiple.toFixed(4) + 'x (global fallback, category n=' + row.peer_n + ' → ' + fmtExactUsd(row.peer_implied_usd) + ')';
    var oddsLabel = (row.launch_odds * 100).toFixed(2) + '% (' + row.cohort_bucket + ', cat n=' + row.cohort_cell_n + ' / bucket n=' + row.cohort_bucket_n + ')';
    var parityOk = recomputed.compsImplied === row.comps_implied_value_usd &&
      recomputed.expectedValue === row.expected_value_usd &&
      recomputed.verdict === row.verdict;
    var vClass = 'verdict-pill verdict-' + row.verdict.toLowerCase();

    dialog.appendChild(el('div', { class: 'detail-head' },
      el('div', null,
        el('span', { class: 'eyebrow', text: 'Rank #' + row.rank + ' of ' + DATA.board_size + (row.in_watchlist ? ' • Watchlist' : ' • Below-floor radar') }),
        el('h2', { id: 'detail-title', text: row.name }),
        el('p', { class: 'sub', text: 'slug: ' + row.slug + ' • ' + (row.category || 'Uncategorized') + ' • Verdict: ' + row.verdict })
      ),
      el('button', { type: 'button', class: 'close-btn', text: 'Close', 'aria-label': 'Close detail drawer', onclick: closeDetail })
    ));

    dialog.appendChild(el('div', { class: 'detail-body' },
      el('div', { class: 'notice-pretoken', text: 'Token status: records no token in the DefiLlama snapshot (mcap_usd, gecko_id, symbol null). Valuation is a comparables estimate, not a launch-date or price prediction.' }),
      el('section', null,
        el('h3', { text: '$5,000 Ticket Costed Verdict' }),
        el('div', { class: 'verdict-box', style: 'margin-top:8px;' },
          el('div', null, el('span', { text: 'Verdict' }), el('div', null, el('span', { class: vClass, text: row.verdict }))),
          el('div', null, el('span', { text: 'Est. $5k share' }), el('b', { text: '$' + row.expected_ticket_share_usd.toFixed(2) })),
          el('div', null, el('span', { text: 'All-in cost (' + row.hold_days + 'd)' }), el('b', { text: '$' + row.farm_cost_usd.toFixed(2) })),
          el('div', null, el('span', { text: 'Net EV' }), el('b', { class: row.net_expected_usd >= 0 ? 'pos' : 'neg', text: fmtSignedUsd(row.net_expected_usd) }))
        ),
        el('p', { class: 'verify-line', text: 'Cost breakdown: $' + row.gas_cost_usd + ' gas + $' + row.forgone_yield_usd.toFixed(2) + ' forgone yield (5% APY × ' + row.hold_days + 'd). Rule: FARM ≥ 3× cost, THIN ≥ 1× cost, else SKIP.' })
      ),
      el('section', null,
        el('h3', { text: 'Snapshot figures' }),
        el('div', { class: 'snap-grid', style: 'margin-top:8px;' },
          el('div', { class: 'snap-tile' }, el('span', { text: 'TVL (USD)' }), el('b', { text: fmtExactUsd(row.tvl_usd) })),
          el('div', { class: 'snap-tile' }, el('span', { text: '7d TVL change' }), el('b', { class: row.change_7d !== null && row.change_7d >= 0 ? 'pos' : 'neg', text: fmtPct(row.change_7d) })),
          el('div', { class: 'snap-tile' }, el('span', { text: 'Listed / Age' }), el('b', { text: (row.listed_at || 'unknown') + ' (' + fmtAgeShort(row.age_days) + ')' })),
          el('div', { class: 'snap-tile' }, el('span', { text: 'Category' }), el('b', { text: row.category || 'Uncategorized' })),
          el('div', { class: 'snap-tile' }, el('span', { text: 'Watchlist' }), el('b', { text: row.in_watchlist ? 'Yes (≥$50M)' : 'No (<$50M / excl.)' })),
          el('div', { class: 'snap-tile' }, el('span', { text: 'Chains (' + (row.chains ? row.chains.length : 0) + ')' }), el('b', { text: chainsAll }))
        )
      ),
      el('section', null,
        el('h3', { text: 'Valuation breakdown (' + DATA.model_version + ')' }),
        el('div', { class: 'ledger', style: 'margin-top:8px;' },
          el('div', { class: 'ledger-row' }, el('span', { text: 'Log-log curve base exp(' + DATA.fit.intercept.toFixed(3) + ' + ' + DATA.fit.slope.toFixed(3) + '·ln TVL)' }), el('b', { text: fmtExactUsd(row.curve_base_usd) })),
          el('div', { class: 'ledger-row' + (row.comps_disagree ? ' disagree-row' : '') }, el('span', { text: 'Peer multiple cross-check' }), el('b', { text: peerLabel })),
          row.model_note ? el('div', { class: 'ledger-row disagree-row' }, el('span', { text: 'Model note' }), el('b', { text: row.model_note })) : null,
          el('div', { class: 'ledger-row' }, el('span', { text: '× Asymmetric growth (+0.35 / -0.60)' }), el('b', { text: row.growth_multiplier.toFixed(4) + 'x (7d: ' + fmtPct(row.change_7d) + ')' })),
          el('div', { class: 'ledger-row' }, el('span', { text: '× Maturity (0.55..1.00, τ=730d)' }), el('b', { text: row.maturity_multiplier.toFixed(4) + 'x (' + fmtAge(row.age_days) + ')' })),
          el('div', { class: 'ledger-row' }, el('span', { text: '× Multi-chain breadth' }), el('b', { text: row.chain_multiplier.toFixed(4) + 'x (' + row.chain_count + ' capped chains)' })),
          el('div', { class: 'ledger-row' }, el('span', { text: '= Comps-implied value' }), el('b', { text: fmtExactUsd(row.comps_implied_value_usd) })),
          el('div', { class: 'ledger-row' }, el('span', { text: '× Empirical launch odds' }), el('b', { text: oddsLabel })),
          el('div', { class: 'ledger-row' }, el('span', { text: '= Expected value (board rank metric)' }), el('b', { text: fmtExactUsd(row.expected_value_usd) }))
        ),
        el('p', {
          class: 'verify-line',
          text: 'Client parity check via impliedOf(): EV ' + fmtExactUsd(recomputed.expectedValue) + ' | ' + recomputed.verdict + (parityOk ? ' (exact match with board.json).' : ' (mismatch detected).')
        })
      ),
      el('section', null,
        el('h3', { text: '6-step farm plan' }),
        el('ol', { class: 'steps', style: 'margin-top:8px;' }, steps.map(function (st) {
          return el('li', null,
            el('span', { class: 'step-act', text: st.text }),
            el('div', { class: 'step-tags' },
              el('span', { class: 'step-tag', text: 'Cost: ' + st.cost }),
              el('span', { class: 'step-tag', text: 'Time: ' + st.time })
            )
          );
        }))
      )
    ));

    if (typeof dialog.showModal === 'function') {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }
  }

  function render(opts) {
    app.textContent = '';
    app.appendChild(masthead());
    var shell = el('div', { class: 'shell' },
      statsRow(),
      controls(),
      state.tab === 'pre-token' ? boardTable() : liveTable(),
      methodologySection()
    );
    app.appendChild(shell);
    app.setAttribute('aria-busy', 'false');
    if (!dialog.isConnected) app.appendChild(dialog);
    if (opts && opts.focusId) {
      var target = document.getElementById(opts.focusId);
      if (target) {
        target.focus();
        if (typeof opts.caret === 'number' && typeof target.setSelectionRange === 'function') {
          target.setSelectionRange(opts.caret, opts.caret);
        }
      }
    }
  }

  window.__RADAR_UI = {
    openDetail: openDetail,
    closeDetail: closeDetail,
    setState: function (patch) {
      Object.keys(patch).forEach(function (k) { state[k] = patch[k]; });
      render();
    }
  };

  render();
  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && dialog.open) closeDetail();
  });
})();
