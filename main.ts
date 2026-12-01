// alt-x2-dip12 — "dip-buy-and-ride, max 2 trades, dip 1.2%".
//
// A dip-buying cbBTC bot for make.fun btc-race-24h-20261201-1800: it buys the
// dip off a 240-bar low (leg 1), and once more off a 60-bar high (leg 2),
// then rides each leg to a take-profit or a stop, and otherwise holds to the
// end of the window. Long only, at most 2 buys, full cash on each buy.
//
// All arithmetic is integer (bigint) on the harness raw price units, so the
// bot is deterministic: no clock, no randomness, no network, no env reads.
//
// Graded parameters (fresh implementation, graded 2026-12-02 on the new kit):
//   MAX_TRADES 2, WARMUP 60 bars, COOLDOWN_BARS 3
//   Leg 1: 240-bar low, buy within +0.5% of the low and at least +0.05%
//     above it, rising; exits SL -2.0% / TP +4.0% / trailing armed at peak
//     +2.5% over entry, exit on 1.0% giveback from the peak.
//   Leg 2: 60-bar high, buy 1.2%-1.6% below the high, rising;
//     exits SL -0.8% / TP +1.2%, no trailing stop.
//   max_slippage_bps 100 on every order.
// Fresh grade-local on the new kit dev window (dataset 93c3a2c8...):
//   net PnL +48.018377 USDC, 4 trades, win rate 1.0, max drawdown 0.009326313
//   (0.93%), fees 1.649324 USDC, net PnL at 2x fees +46.345680 USDC,
//   action_log_sha256 be6b51885478778e4d5b6414228a0c721bb38dacd685b7abdd2a94b2e0debcdf,
//   result_sha256 ee810e69d30cb6c4daa72c103627a50ca1de73961ad12970a507360e40bb3856
//   (process driver, node v24.22.1; the server grades on node v26.13.1, so
//   its result_sha256 will differ on the harness version alone).
//   L1 regrade reproduced byte for byte; guardrails met.

import { runBars, type BarsState, type Batch, type OrderInput } from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';
const MAX_TRADES = 2;
const WARMUP = 60;
const COOLDOWN_BARS = 3;

// Leg 1: buy within +0.5% of the 240-bar low, at least +0.05% above it, rising.
const LEG1_LOOKBACK = 240;
const LEG1_CEIL_NUM = 1005n; // close * 1000 <= low * 1005
const LEG1_FLOOR_NUM = 2001n; // close * 2000 >= low * 2001
// Leg 2: buy 1.2%-1.6% below the 60-bar high, rising.
const LEG2_LOOKBACK = 60;
const LEG2_CEIL_NUM = 988n; // close * 1000 <= high * 988
const LEG2_FLOOR_NUM = 984n; // close * 1000 >= high * 984
// Leg 1 exits: stop -2.0%, take-profit +4.0%, trailing armed at peak +2.5%
// over entry with a 1.0% giveback from the peak.
const LEG1_SL_NUM = 98n; // close * 100 <= entry * 98
const LEG1_TP_NUM = 104n; // close * 100 >= entry * 104
const TRAIL_ARM_NUM = 1025n; // peak * 1000 >= entry * 1025
const TRAIL_EXIT_NUM = 99n; // close * 100 <= peak * 99
// Leg 2 exits: stop -0.8%, take-profit +1.2%. No trailing stop.
const LEG2_SL_NUM = 992n; // close * 1000 <= entry * 992
const LEG2_TP_NUM = 1012n; // close * 1000 >= entry * 1012

const MAX_SLIPPAGE_BPS = 100;

// --- state ---------------------------------------------------------------
const closes: bigint[] = [];
let entry: bigint | null = null;
let peak: bigint | null = null;
let entryLeg = 0; // 0 flat, 1 or 2
let trades = 0; // buys issued
let exitBar = -1; // bar index of the most recent exit decision
let sellIssued = false;

/** Minimum close over the last n closes (including the current one). */
function minLast(n: number): bigint {
  let m = closes[closes.length - 1]!;
  for (let i = closes.length - 2; i >= 0 && i >= closes.length - n; i--) {
    if (closes[i]! < m) m = closes[i]!;
  }
  return m;
}

/** Maximum close over the last n closes (including the current one). */
function maxLast(n: number): bigint {
  let m = closes[closes.length - 1]!;
  for (let i = closes.length - 2; i >= 0 && i >= closes.length - n; i--) {
    if (closes[i]! > m) m = closes[i]!;
  }
  return m;
}

await runBars({
  onBatch(state: BarsState, _batch: Batch): OrderInput[] {
    const close = state.close(SYMBOL);
    if (close === null) return [];
    closes.push(close);
    if (state.warmingUp) return [];
    const bar = closes.length - 1;
    const pos = state.positions.get(SYMBOL);
    const holding = pos !== undefined && pos.qty > 0n;

    if (!holding) {
      // Flat: clear the last leg's state (entry/peak are cleared only once
      // the position is gone, so a refused sell is retried next bar).
      entry = null;
      peak = null;
      entryLeg = 0;
      sellIssued = false;
      if (trades >= MAX_TRADES) return [];
      if (closes.length < WARMUP) return [];
      if (exitBar >= 0 && bar < exitBar + COOLDOWN_BARS) return [];
      const prev = closes[closes.length - 2]!;

      if (trades === 0) {
        // Leg 1: dip off the 240-bar low.
        const low = minLast(LEG1_LOOKBACK);
        if (close * 1000n <= low * LEG1_CEIL_NUM && close * 2000n >= low * LEG1_FLOOR_NUM && close > prev) {
          entry = close;
          peak = close;
          entryLeg = 1;
          trades += 1;
          const notional = state.cash;
          if (notional <= 0n) return [];
          return [{ side: 'buy', symbol: SYMBOL, notional_quote_units: notional, max_slippage_bps: MAX_SLIPPAGE_BPS }];
        }
        return [];
      }

      // Leg 2: the single re-entry, 1.2%-1.6% below the 60-bar high.
      const high = maxLast(LEG2_LOOKBACK);
      if (close * 1000n <= high * LEG2_CEIL_NUM && close * 1000n >= high * LEG2_FLOOR_NUM && close > prev) {
        entry = close;
        peak = close;
        entryLeg = 2;
        trades += 1;
        const notional = state.cash;
        if (notional <= 0n) return [];
        return [{ side: 'buy', symbol: SYMBOL, notional_quote_units: notional, max_slippage_bps: MAX_SLIPPAGE_BPS }];
      }
      return [];
    }

    // Holding: ride the leg to its exit.
    if (entry === null || peak === null || pos === undefined) return [];
    if (close > peak) peak = close;
    let exit = false;
    if (entryLeg === 1) {
      exit =
        close * 100n <= entry * LEG1_SL_NUM ||
        close * 100n >= entry * LEG1_TP_NUM ||
        (peak * 1000n >= entry * TRAIL_ARM_NUM && close * 100n <= peak * TRAIL_EXIT_NUM);
    } else if (entryLeg === 2) {
      exit = close * 1000n <= entry * LEG2_SL_NUM || close * 1000n >= entry * LEG2_TP_NUM;
    }
    if (!exit) return [];
    if (!sellIssued) {
      sellIssued = true;
      exitBar = bar;
    }
    return [{ side: 'sell', symbol: SYMBOL, qty: pos.qty, max_slippage_bps: MAX_SLIPPAGE_BPS }];
  },
});
