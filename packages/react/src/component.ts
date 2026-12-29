import {
  createElement,
  forwardRef,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
} from 'react';
import type { CSSProperties } from 'react';
import type {
  NobitaEditorElement,
  NobitaExtension,
  ImageUploadHandler,
  MentionProvider,
  NobitaChangeDetail,
  NobitaOptions,
  NobitaTheme,
  PageProvider,
} from '@nobita-editor/element';
import type { Doc, EditorSelection, PageInfo } from '@nobita-editor/core';

export interface NobitaReactHandle<Host extends NobitaEditorElement = NobitaEditorElement> {
  readonly element: Host | null;
  focus(): void;
  getDoc(): Doc | null;
  getMarkdown(): string;
  getJSON(): string;
  setDoc(doc: Doc | string): void;
  insertPageLink(page: PageInfo, options?: { afterBlockId?: string }): string | null;
  insertInlinePageLink(page: PageInfo): boolean;
  refreshPageLinks(): void;
  refreshDatabases(): void;
  undo(): boolean;
  redo(): boolean;
}

export interface NobitaEditorProps extends Pick<NobitaOptions, 'collaboration' | 'databaseProvider' | 'resolveDatabase' | 'onRelationSync' | 'virtualize' | 'allowedBlockTypes' | 'dictionary' | 'sanitizeMediaUrl' | 'onBlockedMediaUrl'> {
  doc?: Doc | string;
  /** Installed per editor and disposed in reverse order when the list changes or on unmount. */
  extensions?: readonly NobitaExtension[];
  readonly?: boolean;
  theme?: NobitaTheme;
  placeholder?: string;
  minHeight?: string;
  className?: string;
  style?: CSSProperties;
  onChange?: (doc: Doc, meta: { source: string }) => void;
  onSelectionChange?: (selection: EditorSelection | null) => void;
  mentionProvider?: MentionProvider;
  pageProvider?: PageProvider;
  uploadImage?: ImageUploadHandler;
  onOpenPage?: (pageId: string) => void;
  resolvePage?: (pageId: string) => PageInfo | null;
}

// Both entry points share the same effects and ref semantics. Only the selected
// custom element constructor is a runtime import in the entry module.
export function createReactEditor<Host extends NobitaEditorElement>(tag: string, Element: new () => Host) {
  if (typeof customElements !== 'undefined' && !customElements.get(tag)) {
    customElements.define(tag, Element);
  }

  return forwardRef<NobitaReactHandle<Host>, NobitaEditorProps>(function NobitaEditor(props, ref) {
    const hostRef = useRef<Host | null>(null);
    const callbacks = useRef(props);
    const emitted = useRef<Doc | null>(null);

    // Publish callbacks from committed renders only, before applying a new doc.
    useLayoutEffect(() => { callbacks.current = props; });

    // React 18 serializes array props on custom elements as attributes.
    useLayoutEffect(() => {
      const editor = hostRef.current?.editor;
      if (editor) editor.allowedBlockTypes = props.allowedBlockTypes;
    }, [props.allowedBlockTypes]);

    // Apply policy before the document, including the first controlled render.
    useLayoutEffect(() => {
      const element = hostRef.current;
      if (!element) return;
      element.onBlockedMediaUrl = props.onBlockedMediaUrl;
      element.sanitizeMediaUrl = props.sanitizeMediaUrl;
    }, [props.onBlockedMediaUrl, props.sanitizeMediaUrl]);

    useLayoutEffect(() => {
      const editor = hostRef.current?.editor;
      if (!editor || !props.extensions) return;
      const disposers: (() => void)[] = [];
      const dispose = () => {
        for (const remove of disposers.reverse()) remove();
      };
      try {
        for (const install of props.extensions) disposers.push(install(editor));
      } catch (error) {
        dispose();
        throw error;
      }
      return dispose;
    }, [props.extensions]);

    useLayoutEffect(() => {
      const element = hostRef.current;
      const doc = props.doc;
      if (!element || doc === undefined) return;
      // A controlled JSON echo would otherwise replace the doc and clear history.
      // Doc values already have the identity fast path in the element setter.
      if (typeof doc === 'string' && emitted.current === element.doc && doc === element.getJSON()) return;
      element.doc = doc;
    }, [props.doc]);

    useLayoutEffect(() => {
      const element = hostRef.current;
      if (!element) return;
      element.collaboration = props.collaboration;
      // Layout cleanups run before the next document prop is applied.
      return () => {
        element.collaboration = null;
      };
    }, [props.collaboration]);

    useLayoutEffect(() => {
      const element = hostRef.current;
      if (!element) return;
      element.setTheme(props.theme ?? 'light');
    }, [props.theme]);

    useLayoutEffect(() => {
      const element = hostRef.current;
      if (!element) return;
      element.setReadonly(props.readonly ?? false);
    }, [props.readonly]);

    useLayoutEffect(() => {
      const element = hostRef.current;
      if (!element) return;
      element.mentionProvider = props.mentionProvider;
    }, [props.mentionProvider]);

    useLayoutEffect(() => {
      const element = hostRef.current;
      if (!element) return;
      element.pageProvider = props.pageProvider;
    }, [props.pageProvider]);

    useLayoutEffect(() => {
      const element = hostRef.current;
      if (!element) return;
      element.databaseProvider = props.databaseProvider;
      element.onRelationSync = props.onRelationSync;
    }, [props.databaseProvider, props.onRelationSync]);

    useLayoutEffect(() => {
      const element = hostRef.current;
      if (!element || element.resolveDatabase === props.resolveDatabase) return;
      element.resolveDatabase = props.resolveDatabase;
      element.editor?.refreshDatabases();
    }, [props.resolveDatabase]);

    useLayoutEffect(() => {
      const element = hostRef.current;
      if (!element) return;
      element.uploadImage = props.uploadImage;
    }, [props.uploadImage]);

    useLayoutEffect(() => {
      const element = hostRef.current;
      if (!element) return;
      element.onOpenPage = props.onOpenPage;
    }, [props.onOpenPage]);

    useLayoutEffect(() => {
      const element = hostRef.current;
      if (!element) return;
      element.resolvePage = props.resolvePage;
    }, [props.resolvePage]);

    useLayoutEffect(() => {
      const element = hostRef.current;
      if (!element) return;
      const handleChange = (event: Event): void => {
        const detail = (event as CustomEvent<NobitaChangeDetail>).detail;
        emitted.current = detail.doc;
        callbacks.current.onChange?.(detail.doc, { source: detail.source });
      };
      const handleSelection = (event: Event): void => {
        const detail = (event as CustomEvent<{ selection: EditorSelection | null }>).detail;
        callbacks.current.onSelectionChange?.(detail.selection);
      };
      element.addEventListener('nobita-change', handleChange);
      element.addEventListener('nobita-selection', handleSelection);
      return () => {
        element.removeEventListener('nobita-change', handleChange);
        element.removeEventListener('nobita-selection', handleSelection);
      };
    }, []);

    useImperativeHandle(
      ref,
      () => ({
        get element() {
          return hostRef.current;
        },
        focus: () => hostRef.current?.focus(),
        getDoc: () => hostRef.current?.doc ?? null,
        getMarkdown: () => hostRef.current?.getMarkdown() ?? '',
        getJSON: () => hostRef.current?.getJSON() ?? '',
        setDoc: (doc: Doc | string) => {
          if (hostRef.current) hostRef.current.doc = doc;
        },
        insertPageLink: (page: PageInfo, options?: { afterBlockId?: string }) =>
          hostRef.current?.insertPageLink(page, options) ?? null,
        insertInlinePageLink: (page: PageInfo) =>
          hostRef.current?.insertInlinePageLink(page) ?? false,
        refreshDatabases: () => hostRef.current?.editor?.refreshDatabases(),
        refreshPageLinks: () => hostRef.current?.refreshPageLinks(),
        undo: () => hostRef.current?.undo() ?? false,
        redo: () => hostRef.current?.redo() ?? false,
      }),
      []
    );

    const style = {
      display: 'block',
      ...(props.minHeight ? { '--nb-min-height': props.minHeight } : {}),
      ...(props.style ?? {}),
    } as CSSProperties;

    return createElement(tag, {
      ref: hostRef,
      ...(props.virtualize !== undefined && { virtualize: props.virtualize }),
      ...(props.dictionary && { dictionary: props.dictionary }),
      ...(props.className ? { class: props.className } : {}),
      ...(props.placeholder !== undefined ? { placeholder: props.placeholder } : {}),
      style,
    });
  });
}
