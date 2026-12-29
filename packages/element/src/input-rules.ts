import {
  applyMarkPatch, atomicRangeAt, createBlock, insertBlockRelative, insertTextAt, matchBlockMarkdown,
  matchInlineMarkdown, plainText, runsLength, setBlockType, sliceRuns, type BlockType, type Block, type Doc,
} from '@nobita-editor/core';
import { replaceBlockText } from './selection.js';

export function isSlashPosition(before: string, offset: number): boolean {
  if (offset === 0) return true;
  const previous = before[offset - 1];
  return previous === ' ' || previous === '\n' || previous === '\t';
}

// Offsets are UTF-16 units. Honor tokens before falling back to a grapheme.
let graphemes: Intl.Segmenter | undefined;

export function deletionRange(block: Block, offset: number, backward: boolean, type: string) {
  const index = backward ? offset - 1 : offset;
  if (index < 0 || index >= runsLength(block.text)) return null;
  const atomic = atomicRangeAt(block.text, index);
  if (atomic) return { start: atomic.start, end: atomic.end, merge: true };
  const text = plainText(block.text);
  if (!type.startsWith('deleteContent')) {
    const part = backward ? text.slice(0, offset) : text.slice(offset);
    const match = type.startsWith('deleteWord')
      ? (backward ? /(?:[\p{L}\p{N}_]+|[^\p{L}\p{N}\s_]+)\s*$/u : /^\s*(?:[\p{L}\p{N}_]+|[^\p{L}\p{N}\s_]+)/u)
      : (backward ? /[^\n]+$/u : /^[^\n]+/u);
    const length = part.match(match)?.[0].length ?? 0;
    if (length) {
      const from = backward ? offset - length : offset;
      return { start: from, end: from + length, merge: false };
    }
  }
  const segment = (graphemes ??= new Intl.Segmenter()).segment(text).containing(index)!;
  return { start: segment.index, end: segment.index + segment.segment.length, merge: true };
}

/** Resolve a space-triggered Markdown shortcut without touching the mounted selection. */
export function markdownShortcut(doc: Doc, block: Block, offset: number, before: string, allows: (type: BlockType) => boolean) {
  const blockMatch = offset === before.length && matchBlockMarkdown(before + ' ');
  if (blockMatch && allows(blockMatch.type)) {
    doc = setBlockType(doc, block.id, blockMatch.type, blockMatch.props);
    doc = replaceBlockText(doc, block.id, []);
    let blockId = block.id;
    if (blockMatch.type === 'divider') {
      const paragraph = createBlock('paragraph');
      doc = insertBlockRelative(doc, blockId, paragraph, 'after');
      blockId = paragraph.id;
    }
    return { doc, caret: { blockId, offset: 0 }, inline: false };
  }
  const inline = matchInlineMarkdown(before);
  if (!inline || inline.end !== offset) return null;
  const runs = [
    ...sliceRuns(block.text, 0, inline.start),
    { text: inline.text, marks: inline.marks },
    ...sliceRuns(block.text, inline.end, runsLength(block.text)),
  ];
  const at = inline.start + inline.text.length;
  return {
    doc: replaceBlockText(doc, block.id, insertTextAt(runs, at, ' ')),
    caret: { blockId: block.id, offset: at + 1 },
    inline: true,
  };
}

/** Only newly typed or confirmed Japanese text can trigger a preceding bold span. */
export function japaneseBold(runs: Block['text'], start: number, end: number) {
  const text = plainText(runs);
  const trigger = /(?<!\*)\*\*([^*\n]+)\*\*(?=[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}、。！？「」])/gu;
  const prefix = text.slice(0, end);
  let match;
  do {
    match = trigger.exec(prefix);
    if (!match) return null;
  } while (trigger.lastIndex < start);
  const open = match.index;
  const close = trigger.lastIndex - 2;
  const span = sliceRuns(runs, open, close + 2);
  if (span.some(r => r.marks?.mention || r.marks?.page || r.marks?.code)) return null;
  return applyMarkPatch([
    ...sliceRuns(runs, 0, open),
    ...sliceRuns(runs, open + 2, close),
    ...sliceRuns(runs, close + 2, text.length),
  ], open, close - 2, { bold: true });
}
