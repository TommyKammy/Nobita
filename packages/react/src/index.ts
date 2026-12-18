import { NobitaEditorElement } from '@nobita/element';
import { createReactEditor } from './component.js';

export type { NobitaReactHandle, NobitaEditorProps } from './component.js';
export type { NobitaExtension, NobitaExtensionHost } from '@nobita/element';

export const NobitaEditor = createReactEditor('nobita-editor', NobitaEditorElement);
