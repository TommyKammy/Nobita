# Nobita standalone

Open **index.html** in a modern desktop browser to try the editor. No server or package installation is required for this example. Use **Download JSON** to keep a copy of your note. Reloading the page clears the in-memory editor.

## Embed in a page

Copy `nobita.global.js` next to your HTML file. Put the script after the container.

```html
<div id="note"></div>
<script src="./nobita.global.js"></script>
<script>
  const editor = window.Nobita.createEditor(document.querySelector('#note'));
  editor.focus();
</script>
```

For an ES module application, serve the directory over HTTP(S) and use the following alternative.

```html
<div id="note"></div>
<script type="module">
  import { createEditor } from './nobita.js';
  import { ja } from './locales/ja.js';
  const editor = createEditor(document.querySelector('#note'), { dictionary: ja });
  editor.focus();
</script>
```

Both builds include styles, tables and databases. Use one build per page. Omit the dictionary import and option for English. Source maps are optional.

## Save and reopen

Read `editor.getJSON()` for a complete version-1 document. Pass that string back to `editor.setDoc(json)` to reopen it. The host owns storage and error handling. Preserve the original bytes if loading fails. Call `editor.destroy()` when removing the editor.

For collaboration, serve `nobita.collaboration.js` alongside the editor over HTTP(S). The host supplies a matching Yjs or Automerge adapter, the corresponding engine and a transport. The example uses local editing only.

[Public API](https://github.com/TommyKammy/Nobita/blob/main/docs/public-api.md) · [Changelog](CHANGELOG.md) · [MIT license](LICENSE)
