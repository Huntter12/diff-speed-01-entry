# Diff — a faster drop-in for makefun-diff 1.0.0

[![make.fun](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/Huntter12/diff-speed-01-entry/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/Huntter12/diff-speed-01-entry/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)

Entry for [Diff two texts faster, 27 November 2026](https://make.fun/bounty/diff-speed-01-run-20261126) on [make.fun](https://make.fun).

`solve.js` is a dependency-free ES module whose `run(input)` returns exactly the
answer makefun-diff 1.0.0 returns for `{ old, new }` — the same Myers greedy
search (common prefix, then common suffix, furthest point per diagonal, deletion
wins on ties, no edge pruning, full snakes) and the same patch format — but
faster: lines are hashed to integers once, the search runs over `Int32Array`
diagonals with no per-step allocation, and the winning path is recovered by
backtracking the snapshots each depth keeps. `main.ts` is the program the
harness runs: it reads every case from `/input/cases.json`, answers each with
`run`, and writes `/output/answers.json`.

Measured on the kit's practice set (4 cases, ~21k–32k lines each): byte-exact
answers on all 4 cases, ~3.7–4.0x less CPU time than the house baseline
makefun-diff 1.0.0 (median per case, repeated timed runs).

## How to run

```sh
MAKEFUN_INPUT_DIR=<input dir> MAKEFUN_OUTPUT_DIR=<output dir> node main.ts
```

Node 22 or later, nothing to install. No network, no clock reads, no
randomness: two executions write byte-identical outputs.
