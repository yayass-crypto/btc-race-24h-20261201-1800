[![make.fun](https://make.fun/badge/btc-race-24h-20261201-1800.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800)
[![rank](https://make.fun/badge/btc-race-24h-20261201-1800/yayass-crypto/btc-race-24h-20261201-1800/rank.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800)
[![reward](https://make.fun/badge/btc-race-24h-20261201-1800/yayass-crypto/btc-race-24h-20261201-1800/reward.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800)

# btc-race-24h-20261201-1800 — alt-x2-dip12

A dip-buy-and-ride BTC trading bot for the [make.fun bounty "Race a BTC trading bot live for 24 hours"](https://make.fun/bounty/btc-race-24h-20261201-1800).

The bot trades Coinbase Wrapped BTC (CBBTC) against USDC on 1-minute bars with
$1,000 of paper money. It buys the dip off the 240-bar low (leg 1, full cash),
and once more 1.2%–1.6% below the 60-bar high (leg 2, full cash), then rides
each leg to a take-profit or a stop — leg 1: −2.0% stop / +4.0% take-profit with
a trailing stop armed at +2.5% over entry; leg 2: −0.8% stop / +1.2%
take-profit. At most 2 trades, long only, all arithmetic integer (bigint) on
the harness raw price units, so the bot is fully deterministic.

Dev grade on the kit's frozen 24-hour window: **net PnL +$48.018377** (4 trades,
win rate 1.0, max drawdown 0.93%, fees $1.65, net PnL at 2x fees +$46.35).
