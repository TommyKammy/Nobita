# Markdown compatibility for code

Nobita uses variable-length backtick delimiters in `editor.getMarkdown()` and
`blocksToMarkdown(doc)`. A host that saves Markdown should test its preview
and published article separately. In [issue #61](https://github.com/TommyKammy/Nobita/issues/61),
both examples survived a Markdown round trip, yet the viewer closed the code
early. Keep [Nobita JSON](../README.md#compatibility-and-data-ownership) when
you need to preserve the entire document.

## Delimiter rules

Let `n` be the longest run of consecutive backticks in the code, or zero if
there are none. Nobita emits the same number of backticks on both sides.

| Form | Nobita output | What the viewer must recognize |
| --- | --- | --- |
| [Fenced code block](https://spec.commonmark.org/0.31.2/#fenced-code-blocks) | `max(3, n + 1)` backticks, with the language after the opening fence | A closing line uses **at least** the opening length and the same fence character. Only spaces or tabs may follow it. Keep shorter runs and Markdown syntax inside the block literal. |
| [Inline code span](https://spec.commonmark.org/0.31.2/#code-spans) | `n + 1` backticks | A closing run must be **exactly** as long as the opening run. Match whole runs, including when a longer run contains a shorter one. |

For inline code that starts or ends with a backtick, Nobita adds a space on
each side inside the delimiters. It does the same for text with spaces at
both ends unless the text consists entirely of spaces. When decoding, remove
one space from each end only if both are present and the content contains a
non-space character. Trimming all whitespace can change the code.

## Examples

### Backticks inside a code block

Create a `code` block with language `text` and three lines containing
`手順`, three backticks, and `# 確認用`. Follow it with the paragraph `注意事項`.
The exported Markdown is

~~~~markdown
````text
手順
```
# 確認用
````

注意事項
~~~~

The viewer should show one code block with all three lines, followed by one
ordinary paragraph. The three backticks remain visible. No heading appears.

### Backtick inside inline code

Apply the code mark to all three characters of `` A`B `` in a paragraph.
The exported Markdown is

~~~~markdown
``A`B``
~~~~

The paragraph should contain a single code span with the text `` A`B ``.
No delimiter characters should appear outside that span.

## Test your integration

Copy [markdown-code.json](fixtures/markdown-code.json) into your test suite.
The file is a UTF-8 array. Each case has an `id`, a version-1 Nobita `doc`,
the exact `markdown` string including the final LF, and an ordered `rendered`
array. Each rendered block records its HTML tag, full text and the text of
each descendant `code` element. Checking both text and code spans catches
misplaced delimiters even when the paragraph still looks readable.

1. If you embed the editor, load `doc` with `editor.setDoc()` and compare
   `editor.getMarkdown()` with `markdown` byte for byte.
2. Feed `markdown` directly to each host renderer. This step also works
   without installing Nobita. Wait for rendering to finish and select the
   container that holds just the article body.
3. Compare the result with `rendered` using deep equality. The following
   browser test uses `container` for the article body and `example` for
   the current JSON case.

```js
function readBlocks(container) {
  return Array.from(container.children, block => {
    // Some renderers append one LF to the contents of a fenced block.
    const text = node => block.localName === 'pre'
      ? node.textContent.replace(/\n$/, '')
      : node.textContent;
    return {
      tag: block.localName,
      text: text(block),
      code: Array.from(block.querySelectorAll('code'), text),
    };
  });
}

expect(readBlocks(container)).toEqual(example.rendered);
```

Adapt the selectors if your viewer adds copy buttons or highlighting wrappers.
Preserve block order, code boundaries and literal text. The
[core tests](../packages/core/test/markdown.test.ts) check the Markdown and
parsed blocks. The [browser tests](../tests/browser/markdown-compatibility.spec.ts)
check Nobita's HTML after reimport. Run the host checks against the actual
preview and reader views, which may use a different parser.
