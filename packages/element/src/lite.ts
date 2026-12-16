import type { DeferredRenderers } from './block-view.js';
import { el } from './dom.js';
import { EditorBase, type NobitaOptions } from './editor.js';

export type { NobitaDictionary } from './dictionary.js';
export type { EditorBase as NobitaEditor, MentionItem, MentionProvider, NobitaOptions } from './editor.js';

// Only cache successful imports. The module loader coalesces concurrent requests.
const renderers: DeferredRenderers = {
  load(kind, host, id, ready) {
    const { t } = host;
    const placeholder = el('div', 'nb-custom');
    placeholder.contentEditable = 'false';
    placeholder.tabIndex = -1;
    placeholder.setAttribute('role', 'status');
    const retry = el('button', '', t('Retry'));
    retry.type = 'button';
    const load = async () => {
      if (retry.matches(':focus')) placeholder.focus();
      placeholder.textContent = t(kind === 'table' ? 'Loading table…' : 'Loading database…');
      try {
        if (kind === 'table') {
          renderers.table = (await import('./table-view.js')).SimpleTableView;
        } else {
          renderers.database = (await import('./database-view.js')).DatabaseView;
        }
      } catch {
        placeholder.textContent = t(kind === 'table' ? 'Could not load table.' : 'Could not load database.');
        placeholder.append(' ', retry);
        return;
      }
      const focused = placeholder.matches(':focus-within');
      ready();
      if (focused) host.focusBlock(id);
    };
    retry.addEventListener('click', load);
    void load();
    return placeholder;
  },
};

/** Mount without registering a custom element. Load rich block UIs on first render. */
export function createEditor(container: HTMLElement, options: NobitaOptions = {}): EditorBase {
  return new EditorBase(container, options, renderers);
}
