import { NobitaLiteEditorElement } from '@nobita-editor/element/lite';
import { createReactEditor, type NobitaReactHandle as ReactHandle } from './component.js';

export type NobitaReactHandle = ReactHandle<NobitaLiteEditorElement>;
export type { NobitaEditorProps } from './component.js';
export type { NobitaExtension, NobitaExtensionHost } from '@nobita-editor/element/lite';

export const NobitaEditor = createReactEditor('nobita-editor-lite', NobitaLiteEditorElement);
