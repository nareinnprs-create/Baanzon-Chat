import type { DocBlock, DocBlockType, DocContent } from './types';
import { nextEntityId } from './model';

export function createDocBlock(type: DocBlockType, id: string): DocBlock {
  switch (type) {
    case 'heading':
      return { id, type, text: '', level: 1 };
    case 'list':
      return { id, type, text: '', items: [''], ordered: false };
    case 'code':
      return { id, type, text: '', language: '' };
    case 'table':
      return {
        id,
        type,
        text: '',
        rows: [
          ['', ''],
          ['', ''],
        ],
      };
    case 'image':
      return { id, type, text: '', url: '', alt: '', caption: '' };
    case 'link':
      return { id, type, text: '', url: '' };
    case 'paragraph':
    default:
      return { id, type: 'paragraph', text: '' };
  }
}

export function addDocBlock(content: DocContent, type: DocBlockType): DocContent {
  const id = nextEntityId(
    'block',
    content.blocks.map((block) => block.id),
  );
  return { ...content, blocks: [...content.blocks, createDocBlock(type, id)] };
}

export function updateDocBlock(
  content: DocContent,
  blockId: string,
  patch: Partial<DocBlock>,
): DocContent {
  return {
    ...content,
    blocks: content.blocks.map((block) =>
      block.id === blockId ? { ...block, ...patch, id: block.id } : block,
    ),
  };
}

export function moveDocBlock(
  content: DocContent,
  blockId: string,
  direction: 'up' | 'down',
): DocContent {
  const index = content.blocks.findIndex((block) => block.id === blockId);
  if (index === -1) {
    return content;
  }
  const target = direction === 'up' ? index - 1 : index + 1;
  if (target < 0 || target >= content.blocks.length) {
    return content;
  }
  const blocks = [...content.blocks];
  const [moved] = blocks.splice(index, 1);
  blocks.splice(target, 0, moved);
  return { ...content, blocks };
}

export function removeDocBlock(content: DocContent, blockId: string): DocContent {
  return { ...content, blocks: content.blocks.filter((block) => block.id !== blockId) };
}

export function duplicateDocBlock(content: DocContent, blockId: string): DocContent {
  const index = content.blocks.findIndex((block) => block.id === blockId);
  if (index === -1) {
    return content;
  }
  const id = nextEntityId(
    'block',
    content.blocks.map((block) => block.id),
  );
  const source = content.blocks[index];
  const clone: DocBlock = {
    ...source,
    id,
    ...(source.items ? { items: [...source.items] } : {}),
    ...(source.rows ? { rows: source.rows.map((row) => [...row]) } : {}),
  };
  const blocks = [...content.blocks];
  blocks.splice(index + 1, 0, clone);
  return { ...content, blocks };
}

/**
 * Converts paragraph text starting with a markdown marker into the matching
 * block type (`# ` heading, `- ` bullet list, `1. ` numbered list, ``` code).
 * Returns the block unchanged when no shortcut applies.
 */
export function applyMarkdownShortcut(block: DocBlock, rawText: string): DocBlock {
  if (block.type !== 'paragraph') {
    return { ...block, text: rawText };
  }
  if (rawText.startsWith('```')) {
    return { ...block, type: 'code', text: rawText.slice(3).replace(/^\s+/, ''), language: '' };
  }
  const headingMatch = /^(#{1,3})\s([\s\S]*)$/.exec(rawText);
  if (headingMatch) {
    const level = headingMatch[1].length as 1 | 2 | 3;
    return { ...block, type: 'heading', level, text: headingMatch[2] };
  }
  const bulletMatch = /^[-*]\s([\s\S]*)$/.exec(rawText);
  if (bulletMatch) {
    return { ...block, type: 'list', ordered: false, text: '', items: [bulletMatch[1]] };
  }
  const orderedMatch = /^(\d+)[.)]\s([\s\S]*)$/.exec(rawText);
  if (orderedMatch) {
    return { ...block, type: 'list', ordered: true, text: '', items: [orderedMatch[2]] };
  }
  return { ...block, text: rawText };
}

export function updateTableCell(
  block: DocBlock,
  rowIndex: number,
  colIndex: number,
  value: string,
): DocBlock {
  const rows = (block.rows ?? [['']]).map((row) => [...row]);
  if (!rows[rowIndex]) {
    return block;
  }
  rows[rowIndex][colIndex] = value;
  return { ...block, rows };
}

export function addTableRow(block: DocBlock): DocBlock {
  const rows = (block.rows ?? [['']]).map((row) => [...row]);
  const width = Math.max(1, rows[0]?.length ?? 1);
  rows.push(Array.from({ length: width }, () => ''));
  return { ...block, rows };
}

export function addTableColumn(block: DocBlock): DocBlock {
  const rows = (block.rows ?? [['']]).map((row) => [...row, '']);
  return { ...block, rows: rows.length > 0 ? rows : [['', '']] };
}

export function removeTableRow(block: DocBlock, rowIndex: number): DocBlock {
  const rows = (block.rows ?? [['']]).map((row) => [...row]);
  if (rows.length <= 1) {
    return {
      ...block,
      rows: [Array.from({ length: Math.max(1, rows[0]?.length ?? 1) }, () => '')],
    };
  }
  rows.splice(rowIndex, 1);
  return { ...block, rows };
}

export function removeTableColumn(block: DocBlock, colIndex: number): DocBlock {
  const rows = (block.rows ?? [['']]).map((row) =>
    row.filter((_cell, index) => index !== colIndex),
  );
  const width = rows[0]?.length ?? 0;
  if (width === 0) {
    return { ...block, rows: rows.map(() => ['']) };
  }
  return { ...block, rows };
}
