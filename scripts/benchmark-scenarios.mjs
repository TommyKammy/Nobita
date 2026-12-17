// Report these separately from the strict, same-ID update budget.
export async function measureScenarios(page, stats) {
  const times = await page.evaluate(async () => {
    const host = window.__host;
    const root = host.shadowRoot;
    const body = root.querySelector('.nb-body');
    const times = {};
    const measure = (name, action) => {
      body.getBoundingClientRect();
      const start = performance.now();
      action();
      body.getBoundingClientRect();
      (times[name] ??= []).push(performance.now() - start);
    };
    const input = (inputType, data = null) =>
      body.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType, data }));
    const paragraphs = count => Array.from({ length: count }, (_, i) => ({
      id: 'p' + i, type: 'paragraph', text: [{ text: 'Line ' + i }],
    }));
    const columns = Array.from({ length: 4 }, (_, i) => ({ id: 'c' + i, name: 'Column ' + i, type: 'text' }));
    const rows = Array.from({ length: 200 }, (_, i) => ({
      id: 'r' + i, cells: Object.fromEntries(columns.map(c => [c.id, { text: 'Row ' + i }])),
    }));
    const nested = paragraphs(50).map(p => ({
      ...p, children: paragraphs(5).map(c => ({ ...c, id: p.id + '-' + c.id })),
    }));
    const load = blocks => { host.doc = { version: 1, id: 'bench', title: '', blocks }; };
    window.scrollTo(0, 0);
    for (let i = 0; i < 15; i++) {
      await new Promise(requestAnimationFrame);
      measure('DB 200x4', () => load([{ id: 'd', type: 'database', props: {
        database: { variant: 'database', columns, rows },
      } }]));
      if (!root.querySelector('.nb-db-rich-text')) throw new Error('Missing DB');
      measure('nested 50x5', () => load(nested));
      load(paragraphs(100));
      host.editor.focus('p0', 1);
      const texts = root.querySelectorAll('.nb-text');
      root.getSelection().setBaseAndExtent(texts[0].firstChild, 1, texts[99].firstChild, 1);
      host.editor.selectionChanged();
      measure('delete across 100', () => input('deleteContentBackward'));
      if (host.doc.blocks.length !== 1) throw new Error('Range deletion failed');
      load(paragraphs(1000));
      measure('beforeprint 1000', () => window.dispatchEvent(new Event('beforeprint')));
      if (body.querySelectorAll('.nb-block').length !== 1000) throw new Error('Incomplete print');
      window.dispatchEvent(new Event('afterprint'));
    }
    const { setupPeers } = await import('/peers.ts');
    await setupPeers();
    const peer = document.querySelector('#peer').shadowRoot.querySelector('.nb-text');
    for (let i = 0; i < 15; i++) {
      host.editor.focus('p', 0);
      measure('Yjs local + peer', () => input('insertText', 'x'));
      if (!peer.textContent.startsWith('x'.repeat(i + 1))) throw new Error('Missing peer input');
    }
    return times;
  });
  for (const [name, samples] of Object.entries(times)) console.log(name, 'p50/p95 ms', stats(samples));
}
