// Farm plans for the token radar: one concrete, costed plan per protocol.
//
// Every plan is built from the protocol's own snapshot figures: its category picks the playbook, its
// TVL sizes the position, its first chain sets the gas budget, its age sets the holding window, and
// its seven-day change decides whether the entry is split into tranches. No plan promises a token:
// the snapshot only says the protocol records no token, so each plan is written as positioning that
// pays off in yield, fees or usage history whether or not a token is ever issued.

export interface FarmInput {
  name: string;
  category: string | null;
  chains: string[];
  tvlUsd: number;
  change7d: number | null;
  ageDays: number | null;
  marketMedian7d: number;
}

export interface FarmPlan {
  capitalUsd: number;
  holdDays: number;
  gasPerActionUsd: number;
  steps: string[];
}

/** Position size by TVL tier: big protocols absorb a bigger ticket without moving their pools. */
export function capitalFor(tvlUsd: number): number {
  if (tvlUsd >= 1_000_000_000) return 500;
  if (tvlUsd >= 300_000_000) return 250;
  if (tvlUsd >= 100_000_000) return 150;
  if (tvlUsd >= 50_000_000) return 100;
  if (tvlUsd >= 20_000_000) return 75;
  return 50;
}

/** Holding window by age: a younger protocol needs a longer usage record to stand out. */
export function holdDaysFor(ageDays: number | null): number {
  if (ageDays === null) return 45;
  if (ageDays < 120) return 90;
  if (ageDays < 365) return 60;
  if (ageDays < 730) return 45;
  return 30;
}

/** Rough gas for one contract call on a chain, in dollars, for budgeting only. */
export function gasFor(chain: string): number {
  const c = chain.toLowerCase();
  if (c === 'ethereum') return 9;
  if (c === 'bitcoin') return 8;
  if (c === 'solana') return 0.05;
  if (['base', 'arbitrum', 'optimism', 'polygon', 'blast', 'linea', 'scroll', 'ink', 'mantle', 'zksync era', 'monad', 'plasma', 'hyperevm', 'hyperliquid l1', 'avalanche', 'binance', 'bnb', 'tron', 'sui', 'aptos', 'near', 'stellar', 'algorand', 'ripple', 'flare', 'berachain', 'pharos', 'arc', 'mezo', 'noble', 'bittensor', 'bsquared', 'babylon genesis', 'core', 'plume mainnet', 'robinhood chain'].includes(c)) return 0.6;
  return 1.5;
}

function money(n: number): string {
  if (n >= 100) return `$${Math.round(n)}`;
  if (n >= 10) return `$${n.toFixed(0)}`;
  return `$${n.toFixed(2)}`;
}

function tvlText(tvlUsd: number): string {
  if (tvlUsd >= 1_000_000_000) return `$${(tvlUsd / 1_000_000_000).toFixed(2)}B`;
  return `$${Math.round(tvlUsd / 1_000_000)}M`;
}

interface Playbook {
  core: (f: FarmFacts) => string;
  second: (f: FarmFacts) => string;
  secondChain?: boolean;
  risk: string;
}

interface FarmFacts {
  name: string;
  chain: string;
  chain2: string | null;
  capital: number;
  coreAmt: number;
  secondAmt: number;
  holdDays: number;
  gas: number;
  gas2: number;
  tvlUsd: number;
  weeklyVol: number;
}

function playbookFor(category: string | null): Playbook {
  const c = (category ?? '').toLowerCase();
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral') || c.includes('money market')) {
    return {
      core: (f) => `Supply ${money(f.coreAmt)} of USDC to ${f.name}'s largest stablecoin market on ${f.chain} and leave it supplied; a supplied balance is the usage lending protocols weight most, and ${money(f.coreAmt)} against ${tvlText(f.tvlUsd)} of TVL stays a small, safe share of the pool.`,
      second: (f) => `Borrow ${money(f.secondAmt)} of a stablecoin against the supply (keep health factor above 1.6), swap it back to USDC and re-supply once; one borrow loop proves two-sided usage without leverage risk. Repay in full if the health factor ever falls under 1.4.`,
      risk: 'liquidation if collateral value falls, bad-debt socialisation in a depeg, and smart-contract risk; exit at once if the market freezes withdrawals or TVL drops 30% inside a week',
    };
  }
  if (c.includes('dex') || c.includes('liquidity manager') || c.includes('amm')) {
    return {
      core: (f) => `Add ${money(f.coreAmt)} of liquidity to ${f.name}'s deepest USDC pair on ${f.chain} (pick the pool with the most TVL, not the highest advertised APR) and keep the LP position open; LP age and size are what DEX reward programs usually measure.`,
      second: (f) => `Route about ${money(f.weeklyVol)} of swaps a week through ${f.name} on ${f.chain} (two or three trades, varied pairs) so the wallet shows trading usage as well as liquidity; avoid wash-trading the same pair back and forth.`,
      risk: 'impermanent loss if the pair drifts, pool-level exploits, and incentive dilution; exit if pool TVL halves or the pair\'s price leaves the range you set',
    };
  }
  if (c.includes('derivative') || c.includes('perpetual') || c.includes('options') || c.includes('interest rate') || c.includes('prediction')) {
    return {
      core: (f) => `Deposit ${money(f.coreAmt)} of USDC as margin on ${f.name} (${f.chain}) and open one small, fully hedged position (long and short legs sized to cancel) so the account shows real trading volume with near-zero directional risk.`,
      second: (f) => `Trade roughly ${money(f.weeklyVol)} of notional volume a week on ${f.name} in small clips and close every position the same day; steady weekly volume, not one large bet, is the record derivatives venues reward.`,
      risk: 'funding-rate bleed on held positions, liquidation if a hedge leg fails, and venue/custody risk; exit if margin rules change or withdrawals are delayed',
    };
  }
  if (c.includes('basis')) {
    return {
      core: (f) => `Deposit ${money(f.coreAmt)} into ${f.name}'s delta-neutral strategy on ${f.chain} and hold the receipt token; basis-trading protocols record deposits and holding time, and the hedged design keeps market risk low while the position seasons.`,
      second: (f) => `Add the remaining ${money(f.secondAmt)} in a second deposit at least a week later, so the wallet shows repeated usage rather than one deposit; keep both receipts in the same wallet.`,
      risk: 'funding flipping negative for weeks, counterparty/venue failure inside the hedge, and depeg of the receipt asset; exit if the strategy\'s yield stays negative for two straight weeks',
    };
  }
  if (c.includes('curator') || c.includes('allocator') || c.includes('asset management')) {
    return {
      secondChain: true,
      core: (f) => `Deposit ${money(f.coreAmt)} into ${f.name}'s flagship vault on ${f.chain} and hold the vault shares untouched; curators and allocators weight deposit size times holding days, and ${money(f.coreAmt)} held ${f.holdDays} days is a legible, low-effort record.`,
      second: (f) => f.chain2
        ? `Open a second, smaller position of ${money(f.secondAmt)} in a ${f.name} vault on ${f.chain2}; multi-chain usage is cheap here and separates the wallet from single-deposit farmers.`
        : `Deposit a further ${money(f.secondAmt)} into a second ${f.name} vault with a different strategy after the first week, so the record shows breadth across its vaults, not one passive deposit.`,
      risk: 'curator strategy risk (the vault can reallocate into weaker markets), underlying lending-market bad debt, and withdrawal queues; exit if the vault\'s strategy or curator changes without notice',
    };
  }
  if (c.includes('rwa') || c.includes('treasury') || c.includes('private credit')) {
    return {
      core: (f) => `Mint or buy ${money(f.coreAmt)} of ${f.name}'s yield-bearing asset on ${f.chain} and hold it in your own wallet; RWA protocols record holders and holding periods, and self-custody keeps the record attached to your address.`,
      second: (f) => `Reinvest the first yield payment (or add ${money(f.secondAmt)} fresh) after two to three weeks, and complete any KYC the issuer requires early so a later claim is never blocked by paperwork.`,
      risk: 'issuer/counterparty risk behind the real-world collateral, redemption delays, and jurisdiction limits; exit if redemption terms tighten or attestations lapse',
    };
  }
  if (c.includes('staking') || c.includes('restak') || c.includes('anchor') || c.includes('decentralized btc') || c.includes('btc')) {
    return {
      core: (f) => `Stake ${money(f.coreAmt)} of the native asset through ${f.name} on ${f.chain} and keep the liquid receipt in the same wallet; staking protocols weight staked amount and duration, and moving the receipt can break the record.`,
      second: (f) => `Use ${money(f.secondAmt)} of the receipt token in one partner protocol ${f.name} lists (a lending market or DEX pool) to show the receipt in active use, then unwind it back to the staking wallet.`,
      risk: 'slashing or operator failure, receipt-token depeg against the underlying, and lock-up periods; exit if the receipt trades more than 2% under par for a full day',
    };
  }
  if (c.includes('bridge') || c.includes('cross chain') || c.includes('canonical')) {
    return {
      core: (f) => `Bridge ${money(f.coreAmt)} of USDC through ${f.name} to ${f.chain} and use the bridged funds in one application there the same day; bridges weight completed transfers and destination-side usage, not idle bridged balances.`,
      second: (f) => `Bridge back about ${money(f.secondAmt)} after at least a week and repeat one small transfer monthly; a two-way history reads as a real user rather than a one-off farmer.`,
      risk: 'bridge contract exploits (the largest loss category in DeFi), relayer delays, and wrapped-asset depeg; never bridge more than you can afford to see frozen for a month',
    };
  }
  if (c.includes('stable') || c.includes('wrapper')) {
    return {
      core: (f) => `Mint ${money(f.coreAmt)} of ${f.name}'s stable asset on ${f.chain} through its own interface (not a DEX buy) and hold it; minters are the users stablecoin issuers can actually see and reward.`,
      second: (f) => `Place ${money(f.secondAmt)} of the minted asset into one pool or lending market ${f.name} supports, and keep the rest liquid in-wallet so both holder and user records exist.`,
      risk: 'depeg of the stable asset, reserve/collateral opacity, and redemption minimums; exit if the asset trades 1% off peg for more than a day',
    };
  }
  if (c.includes('insurance')) {
    return {
      core: (f) => `Buy ${money(f.coreAmt)} of cover from ${f.name} on ${f.chain} for a protocol you already use, for the longest term the budget allows; policyholders are the natural constituency an insurance token would reward.`,
      second: (f) => `Stake ${money(f.secondAmt)} into ${f.name}'s underwriting pool if it offers one, so the wallet appears on both sides of the market; keep the policy and the stake in the same wallet.`,
      risk: 'cover exclusions that leave a real loss unpaid, underwriting-pool losses from a large claim, and lock-ups; exit when the policy term ends if claim handling looks weak',
    };
  }
  if (c.includes('yield') || c.includes('farm') || c.includes('leveraged')) {
    return {
      core: (f) => `Deposit ${money(f.coreAmt)} into ${f.name}'s largest stablecoin vault or farm on ${f.chain} and compound manually once a week; yield protocols weight deposited balance and time, and weekly compounding leaves a visible activity trail.`,
      second: (f) => `Move ${money(f.secondAmt)} into a second strategy with a different underlying after the first week, so the record spans two strategies instead of one set-and-forget deposit.`,
      risk: 'strategy smart-contract risk, reward-token emissions ending, and underlying pool exploits; exit if the strategy\'s TVL falls 30% in a week or withdrawals pause',
    };
  }
  if (c.includes('payment') || c.includes('card') || c.includes('chain')) {
    return {
      core: (f) => `Fund a wallet on ${f.chain} with ${money(f.coreAmt)} and make regular small transfers through ${f.name} (two or three a week, varied amounts and counterparties); payments and chain protocols weight active addresses and transaction count over balance.`,
      second: (f) => `Keep a standing balance near ${money(f.secondAmt)} in the wallet for the full ${f.holdDays} days and use ${f.name} for one recurring payment, so the address reads as a genuine user, not a visitor.`,
      risk: 'custody and off-ramp risk, fee changes, and low liquidity on exit; exit if withdrawals slow or the service changes its terms materially',
    };
  }
  return {
    secondChain: true,
    core: (f) => `Deposit ${money(f.coreAmt)} of USDC into ${f.name}'s main product on ${f.chain} through its own interface and keep the position open; using the product directly, rather than through an aggregator, is what ties the usage record to your wallet.`,
    second: (f) => f.chain2
      ? `Repeat a smaller ${money(f.secondAmt)} position on ${f.chain2} a week later; ${f.name} runs on ${f.chain} and ${f.chain2}, and multi-chain usage is a cheap way to stand out.`
      : `Add ${money(f.secondAmt)} in a second transaction at least a week later and use one more feature of ${f.name} (a second pool, market or product) so the record shows repeat, varied usage.`,
    risk: 'smart-contract risk, thin liquidity on exit, and the chance the protocol never issues a token at all; exit if TVL drops 30% inside a week or the team goes silent',
  };
}

/** Build one protocol's farm plan: setup, core position, second leg, upkeep, budget, risk and exit. */
export function farmPlan(input: FarmInput): FarmPlan {
  const chain = input.chains.length > 0 ? input.chains[0]! : 'its main chain';
  const chain2 = input.chains.length > 1 ? input.chains[1]! : null;
  const capital = capitalFor(input.tvlUsd);
  const holdDays = holdDaysFor(input.ageDays);
  const gas = gasFor(chain);
  const coreAmt = Math.round(capital * 0.7);
  const secondAmt = capital - coreAmt;
  const weeklyVol = Math.max(25, Math.round(capital * 0.5));
  const facts: FarmFacts = { name: input.name, chain, chain2, capital, coreAmt, secondAmt, holdDays, gas, gas2: chain2 ? gasFor(chain2) : gas, tvlUsd: input.tvlUsd, weeklyVol };
  const book = playbookFor(input.category);
  const actions = gas > 2 ? 5 : 8;
  const gasTotal = gas * actions;
  const weeks = Math.max(1, Math.round(holdDays / 7));
  const sharePpm = Math.max(1, Math.round((capital / input.tvlUsd) * 1_000_000));
  const excess = input.change7d === null ? null : input.change7d - input.marketMedian7d;
  const trancheNote = excess !== null && excess >= 4
    ? ` Its TVL moved ${input.change7d!.toFixed(1)}% in seven days against a market median of ${input.marketMedian7d.toFixed(1)}%, so split the entry into two tranches a few days apart rather than chasing the move.`
    : excess !== null && excess <= -8
      ? ` Its TVL fell ${Math.abs(input.change7d!).toFixed(1)}% in seven days, well under the market median of ${input.marketMedian7d.toFixed(1)}%, so start with half size and add the rest only if TVL stabilises for a week.`
      : '';
  const steps = [
    `Set up a fresh wallet for ${input.name}: fund it on ${chain} with ${money(capital + gas * 4)} (${money(capital)} to deploy plus a gas buffer), open the app only from the protocol's official channels, and send one $5 test transaction first. ${money(capital)} is about ${sharePpm} ${sharePpm === 1 ? 'part' : 'parts'} per million of its ${tvlText(input.tvlUsd)} TVL, sized to be visible without moving its markets. Cost: about ${money(gas)} in gas. Time: 15 minutes.${trancheNote}`,
    `${book.core(facts)} Cost: about ${money(gas)} in gas. Time: 10 minutes.`,
    `${book.second(facts)} Cost: about ${money(book.secondChain && chain2 ? gas + facts.gas2 : gas * 2)} in gas and swap fees. Time: 10 minutes.`,
    `Hold the position for ${holdDays} days and spend ten minutes a week checking it: confirm the balance still shows in ${input.name}'s own interface, save the transaction hashes, and top up only if the position's value falls more than 20%. A ${holdDays}-day record with weekly touches reads as a real user. Cost: about ${money(gas)} a week if you adjust. Time: 10 minutes a week for ${weeks} weeks.`,
    `Budget for the whole plan: ${money(capital)} of capital at work, roughly ${money(gasTotal)} of gas across about ${actions} transactions on ${chain}, plus swap or protocol fees of 0.1-0.3% on the amounts moved. Total hands-on time is about ${25 + weeks * 10} minutes spread over ${holdDays} days. The position should earn its keep in yield or fees while it seasons; treat any future token as a bonus, never the plan.`,
    `Risks and exit: ${book.risk}. ${input.name} records no token in the snapshot, and it may never issue one, so size the position as money you are content to leave in the product itself. If a token is ever announced, check the snapshot criteria before moving anything, and withdraw through the same interface you entered with. Cost: about ${money(gas)} to exit. Time: 10 minutes.`,
  ];
  return { capitalUsd: capital, holdDays, gasPerActionUsd: gas, steps: steps.map(clampStep) };
}

/** Keep every step inside the gate's 20..600 trimmed characters. */
function clampStep(s: string): string {
  let out = s.trim();
  if (out.length > 600) {
    const cut = out.slice(0, 597);
    const dot = cut.lastIndexOf('. ');
    out = dot > 400 ? cut.slice(0, dot + 1) : `${cut}...`;
  }
  if (out.length < 20) out = `${out} Keep the position open and check it weekly.`;
  return out;
}
