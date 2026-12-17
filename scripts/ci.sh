#!/usr/bin/env bash
set -euo pipefail

pnpm typecheck
pnpm test
node --test scripts/benchmark-check.test.mjs
pnpm build
pnpm test:browser
pnpm size --strict
pnpm size:lite

if [[ "${BENCH:-0}" == "1" ]]; then
  if [[ "${GITHUB_ACTIONS:-}" == true || -n "${BENCH_BASE_REF:-}" ]]; then
    bash scripts/bench-compare.sh "$BENCH_BASE_REF"
  else
    pnpm bench --strict
  fi
fi
