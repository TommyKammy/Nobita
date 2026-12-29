# Preparing Nobita v0.2.0

This procedure creates a local release candidate. It does not create a Git tag, push a commit, publish packages or contact a registry for publication. The six package versions are `0.2.0`. The saved JSON document version remains `1`.

## Build and check

Use a fresh checkout of the candidate. The package manifests include `src` and `dist`, so a clean checkout prevents stale compiler output from entering an archive. The release scripts use Node.js 22.13+, pnpm 10.34.9, tar, zip and unzip. Run from the repository root.

```sh
pnpm install --frozen-lockfile
pnpm exec playwright install chromium firefox webkit
CI=1 BENCH=1 NOBITA_TEST_BUNDLE=1 pnpm test:ci
NOBITA_TEST_BUNDLE=1 pnpm exec playwright test --config playwright.smoke.config.ts
pnpm release:prepare
pnpm release:check
```

Set `BENCH_BASE_REF` to a local reference or commit before running the CI command to compare against that revision. Use `CHROME=1 pnpm release:check` to use installed Google Chrome. The browser check unzips the actual archive, opens the offline example, edits and downloads a note, then reads it back through the ES module with the Japanese dictionary.

`release:prepare` builds the packages and demo, runs both size checks, creates the standalone ZIP and runs `pnpm pack` for each package. It checks the packed versions, internal dependency versions, exported files, licenses, READMEs and exclusion of the compiler cache. It replaces the generated files for the same version under `dist/release/nobita-0.2.0/`. Keep any previously distributed candidate outside that directory.

| File | Contents |
| --- | --- |
| `nobita-0.2.0-standalone.zip` | Offline HTML example, classic script, ES module, optional collaboration module, Japanese dictionary, source maps, guide, changelog and license |
| `nobita-editor-*-0.2.0.tgz` | Six separate package archives for core, element, storage, React, Yjs and Automerge |
| `SHA256SUMS` | SHA-256 digests of the ZIP and all six package archives |

To check the complete download independently, run `shasum -a 256 -c SHA256SUMS` in the directory containing all seven archives, or use `sha256sum -c SHA256SUMS` on Linux. If you downloaded just the ZIP, compare its digest to its line in the manifest.

## Install local packages

In a separate application with a package.json, replace the path with the location of the extracted release files. npm can install these two archives together without a registry lookup for the core.

```sh
D=/path/to/nobita-0.2.0
npm install "$D/nobita-editor-core-0.2.0.tgz" "$D/nobita-editor-element-0.2.0.tgz"
```

Use an ESM bundler with the [editor example](../packages/element/README.md). For Lite, use `@nobita-editor/element/lite`, enable code splitting and deploy all emitted chunks. Test editing, saving version-1 JSON, reloading, undo, keyboard navigation through a database and loading a table offline after the relevant chunks have been cached.

The optional React wrapper requires React. The Yjs and Automerge adapters use `fast-diff` and require their matching engines as peers. The host owns synchronization and persistence. Check optional integrations against the exact archives intended for distribution, including type resolution in a project without workspace aliases.

## Before publishing

1. Confirm the release commit, version and date in [CHANGELOG.md](../CHANGELOG.md). Build the final archives again after any edits. Verify the checksums and the release checks for that commit.
2. Record the browser coverage and [known limitations](../README.md#compatibility-and-data-ownership). Back up stored documents before upgrading. If a reader rejects a newer version, preserve the original bytes for a compatible reader. Use the previous build and its matching adapters with a compatible snapshot when rolling back.
3. For a GitHub release, associate the verified commit with the version tag and attach the checked archives and manifest. The repository source ZIP does not include compiled artifacts.
4. For an npm release, verify ownership and public access for the `@nobita-editor` scope and check registry availability separately. Publish core first and element before React. Verify the public versions from a new consumer project. Never infer publication from local package versions.
