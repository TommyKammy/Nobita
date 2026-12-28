import { NobitaEditorElement } from '@nobita-editor/element';
import { createReactEditor } from './component.js';

export type { NobitaReactHandle, NobitaEditorProps } from './component.js';
export type { NobitaExtension, NobitaExtensionHost } from '@nobita-editor/element';

export const NobitaEditor = createReactEditor('nobita-editor', NobitaEditorElement);
