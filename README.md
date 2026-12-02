# makefun-token-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/mlzl1426/makefun-token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/mlzl1426/makefun-token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A token launch radar over the sealed DefiLlama snapshot (758 protocols, 2026-11-14). It ranks all 198 protocols that record no token and are not wrapped, staked, bridged or exchange products of a live token — the full 40-protocol watchlist plus 20 above-floor and 138 early finds — by an implied value calibrated on the snapshot's own live market: category market-cap/TVL medians shrunk toward the global median (×0.31, n=109), a scale adjustment from the live log-log slope, momentum measured against the market's median week (-8.2%), and a longevity curve for time run while recording no token. Protocols whose token already trades are shown apart as the calibration set, never ranked. Every ranked protocol carries a six-step farm plan sized from its TVL, priced with its chain's gas, and held for a window set by its age. The dashboard is a static, network-free page with a sortable, filterable board, a per-protocol model breakdown, and the live-token calibration view.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=dmbxhkt9&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
