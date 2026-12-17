import {
  duplicateBlockTree,
  flattenBlocks,
  runsLength,
  sliceRuns,
} from '@nobita/core';
import type { Block, EditorSelection, Point } from '@nobita/core';

export interface BlockRange {
  flat: Block[];
  start: Point;
  end: Point;
  startIndex: number;
  endIndex: number;
}

/** Resolve both endpoints once and return them in document order. */
export function blockRange(
  blocks: readonly Block[],
  { anchor, focus }: EditorSelection
): BlockRange | null {
  const flat = flattenBlocks(blocks);
  const a = flat.findIndex(block => block.id === anchor.blockId);
  const b = anchor.blockId === focus.blockId ? a : flat.findIndex(block => block.id === focus.blockId);
  if (a < 0 || b < 0) return null;
  return a < b || (a === b && anchor.offset <= focus.offset)
    ? { flat, start: anchor, end: focus, startIndex: a, endIndex: b }
    : { flat, start: focus, end: anchor, startIndex: b, endIndex: a };
}

/** Slice a selection into clipboard-ready blocks, keeping partial first/last runs. */
export function selectionBlocks(
  blocks: readonly Block[],
  selection: EditorSelection
): Block[] {
  const range = blockRange(blocks, selection);
  if (!range) return [];
  const { flat, start, end, startIndex, endIndex } = range;
  const partial = (block: Block, from: number, to: number): Block => {
    const copy = duplicateBlockTree(block);
    return { ...copy, text: sliceRuns(block.text, from, to), children: [] };
  };
  if (startIndex === endIndex) {
    const block = flat[startIndex];
    return block ? [partial(block, start.offset, end.offset)] : [];
  }
  const out: Block[] = [];
  const first = flat[startIndex];
  if (first) out.push(partial(first, start.offset, runsLength(first.text)));
  for (let index = startIndex + 1; index < endIndex; index += 1) {
    const block = flat[index];
    if (block) out.push(duplicateBlockTree(block));
  }
  const last = flat[endIndex];
  if (last) out.push(partial(last, 0, end.offset));
  return out;
}
