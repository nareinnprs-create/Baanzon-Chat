import { useId } from 'react';
import { Button, Input, Textarea } from '@librechat/client';
import {
  ArrowDown,
  ArrowUp,
  Code2,
  Copy,
  Heading1,
  Image as ImageIcon,
  Link2,
  List,
  Pilcrow,
  Plus,
  Table2,
  Trash2,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { DocBlock, DocBlockType, DocContent } from './types';
import {
  addDocBlock,
  addTableColumn,
  addTableRow,
  applyMarkdownShortcut,
  duplicateDocBlock,
  moveDocBlock,
  removeDocBlock,
  removeTableColumn,
  removeTableRow,
  updateDocBlock,
  updateTableCell,
} from './docBlocks';
import { OFFICE_LABELS as L, useOfficeLocalize } from './labels';
import { cn } from '~/utils';

export interface DocsEditorProps {
  content: DocContent;
  onChange: (next: DocContent) => void;
}

const BLOCK_TYPES: Array<{ type: DocBlockType; label: keyof typeof L; Icon: LucideIcon }> = [
  { type: 'heading', label: 'blockHeading', Icon: Heading1 },
  { type: 'paragraph', label: 'blockParagraph', Icon: Pilcrow },
  { type: 'list', label: 'blockList', Icon: List },
  { type: 'code', label: 'blockCode', Icon: Code2 },
  { type: 'table', label: 'blockTable', Icon: Table2 },
  { type: 'image', label: 'blockImage', Icon: ImageIcon },
  { type: 'link', label: 'blockLink', Icon: Link2 },
];

const BLOCK_LABEL_KEYS: Record<DocBlockType, keyof typeof L> = {
  heading: 'blockHeading',
  paragraph: 'blockParagraph',
  list: 'blockList',
  code: 'blockCode',
  table: 'blockTable',
  image: 'blockImage',
  link: 'blockLink',
};

function TableBlockEditor({
  block,
  onChange,
}: {
  block: DocBlock;
  onChange: (next: DocBlock) => void;
}) {
  const t = useOfficeLocalize();
  const rows = block.rows && block.rows.length > 0 ? block.rows : [['']];
  const columnCount = Math.max(
    1,
    rows.reduce((max, row) => Math.max(max, row.length), 0),
  );
  const cellLabel = (rowIndex: number, colIndex: number) =>
    t(L.tableCellLabel, { 0: rowIndex + 1, 1: colIndex + 1 });

  return (
    <div className="flex flex-col gap-2">
      <p className="text-xs text-text-secondary">{t(L.tableHeaderNote)}</p>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[20rem] border-collapse text-sm">
          <thead>
            <tr>
              {Array.from({ length: columnCount }, (_unused, colIndex) => (
                <th key={colIndex} className="border border-border-light p-1">
                  <div className="flex items-center gap-1">
                    <Input
                      aria-label={cellLabel(0, colIndex)}
                      value={rows[0]?.[colIndex] ?? ''}
                      onChange={(event) =>
                        onChange(updateTableCell(block, 0, colIndex, event.target.value))
                      }
                      className="min-w-24 font-semibold"
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`${t(L.tableRemoveColumn)} ${colIndex + 1}`}
                      onClick={() => onChange(removeTableColumn(block, colIndex))}
                    >
                      <Trash2 className="size-3.5" aria-hidden="true" />
                    </Button>
                  </div>
                </th>
              ))}
              <th className="w-10 border border-border-light p-1" aria-hidden="true" />
            </tr>
          </thead>
          <tbody>
            {rows.slice(1).map((row, bodyRowIndex) => {
              const rowIndex = bodyRowIndex + 1;
              return (
                <tr key={rowIndex}>
                  {Array.from({ length: columnCount }, (_unused, colIndex) => (
                    <td key={colIndex} className="border border-border-light p-1">
                      <Input
                        aria-label={cellLabel(rowIndex, colIndex)}
                        value={row[colIndex] ?? ''}
                        onChange={(event) =>
                          onChange(updateTableCell(block, rowIndex, colIndex, event.target.value))
                        }
                        className="min-w-24"
                      />
                    </td>
                  ))}
                  <td className="border border-border-light p-1 text-center">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`${t(L.tableRemoveRow)} ${rowIndex + 1}`}
                      onClick={() => onChange(removeTableRow(block, rowIndex))}
                    >
                      <Trash2 className="size-3.5" aria-hidden="true" />
                    </Button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => onChange(addTableRow(block))}
        >
          <Plus className="size-3.5" aria-hidden="true" />
          {t(L.tableAddRow)}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => onChange(addTableColumn(block))}
        >
          <Plus className="size-3.5" aria-hidden="true" />
          {t(L.tableAddColumn)}
        </Button>
      </div>
    </div>
  );
}

function BlockBody({ block, onChange }: { block: DocBlock; onChange: (next: DocBlock) => void }) {
  const t = useOfficeLocalize();
  const fieldId = useId();

  if (block.type === 'heading') {
    const level = block.level ?? 1;
    return (
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <label className="flex min-w-0 flex-1 flex-col gap-1 text-xs text-text-secondary">
          {t(L.blockHeadingTextLabel)}
          <Input
            aria-label={t(L.blockHeadingTextLabel)}
            value={block.text}
            onChange={(event) => onChange({ ...block, text: event.target.value })}
            className={cn(
              'font-semibold',
              level === 1 && 'text-lg',
              level === 2 && 'text-base',
              level === 3 && 'text-sm',
            )}
          />
        </label>
        <label
          htmlFor={`${fieldId}-level`}
          className="flex w-28 flex-col gap-1 text-xs text-text-secondary"
        >
          {t(L.blockLevelLabel)}
          <select
            id={`${fieldId}-level`}
            aria-label={t(L.blockLevelLabel)}
            value={level}
            onChange={(event) =>
              onChange({ ...block, level: Number(event.target.value) as 1 | 2 | 3 })
            }
            className="h-9 rounded-lg border border-border-light bg-surface-primary px-2 text-sm text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
          >
            {([1, 2, 3] as const).map((value) => (
              <option key={value} value={value}>
                {`H${value}`}
              </option>
            ))}
          </select>
        </label>
      </div>
    );
  }

  if (block.type === 'paragraph') {
    return (
      <label className="flex flex-col gap-1 text-xs text-text-secondary">
        {t(L.blockTextLabel)}
        <Textarea
          aria-label={t(L.blockTextLabel)}
          value={block.text}
          rows={3}
          onChange={(event) => onChange(applyMarkdownShortcut(block, event.target.value))}
          className="min-h-20"
        />
      </label>
    );
  }

  if (block.type === 'list') {
    const items = block.items ?? [];
    return (
      <div className="flex flex-col gap-2">
        <label className="flex w-fit items-center gap-2 text-xs text-text-secondary">
          <input
            type="checkbox"
            checked={block.ordered === true}
            onChange={(event) => onChange({ ...block, ordered: event.target.checked })}
            aria-label={t(L.blockOrderedLabel)}
            className="size-4"
          />
          {t(L.blockOrderedLabel)}
        </label>
        <label className="flex flex-col gap-1 text-xs text-text-secondary">
          {t(L.blockItemsLabel)}
          <Textarea
            aria-label={t(L.blockItemsLabel)}
            value={items.join('\n')}
            rows={Math.min(8, Math.max(2, items.length))}
            onChange={(event) => onChange({ ...block, items: event.target.value.split('\n') })}
          />
        </label>
      </div>
    );
  }

  if (block.type === 'code') {
    return (
      <div className="flex flex-col gap-2">
        <label className="flex w-40 flex-col gap-1 text-xs text-text-secondary">
          {t(L.blockLanguageLabel)}
          <Input
            aria-label={t(L.blockLanguageLabel)}
            value={block.language ?? ''}
            onChange={(event) => onChange({ ...block, language: event.target.value })}
          />
        </label>
        <label className="flex flex-col gap-1 text-xs text-text-secondary">
          {t(L.blockCodeLabel)}
          <Textarea
            aria-label={t(L.blockCodeLabel)}
            value={block.text}
            rows={5}
            onChange={(event) => onChange({ ...block, text: event.target.value })}
            className="font-mono text-xs"
          />
        </label>
      </div>
    );
  }

  if (block.type === 'table') {
    return <TableBlockEditor block={block} onChange={onChange} />;
  }

  if (block.type === 'image') {
    return (
      <div className="flex flex-col gap-2">
        <label className="flex flex-col gap-1 text-xs text-text-secondary">
          {t(L.blockUrlLabel)}
          <Input
            aria-label={t(L.blockUrlLabel)}
            value={block.url ?? ''}
            placeholder={t(L.blockImageUrlPlaceholder)}
            onChange={(event) => onChange({ ...block, url: event.target.value })}
          />
        </label>
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-xs text-text-secondary">
            {t(L.blockAltLabel)}
            <Input
              aria-label={t(L.blockAltLabel)}
              value={block.alt ?? ''}
              onChange={(event) => onChange({ ...block, alt: event.target.value })}
            />
          </label>
          <label className="flex flex-col gap-1 text-xs text-text-secondary">
            {t(L.blockCaptionLabel)}
            <Input
              aria-label={t(L.blockCaptionLabel)}
              value={block.caption ?? ''}
              onChange={(event) => onChange({ ...block, caption: event.target.value })}
            />
          </label>
        </div>
        {block.url ? (
          <img
            src={block.url}
            alt={block.alt || t(L.blockPreviewAlt)}
            className="max-h-48 max-w-full rounded-lg border border-border-light object-contain"
          />
        ) : null}
      </div>
    );
  }

  return (
    <div className="grid gap-2 sm:grid-cols-2">
      <label className="flex flex-col gap-1 text-xs text-text-secondary">
        {t(L.blockLinkTextLabel)}
        <Input
          aria-label={t(L.blockLinkTextLabel)}
          value={block.text}
          onChange={(event) => onChange({ ...block, text: event.target.value })}
        />
      </label>
      <label className="flex flex-col gap-1 text-xs text-text-secondary">
        {t(L.blockUrlLabel)}
        <Input
          aria-label={t(L.blockUrlLabel)}
          value={block.url ?? ''}
          placeholder={t(L.blockUrlPlaceholder)}
          onChange={(event) => onChange({ ...block, url: event.target.value })}
        />
      </label>
    </div>
  );
}

/**
 * Block editor for documents: add any supported block type, reorder or remove
 * blocks, edit each block's fields, and convert paragraphs via markdown-ish
 * shortcuts (#, -, 1., ```).
 */
export default function DocsEditor({ content, onChange }: DocsEditorProps) {
  const t = useOfficeLocalize();

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <p className="text-xs text-text-secondary">{t(L.markdownHint)}</p>
        <div
          role="group"
          aria-label={t(L.docsAddBlock)}
          className="flex flex-wrap items-center gap-2"
        >
          {BLOCK_TYPES.map(({ type, label, Icon }) => (
            <Button
              key={type}
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onChange(addDocBlock(content, type))}
            >
              <Icon className="size-3.5" aria-hidden="true" />
              {t(L[label])}
            </Button>
          ))}
        </div>
      </div>

      {content.blocks.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border-light bg-surface-secondary p-6 text-center text-sm text-text-secondary">
          {t(L.docsEmpty)}
        </div>
      ) : (
        <ol className="flex flex-col gap-3">
          {content.blocks.map((block, index) => {
            const blockLabel = t(L.blockLabel, { 0: index + 1 });
            const typeLabel = t(L[BLOCK_LABEL_KEYS[block.type]]);
            return (
              <li key={block.id}>
                <section
                  aria-label={blockLabel}
                  className="flex flex-col gap-3 rounded-xl border border-border-light bg-surface-primary p-3 sm:p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-2 text-xs font-medium text-text-secondary">
                      <span className="rounded-md bg-surface-tertiary px-2 py-0.5">
                        {blockLabel}
                      </span>
                      {typeLabel}
                    </span>
                    <div className="flex items-center gap-1">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={t(L.moveUp)}
                        disabled={index === 0}
                        onClick={() => onChange(moveDocBlock(content, block.id, 'up'))}
                      >
                        <ArrowUp className="size-4" aria-hidden="true" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={t(L.moveDown)}
                        disabled={index === content.blocks.length - 1}
                        onClick={() => onChange(moveDocBlock(content, block.id, 'down'))}
                      >
                        <ArrowDown className="size-4" aria-hidden="true" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={t(L.blockDuplicate)}
                        onClick={() => onChange(duplicateDocBlock(content, block.id))}
                      >
                        <Copy className="size-4" aria-hidden="true" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={t(L.remove)}
                        onClick={() => onChange(removeDocBlock(content, block.id))}
                      >
                        <Trash2 className="size-4" aria-hidden="true" />
                      </Button>
                    </div>
                  </div>
                  <BlockBody
                    block={block}
                    onChange={(next) => onChange(updateDocBlock(content, block.id, next))}
                  />
                </section>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
