# @nobita-editor/react

A React wrapper around the Nobita web component. React manages the host and its props. Nobita renders the editable blocks inside the shadow root. The wrapper depends on `@nobita-editor/core` and `@nobita-editor/element`, and requires the host to supply React 18 or later.

## Use a controlled document

```tsx
import { useRef, useState } from 'react';
import { createDoc } from '@nobita-editor/core';
import { NobitaEditor, type NobitaReactHandle } from '@nobita-editor/react';

export function Notes() {
  const [doc, setDoc] = useState(() => createDoc({ title: 'Notes' }));
  const editor = useRef<NobitaReactHandle>(null);

  return (
    <>
      <button onClick={() => editor.current?.focus()}>Focus notes</button>
      <NobitaEditor ref={editor} doc={doc} onChange={setDoc} theme="auto" />
    </>
  );
}
```

`onChange(doc, { source })` receives the current document. The ref also exposes `getDoc()`, `getMarkdown()`, `undo()` and `redo()`. Use the `readonly` prop for a read-only view. See the [public API](https://github.com/TommyKammy/Nobita/blob/main/docs/public-api.md) for the remaining props and handle methods.

For controlled editing, pass the `Doc` from `onChange` straight back to the component. Returning its exact compact JSON also preserves undo and selection, with an extra serialization cost. Treat a distinct object or reformatted JSON as a document replacement.

## Load table and database views on demand

```tsx
import { NobitaEditor, type NobitaExtension } from '@nobita-editor/react/lite';
import { registerTableOfContents } from '@nobita-editor/element/table-of-contents';

const extensions: readonly NobitaExtension[] = [
  registerTableOfContents,
  editor => editor.registerCustomBlock('custom:ticket', block => 'Ticket ' + block.id),
];

export function Note() {
  return <NobitaEditor extensions={extensions} />;
}
```

Use ESM code splitting and serve all chunks. The lite component registers `<nobita-editor-lite>` and leaves the full `<nobita-editor>` tag available. A failed view import offers a retry. Importing the imperative `@nobita-editor/element/lite` entry alone registers neither tag.

Both React entries accept the same props. Keep the extensions array stable across renders. Each installer returns a disposer, and changing the list or unmounting runs the disposers in reverse order. Use the renderer's `AbortSignal` for resources tied to a single block's DOM. React 19 supports initial `dictionary` and `virtualize` properties on the custom element. Remount to change those settings.
