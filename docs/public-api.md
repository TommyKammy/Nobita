# Public API

Use the package entry points declared in each package’s `exports` map. The core and standalone editor have zero external runtime dependencies. Hosts opt into React, storage and collaboration separately.

## Package entry points

| Package | Entry | Purpose |
| --- | --- | --- |
| `@nobita-editor/core` | `@nobita-editor/core` | Document model, commands, serialization, Markdown/HTML |
| `@nobita-editor/element` | `@nobita-editor/element` | Editor, web component, clipboard helpers, icons |
| `@nobita-editor/element` | `@nobita-editor/element/lite` | Imperative editor with on-demand table and database views |
| `@nobita-editor/element` | `@nobita-editor/element/table-of-contents` | Optional table of contents |
| `@nobita-editor/element` | `@nobita-editor/element/styles` | Named `styles` CSS string for host integrations |
| `@nobita-editor/element` | `@nobita-editor/element/locales/ja` | Named `ja` export with Japanese UI messages |
| `@nobita-editor/react` | `@nobita-editor/react` | React wrapper around `<nobita-editor>` |
| `@nobita-editor/react` | `@nobita-editor/react/lite` | React wrapper around `<nobita-editor-lite>` with on-demand table and database views |
| `@nobita-editor/storage` | `@nobita-editor/storage` | Optional persistence adapters |
| `@nobita-editor/storage` | `@nobita-editor/storage/sql` | SQL document store, schema and driver types |
| `@nobita-editor/core` | `@nobita-editor/core/collab-runtime` | Shared adapter implementation and backend/presence contracts |
| `@nobita-editor/collab-yjs` | `@nobita-editor/collab-yjs` | Yjs adapter and awareness binding |
| `@nobita-editor/collab-automerge` | `@nobita-editor/collab-automerge` | Automerge adapter |

## Lightweight editor

Use this entry with a plain container such as `<div id="reply"></div>`. A host that loads the editor on the first reply can await the module directly.

```ts
import type { MentionProvider } from '@nobita-editor/element/lite';

export async function startReply(people: MentionProvider) {
  const { createEditor } = await import('@nobita-editor/element/lite');
  const editor = createEditor(document.querySelector<HTMLElement>('#reply')!, {
    mentionProvider: people,
    autofocus: true,
  });
  return editor;
}
```

`createEditor(host, options)` returns synchronously with the same options, document model and editor methods as the main entry. The lite entry exports `NobitaLiteEditorElement` for custom-element adapters and the types `NobitaEditor`, `NobitaOptions`, `NobitaDictionary`, `MentionItem`, `MentionProvider`, `CustomBlockRenderer`, `SlashBlockCommand`, `NobitaExtension` and `NobitaExtensionHost`. It leaves the custom element registry untouched. Hosts can also use the full entry on the same page. Wait for the lite import to resolve before mounting, since importing it never registers `<nobita-editor>`.

Keep dynamic imports split in the host build and deploy every emitted chunk. Bundling into a single file, preloading the feature chunks, or importing the full entry eagerly can eliminate transfer savings. Common CSS, commands and document validation remain available from the start. Hosts that accept only a subset of blocks should keep their existing validation.

Rendering the first table or database requests its view and feature CSS in the same import, including for existing documents, pasted HTML and newly inserted blocks. The block shows a loading status, then displays its latest data. A failed download leaves the block in the document with a **Retry** button. One successful retry restores all waiting blocks of that kind. The host can read and save the document throughout. Loading a view creates no history entry or change event. Call `destroy()` when unmounting, even while requests are pending.

Printing a document with unloaded, loading or failed table and database views uses a synchronous, read-only table of text values. It respects the saved database view's filters and visible columns. Images are represented by labels. Printing alone does not request the interactive views. After printing, the editor restores the viewport and any pending load or retry controls.

## `@nobita-editor/element`

Stable exports:

- `NobitaEditor`
- `createEditor(host, options)`
- `NobitaEditorElement`
- `defineNobitaEditor(tagName?)`
- `NobitaOptions`, `NobitaDictionary`, `CustomBlockRenderer`, `SlashBlockCommand`
- `NobitaTheme`
- `MediaUrlKind`, `MediaUrlSanitizer`, `MediaUrlBlockedHandler`
- `NobitaChangeDetail`, `NobitaPageOpenDetail`
- `MentionItem`, `MentionProvider`, `PageProvider`, `ImageUploadResult`, `ImageUploadHandler`
- `htmlToBlocks`, `plainTextToBlocks`, `readClipboardPayload`
- `icon`

The following are internal and are not exported from the package entry:
`Menu`, `Toolbar`, `PopoverList`, `BlockView`, the internal `DatabaseView` UI
class, floating and selection helpers, and menu item builders. Do not import
these files directly. The core `DatabaseView` type is exported from
`@nobita-editor/core`; the UI class is not.

### `NobitaOptions`

| Option | Type | Description |
| --- | --- | --- |
| `dictionary` | `NobitaDictionary` | Per-editor UI messages, supplied at construction |
| `doc` | `Doc \| string` | Initial document |
| `readonly` | `boolean` | Disable editing |
| `theme` | `'light' \| 'dark' \| 'auto'` | Editor theme |
| `placeholder` | `string` | First empty paragraph hint |
| `autofocus` | `boolean` | Focus after mount |
| `spellcheck` | `boolean` | Native spellcheck |
| `historyLimit` | `number` | Undo history limit |
| `virtualize` | `boolean \| { threshold?: number; overscanPx?: number }` | Window block lists at any depth (300 blocks) and ungrouped database tables (150 rows). An explicit threshold applies to both. Overscan defaults to 800 px per side. Set to `false` for full rendering. |
| `collaboration` | `CollaborationAdapter \| null` | Connect an optional shared document adapter |
| `databaseProvider` | `(query: string) => readonly DatabaseTarget[] \| Promise<readonly DatabaseTarget[]>` | Discover external relation targets |
| `resolveDatabase` | `DatabaseResolver` | Synchronously return the database snapshot for an ID and optional page ID |
| `onRelationSync` | `(change: RelationChange) => void` | Let the host apply a paired relation change to an external target |
| `onChange` | `(doc, { source }) => void` | Document change callback |
| `onSelectionChange` | `(selection \| null) => void` | Selection change callback |
| `mentionProvider` | `MentionProvider` | Host directory used by the `@` mention picker |
| `pageProvider` | `PageProvider` | Host page directory used by `[[` inline links and `/page` / `/new-page` |
| `uploadImage` | `ImageUploadHandler` | Upload pasted/dropped images |
| `sanitizeMediaUrl` | `MediaUrlSanitizer` | Accept, rewrite or reject a media URL |
| `onBlockedMediaUrl` | `MediaUrlBlockedHandler` | Handle rejection during user input |
| `onOpenPage` | `(pageId) => void` | Host navigation for page reference blocks |
| `resolvePage` | `(pageId) => PageInfo \| null` | Optional cached metadata for live page titles/icons |

### UI dictionaries

Use the original English message as the key. For example, `{ dictionary: { 'New Record': 'Add ticket' } }` changes one label and keeps the remaining labels in English.
The optional Japanese module can be imported on its own or spread into a host dictionary.

```ts
import { createEditor, type NobitaDictionary } from '@nobita-editor/element';
import { ja } from '@nobita-editor/element/locales/ja';

const dictionary = { ...ja, 'New Record': '案件を追加' } satisfies NobitaDictionary;
createEditor(container, { dictionary });
```

For a custom element, set its `dictionary` property before connecting it to the document.
Each editor snapshots its dictionary on construction. Labels render as plain text, including
menu items, toolbar tooltips and accessible names. Keep placeholder names such as
`{count}` and `{name}` in translated messages. Document content, stored view names and
host-supplied search results retain their original values. Slash commands also accept
their English search terms.

### Mentions, uploads and page references

`MentionProvider.search(query)` may return items synchronously or as a Promise. Each item is
`{ id, label, kind?, keywords? }`; the selected item becomes an inline
`mention: { id, label, kind? }` mark. The editor never fetches users or stores
uploads itself. Mentions survive JSON and HTML; Markdown export degrades them to
their label text.

`ImageUploadHandler` receives the pasted/dropped `File` and returns a URL string
or `{ src, alt?, caption? }`. A failed upload leaves the document unchanged.
Without a handler, image clipboard/drop events are ignored rather than inserting
browser-native HTML.

`getBlockLink(blockId)` returns `#block-<id>`. Clicking a matching link inside
the same document focuses the block. Use normal URLs for links across documents.

Page references can be block-level cards (`page` block with `{ pageId, pageTitle, pageIcon? }`)
or atomic inline chips (`marks.page: PageInfo`), and never embed target page content.
`insertPageLink(page, { afterBlockId? })` creates a block card; `insertInlinePageLink(page)`
creates an inline chip; `pageProvider` powers the `[[` wiki-link picker and `/page` / `/new-page`
slash commands; `refreshPageLinks()` re-reads optional `resolvePage` metadata for both block cards
and inline chips after a host rename. The resolver must be synchronous and cached; `onOpenPage`
owns loading and routing.

### Media policy

Set `sanitizeMediaUrl(url, kind)` before loading external documents. The editor calls it for images, file URLs and avatars after the built-in URL check. Return a URL to allow or rewrite it, or `null` to block it. The editor checks the result again. For a host that accepts only same-origin HTTPS media, one example is

```ts
const sanitizeMediaUrl = (raw: string) => {
  try {
    const url = new URL(raw, location.href);
    return url.protocol === 'https:' && url.origin === location.origin ? url.href : null;
  } catch {
    return null;
  }
};
```

HTML paste keeps image alt text by default. With a policy it can import image blocks. `htmlToBlocks(html, true)` enables extraction for standalone consumers who handle URL checks themselves. Pasting an image file uses the upload handler. The editor can notify the host about rejected input via `onBlockedMediaUrl(url, kind)`.

Filtering a stored image during display is silent and keeps the original document intact. Export methods read the model. Apply your host's rules separately to JSON, HTML, Markdown and clipboard exports before sharing them. The default URL checks allow remote images. A host that restricts destinations should also set an appropriate content security policy.

### Keyboard access

- Use Shift+F10 for the block menu and Alt+F10 for the selection toolbar. Press Escape to dismiss it. Press Enter or Space on a page chip to open it.
- Escape closes database view settings and returns focus to the view tab. While composing, the IME handles Escape. Clicking outside keeps focus at the click destination.
- Tab and Shift+Tab leave a grid at its boundaries. With a table column handle or database column header focused, Alt+Left and Alt+Right change width in 10 px steps.
- The row and card menus offer movement without dragging. A sort controls ordering when active. A card can also move to another group.

### Editor methods

`getDoc()`, `getJSON(pretty?)`, `getMarkdown()`, `getHTML()`, `setDoc(doc, { history? })`,
`getSelection()`, `getSelectedBlockIds()`, `selectBlocks(ids)`, `clearBlockSelection()`,
`focus(blockId?, offset?)`, `scrollToBlock(blockId): boolean`, `focusTitle()`, `blur()`, `setTitle(title)`,
`setReadonly(value)`, `setTheme(theme)`, `setPlaceholder(value)`, `undo()`, `redo()`,
`insertMarkdown(markdown)`, `insertPageLink(page, { afterBlockId? })`,
`insertInlinePageLink(page)`, `refreshPageLinks()`,
`getBlockLink(blockId)`, `setMentionProvider(provider)`, `setPageProvider(provider)`,
`setUploadImage(handler)`, `setMediaUrlSanitizer(sanitize)`, `setMediaUrlBlockedHandler(handler)`,
`setCollaboration(adapter)`, `refreshDatabases()`, `setRelationSync(callback)`,
`registerCustomBlock(type, renderer): () => void`, `registerSlashBlock(command): () => void`, `destroy()`.

`scrollToBlock(id)` mounts and reveals a nested or top-level block without moving the caret. Its boolean result indicates whether the editor found the block. After replacing a host-provided database snapshot, call `editor.refreshDatabases()` to refresh formula and relation views. `setRelationSync(callback)` replaces the external relation callback.

In simple tables a paste at a text caret inserts plain text in the current cell. A rectangular selection accepts TSV across cells. Export quotes empty fields so trailing empty cells and rows survive a round trip.

For relations, omit `pageId` to prefer a database in the current document. An explicit `pageId`, even the current page ID, delegates resolution and reverse-link synchronization to the host. The editor leaves local databases with matching IDs untouched.

### `<nobita-editor>`

Attributes: `readonly`, `theme`, `placeholder`, `min-height`, `doc` (JSON string).

Set `virtualize` and `dictionary` before connection. A detached element exposes its last assigned or disconnected document through `doc`, JSON and Markdown getters. An empty placeholder suppresses the hint. Removing the attribute restores the default.

Properties: `virtualize`, `dictionary`, `doc`, `value` (JSON), `markdown`, `editor`, `mentionProvider`, `pageProvider`,
`uploadImage`, `sanitizeMediaUrl`, `onBlockedMediaUrl`, `onOpenPage`, `resolvePage`, `collaboration`, `databaseProvider`, `resolveDatabase`, `onRelationSync`.

Methods: `focus()`, `undo()`, `redo()`, `getMarkdown()`, `getJSON()`,
`getSelectedBlockIds()`, `selectBlocks(ids)`, `clearBlockSelection()`,
`insertPageLink()`, `insertInlinePageLink()`, `refreshPageLinks()`, `setReadonly()`, `setTheme()`.

Events:

- `nobita-change`: `{ doc: Doc, source: string }`
- `nobita-selection`: `{ selection: EditorSelection | null }`
- `nobita-page-open`: `{ pageId: string }`
- `nobita-ready` (waits for an initially configured collaboration adapter)

## Host-defined blocks

Use a stable `custom:`-prefixed type for each host-defined block. Store its payload as JSON in `props.data`. Standard inline `text` can provide a portable description for text or Markdown export. The editor treats the block body as one non-editable unit and renders its children normally.

```ts
import { createBlock, createDoc } from '@nobita-editor/core';
import { createEditor } from '@nobita-editor/element';

const editor = createEditor(document.querySelector<HTMLElement>('#notes')!, {
  doc: createDoc({ blocks: [createBlock('paragraph')] }),
});

editor.registerCustomBlock('custom:ticket', block => {
  const data = block.props.data;
  if (data && typeof data === 'object' && 'number' in data && typeof data.number === 'string') {
    return `案件（${data.number}）`;
  }
  return '案件カード';
});
```

`registerCustomBlock(type, renderer)` registers or replaces a renderer on one editor and returns a disposer. Call it to remove only that registration. Repeated calls and disposers from superseded registrations have no effect, even when the same renderer is registered twice. Each call refreshes matching mounted blocks. Renderers receive the current block, a boolean indicating read-only mode and an `AbortSignal` for this rendering. Existing two-argument callbacks can ignore the signal. Attach listeners with `{ signal }` or handle abort to release subscriptions on refresh, failed rendering, removal, virtual eviction or editor destruction. Return a DOM node or a string (displayed as text). Treat the input as immutable. Host controls should respect read-only mode and submit edits through the document store. Pass `null` to remove the renderer. For a web component, access the editor through `element.editor` after it is ready.

Register a `SlashBlockCommand` on the same editor. Users can type `/案件` or `/ticket` and choose **案件カード**.

```ts
const unregister = editor.registerSlashBlock({
  group: 'Project tools', // Optional heading in the command menu.
  id: 'acme.insert-ticket',
  label: '案件カード',
  keywords: ['案件', 'ticket'],
  create: () => createBlock('custom:ticket', {
    text: '案件（未採番）',
    props: { data: { version: 1, number: '未採番', status: 'open' } },
  }),
});
```

The host supplies localized labels and search terms. Registration copies the keyword list. The synchronous factory runs on selection and should return a new custom block with fresh IDs and no side effects. In a childless paragraph containing only the slash query, selecting the command inserts the card at that position and focuses the empty paragraph immediately after it. Undo restores the empty paragraph. Registering the same ID replaces its command. Calling the returned disposer removes only that registration. Changing registrations dismisses an open slash menu.

The runnable example renders an editable form. Submitting the ticket number and status uses one `editor.store.update` call, and `onChange` saves the resulting JSON to localStorage. Open the same document in unregistered mode, edit a neighboring paragraph, and reload in registered mode to verify the card fields survive. [Run the ticket card example](../examples/ticket-card/README.md) · [Host implementation](../examples/ticket-card/host.js)

If a renderer is absent or throws while displaying an unfamiliar payload, the editor displays the type name. Editing other blocks and saving as Nobita JSON preserves the custom type, JSON payload, inline text and children. This requires a client with custom-block support. Earlier versions normalize unknown block types to paragraphs. Markdown and HTML are presentation formats; use Nobita JSON to retain the opaque payload.

## `@nobita-editor/core`

Stable exports include:

- Document types: `Doc`, `Block`, `BlockProps`, `InlineRun`, `InlineMark`, `MentionRef`, `PageInfo`, `TableData`, `TableRow`, `TableColumn`, `TableCell`, `EditorSelection`
- Custom blocks: `CustomBlockType`, `JsonValue`, `isCustomBlockType(type)`
- Serialization: `parseDoc`, `docToJSON`, `blocksToMarkdown`, `markdownToBlocks`,
  `blocksToHtml`
- Editing commands: `setBlockType`, `setBlockAlign`, `toggleChecked`,
  `setCodeLanguage`, `setCalloutTone`, `insertBlockAfter`,
  `selectedTopLevelBlocks`, `removeBlocks`, `duplicateBlocks`, `moveBlocks`, etc.
- Data views: `DatabaseView`, `DatabaseViewColumn`, `DatabaseCell`,
  `DatabaseRow`, `DatabaseRowPage`, `DatabaseFilter`, `DatabaseFilterGroup`,
  `DatabaseFilterNode`, `DatabaseGroupProperty`, `DatabaseStatType`,
  `databaseView`, `databaseViews`, `databaseSorts`,
  `databaseFilterGroup`, `databaseTitleColumn`, `databaseVisibleColumns`,
  `databaseViewColumnStates`, `filteredDatabaseRows`, `searchDatabaseRows`,
  `groupedDatabaseRows`, `groupFilteredDatabaseRows`, `databaseStatValue`
- Computed data: `DatabaseEvalContext`, `storedDatabase`, `formulaNames`, `DatabaseFormulaConfig`, `DatabaseRelationConfig`, `DatabaseRelationRef`, `DatabaseTarget`, `DatabaseResolver`, `RelationChange`, `updateDatabaseRelations`
- Simple tables: `createTableData`, `normalizeTableData`, `duplicateTableData`,
  `insertTableRow`, `insertTableColumn`, `deleteTableRow`, `deleteTableColumn`,
  `duplicateTableRow`, `duplicateTableColumn`, `moveTableRow`, `moveTableRowTo`,
  `moveTableColumn`, `moveTableColumnTo`, `clearTableRow`, `clearTableColumn`,
  `setTableCellText`, `setTableCellRuns`, `setTableColumnWidth`,
  `setTableRowColor`, `setTableColumnColor`, `TableRect`, `buildTableOccupancyGrid`,
  `expandTableRange`, `mergeTableCells`, `unmergeTableCell`, `unmergeTableRange`
- Workspace graph, tree & trash helpers: `extractPageLinks`, `buildBacklinkIndex`,
  `getBacklinks`, `buildPageTree`, `flattenPageTree`, `getPageBreadcrumbs`,
  `getPageDescendantIds`, `canReparentPage`, `isTrashedPage`,
  `partitionTrashedPages`, `collectTrashTargetIds`, `resolveRestoreParentId`,
  `collectRestoreTargetIds`, `searchWorkspacePages`
- Store: `EditorStore`
- Validation/URL helpers: `parseInlineRuns`, `safeHref`, `safeImageSrc`

The package is DOM-free and can run in Node.js. `Doc.version` currently is `1`;
document migrations must keep that boundary explicit.

## Collaboration adapters

`@nobita-editor/core` exports the `CollaborationAdapter` contract, `DocPatch`, `RemoteDocUpdate`, `PeerPresence`, `CompositionTarget` and `diffDocs`. Adapter authors can import `SharedAdapter`, `Backend` and `PresenceChannel` from `@nobita-editor/core/collab-runtime`.

| Package | Initialize and synchronize |
| --- | --- |
| `@nobita-editor/collab-yjs` | Construct `YjsCollaborationAdapter(yDoc, seed?, presence?)` with a Y.Doc. Seed once and synchronize Yjs updates through the host’s provider. `awarenessPresence(awareness, user?)` binds remote selections. |
| `@nobita-editor/collab-automerge` | Construct `AutomergeCollaborationAdapter(initial, presence?)` with a Nobita doc or saved bytes. Initialize peers from the same history using `save()` and deliver later snapshots to `receive(bytes)`. |

Await `editor.setCollaboration(adapter)` to attach and `editor.setCollaboration(null)` to disconnect. When using an option or element property, await `editor.collaborationReady` before issuing edits. Each attachment or detachment starts a fresh undo history. To open another document ID, disconnect first. The host owns the adapter and its transport. For standalone editor builds, serve the on-demand `nobita.collaboration.js` file alongside the main bundle. [Integration example](../README.md#collaborative-editing)

## `@nobita-editor/react`

Choose `@nobita-editor/react` for synchronous views or `@nobita-editor/react/lite` for deferred table and database views. The lite entry registers `<nobita-editor-lite>` and needs ESM splitting with all emitted chunks served. Import the component and handle type from the same entry. Both entries export the following names.

- `NobitaEditor` component
- `NobitaEditorProps`
- `NobitaReactHandle`
- `NobitaExtension` and `NobitaExtensionHost`

The optional `extensions` prop is a stable array of installers. Each installer receives the editor and returns a cleanup function. The host type exposes `t`, `doc`, `readonly`, `focus`, `scrollToBlock`, both registration methods, and `store.doc` and `store.subscribe`. This is a TypeScript integration surface. Extensions run as trusted host code. The wrapper installs them before applying the initial document, removes them in reverse order on unmount, and reinstalls them when the array identity changes. [Example](../packages/react/README.md)

Return the same `Doc` from `onChange` to avoid serialization. If a parent uses strings, returning `JSON.stringify(doc)` for the current emitted document preserves selection and history. Reformatted JSON or a new document object is treated as a replacement.

The wrapper sets the media policy before the controlled document. Pass `sanitizeMediaUrl` and `onBlockedMediaUrl` as props. React 19 can also supply the initial `dictionary` and `virtualize` properties. Remount the wrapper to change those settings. The wrapper accepts `collaboration`, `databaseProvider`, `resolveDatabase` and `onRelationSync`. Changing `resolveDatabase` refreshes database views. Changing only the target picker or relation callback does not. Call `ref.current?.refreshDatabases()` when an external snapshot changes behind a stable resolver. With a custom element, use `element.editor?.refreshDatabases()`.

## `@nobita-editor/storage`

Optional adapters: `MemoryDocumentStore`, `LocalStorageDocumentStore`,
`HttpDocumentStore`, `SqlDocumentStore`. The editor itself has no storage
dependency.

## Versioning rules

- Removing or renaming a public export is a breaking change.
- Adding an optional option, event, method or helper is non-breaking.
- `parseDoc` and `setDoc` reject document versions above 1. Keep the original bytes for a compatible reader. Documents without a version still load.
- `Doc` JSON changes require a versioned migration in `@nobita-editor/core`.
- Internal modules may change at any time.
- `icon` is a convenience utility; icon markup may change without a major
  version.

## Verification

The type-only fixture at `tests/public-api/public-api.ts` imports only from
package entry points. Run:

```bash
pnpm typecheck:public-api
```

Browser integration tests exercise the same public entry points through
`tests/browser/fixture`.

### Table of contents

The workspace demo registers this optional block in each editor. To enable it in an embedded editor:

```ts
import { createEditor } from '@nobita-editor/element';
import { registerTableOfContents } from '@nobita-editor/element/table-of-contents';

const editor = createEditor(host, { doc });
const unregister = registerTableOfContents(editor);
```

Type `/toc`, `/table of contents` or `/目次` in an empty paragraph. Each outline lists the current document's H1–H6 headings in document order, including nested headings. Entries use block IDs, so repeated titles navigate independently. Navigation reveals collapsed ancestors locally and works in readonly mode. Only the `custom:table-of-contents` block is stored in JSON. A host without the renderer preserves the block through the existing custom-block fallback. Call `unregister()` to remove this editor's renderer and insertion command.

### Limit block creation

Pass `allowedBlockTypes: ['paragraph', 'heading', 'quote']` in NobitaOptions,
set the same property on `<nobita-editor>` before connection, or supply the React
prop in React 18 or later. Omission keeps all types. Paragraph is always available for empty
lines and paste fallback. Existing blocks remain editable. Unsupported pasted
blocks become paragraphs with their text or a textual representation of structured
content. Excluded databases use JSON so their title and row pages survive.
This is a creation preference. The host server must independently validate
all submitted blocks, including children, loaded content and collaborative changes.
With a list configured, declare the custom `type` on each slash command so the
menu can filter it before invoking its factory. The entire result is checked.
For excluded image uploads paste uses accompanying clipboard content or the filename.

### Menu search aliases

Any dictionary can add whitespace-separated search terms under `search:` plus
the original English menu label. For example, `{ Table: 'Tableau', 'search:Table': 'grille matrice' }`
keeps the translated label, English label and built-in keywords searchable.

### Validate before storage

`parseDoc` loads editor content tolerantly. It can replace malformed JSON with a
fresh document, skip malformed blocks, generate IDs, replace duplicate block IDs,
default missing props, normalize runs and discard fields. It throws for versions
above 1. Applying it before validation would hide those repairs.

Use `validateDoc` from core on the original JSON string or decoded JSON value.
It works without a DOM in Node.js and Workers. It returns `{ ok: true }` or the
first `{ ok: false, path, reason }` and leaves the input untouched.

```ts
import { validateDoc } from '@nobita-editor/core';

export function checkBody(raw: string) {
  return validateDoc(raw, {
    maxBytes: 1_000_000,
    maxDepth: 12,
    allowedBlockTypes: ['paragraph', 'heading', 'quote', 'table'],
  });
}
```

- Only canonical version 1 documents pass. Missing defaults, changed values,
  unknown fields and any other differences after loading fail, ignoring key order.
  Known block props follow the loader’s shared schema. Enforce any stricter
  per-type prop rules and validate host JSON in custom data and open settings separately.
- The allow list applies literally to every block. Include paragraph for the editor
  fallback. Root block depth is 1. JSON nesting is independently capped at 256.
  Bytes count UTF-8 including whitespace for strings and compact JSON for values.
  Without options there is no additional byte, block depth or type limit.
- Built-in links and images use `safeHref` and `safeImageSrc`, including rich text
  in tables and databases. Check permitted origins, relative destinations, media
  ownership and data/blob URL policy separately.
- Limit the request body before buffering. Check write permissions, tenant and
  document identity, referenced resources, custom payloads, quotas and the expected
  revision on the server before saving. Save only if all checks succeed.
