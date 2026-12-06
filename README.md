# Build the best Rubik's Cube solver, 6 December 2026

[![make.fun](https://make.fun/badge/rubiks-cube-solver-01-run-20261206.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206)
[![Rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/rizalarkana77/rubiks-cube-solver-20261206/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206)
[![Reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/rizalarkana77/rubiks-cube-solver-20261206/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206)

Entry for the [make.fun](https://make.fun) competition
[rubiks-cube-solver-01-run-20261206](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206):
one program that solves every cube of a drawn set, as short as it can in the
half-turn metric.

## The solver

`main.ts` (Node 22, standard library only) is a Kociemba two-phase solver
with an improvement search on top:

- Cubie representation with facelet conversion in Kociemba's order
  (U, R, F, D, L, B).
- Phase 1 coordinates (twist, flip, slice) and phase 2 coordinates (corner
  permutation, UD-edge permutation, slice permutation), with move tables and
  BFS pruning tables generated at startup from the six basic cubie moves —
  no large literal tables in the repository.
- Phase 1 solutions are enumerated by increasing length; each is finished
  with a phase 2 IDA* bounded by the best total found so far, and the cube's
  inverse is tried as well. Search budgets are counted in nodes (never the
  clock), so two executions write the same bytes.

It reads `/input/<id>/cube.txt` for `i001`–`i010` and writes
`/output/<id>/solution.txt` per instance, creating each output directory.

Locally it solves random 16–18-move scrambles in 14–21 moves (average ≈19)
and finishes a 10-cube set in a few seconds.
