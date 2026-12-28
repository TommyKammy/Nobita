#!/usr/bin/env bash
set -euo pipefail

# Build outside the candidate workspace, with the reference revision's lockfile.
base=$(git rev-parse --verify --end-of-options "${1:?expected a comparison revision}^{commit}")
echo "Benchmark base $base vs checkout $(git rev-parse HEAD)"
dir=$(mktemp -d)
trap 'rm -rf "$dir"' EXIT
git archive "$base" | tar -x -C "$dir"
(
  cd "$dir"
  pnpm install --prefer-offline --frozen-lockfile
  pnpm exec tsc -b packages/element
  pnpm --filter @nobita-editor/element run bundle
)

NOBITA_TEST_BUNDLE=1 BENCH_BASE_BUNDLE="$dir/packages/element/dist/nobita.js" pnpm bench --strict
