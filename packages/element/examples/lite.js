import { createEditor } from '@nobita-editor/element/lite';

const people = [{ id: 'alice', label: 'Alice' }];
export const editor = createEditor(document.querySelector('main'), {
  mentionProvider: {
    search: query => people.filter(person => person.label.toLowerCase().includes(query.toLowerCase())),
  },
});
