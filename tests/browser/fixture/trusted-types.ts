import { createEditor, icon } from '@nobita-editor/element';

const container = document.querySelector<HTMLElement>('#editor')!;
const violations: string[] = [];
document.addEventListener('securitypolicyviolation', event => {
  violations.push(`${event.effectiveDirective}: ${event.sample}`);
});

let editor: ReturnType<typeof createEditor>;
const mount = () => {
  editor = createEditor(container, {
    pageProvider: {
      search: () => [{ id: 'roadmap', title: 'Roadmap', icon: '<b>🗺️</b>' }],
    },
  });
  editor.registerSlashBlock({
    id: 'ticket',
    label: 'Ticket <draft>',
    create: () => ({ id: 'ticket', type: 'custom:ticket', text: [], props: {}, children: [] }),
  });
  editor.registerCustomBlock('custom:ticket', () => {
    const card = document.createElement('p');
    card.textContent = 'Ticket preview';
    return card;
  });
};

Object.assign(window, {
  trustedTypesFixture: {
    mount,
    destroy: () => editor.destroy(),
    get editor() { return editor; },
    icon,
    violations,
  },
});
mount();
