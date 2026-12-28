import type { NobitaEditorProps as ReactProps } from '@nobita-editor/react';
import type { NobitaEditorProps as LiteReactProps } from '@nobita-editor/react/lite';
import type { NobitaExtension } from '@nobita-editor/element/lite';
import { registerTableOfContents as installContents } from '@nobita-editor/element/table-of-contents';
import { createEditor as createLiteEditor, type NobitaOptions as LiteOptions } from '@nobita-editor/element/lite';
import {
  NobitaEditorElement,
  createEditor,
  defineNobitaEditor,
  htmlToBlocks,
  icon,
  plainTextToBlocks,
  readClipboardPayload,
  type CustomBlockRenderer,
  type MediaUrlBlockedHandler,
  type MediaUrlKind,
  type MediaUrlSanitizer,
  type SlashBlockCommand,
  type NobitaChangeDetail,
  type NobitaOptions,
  type NobitaPageOpenDetail,
  type NobitaTheme,
  type PageProvider,
} from '@nobita-editor/element';
// @ts-expect-error - Menu is intentionally internal to @nobita-editor/element
import { Menu } from '@nobita-editor/element';
import {
  blocksToMarkdown,
  buildBacklinkIndex,
  buildPageTree,
  canReparentPage,
  collectRestoreTargetIds,
  collectTrashTargetIds,
  createBlock,
  createDoc,
  createTableData,
  mergeTableCells,
  unmergeTableCell,
  unmergeTableRange,
  type TableRect,
  extractPageLinks,
  getBacklinks,
  getPageBreadcrumbs,
  isTrashedPage,
  markdownToBlocks,
  parseDoc,
  partitionTrashedPages,
  resolveRestoreParentId,
  searchWorkspacePages,
  type CustomBlockType,
  type Doc,
  type JsonValue,
  type EditorSelection,
  type PageInfo,
  type TableData,
} from '@nobita-editor/core';

export function liteFixture(host: HTMLElement, options: LiteOptions): ReturnType<typeof createEditor> {
  return createLiteEditor(host, options);
}

/**
 * Type-only integration fixture. It intentionally imports only package entry
 * points so internal modules cannot accidentally become part of the host
 * contract.
 */
export function publicApiFixture(host: HTMLElement): void {
  const doc: Doc = parseDoc(
    createDoc({
      id: 'public-api',
      title: 'Public API',
      blocks: [createBlock('paragraph', { text: 'Hello' })],
    })
  );
  const options: NobitaOptions = {
    doc,
    virtualize: { threshold: 300, overscanPx: 800 },
    theme: 'light' satisfies NobitaTheme,
    readonly: false,
    placeholder: 'Type',
    onChange: (next, meta) => {
      void next;
      void meta.source;
    },
    onSelectionChange: (selection: EditorSelection | null) => {
      void selection;
    },
    databaseProvider: query => [{ databaseId: 'tasks', pageId: 'work', title: query }],
    resolveDatabase: (databaseId, pageId) => { void databaseId; void pageId; return null; },
    onRelationSync: change => { void change.linked; void change.targetRowId; },
    sanitizeMediaUrl: ((url, kind) => kind === ('image' satisfies MediaUrlKind) ? url : null) satisfies MediaUrlSanitizer,
    onBlockedMediaUrl: ((url, kind) => { void url; void kind; }) satisfies MediaUrlBlockedHandler,
    onOpenPage: pageId => void pageId,
    resolvePage: (pageId: string): PageInfo | null => ({ id: pageId, title: 'Page' }),
    pageProvider: {
      search: () => [{ id: 'p1', title: 'Page' }],
      create: title => ({ id: 'p2', title }),
    } satisfies PageProvider,
  };
  const editor = createEditor(host, options);
  const type: CustomBlockType = 'custom:issue';
  const data: JsonValue = { id: 42, tags: ['open'] };
  const card = createBlock(type, { props: { data } });
  const render: CustomBlockRenderer = block => JSON.stringify(block.props.data);
  const removeRenderer: () => void = editor.registerCustomBlock(type, render);
  removeRenderer();
  editor.registerCustomBlock(type, (block, readonly, signal) => {
    signal.addEventListener('abort', () => {});
    return readonly ? '' : block.id;
  });
  const unregister = editor.registerSlashBlock({
    id: 'insert-issue', label: 'Issue', group: 'Tasks', keywords: ['ticket'], create: () => createBlock(type),
  } satisfies SlashBlockCommand);
  unregister();
  editor.setDoc(createDoc({ blocks: [card] }));
  editor.registerCustomBlock(type, null);
  // @ts-expect-error - built-in renderers cannot be replaced by host registration
  editor.registerCustomBlock('paragraph', render);
  editor.scrollToBlock(doc.blocks[0]!.id);
  void editor.insertPageLink({ id: 'p1', title: 'Page' });
  void editor.insertInlinePageLink({ id: 'p1', title: 'Page' });
  editor.refreshPageLinks();
  editor.refreshDatabases();
  void extractPageLinks(doc);
  void buildBacklinkIndex([doc]);
  void getBacklinks([doc], 'p1');
  void buildPageTree([{ id: 'p1', title: 'Page', parentId: null }]);
  void getPageBreadcrumbs([{ id: 'p1', title: 'Page', parentId: null }], 'p1');
  void canReparentPage([{ id: 'p1', title: 'Page', parentId: null }], 'p1', null);
  void isTrashedPage({ deletedAt: null });
  void partitionTrashedPages([{ id: 'p1', title: 'Page', parentId: null, deletedAt: 1 }]);
  void collectTrashTargetIds([{ id: 'p1', title: 'Page', parentId: null }], 'p1');
  void resolveRestoreParentId([{ id: 'p1', title: 'Page', parentId: null, deletedAt: 1 }], 'p1');
  void collectRestoreTargetIds([{ id: 'p1', title: 'Page', parentId: null, deletedAt: 1 }], 'p1');
  void searchWorkspacePages([doc], 'Hello');
  const table: TableData = createTableData({ rows: 2, columns: 2 });
  const rect: TableRect = { rowStart: 0, rowEnd: 1, columnStart: 0, columnEnd: 1 };
  const merged = mergeTableCells(table, rect);
  void unmergeTableRange(merged, rect);
  void unmergeTableCell(merged, merged.rows[0]!.id, merged.columns[0]!.id);
  const element = new NobitaEditorElement();
  defineNobitaEditor('public-api-editor');
  void element;
  void icon.plus;
  void htmlToBlocks('<p>Hello</p>');
  void plainTextToBlocks('Hello');
  void readClipboardPayload;
  void blocksToMarkdown(doc);
  void markdownToBlocks('Hello');
  void (null as NobitaChangeDetail | null);
  void (null as NobitaPageOpenDetail | null);
  void (null as unknown as typeof Menu);
  void editor;
}

export function connectPeer(host: NobitaEditorElement, adapter: import('@nobita-editor/core').CollaborationAdapter) {
  const options: NobitaOptions = {collaboration:adapter};
  host.collaboration = options.collaboration;
  return host.editor?.setCollaboration(adapter);
}

const addWidget: NobitaExtension = host => {
  // @ts-expect-error - extension authors do not need internal DOM or controller methods
  host.registerView;
  return host.registerCustomBlock('custom:widget', block => block.id);
};
const reactProps: ReactProps = { extensions: [installContents, addWidget] };
const liteProps: LiteReactProps = reactProps;
void liteProps;
