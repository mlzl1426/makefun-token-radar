// The token radar's value model: one sealed snapshot in, one ranked board out.
//
// The board ranks every protocol that records no token and is not a wrapped, staked, bridged or
// exchange product of a token that already trades. The snapshot's watchlist is covered in full; the
// rest of the board is the radar's own finds above and below the watchlist floor. Protocols whose
// token already trades are never ranked: they form the calibration set the model is priced from,
// and the dashboard shows them apart as live market values.
//
// Implied value is calibrated on the snapshot itself, in four stated steps:
//
//   1. Category multiple. For every live protocol (a recorded market cap), the ratio mcap / TVL is
//      taken, extreme ratios outside 0.02..25 are dropped, and each category's multiple is its
//      median ratio shrunk toward the global median with a prior weight of 8 observations, so a
//      category priced from one or two live protocols cannot dominate the board on thin evidence. A
//      category with no live sample uses the global median and is flagged as such.
//   2. Scale. Across the live set, log(mcap / TVL) falls with log(TVL) with slope about -0.32, so
//      the multiple is scaled by (TVL / $100M)^-0.30, clamped to 0.35..2.20: small protocols carry
//      higher multiples, giants lower ones, as the live market itself prices them.
//   3. Momentum. The snapshot week was broadly down (median seven-day change about -8%), so growth
//      is measured against the market: excess = change_7d - market median, clamped to -30..40,
//      multiplier 1 + 0.008 x excess (0.76..1.32). Unreported growth counts as neutral.
//   4. Longevity. A protocol that has run longer while recording no token has the longer track
//      record behind a future launch: multiplier 0.75 + 0.45 x (1 - exp(-age_days / 540)),
//      0.75 for a newcomer rising to 1.20 at about three years. Unknown age counts 0.95.
//
//   implied = TVL x category multiple x scale x momentum x longevity
//
// No protocol name is special-cased: the same function scores every row, and every input is a
// snapshot field. Each row also carries a confidence grade (A/B/C) from how much calibration and
// history stands behind it, and the dashboard shows the full breakdown per protocol.

import { farmPlan } from './farm.ts';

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

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

export const MODEL_VERSION = 'radar-calibrated-2';

export interface ModelConstants {
  ratio_min: number;
  ratio_max: number;
  prior_weight: number;
  multiple_min: number;
  multiple_max: number;
  scale_anchor_usd: number;
  scale_exponent: number;
  scale_min: number;
  scale_max: number;
  excess_min: number;
  excess_max: number;
  momentum_weight: number;
  longevity_floor: number;
  longevity_range: number;
  longevity_days: number;
  unknown_age_mult: number;
}

export const MODEL: ModelConstants = {
  ratio_min: 0.02,
  ratio_max: 25,
  prior_weight: 8,
  multiple_min: 0.06,
  multiple_max: 1.6,
  scale_anchor_usd: 100_000_000,
  scale_exponent: -0.3,
  scale_min: 0.35,
  scale_max: 2.2,
  excess_min: -30,
  excess_max: 40,
  momentum_weight: 0.008,
  longevity_floor: 0.75,
  longevity_range: 0.45,
  longevity_days: 540,
  unknown_age_mult: 0.95,
};

export interface CategoryCalibration {
  category: string;
  live_n: number;
  median_ratio: number | null;
  multiple: number;
  basis: 'category' | 'global';
}

export interface Calibration {
  global_median: number;
  live_used: number;
  market_median_7d: number;
  byCategory: Map<string, CategoryCalibration>;
  table: CategoryCalibration[];
}

export type Segment = 'watchlist' | 'above-floor' | 'early';

export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  token_status: 'no-token-recorded';
  segment: Segment;
  confidence: 'A' | 'B' | 'C';
  implied_value_usd: number;
  implied_per_tvl: number;
  model: {
    category_multiple: number;
    category_live_n: number;
    category_median_ratio: number | null;
    category_basis: 'category' | 'global';
    scale_multiplier: number;
    momentum_multiplier: number;
    excess_growth_pct: number | null;
    longevity_multiplier: number;
  };
  farm_capital_usd: number;
  farm_hold_days: number;
  farm_steps: string[];
}

export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number;
  change_7d: number | null;
  ratio: number;
}

export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model_version: string;
  model: ModelConstants;
  global_median: number;
  live_used: number;
  market_median_7d: number;
  snapshot_size: number;
  watchlist_size: number;
  board_size: number;
  segments: Record<Segment, number>;
  excluded: { live_token: number; product_of_live: number; exchange: number };
  calibration: CategoryCalibration[];
  rows: BoardRow[];
  live: LiveRow[];
}

export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;
const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;
const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

/** Whole days from listed_at to as_of; null when either date is absent or unparsable. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** Whether the snapshot records a token for this protocol (any of mcap, gecko id, symbol). */
export function recordsToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd !== null || p.gecko_id !== null || p.symbol !== null;
}

const PRODUCT_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC']);
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;
const EXCHANGE_NAMES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];

/** Why a no-token-recorded protocol is kept off the ranked board, or null when it may be ranked. */
export function exclusionReason(p: SnapshotProtocol): 'live_token' | 'product_of_live' | 'exchange' | null {
  if (recordsToken(p)) return 'live_token';
  if (p.category === 'CEX' || EXCHANGE_NAMES.some((e) => p.name.startsWith(e))) return 'exchange';
  if ((p.category !== null && PRODUCT_CATEGORIES.has(p.category)) || VERSIONED.test(p.name) || WRAPPED_WORD.test(p.name)) return 'product_of_live';
  return null;
}

/** Price the category multiples and the market's median week from the live set. */
export function calibrate(snapshot: Snapshot, model: ModelConstants = MODEL): Calibration {
  const ratiosByCategory = new Map<string, number[]>();
  const allRatios: number[] = [];
  for (const p of snapshot.protocols) {
    if (p.mcap_usd === null || p.tvl_usd <= 0) continue;
    const ratio = p.mcap_usd / p.tvl_usd;
    if (ratio < model.ratio_min || ratio > model.ratio_max) continue;
    const cat = p.category ?? 'Uncategorized';
    const list = ratiosByCategory.get(cat) ?? [];
    list.push(ratio);
    ratiosByCategory.set(cat, list);
    allRatios.push(ratio);
  }
  const globalMedian = allRatios.length > 0 ? median(allRatios) : 0.25;
  const byCategory = new Map<string, CategoryCalibration>();
  const table: CategoryCalibration[] = [];
  const categories = new Set<string>();
  for (const p of snapshot.protocols) categories.add(p.category ?? 'Uncategorized');
  for (const cat of [...categories].sort()) {
    const ratios = ratiosByCategory.get(cat) ?? [];
    const med = ratios.length > 0 ? median(ratios) : null;
    const shrunk = med === null ? globalMedian : (ratios.length * med + model.prior_weight * globalMedian) / (ratios.length + model.prior_weight);
    const entry: CategoryCalibration = {
      category: cat,
      live_n: ratios.length,
      median_ratio: med === null ? null : round4(med),
      multiple: round4(clamp(shrunk, model.multiple_min, model.multiple_max)),
      basis: med === null ? 'global' : 'category',
    };
    byCategory.set(cat, entry);
    table.push(entry);
  }
  const changes = snapshot.protocols.map((p) => p.change_7d).filter((v): v is number => v !== null && Number.isFinite(v));
  const marketMedian7d = changes.length > 0 ? round4(median(changes)) : 0;
  return { global_median: round4(globalMedian), live_used: allRatios.length, market_median_7d: marketMedian7d, byCategory, table };
}

export interface ScoreParts {
  implied: number;
  age: number | null;
  categoryMultiple: number;
  categoryLiveN: number;
  categoryMedianRatio: number | null;
  categoryBasis: 'category' | 'global';
  scaleMult: number;
  momentumMult: number;
  excessPct: number | null;
  longevityMult: number;
  confidence: 'A' | 'B' | 'C';
}

/** One protocol's implied value and the multipliers behind it. */
export function scoreProtocol(p: SnapshotProtocol, snapshot: Snapshot, cal: Calibration, model: ModelConstants = MODEL): ScoreParts {
  const cat = cal.byCategory.get(p.category ?? 'Uncategorized')!;
  const age = ageDays(snapshot.as_of, p.listed_at);
  const scaleMult = clamp(Math.pow(Math.max(p.tvl_usd, 1) / model.scale_anchor_usd, model.scale_exponent), model.scale_min, model.scale_max);
  const excessPct = p.change_7d === null ? null : round4(clamp(p.change_7d - cal.market_median_7d, model.excess_min, model.excess_max));
  const momentumMult = excessPct === null ? 1 : 1 + model.momentum_weight * excessPct;
  const longevityMult = age === null ? model.unknown_age_mult : model.longevity_floor + model.longevity_range * (1 - Math.exp(-age / model.longevity_days));
  const implied = Math.max(1, Math.round(p.tvl_usd * cat.multiple * scaleMult * momentumMult * longevityMult));
  const confidence: 'A' | 'B' | 'C' = cat.live_n >= 4 && age !== null && p.change_7d !== null ? 'A' : cat.live_n >= 1 || (age !== null && p.change_7d !== null) ? 'B' : 'C';
  return {
    implied,
    age,
    categoryMultiple: cat.multiple,
    categoryLiveN: cat.live_n,
    categoryMedianRatio: cat.median_ratio,
    categoryBasis: cat.basis,
    scaleMult: round4(scaleMult),
    momentumMult: round4(momentumMult),
    excessPct,
    longevityMult: round4(longevityMult),
    confidence,
  };
}

/** The ranked board: the full watchlist plus every other rankable protocol, strongest first. */
export function buildBoard(snapshot: Snapshot, cal: Calibration, model: ModelConstants = MODEL): BoardRow[] {
  const watchlist = new Set(snapshot.watchlist);
  const bySlug = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const chosen = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) {
    const p = bySlug.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  for (const p of snapshot.protocols) {
    if (!chosen.has(p.slug) && exclusionReason(p) === null) chosen.set(p.slug, p);
  }
  const scored = [...chosen.values()].map((p) => ({ p, s: scoreProtocol(p, snapshot, cal, model) }));
  scored.sort((a, b) => b.s.implied - a.s.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map(({ p, s }, i) => {
    const plan = farmPlan({ name: p.name, category: p.category, chains: p.chains, tvlUsd: p.tvl_usd, change7d: p.change_7d, ageDays: s.age, marketMedian7d: cal.market_median_7d });
    return {
      rank: i + 1,
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      change_7d: p.change_7d,
      listed_at: p.listed_at,
      age_days: s.age,
      token_status: 'no-token-recorded',
      segment: watchlist.has(p.slug) ? 'watchlist' : p.tvl_usd >= snapshot.floor_usd ? 'above-floor' : 'early',
      confidence: s.confidence,
      implied_value_usd: s.implied,
      implied_per_tvl: round4(s.implied / Math.max(p.tvl_usd, 1)),
      model: {
        category_multiple: s.categoryMultiple,
        category_live_n: s.categoryLiveN,
        category_median_ratio: s.categoryMedianRatio,
        category_basis: s.categoryBasis,
        scale_multiplier: s.scaleMult,
        momentum_multiplier: s.momentumMult,
        excess_growth_pct: s.excessPct,
        longevity_multiplier: s.longevityMult,
      },
      farm_capital_usd: plan.capitalUsd,
      farm_hold_days: plan.holdDays,
      farm_steps: plan.steps,
    };
  });
}

/** The live set shown apart from the board: protocols whose token already trades, by market cap. */
export function buildLive(snapshot: Snapshot, limit = 60): LiveRow[] {
  return snapshot.protocols
    .filter((p) => p.mcap_usd !== null && p.tvl_usd > 0)
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || (a.slug < b.slug ? -1 : 1))
    .slice(0, limit)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd!,
      change_7d: p.change_7d,
      ratio: round4(p.mcap_usd! / p.tvl_usd),
    }));
}

/** Everything the dashboard renders, from the same computation as board.json. */
export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const cal = calibrate(snapshot);
  const board = buildBoard(snapshot, cal);
  const segments: Record<Segment, number> = { watchlist: 0, 'above-floor': 0, early: 0 };
  for (const row of board) segments[row.segment] += 1;
  const excluded = { live_token: 0, product_of_live: 0, exchange: 0 };
  for (const p of snapshot.protocols) {
    const reason = exclusionReason(p);
    if (reason !== null) excluded[reason] += 1;
  }
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    model: MODEL,
    global_median: cal.global_median,
    live_used: cal.live_used,
    market_median_7d: cal.market_median_7d,
    snapshot_size: snapshot.protocols.length,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    segments,
    excluded,
    calibration: cal.table.filter((c) => c.live_n > 0 || board.some((r) => (r.category ?? 'Uncategorized') === c.category)),
    rows: board,
    live: buildLive(snapshot),
  };
  return { board, radar };
}

/** Parse and sanity-check the sealed snapshot document. */
export function parseSnapshot(text: string): Snapshot {
  let doc: unknown;
  try {
    doc = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot is not valid JSON');
  }
  const d = doc as Partial<Snapshot>;
  if (!Array.isArray(d.protocols) || !Array.isArray(d.watchlist) || typeof d.as_of !== 'string') {
    throw new SnapshotError('snapshot lacks protocols, watchlist or as_of');
  }
  return {
    as_of: d.as_of,
    source: typeof d.source === 'string' ? d.source : '',
    floor_usd: typeof d.floor_usd === 'number' ? d.floor_usd : 50_000_000,
    protocols: d.protocols as SnapshotProtocol[],
    watchlist: d.watchlist as string[],
  };
}

/** The first gate problem in a board, or null when the board is fit to write. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `board holds ${board.length} rows, outside 100..4000`;
  const known = new Set(snapshot.protocols.map((p) => p.slug));
  const seen = new Set<string>();
  let prev = Number.POSITIVE_INFINITY;
  let allEqual = true;
  let first = -1;
  for (let i = 0; i < board.length; i++) {
    const row = board[i]!;
    if (row.rank !== i + 1) return `rank ${row.rank} at position ${i + 1}`;
    if (!known.has(row.slug)) return `slug ${row.slug} is not in the snapshot`;
    if (seen.has(row.slug)) return `slug ${row.slug} appears twice`;
    seen.add(row.slug);
    if (!Number.isInteger(row.implied_value_usd) || row.implied_value_usd <= 0 || row.implied_value_usd > 100_000_000_000_000) return `implied value of ${row.slug} out of range`;
    if (row.implied_value_usd > prev) return `implied value rises at rank ${row.rank}`;
    if (first === -1) first = row.implied_value_usd;
    else if (row.implied_value_usd !== first) allEqual = false;
    prev = row.implied_value_usd;
    if (row.farm_steps.length < 3 || row.farm_steps.length > 12) return `${row.slug} holds ${row.farm_steps.length} farm steps`;
    for (const step of row.farm_steps) {
      const len = step.trim().length;
      if (len < 20 || len > 600) return `a farm step of ${row.slug} is ${len} characters`;
    }
  }
  if (allEqual) return 'every implied value is the same';
  for (const slug of snapshot.watchlist) {
    if (!seen.has(slug)) return `watchlist slug ${slug} is missing`;
  }
  return null;
}

/** The dashboard's data file: one assignment, written beside dashboard/ in /output. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
