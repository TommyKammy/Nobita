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
  const selected = new Set(flat.slice(startIndex, endIndex + 1));
  // Parents precede descendants. Consume each selected subtree once, skipping unrelated branches.
  const visit = (block: Block): Block => {
    selected.delete(block);
    const children = block.children.filter(child => selected.has(child)).map(visit);
    const from = block.id === start.blockId ? start.offset : 0;
    const to = block.id === end.blockId ? end.offset : runsLength(block.text);
    return { ...block, text: sliceRuns(block.text, from, to), children };
  };
  const result: Block[] = [];
  for (const block of selected) result.push(duplicateBlockTree(visit(block)));
  return result;
}
