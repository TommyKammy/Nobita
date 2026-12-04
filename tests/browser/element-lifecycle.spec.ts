import { expect, test } from '@playwright/test';
import { openFixture } from './helpers';

test('preserves the live editor, selection and history across synchronous moves', async ({ page }) => {
  await openFixture(page);
  const result = await page.evaluate(async () => {
    const host = window.__host;
    const editor = host.editor!;
    const store = editor.store;
    store.update(doc => ({ ...doc, title: 'Edited' }));
    editor.focus('b2', 2);
    const selection = store.selection;
    let readyEvents = 0;
    host.addEventListener('nobita-ready', () => readyEvents++);

    const wrapper = document.createElement('section');
    host.before(wrapper);
    wrapper.replaceChildren(host);
    host.remove();
    wrapper.appendChild(host);
    await Promise.resolve();

    const current = host.editor!;
    const selectionAfterMove = current.store.selection;
    current.undo();
    const undoneTitle = current.doc.title;
    current.redo();
    return {
      sameEditor: current === editor,
      sameStore: current.store === store,
      selection,
      selectionAfterMove,
      readyEvents,
      undoneTitle,
      redoneTitle: current.doc.title,
    };
  });

  const point = { blockId: 'b2', offset: 2 };
  expect(result).toEqual({
    sameEditor: true,
    sameStore: true,
    selection: { anchor: point, focus: point },
    selectionAfterMove: { anchor: point, focus: point },
    readyEvents: 0,
    undoneTitle: '',
    redoneTitle: 'Edited',
  });
});

test('destroys a detached editor in a microtask and restores its document on remount', async ({ page }) => {
  await openFixture(page);
  const result = await page.evaluate(async () => {
    const host = window.__host;
    const parent = host.parentElement!;
    const editor = host.editor!;
    editor.store.update(doc => ({ ...doc, title: 'Before detach' }));
    host.remove();
    const liveDuringRemoval = host.editor === editor;
    await Promise.resolve();
    const disposed = host.editor === null && host.shadowRoot!.childElementCount === 0;
    const savedTitle = host.doc?.title;

    parent.appendChild(host);
    return {
      liveDuringRemoval,
      disposed,
      savedTitle,
      newEditor: host.editor !== editor,
      restoredTitle: host.editor?.doc.title,
      restoredHistory: host.editor?.store.canUndo,
    };
  });

  expect(result).toEqual({
    liveDuringRemoval: true,
    disposed: true,
    savedTitle: 'Before detach',
    newEditor: true,
    restoredTitle: 'Before detach',
    restoredHistory: false,
  });
});
