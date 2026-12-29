# Changelog

## [0.2.0](https://github.com/TommyKammy/Nobita/releases/tag/v0.2.0) (2026-12-29)

### Added

- Hosts can limit block creation with `allowedBlockTypes` in the editor, custom element and React wrapper. Existing blocks remain editable. Excluded pasted blocks fall back to paragraphs. [Block creation policy](docs/public-api.md#limit-block-creation)
- Dictionaries can add menu search aliases. In Japanese, both `/表` and `/table` find the table command.
- Typing a Japanese character or punctuation after `**bold**` applies bold without a space. IME input waits for confirmation. ([#69](https://github.com/TommyKammy/Nobita/pull/69))
- Core exposes `validateDoc` for strict storage checks with a path and reason on failure. The tolerant `parseDoc` loader and version-1 document format are unchanged. [Validation guide](docs/public-api.md#validate-before-storage)

### Fixed

- Local storage releases Web Locks after a write conflict so subsequent saves can proceed on Node.js 26.

### Packages

- Use the published `@nobita-editor` scope for all six packages. Update imports from the former `@nobita` scope when upgrading from older GitHub archives.

## [0.1.1](https://github.com/TommyKammy/Nobita/releases/tag/v0.1.1) (2026-12-23)

### Fixed

- Deleting a selection that ends in a nested block now preserves unselected descendants in their original order. This also applies when typing or pasting over a selection. The document format remains version 1. ([#63](https://github.com/TommyKammy/Nobita/issues/63), [#64](https://github.com/TommyKammy/Nobita/pull/64))

### Documentation

- Documented Markdown code delimiters and added [compatibility fixtures](docs/markdown-compatibility.md) for host applications. ([#62](https://github.com/TommyKammy/Nobita/pull/62))

## [0.1.0](https://github.com/TommyKammy/Nobita/releases/tag/v0.1.0) (2026-12-18)

First release of Nobita for embedding in web applications. The document format is version 1.

### Editor

- Edit rich text, code, lists, links, images, simple tables and database records with keyboard, touch and pointer controls. Use slash commands, host-defined blocks and a table of contents.
- Switch database views with Enter or Space. Left and Right wrap through the tabs. Home and End move to the first and last tabs. Moving focus leaves the document and undo history unchanged. Activating another view keeps focus on the replacement tab, including in read-only mode.
- Preserve Japanese IME selections on cancellation, pending formatting on confirmation and title edits during concurrent changes. Keep peer edits when restoring selections in table and database cells.
- Window large documents, child lists and ungrouped database tables. Keep nested content during HTML export and support multi-block edits and undo.

### Distribution

- Use the standalone ES module or classic script with no external runtime packages. The standalone archive includes a local example, Japanese dictionary, optional collaboration module and source maps.
- Use the package entries for the DOM-free core, editor, storage, React, Yjs and Automerge. Lite entries load the table and database interfaces on demand. React and the CRDT engines are optional peers.
- Read unversioned legacy documents and version-1 JSON. A newer document version is rejected. Preserve the original file for a compatible reader. Use JSON for full fidelity when saving custom blocks.

### Known limitations

- Grouped database tables and boards render all expanded rows or cards. Test large groups and bulk collaborative text replacements with representative data.
- The host provides persistence, media policy and collaboration transport. Use matching adapter versions on all peers.
- Keyboard and composition checks use automated browsers. Verify OS input methods, touch devices and assistive technology in the target application.
