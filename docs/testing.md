# Testing and benchmarks

## Unit and type checks

```bash
pnpm typecheck
pnpm test
```

`pnpm typecheck` includes:

- package project builds and React/demo/D1 type checks
- `pnpm typecheck:public-api`, which builds the element package and checks `tests/public-api/public-api.ts` against emitted declarations without the source export condition

`pnpm test` runs the core and storage suites, the D1 Worker example against in-memory SQLite and the shared collaboration suite against the Yjs and Automerge adapters. On `e9458f0`, all 293 of those tests passed (165 core, 16 storage and 112 collaboration). The separate Playwright step passed 305 browser tests against the production bundle, bringing the local total to 598. [Test results](../README.md#testing)

## Lightweight editor bundles

Run `pnpm build` and `pnpm size:lite` from the repository root. The [comparison script](../packages/element/scripts/lite-bundles.mjs) builds the [same host](../packages/element/examples/lite.js) against each public entry with esbuild, minified ES2022 modules and code splitting. It follows static imports from each entry and counts shared files once per scenario.

Measured in bytes with Node 22.23.5, esbuild 0.28.2 and gzip level 9 per chunk.

| Entry | Initial editor | First table | First database | All chunks |
| --- | ---: | ---: | ---: | ---: |
| Full at `76e7f1e` | 121,443 | 0 | 0 | 124,988 |
| Full at `1aef49c` | 123,459 | 0 | 0 | 125,496 |
| Full with split styles | 124,247 | 0 | 0 | 126,285 |
| Lite at `76e7f1e` | 80,258 | 14,802 | 36,869 | 129,513 |
| Lite at `1aef49c` | 80,458 | 14,909 | 37,250 | 128,681 |
| Lite with split styles | 75,707 | 16,370 | 42,317 | 130,457 |
| Full with shared grid helpers | 123,737 | 0 | 0 | 125,972 |
| Lite with shared grid helpers | 76,579 | 12,816 | 41,790 | 130,860 |
| React full | 124,571 | 0 | 0 | 126,806 |
| React lite | 78,607 | 12,816 | 41,790 | 132,888 |

Each feature column measures the extra bytes when that feature is used first. Both use some of the same modules. The total includes all emitted chunks, including collaboration. CI limits the initial lite download to 77,000 bytes, requires at least a 20% initial reduction and allows at most 5% total growth relative to the full editor. It also checks that table and database views and their dedicated styles, database popovers and database DOM helpers stay out of the initial lite download.

The React measurements bundle the component from the public package exports and exclude React itself. Both pairs enforce the 20% initial saving and 5% total growth limits, and check that the database query module stays out of lite startup. The absolute 77,000-byte limit covers the imperative lite entry. The React lite entry saves 36.9% on startup and costs 4.8% more across all chunks. The standalone collaboration module now has its own filename so the build no longer overwrites the compiled npm module.

Run `NOBITA_TEST_BUNDLE=1 pnpm test:browser tests/browser/lite.spec.ts` after building to check actual browser requests, printing offscreen and pending blocks, editing, recovery, undo during loading, destruction and coexistence with the full editor.

## Large document comparisons

Run `pnpm build` in the reference and candidate checkouts. From the candidate root, use
`CHROME=1 node scripts/benchmark-scale.mjs /path/to/reference` for installed Chrome.
Omit `CHROME` for Playwright Chromium. The script loads each standalone editor
and bundles the corresponding compiled core and Yjs modules in memory. It runs
two warmups per checkout, then alternates which checkout goes first over six rounds
of five samples. It reports p50 and p95 in milliseconds and the count of move
patches for one rotation. Selection measures the editor call, removal and diff
measure model work, and the Yjs case includes the local transaction and snapshot
rebuild without network transport. These measurements complement the strict
same-ID update check.

Run `CHROME=1 node scripts/benchmark-rendering.mjs /path/to/reference` to compare
the built standalone editors in two pages of one Chrome instance. The script uses a
1440 × 1000 viewport and alternates the order after one warmup per version.
It reports nearest-rank p50 and p95 for 20 samples per version (override with
`ROUNDS`). Mount measures replacing an empty document with fresh IDs. Update changes
one visible cell or child. Both include layout. Jump measures elapsed time until
the final item is visible, including frame waits. Scroll reports the slowest
of 12 consecutive 300 px steps per sample, from scroll event to layout. The
script checks the edited text, last item and viewport content along the way.
These measurements exclude network transfer and do not measure pixel presentation.

Run `CHROME=1 node scripts/benchmark-react.mjs /path/to/reference` to compare controlled JSON editing in the compiled React wrappers. Build both workspaces first. Each page receives ten warmups, followed by six alternating rounds of twenty edits. The benchmark measures a store edit, compact JSON feedback, a synchronous React commit and layout for 1,000 blocks. It reports p50, p95 and the number of document replacements. The browser tests in `react-entries.spec.ts` exercise keyboard input, undo, redo, lifecycle cleanup and actual lazy module requests.

## Browser regression tests

Build first for the distribution suite. The standalone grid tests load each of `nobita.js` and `nobita.global.js` in isolation and check editing, record details, readonly mode, table commands, focus and undo. They fail if the editor requests another script. The suite also exercises the IIFE with the compiled Automerge adapter, the React wrapper, cross-tab Web Locks and the production demo. The optional smoke suite runs editing, deletion, menu and grid checks on Firefox and WebKit.

```bash
pnpm build
NOBITA_TEST_BUNDLE=1 pnpm test:browser
pnpm exec playwright install firefox webkit
NOBITA_TEST_BUNDLE=1 pnpm exec playwright test --config playwright.smoke.config.ts
```

Playwright covers the public `<nobita-editor>` integration path.

```bash
pnpm exec playwright install chromium  # once
pnpm test:browser
```

The Vite fixture runs at `127.0.0.1:4174`. By default it exercises the editor source. To test the built standalone editor and lazy collaboration module, run `pnpm build`, then `NOBITA_TEST_BUNDLE=1 pnpm test:browser`. Start the fixture with the same setting if reusing an existing local server. Dedicated fixture pages also exercise React controlled updates and collaborative peers.

Covered today:

- registered and unregistered clients exchanging custom-block JSON, renderer isolation and failure, native widget keyboard activation and clipboard round-trips. [Custom block tests](../tests/browser/custom-block.spec.ts)
- Japanese composition in Chromium via CDP, including cancellation in paragraphs, titles and grid cells, pending formatting, peer changes and undo. The same suite checks focus after dismissing database view settings. [Japanese editing tests](../tests/browser/japanese-editing.spec.ts)
- host slash commands, including Japanese IME confirmation, focus and undo/redo after insertion, paragraphs with text or children, stale or removed commands, conflicting block IDs and undo across peers. [Slash block tests](../tests/browser/slash-block.spec.ts)
- partial-dictionary English fallback, per-editor isolation, Japanese IME and English slash aliases, translated actions and unchanged saved values. [Dictionary tests](../tests/browser/dictionary.spec.ts)
- mount and document round-trip
- typing and `nobita-change`
- bold, color and alignment
- Turn into and slash menu
- cross-block deletion
- readonly and 375px viewport layout
- table/board switching, board card movement and filters
- multi-select, files and people pickers
- column resize
- cell-range selection, TSV paste and copy
- mention insertion, async filtering, atomic typing/deleting and HTML round-trip
- image paste/drop through the upload adapter, including readonly and document-replacement guards
- code language / callout tone pickers
- block-link navigation, including the legacy clipboard fallback
- page reference insertion, navigation, resolver refresh and missing-page fallback
- simple table rendering, editing, hover handles, drag cell selection, row/column menus, colors, drag-to-add and HTML import
- database multi-view, multi-sort, nested filters, search, per-view columns, statistics, table grouping, drag selection/fill, row detail, column menus and view settings
- database surface geometry, hover/focus toolbar visibility, filter-bar toggling, hidden statistics, expandable search, view-settings consolidation, sticky add/new-record controls, row-action overlays and narrow-width header overflow
- database rich-text cells (rendering, inline toolbar, run persistence), editable row pages, board card add/open/reorder and group add/delete actions
- merged and split table cells, span-aware clipboard operations and HTML table round-trips
- calculated values and linked-row rollups, reverse relations, host refresh and undo
- virtual window eviction and remount, nested pins, IME, logical cross-window selection, printing, measured heights and offscreen block navigation
- collaborative typing, split/join, presence, selection and undo, plus React feedback and document switching

Add a test when changing toolbar, menus, selection, clipboard, drag, data views
or mobile layout. Prefer `data-*` selectors over UI copy.

## Size report

```bash
pnpm build
pnpm size
```

The report measures raw bytes and level-9 gzip for the bundled core public entry, standalone editor ESM, global IIFE, on-demand `nobita.collaboration.js` and the demo’s main JavaScript asset. It builds the core measurement in memory from the compiled public entry. Baseline entries are stored in [size-baseline.json](../benchmarks/size-baseline.json).

On `e9458f0`, the local Node.js 22.23.5 build measured 114,636 B gzip for the standalone editor ESM and 132,463 B for the demo. The optional Japanese module measured 4,970 B gzip separately. To reproduce the locale measurement after building, run the following from the repository root. [All raw and gzip sizes](../README.md#performance)

```bash
node -e "const b = require('node:fs').readFileSync('packages/element/dist/locales/ja.js'); console.log(b.length, require('node:zlib').gzipSync(b, { level: 9 }).length)"
```

| Artifact | Gzip limit |
| --- | --- |
| Artifacts with a baseline entry and no specific limit | 110% of baseline, rounded down to a whole byte |
| Standalone editor ESM | 115,800 B |
| Global editor IIFE | 115,950 B |
| Demo main JavaScript | The greater of its baseline-derived limit and 132,653 B |
| Collaboration module | Reported separately. It currently has no baseline entry. |

`pnpm size --strict` fails on a budget overrun. The default report warns on overruns. Missing required build artifacts also fail the report. Use `pnpm size --write` to record an intentional baseline update. [Size report implementation](../scripts/size-report.mjs)

## Performance benchmark

```bash
pnpm bench
pnpm bench:check
```

The script primes the editor at each size, then measures the median of five same-ID `setDoc` calls, ending when the setter returns. The larger fixtures use the default virtual window. Strict mode enforces the absolute limits below and independently rejects a slowdown greater than 50%.

GitHub Actions builds the reference revision from a separate archive with its own frozen lockfile on the same runner. Pull requests use the PR base SHA. Branch pushes use the default branch. A push to the default branch uses its tip before the push. A manual run on the default branch uses the first parent.

Both production bundles run in separate pages of the same Chromium instance with the same fixture and input generator. Six rounds alternate which page goes first. Each side uses the median of its six round medians for both checks. A missing reference build or measurement fails the comparison. The absolute 10,000-block limit stays at 15 ms even on a slow runner.

To reproduce the comparison locally, build the candidate and supply a Git revision available in the local checkout.

```bash
pnpm build
bash scripts/bench-compare.sh origin/main
```

Standalone `pnpm bench` runs without a reference build use [perf-baseline.json](../benchmarks/perf-baseline.json) for local comparisons. GitHub Actions does not use those machine-specific timings.

| Top-level blocks | 200 | 1,000 | 3,000 | 10,000 |
| --- | ---: | ---: | ---: | ---: |
| Measured median on `e9458f0` (local Chromium, production bundle) | 0.4 ms | 0.7 ms | 1.2 ms | 3.3 ms |
| Maximum median | 2.6 ms | 10 ms | 12 ms | 15 ms |

On the 10,000-block document the benchmark scrolls and inserts text at 15 positions. The maximum input or scroll work must stay at or below 16.6 ms and the mounted top-level block count must stay below 150. A separate 100-row, five-formula benchmark must have a median below 2 ms across 15 evaluations. `pnpm bench:check` and `pnpm bench --strict` run the same checks. `pnpm bench --write` records these same-ID medians. [Benchmark implementation](../scripts/benchmark.mjs)

For Chrome, use `CHROME=1 NOBITA_TEST_BUNDLE=1 pnpm bench` after building. Set `BENCH_PORT` to isolate the fixture from other checkouts. The script also reports p50 and p95 across 15 samples for first connection, replacing the document with new IDs and updating one block while keeping IDs stable. Layout-inclusive measurements force a geometry read. These timings exclude network transfer and screen presentation. The [additional scenarios](../scripts/benchmark-scenarios.mjs) cover a 200-row database, nested blocks, range deletion, synchronous print preparation and local Yjs peer propagation. They have no pass/fail thresholds. With 15 observations the nearest-rank p95 is the maximum.

The earlier run on `e9458f0` measured 2.5 ms maximum input time, 4.4 ms maximum scroll time and 86 mounted blocks at peak. Formula evaluation took 0.30 ms (median of 15). [Measurement conditions and results](../README.md#performance)

## CI

GitHub Actions runs the following command on pushes, pull requests and manual dispatches using Node.js 22 and Chromium:

```bash
BENCH=1 NOBITA_TEST_BUNDLE=1 pnpm test:ci
```

The script runs type checking, unit and collaboration tests, the production build, Playwright and the strict size check, in that order. `BENCH=1` adds the strict performance check. To reproduce CI locally, install Chromium using the command above and use the same two environment variables. [Workflow](../.github/workflows/ci.yml) · [CI script](../scripts/ci.sh)

## Dictionary benchmark

Build each revision and serve its production browser fixture on a separate port.
For example, run `NOBITA_TEST_BUNDLE=1 pnpm exec vite --config tests/browser/vite.config.ts --port 4196`
in the baseline checkout and the same command with port 4197 in the changed checkout.
From the changed checkout run:

```bash
node scripts/benchmark-dictionary.mjs http://127.0.0.1:4196 http://127.0.0.1:4197
```

The benchmark rotates the baseline, English and Japanese configurations over nine runs.
Each run discards three warmups and measures 15 mounts of a 40-row, four-column
database and its block menu. Both timings include synchronous layout. The reported
value is the median of the nine run medians. Locale download time is excluded.

In the local Chromium run recorded for `e9458f0`, mounting the database took 5.8 ms in English and 6.3 ms in Japanese. Opening the block menu took 0.7 ms and 1.6 ms respectively. [Measurement table](../README.md#performance)

## Slash command benchmark

Use the production fixtures described above. To reproduce the single-revision comparison in the README, pass the same fixture URL twice. For a before/after comparison, pass the base URL first and the candidate URL second.

```bash
node scripts/benchmark-slash-block.mjs http://127.0.0.1:4197 http://127.0.0.1:4197
```

The script rotates the base, candidate and candidate-with-one-command configurations. It measures menu opening and filtering by `h1` in all three, and ticket-card insertion in the registered configuration. Each result is the median of seven round medians, with three warmups and 20 measured operations per round. On `e9458f0`, opening took 0.90 ms and filtering took 0.20 ms both with and without the command. Selecting and inserting the card took 0.10 ms. [Benchmark implementation](../scripts/benchmark-slash-block.mjs)

## Baseline policy

Update a baseline only when the size or performance change is intentional and
understood. Include the before/after numbers in the commit message.

## Table of contents input benchmark

Serve the base and candidate production **workspace demos** and pass their URLs to
`node scripts/benchmark-table-of-contents.mjs <base-url> <candidate-url>`.
The benchmark rotates three configurations through seven rounds: base, candidate
and candidate with a mounted table of contents. Each document contains 1,000
blocks including 20 headings. It measures paragraph and heading input through
`beforeinput`, including synchronous layout, with three warmups and 15 measured
insertions per round. The result is the median of the round medians, in milliseconds.
