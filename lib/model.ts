// The token radar's log-log comps + empirical launch-odds model: one sealed snapshot in, one ranked board out.
//
// The board ranks every watchlist slug and every rankable pre-token protocol in the snapshot
// (mcap_usd, gecko_id, symbol all null; category not Bridge/Canonical Bridge/Liquid Staking/
// Liquid Restaking/Restaked BTC/CEX; name without version marker, wrapped/staked/staking words,
// or exchange prefixes). Live-token protocols are kept separate and used to fit a log-log OLS
// valuation curve plus shrunk category multiples directly from the snapshot.
//
// Expected value & verdict formula:
//
//   curveBase    = exp(intercept + slope * ln(tvl_usd))   [OLS on live mcap_usd > 0 & tvl_usd > 0]
//   growthMult   = 1 + 0.35 * max(g, 0) / 100 + 0.6 * min(g, 0) / 100   [g clamped to -60..120]
//   maturityMult = 0.55 + 0.45 * (1 - exp(-age_eff / 730))               [unknown age = 365d]
//   chainMult    = 1 + 0.02 * min(chains.length, 5)
//   compsImplied = max(1, round(curveBase * growthMult * maturityMult * chainMult))
//   launchOdds   = empirical cohort launched share (age bucket + category shrunk toward bucket)
//   expectedVal  = max(1, round(compsImplied * launchOdds))
//   verdict      = FARM (>=3x cost), THIN (>=1x cost), else SKIP at $5,000 ticket (10% pool share)

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** Model constants exposed to the dashboard and stored in data.js. */
export interface ModelConstants {
  peer_min: number;
  peer_max: number;
  peer_min_samples: number;
  peer_shrinkage_k: number;
  disagree_ratio: number;
  fallback_default: number;
  growth_floor: number;
  growth_cap: number;
  growth_pos_weight: number;
  growth_neg_weight: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_tau_days: number;
  unknown_age_days: number;
  chain_step: number;
  chain_max_count: number;
  cohort_shrinkage_k: number;
  ticket_usd: number;
  airdrop_pool_share: number;
  forgone_annual_rate: number;
  verdict_farm_multiple: number;
  verdict_thin_multiple: number;
}

export const MODEL: ModelConstants = {
  peer_min: 0.02,
  peer_max: 1.5,
  peer_min_samples: 3,
  peer_shrinkage_k: 3,
  disagree_ratio: 3,
  fallback_default: 0.2,
  growth_floor: -60,
  growth_cap: 120,
  growth_pos_weight: 0.35,
  growth_neg_weight: 0.6,
  maturity_floor: 0.55,
  maturity_range: 0.45,
  maturity_tau_days: 730,
  unknown_age_days: 365,
  chain_step: 0.02,
  chain_max_count: 5,
  cohort_shrinkage_k: 5,
  ticket_usd: 5000,
  airdrop_pool_share: 0.1,
  forgone_annual_rate: 0.05,
  verdict_farm_multiple: 3,
  verdict_thin_multiple: 1,
};

export const MODEL_VERSION = 'loglog-ev-v3';

export type Verdict = 'FARM' | 'THIN' | 'SKIP';

export interface VerdictCounts {
  FARM: number;
  THIN: number;
  SKIP: number;
}

/** Log-log OLS regression fit over live-token protocols (mcap_usd > 0 & tvl_usd > 0). */
export interface LogLogFit {
  n_live: number;
  intercept: number;
  slope: number;
  r2: number;
}

export type AgeBucket = '0-180d' | '180-365d' | '365-730d' | '730-1100d' | '>1100d';

export interface CohortBucketEntry {
  bucket: AgeBucket;
  launched: number;
  total: number;
  rate: number;
}

export interface CohortCellEntry {
  launched: number;
  total: number;
  rate: number;
}

export interface LaunchCohortsSummary {
  pool_total: number;
  buckets: CohortBucketEntry[];
  by_bucket: Record<string, CohortBucketEntry>;
  cells: Record<string, CohortCellEntry>;
}

/** How many top live-token protocols (by market cap) the Live tokens view carries. */
export const LIVE_ROWS = 40;

/** A farm step: concrete action, USD/gas cost, and time required. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** Per-category live-token valuation comp computed from the snapshot. */
export interface CategoryCompEntry {
  category: string;
  count: number;
  raw_median: number;
  shrunk_comp: number;
  used_comp: number;
  clamped: boolean;
}

/** Summary of all category comps computed from the snapshot's live protocols. */
export interface CategoryCompsSummary {
  fallback_comp: number;
  fallback_raw: number;
  fallback_count: number;
  entries: CategoryCompEntry[];
  by_category: Record<string, CategoryCompEntry>;
  raw_counts: Record<string, number>;
}

/** Transparent per-row model breakdown written into board.json and data.js. */
export interface RowModelBreakdown {
  implied_value_usd: number;
  expected_value_usd: number;
  launch_odds: number;
  cohort_bucket: AgeBucket;
  cohort_cell_n: number;
  cohort_bucket_n: number;
  category_multiple: number;
  peer_n: number;
  comp_source: 'category' | 'overall';
  curve_base_usd: number;
  peer_implied_usd: number;
  comps_disagree: boolean;
  model_note: string | null;
  growth_pct: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  chain_count: number;
  chain_multiplier: number;
  age_days: number | null;
  verdict: Verdict;
  ticket_usd: number;
  expected_ticket_share_usd: number;
  farm_cost_usd: number;
  gas_cost_usd: number;
  forgone_yield_usd: number;
  hold_days: number;
  net_expected_usd: number;
}

/** One row of board.json: the ranked board's row. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  in_watchlist: boolean;
  age_days: number | null;
  implied_value_usd: number;
  comps_implied_value_usd: number;
  expected_value_usd: number;
  launch_odds: number;
  verdict: Verdict;
  model_note: string | null;
  model: RowModelBreakdown;
  farm_steps: string[];
}

/** The dashboard's compact view of one ranked row. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  in_watchlist: boolean;
  age_days: number | null;
  implied_value_usd: number;
  comps_implied_value_usd: number;
  expected_value_usd: number;
  launch_odds: number;
  cohort_bucket: AgeBucket;
  cohort_cell_n: number;
  cohort_bucket_n: number;
  category_multiple: number;
  peer_n: number;
  comp_source: 'category' | 'overall';
  curve_base_usd: number;
  peer_implied_usd: number;
  comps_disagree: boolean;
  model_note: string | null;
  growth_pct: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  chain_count: number;
  chain_multiplier: number;
  verdict: Verdict;
  expected_ticket_share_usd: number;
  farm_cost_usd: number;
  gas_cost_usd: number;
  forgone_yield_usd: number;
  hold_days: number;
  net_expected_usd: number;
}

/** A live-token protocol: it already trades, so the dashboard shows market cap separately. */
export interface LiveRow {
  slug: string;
  name: string;
  symbol: string | null;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
  mcap_to_tvl: number | null;
}

/** Complete payload written to data.js for the static dashboard. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  fit: LogLogFit;
  cohorts: LaunchCohortsSummary;
  verdict_counts: VerdictCounts;
  monotonicity_swaps: number;
  comps_vs_expected_inversions: number;
  total_protocols: number;
  watchlist_size: number;
  board_size: number;
  non_watchlist_size: number;
  below_floor_size: number;
  early_size: number;
  live_total_size: number;
  live_size: number;
  excluded_size: number;
  comps: CategoryCompsSummary;
  rows: RadarRow[];
  live: LiveRow[];
}

/** Top-level model summary stored in board.json. */
export interface BoardModelBlock {
  version: string;
  ranking_metric: 'expected_value_usd';
  board_implied_value_definition: string;
  monotonicity_swaps: number;
  comps_vs_expected_inversions: number;
  intercept: number;
  slope: number;
  r2: number;
  n_live: number;
  global_median_multiple: number;
  global_median_raw: number;
  ticket_usd: number;
  airdrop_pool_share: number;
  forgone_annual_rate: number;
  verdict_counts: VerdictCounts;
  cohorts: CohortBucketEntry[];
  category_multiples: CategoryCompEntry[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;
const round2 = (n: number): number => Math.round(n * 100) / 100;
const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;
const round6 = (n: number): number => Math.round(n * 1e6) / 1e6;

function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}

function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function compareSlug(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = values.slice().sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid]!;
  return (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** Whole days elapsed between listed_at and as_of, clamped at zero; null when absent/invalid. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool/version of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const EXCLUDED_CATEGORIES = new Set([
  'Bridge',
  'Canonical Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
  'CEX',
]);
const EXCLUDED_WORDS = /\b(?:wrapped|staked|staking)\b/i;
const EXCHANGE_PREFIX = /^(?:Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/i;
const AGE_BUCKETS: AgeBucket[] = ['0-180d', '180-365d', '365-730d', '730-1100d', '>1100d'];

/** Whether a protocol records no token at all in the snapshot. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/**
 * Whether a protocol is rankable under the full watchlist exclusion rules:
 * no token recorded, excluded wrapper/bridge/staking/CEX categories dropped,
 * no version marker, no wrapped/staked/staking whole word, and no exchange prefix.
 */
export function isRankable(p: SnapshotProtocol): boolean {
  if (!isPreToken(p)) return false;
  if (p.category !== null && EXCLUDED_CATEGORIES.has(p.category)) return false;
  if (VERSIONED.test(p.name)) return false;
  if (EXCLUDED_WORDS.test(p.name)) return false;
  if (EXCHANGE_PREFIX.test(p.name)) return false;
  return true;
}

/**
 * Fit log(mcap_usd) = intercept + slope * log(tvl_usd) by OLS over live-token protocols
 * in the snapshot with both mcap_usd > 0 and tvl_usd > 0.
 */
export function fitLogLogComps(snapshot: Snapshot): LogLogFit {
  const live = snapshot.protocols.filter(
    (p) => !isPreToken(p) && p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0,
  );
  const n = live.length;
  if (n === 0) return { n_live: 0, intercept: 7.0, slope: 0.5, r2: 0 };
  let sumX = 0;
  let sumY = 0;
  const xs: number[] = [];
  const ys: number[] = [];
  for (const p of live) {
    const x = Math.log(p.tvl_usd);
    const y = Math.log(p.mcap_usd!);
    xs.push(x);
    ys.push(y);
    sumX += x;
    sumY += y;
  }
  const mx = sumX / n;
  const my = sumY / n;
  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i]! - mx;
    const dy = ys[i]! - my;
    sxx += dx * dx;
    sxy += dx * dy;
    syy += dy * dy;
  }
  const rawSlope = sxx > 0 ? sxy / sxx : 0.5;
  const slope = round6(rawSlope);
  const intercept = round6(my - slope * mx);
  const r2 = round4(sxx > 0 && syy > 0 ? (sxy * sxy) / (sxx * syy) : 0);
  return { n_live: n, intercept, slope, r2 };
}

/**
 * Compute live-token mcap/TVL peer multiples per category directly from the snapshot,
 * shrunk toward the global live median by peer count (w = n / (n + 3)) and clamped to [0.02, 1.5].
 * Categories with < 3 live peers fall back to the clamped global median.
 */
export function computeCategoryComps(snapshot: Snapshot, model: ModelConstants = MODEL): CategoryCompsSummary {
  const liveComps = snapshot.protocols.filter(
    (p) => !isPreToken(p) && p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0,
  );
  const allRatios = liveComps.map((p) => p.mcap_usd! / p.tvl_usd);
  const rawOverall = allRatios.length > 0 ? median(allRatios) : model.fallback_default;
  const fallback_raw = round4(rawOverall);
  const fallback_comp = round4(clamp(rawOverall, model.peer_min, model.peer_max));

  const grouped = new Map<string, number[]>();
  for (const p of liveComps) {
    if (p.category === null) continue;
    let bucket = grouped.get(p.category);
    if (bucket === undefined) {
      bucket = [];
      grouped.set(p.category, bucket);
    }
    bucket.push(p.mcap_usd! / p.tvl_usd);
  }

  const raw_counts: Record<string, number> = {};
  const entries: CategoryCompEntry[] = [];
  const by_category: Record<string, CategoryCompEntry> = {};
  for (const [category, ratios] of grouped.entries()) {
    raw_counts[category] = ratios.length;
    if (ratios.length < model.peer_min_samples) continue;
    const med = median(ratios);
    const w = ratios.length / (ratios.length + model.peer_shrinkage_k);
    const shrunk = w * med + (1 - w) * rawOverall;
    const raw_median = round4(med);
    const shrunk_comp = round4(shrunk);
    const used_comp = round4(clamp(shrunk, model.peer_min, model.peer_max));
    const entry: CategoryCompEntry = {
      category,
      count: ratios.length,
      raw_median,
      shrunk_comp,
      used_comp,
      clamped: shrunk_comp !== used_comp,
    };
    entries.push(entry);
    by_category[category] = entry;
  }

  entries.sort((a, b) => b.used_comp - a.used_comp || compareSlug(a.category, b.category));

  return {
    fallback_comp,
    fallback_raw,
    fallback_count: allRatios.length,
    entries,
    by_category,
    raw_counts,
  };
}

export function ageBucketFor(ageDaysVal: number | null, model: ModelConstants = MODEL): AgeBucket {
  const a = ageDaysVal ?? model.unknown_age_days;
  if (a < 180) return '0-180d';
  if (a < 365) return '180-365d';
  if (a < 730) return '365-730d';
  if (a < 1100) return '730-1100d';
  return '>1100d';
}

/**
 * Compute empirical token-launch odds by age bucket and category from snapshot protocols
 * with a known listed_at date (excluding CEX and versioned pools).
 */
export function computeLaunchCohorts(snapshot: Snapshot, model: ModelConstants = MODEL): LaunchCohortsSummary {
  const bucketTotals = new Map<AgeBucket, { launched: number; total: number }>();
  for (const b of AGE_BUCKETS) bucketTotals.set(b, { launched: 0, total: 0 });
  const cellTotals = new Map<string, { launched: number; total: number }>();

  let pool_total = 0;
  for (const p of snapshot.protocols) {
    if (p.category === 'CEX' || VERSIONED.test(p.name)) continue;
    const ad = ageDays(snapshot.as_of, p.listed_at);
    if (ad === null) continue;
    pool_total++;
    const b = ageBucketFor(ad, model);
    const cat = p.category ?? 'Uncategorized';
    const hasToken = isPreToken(p) ? 0 : 1;

    const bt = bucketTotals.get(b)!;
    bt.total += 1;
    bt.launched += hasToken;

    const key = `${b}::${cat}`;
    let ct = cellTotals.get(key);
    if (ct === undefined) {
      ct = { launched: 0, total: 0 };
      cellTotals.set(key, ct);
    }
    ct.total += 1;
    ct.launched += hasToken;
  }

  const buckets: CohortBucketEntry[] = [];
  const by_bucket: Record<string, CohortBucketEntry> = {};
  for (const b of AGE_BUCKETS) {
    const bt = bucketTotals.get(b)!;
    const entry: CohortBucketEntry = {
      bucket: b,
      launched: bt.launched,
      total: bt.total,
      rate: round4(bt.total > 0 ? bt.launched / bt.total : 0.5),
    };
    buckets.push(entry);
    by_bucket[b] = entry;
  }

  const cells: Record<string, CohortCellEntry> = {};
  for (const [k, ct] of cellTotals.entries()) {
    cells[k] = {
      launched: ct.launched,
      total: ct.total,
      rate: round4(ct.total > 0 ? ct.launched / ct.total : 0.5),
    };
  }

  return { pool_total, buckets, by_bucket, cells };
}

export function cohortOddsFor(
  ageDaysVal: number | null,
  category: string | null,
  cohorts: LaunchCohortsSummary,
  model: ModelConstants = MODEL,
): { launch_odds: number; cohort_bucket: AgeBucket; cohort_cell_n: number; cohort_bucket_n: number } {
  const bucket = ageBucketFor(ageDaysVal, model);
  const bEntry = cohorts.by_bucket[bucket] ?? { bucket, launched: 1, total: 2, rate: 0.5 };
  const bRateExact = bEntry.total > 0 ? bEntry.launched / bEntry.total : 0.5;
  const key = `${bucket}::${category ?? 'Uncategorized'}`;
  const cEntry = cohorts.cells[key];
  if (cEntry === undefined || cEntry.total === 0) {
    return {
      launch_odds: round4(bRateExact),
      cohort_bucket: bucket,
      cohort_cell_n: 0,
      cohort_bucket_n: bEntry.total,
    };
  }
  const cRateExact = cEntry.launched / cEntry.total;
  const k = model.cohort_shrinkage_k;
  const shrunk = (cEntry.total * cRateExact + k * bRateExact) / (cEntry.total + k);
  return {
    launch_odds: round4(shrunk),
    cohort_bucket: bucket,
    cohort_cell_n: cEntry.total,
    cohort_bucket_n: bEntry.total,
  };
}

/** Shared gas cost model used identically by verdict evaluation and farmSteps(). */
export function gasBreakdownFor(
  primaryChain: string,
  holdDays: number,
): { fundGas: number; setupGas: number; weeklyGas: number; exitGas: number; weeks: number; totalGas: number } {
  const isEth = primaryChain === 'Ethereum';
  const fundGas = isEth ? 5 : 1;
  const setupGas = isEth ? 12 : 3;
  const weeklyGas = isEth ? 4 : 1;
  const exitGas = isEth ? 6 : 1;
  const weeks = Math.ceil(holdDays / 7);
  const totalGas = fundGas + setupGas + weeklyGas * weeks + exitGas;
  return { fundGas, setupGas, weeklyGas, exitGas, weeks, totalGas };
}

/** Score a single protocol against the log-log fit, peer comps, cohort odds, and $5k ticket costs. */
export function impliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
  fit: LogLogFit,
  comps: CategoryCompsSummary,
  cohorts: LaunchCohortsSummary,
  model: ModelConstants,
): { implied: number; expected: number; breakdown: RowModelBreakdown } {
  const catEntry = protocol.category !== null ? comps.by_category[protocol.category] : undefined;
  const category_multiple = catEntry !== undefined ? catEntry.used_comp : comps.fallback_comp;
  const comp_source: 'category' | 'overall' = catEntry !== undefined ? 'category' : 'overall';
  const peer_n =
    protocol.category !== null ? (comps.raw_counts[protocol.category] ?? 0) : comps.fallback_count;

  const curve_base_raw = Math.exp(fit.intercept + fit.slope * Math.log(Math.max(1, protocol.tvl_usd)));
  const curve_base_usd = Math.round(curve_base_raw);
  const peer_implied_usd = Math.round(protocol.tvl_usd * category_multiple);
  const ratio =
    Math.max(curve_base_raw, Math.max(1, peer_implied_usd)) /
    Math.max(1, Math.min(curve_base_raw, Math.max(1, peer_implied_usd)));
  const comps_disagree = ratio > model.disagree_ratio;
  const model_note = comps_disagree ? 'comps disagree — treat with care' : null;

  const age_days = ageDays(asOf, protocol.listed_at);
  const rawGrowth = finite(protocol.change_7d, 0);
  const growth_pct = clamp(rawGrowth, model.growth_floor, model.growth_cap);
  const growth_multiplier =
    1 +
    (model.growth_pos_weight * Math.max(growth_pct, 0)) / 100 +
    (model.growth_neg_weight * Math.min(growth_pct, 0)) / 100;

  const ageForModel = age_days ?? model.unknown_age_days;
  const maturity_multiplier =
    model.maturity_floor + model.maturity_range * (1 - Math.exp(-ageForModel / model.maturity_tau_days));

  const chain_count = Math.min(protocol.chains.length, model.chain_max_count);
  const chain_multiplier = 1 + model.chain_step * chain_count;

  const implied = Math.max(
    1,
    Math.round(curve_base_raw * growth_multiplier * maturity_multiplier * chain_multiplier),
  );

  const { launch_odds, cohort_bucket, cohort_cell_n, cohort_bucket_n } = cohortOddsFor(
    age_days,
    protocol.category,
    cohorts,
    model,
  );
  const expected = Math.max(1, Math.round(implied * launch_odds));

  const hold_days = holdDaysFor(age_days);
  const gas = gasBreakdownFor(chainOf(protocol), hold_days);
  const gas_cost_usd = gas.totalGas;
  const forgone_yield_usd = round2(model.ticket_usd * model.forgone_annual_rate * (hold_days / 365));
  const farm_cost_usd = round2(gas_cost_usd + forgone_yield_usd);
  const expected_ticket_share_usd = round2(
    expected * model.airdrop_pool_share * (model.ticket_usd / Math.max(1, protocol.tvl_usd)),
  );
  const net_expected_usd = round2(expected_ticket_share_usd - farm_cost_usd);
  const verdict: Verdict =
    expected_ticket_share_usd >= model.verdict_farm_multiple * farm_cost_usd
      ? 'FARM'
      : expected_ticket_share_usd >= model.verdict_thin_multiple * farm_cost_usd
        ? 'THIN'
        : 'SKIP';

  return {
    implied,
    expected,
    breakdown: {
      implied_value_usd: implied,
      expected_value_usd: expected,
      launch_odds,
      cohort_bucket,
      cohort_cell_n,
      cohort_bucket_n,
      category_multiple,
      peer_n,
      comp_source,
      curve_base_usd,
      peer_implied_usd,
      comps_disagree,
      model_note,
      growth_pct: round4(growth_pct),
      growth_multiplier: round4(growth_multiplier),
      maturity_multiplier: round4(maturity_multiplier),
      chain_count,
      chain_multiplier: round4(chain_multiplier),
      age_days,
      verdict,
      ticket_usd: model.ticket_usd,
      expected_ticket_share_usd,
      farm_cost_usd,
      gas_cost_usd,
      forgone_yield_usd,
      hold_days,
      net_expected_usd,
    },
  };
}

function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

/** Rank every watchlist slug plus every rankable pre-token protocol by expected_value_usd descending. */
export function buildBoard(
  snapshot: Snapshot,
  model: ModelConstants = MODEL,
  fit: LogLogFit = fitLogLogComps(snapshot),
  comps: CategoryCompsSummary = computeCategoryComps(snapshot, model),
  cohorts: LaunchCohortsSummary = computeLaunchCohorts(snapshot, model),
): { board: BoardRow[]; comps_vs_expected_inversions: number; monotonicity_swaps: number } {
  const index = bySlug(snapshot.protocols);
  const watchlistSet = new Set(snapshot.watchlist);
  const chosen = new Map<string, SnapshotProtocol>();

  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  for (const p of snapshot.protocols) {
    if (isRankable(p)) chosen.set(p.slug, p);
  }

  const scored = [...chosen.values()].map((p) => {
    const { implied, expected, breakdown } = impliedValue(p, snapshot.as_of, fit, comps, cohorts, model);
    return { p, implied, expected, breakdown };
  });

  scored.sort(
    (a, b) =>
      b.expected - a.expected ||
      b.implied - a.implied ||
      compareSlug(a.p.slug, b.p.slug),
  );

  let comps_vs_expected_inversions = 0;
  for (let i = 0; i < scored.length; i++) {
    for (let j = i + 1; j < scored.length; j++) {
      if (scored[i]!.implied < scored[j]!.implied) comps_vs_expected_inversions++;
    }
  }

  const board: BoardRow[] = scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: 'pre-token',
    in_watchlist: watchlistSet.has(s.p.slug),
    age_days: s.breakdown.age_days,
    implied_value_usd: s.expected,
    comps_implied_value_usd: s.implied,
    expected_value_usd: s.expected,
    launch_odds: s.breakdown.launch_odds,
    verdict: s.breakdown.verdict,
    model_note: s.breakdown.model_note,
    model: s.breakdown,
    farm_steps: farmSteps(s.p, s.breakdown.age_days, s.breakdown).map(stepText),
  }));

  return { board, comps_vs_expected_inversions, monotonicity_swaps: 0 };
}

/** Format one farm step string within the gate's 20..600 character requirement. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Keep a record of the wallet and transaction hash.`;
  return s;
}

function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its primary chain';
}

function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

type CategoryBucket =
  | 'lending'
  | 'dex'
  | 'bridge'
  | 'staking'
  | 'perps'
  | 'rwa'
  | 'prediction'
  | 'curator'
  | 'stable'
  | 'insurance'
  | 'other';

function categoryBucket(category: string | null): CategoryBucket {
  const c = (category ?? '').toLowerCase();
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return 'lending';
  if (c.includes('dex') || c.includes('yield') || c.includes('farm') || c.includes('liquidity')) return 'dex';
  if (c.includes('bridge')) return 'bridge';
  if (c.includes('staking') || c.includes('restak') || c.includes('btc')) return 'staking';
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('basis')) return 'perps';
  if (c.includes('rwa')) return 'rwa';
  if (c.includes('prediction')) return 'prediction';
  if (c.includes('curator') || c.includes('allocator')) return 'curator';
  if (c.includes('stable')) return 'stable';
  if (c.includes('insurance')) return 'insurance';
  return 'other';
}

function setupActionFor(bucket: CategoryBucket, name: string, capital: number, chain: string): string {
  switch (bucket) {
    case 'lending':
      return `Supply $${capital} of USDC as collateral on ${name} (${chain}) and borrow a conservative 20% against it to register both sides.`;
    case 'dex':
      return `Add $${capital} of balanced liquidity to ${name}'s highest-volume pool on ${chain} and stake the LP receipt if prompted.`;
    case 'bridge':
      return `Bridge $${capital} of USDC into ${chain} via ${name} and execute one follow-on swap or deposit on the destination app.`;
    case 'staking':
      return `Stake $${capital} of the native asset on ${name} (${chain}) and hold the liquid staking or restaking receipt in the same wallet.`;
    case 'perps':
      return `Deposit $${capital} of USDC margin into ${name} on ${chain} and open a small delta-neutral or low-leverage hedge.`;
    case 'rwa':
      return `Mint or subscribe to $${capital} of ${name}'s tokenized yield instrument on ${chain} and hold the issued note.`;
    case 'prediction':
      return `Deposit $${capital} on ${name} (${chain}) and split it across two liquid markets with near-even odds to build volume.`;
    case 'curator':
      return `Deposit $${capital} of USDC into an active ${name} curated vault on ${chain} and retain the vault shares.`;
    case 'stable':
      return `Mint or deposit $${capital} of ${name}'s stable asset on ${chain} and place it into its native savings module.`;
    case 'insurance':
      return `Purchase $${capital} of protocol cover or underwrite an active pool on ${name} (${chain}) for one epoch.`;
    default:
      return `Deposit $${capital} of USDC into ${name}'s core contract on ${chain} and keep the position active.`;
  }
}

function weeklyActionFor(bucket: CategoryBucket, name: string, primaryChain: string, secondaryChain: string | null): string {
  const multiNote = secondaryChain !== null ? `, rotating one touchpoint onto ${secondaryChain}` : '';
  switch (bucket) {
    case 'lending':
      return `Once a week, compound accrued interest or repay and re-borrow 5% on ${name} (${primaryChain})${multiNote}.`;
    case 'dex':
      return `Once a week, execute a small $20 swap or rebalance LP fees on ${name} (${primaryChain})${multiNote}.`;
    case 'bridge':
      return `Once a week, route a small $25 cross-chain transfer through ${name} from ${primaryChain}${multiNote}.`;
    case 'staking':
      return `Once a week, claim or restake yield and verify validator delegation on ${name} (${primaryChain})${multiNote}.`;
    case 'perps':
      return `Once a week, close and re-open a low-risk perp hedge on ${name} (${primaryChain}) to accrue steady maker/taker volume${multiNote}.`;
    case 'rwa':
      return `Once a week, claim yield distributions or roll maturing RWA tranches inside ${name} (${primaryChain})${multiNote}.`;
    case 'prediction':
      return `Once a week, resolve settled positions and place one fresh market order on ${name} (${primaryChain})${multiNote}.`;
    case 'curator':
      return `Once a week, review vault utilization and compound rewards or allocate $15 more on ${name} (${primaryChain})${multiNote}.`;
    case 'stable':
      return `Once a week, cycle a $25 mint/redeem or savings claim inside ${name} (${primaryChain})${multiNote}.`;
    case 'insurance':
      return `Once a week, renew expiring cover or claim underwriting premiums on ${name} (${primaryChain})${multiNote}.`;
    default:
      return `Once a week, perform one qualifying deposit, claim, or governance interaction on ${name} (${primaryChain})${multiNote}.`;
  }
}

/**
 * Derive a 6-step farm plan strictly from the protocol's category, chains, TVL, age, and costed verdict.
 * Step 1 is always fresh-wallet hygiene; step 6 is always the farm log.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null, breakdown?: RowModelBreakdown): FarmStep[] {
  const primaryChain = chainOf(p);
  const secondaryChain = p.chains.length > 1 ? p.chains[1]! : null;
  const verdict: Verdict = breakdown?.verdict ?? 'THIN';
  const isSkip = verdict === 'SKIP';
  const capital = isSkip ? capitalFor(p) : MODEL.ticket_usd;
  const hold = holdDaysFor(age);
  const bucket = categoryBucket(p.category);
  const gas = gasBreakdownFor(primaryChain, hold);
  const forgone = breakdown !== undefined ? Math.round(breakdown.forgone_yield_usd) : Math.round(5000 * 0.05 * (hold / 365));
  const capFmt = capital >= 1000 ? '5,000' : String(capital);
  const step1Note = isSkip
    ? ` ($5,000 ticket scores SKIP; size down to $${capFmt} probe)`
    : ` ($5,000 ${verdict} ticket)`;
  const holdCost = isSkip
    ? `$${capFmt} exploratory probe capital ($5k ticket skipped due to cost), $0 extra fees`
    : `$${capFmt} ticket capital (~$${forgone} forgone yield at 5% APY over ${hold}d), $0 extra fees`;

  return [
    {
      text: `Create a fresh wallet dedicated to ${p.name} on ${primaryChain}, fund it with $${capFmt} plus a gas buffer${step1Note}, and store the seed offline.`,
      cost: `under $${gas.fundGas} gas to fund wallet`,
      time: '5 minutes',
    },
    {
      text: setupActionFor(bucket, p.name, capital, primaryChain),
      cost: `$${capFmt} capital plus ~$${gas.setupGas} gas`,
      time: '15 minutes',
    },
    {
      text: weeklyActionFor(bucket, p.name, primaryChain, secondaryChain),
      cost: `~$${gas.weeklyGas} gas per week`,
      time: '10 minutes weekly',
    },
    {
      text: `Hold the $${capFmt} position continuously for at least ${hold} days so balances span multiple protocol snapshot dates.`,
      cost: holdCost,
      time: `${hold} days`,
    },
    {
      text: `Before withdrawing, check ${p.name}'s official points or eligibility page, claim only via published contracts, and revoke unused approvals.`,
      cost: `$0 to verify plus ~$${gas.exitGas} exit and revoke gas`,
      time: '10 minutes',
    },
    {
      text: `Record the wallet address, ${primaryChain} tx hashes, $${capFmt} deposit size, weekly check-ins, and exit date in your farm log.`,
      cost: '$0',
      time: '5 minutes',
    },
  ];
}

/** Top live-token protocols by market cap, kept strictly separate from pre-token rankings. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort(
      (a, b) =>
        (b.mcap_usd ?? -1) - (a.mcap_usd ?? -1) ||
        b.tvl_usd - a.tvl_usd ||
        compareSlug(a.slug, b.slug),
    )
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      symbol: p.symbol,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
      mcap_to_tvl: p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0 ? round4(p.mcap_usd / p.tvl_usd) : null,
    }));
}

export function radarRow(row: BoardRow): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    mcap_usd: row.mcap_usd,
    listed_at: row.listed_at,
    in_watchlist: row.in_watchlist,
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
    comps_implied_value_usd: row.comps_implied_value_usd,
    expected_value_usd: row.expected_value_usd,
    launch_odds: row.launch_odds,
    cohort_bucket: row.model.cohort_bucket,
    cohort_cell_n: row.model.cohort_cell_n,
    cohort_bucket_n: row.model.cohort_bucket_n,
    category_multiple: row.model.category_multiple,
    peer_n: row.model.peer_n,
    comp_source: row.model.comp_source,
    curve_base_usd: row.model.curve_base_usd,
    peer_implied_usd: row.model.peer_implied_usd,
    comps_disagree: row.model.comps_disagree,
    model_note: row.model.model_note,
    growth_pct: row.model.growth_pct,
    growth_multiplier: row.model.growth_multiplier,
    maturity_multiplier: row.model.maturity_multiplier,
    chain_count: row.model.chain_count,
    chain_multiplier: row.model.chain_multiplier,
    verdict: row.model.verdict,
    expected_ticket_share_usd: row.model.expected_ticket_share_usd,
    farm_cost_usd: row.model.farm_cost_usd,
    gas_cost_usd: row.model.gas_cost_usd,
    forgone_yield_usd: row.model.forgone_yield_usd,
    hold_days: row.model.hold_days,
    net_expected_usd: row.model.net_expected_usd,
  };
}

/** Build the complete board and dashboard payload deterministically from one snapshot. */
export function buildRadar(
  snapshot: Snapshot,
  model: ModelConstants = MODEL,
): { board: BoardRow[]; radar: RadarData; boardModel: BoardModelBlock } {
  const fit = fitLogLogComps(snapshot);
  const comps = computeCategoryComps(snapshot, model);
  const cohorts = computeLaunchCohorts(snapshot, model);
  const { board, comps_vs_expected_inversions, monotonicity_swaps } = buildBoard(
    snapshot,
    model,
    fit,
    comps,
    cohorts,
  );
  const live = liveRows(snapshot);
  const nonWatchlist = board.filter((r) => !r.in_watchlist).length;
  const belowFloor = board.filter((r) => r.tvl_usd < snapshot.floor_usd).length;
  const liveTotal = snapshot.protocols.filter((p) => !isPreToken(p)).length;
  const excluded = snapshot.protocols.length - board.length - liveTotal;

  const verdict_counts: VerdictCounts = { FARM: 0, THIN: 0, SKIP: 0 };
  for (const r of board) verdict_counts[r.verdict]++;

  const boardModel: BoardModelBlock = {
    version: MODEL_VERSION,
    ranking_metric: 'expected_value_usd',
    board_implied_value_definition:
      'expected_value_usd = round(comps_implied_value_usd * empirical_launch_odds), sorted descending so rank and gate monotonicity agree without swaps',
    monotonicity_swaps,
    comps_vs_expected_inversions,
    intercept: fit.intercept,
    slope: fit.slope,
    r2: fit.r2,
    n_live: fit.n_live,
    global_median_multiple: comps.fallback_comp,
    global_median_raw: comps.fallback_raw,
    ticket_usd: model.ticket_usd,
    airdrop_pool_share: model.airdrop_pool_share,
    forgone_annual_rate: model.forgone_annual_rate,
    verdict_counts,
    cohorts: cohorts.buckets,
    category_multiples: comps.entries,
  };

  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    fit,
    cohorts,
    verdict_counts,
    monotonicity_swaps,
    comps_vs_expected_inversions,
    total_protocols: snapshot.protocols.length,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    non_watchlist_size: nonWatchlist,
    below_floor_size: belowFloor,
    early_size: nonWatchlist,
    live_total_size: liveTotal,
    live_size: live.length,
    excluded_size: excluded,
    comps,
    rows: board.map(radarRow),
    live,
  };
  return { board, radar, boardModel };
}

/** Parse and validate the sealed snapshot JSON structure. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Validate board invariants against the gate rules and full exclusion rules before writing outputs. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const index = bySlug(snapshot.protocols);
  const slugs = new Set(board.map((r) => r.slug));
  const missingWatchlist = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missingWatchlist.length > 0) {
    return `the board misses ${missingWatchlist.length} watchlist slug${missingWatchlist.length === 1 ? '' : 's'}: ${missingWatchlist.slice(0, 5).join(', ')}`;
  }
  const missingRankable = snapshot.protocols.filter((p) => isRankable(p) && !slugs.has(p.slug));
  if (missingRankable.length > 0) {
    return `the board misses ${missingRankable.length} rankable protocol${missingRankable.length === 1 ? '' : 's'}: ${missingRankable.slice(0, 5).map((p) => p.slug).join(', ')}`;
  }
  for (const r of board) {
    const proto = index.get(r.slug);
    if (proto === undefined || !isRankable(proto)) {
      return `${r.slug} violates the pre-token exclusion rules`;
    }
  }
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) {
    if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  }
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) {
      const trimmed = s.trim();
      if (trimmed.length < 20 || trimmed.length > 600) return `${r.slug} has a farm step of ${trimmed.length} characters`;
    }
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** Compact deterministic data.js payload for the static dashboard. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
