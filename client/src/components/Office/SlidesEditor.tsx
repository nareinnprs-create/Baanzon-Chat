import { useState } from 'react';
import { Button, Input, Textarea } from '@librechat/client';
import { ArrowDown, ArrowUp, Copy, Plus, Trash2 } from 'lucide-react';
import type { Slide, SlideLayout, SlidesContent } from './types';
import { addSlide, duplicateSlide, moveSlide, removeSlide, updateSlide } from './slides';
import { OFFICE_LABELS as L, useOfficeLocalize } from './labels';
import { cn } from '~/utils';

export interface SlidesEditorProps {
  content: SlidesContent;
  onChange: (next: SlidesContent) => void;
}

const LAYOUT_LABELS: Array<{ layout: SlideLayout; label: keyof typeof L }> = [
  { layout: 'title', label: 'slideLayoutTitle' },
  { layout: 'bullets', label: 'slideLayoutBullets' },
  { layout: 'section', label: 'slideLayoutSection' },
  { layout: 'image', label: 'slideLayoutImage' },
];

function SlidePreview({ slide }: { slide: Slide }) {
  const t = useOfficeLocalize();
  const bullets = slide.bullets.map((item) => item.trim()).filter((item) => item.length > 0);
  const imageUrl = slide.image?.url?.trim() ?? '';
  const centered = slide.layout === 'title' || slide.layout === 'section';

  return (
    <section aria-label={t(L.slidePreviewLabel)} className="flex flex-col gap-2">
      <h3 className="text-xs font-medium text-text-secondary">{t(L.slidePreviewLabel)}</h3>
      <div
        className={cn(
          'flex aspect-video w-full flex-col overflow-hidden rounded-xl border border-border-medium bg-surface-secondary p-4 shadow-sm sm:p-6',
          centered ? 'items-center justify-center text-center' : 'items-stretch gap-3',
        )}
      >
        {slide.layout === 'image' ? (
          <>
            <h4 className="truncate text-base font-semibold text-text-primary sm:text-xl">
              {slide.title}
            </h4>
            <div className="flex min-h-0 flex-1 gap-3">
              <ul className="flex min-w-0 flex-1 list-disc flex-col gap-1 overflow-hidden pl-4 text-xs text-text-primary sm:text-sm">
                {bullets.map((bullet, index) => (
                  <li key={index}>{bullet}</li>
                ))}
              </ul>
              <div className="flex w-1/2 items-center justify-center overflow-hidden rounded-lg bg-surface-tertiary">
                {imageUrl ? (
                  <img
                    src={imageUrl}
                    alt={slide.image?.alt || t(L.blockPreviewAlt)}
                    className="max-h-full max-w-full object-contain"
                  />
                ) : null}
              </div>
            </div>
          </>
        ) : (
          <>
            <h4
              className={cn(
                'text-text-primary',
                centered ? 'text-lg font-bold sm:text-2xl' : 'text-base font-semibold sm:text-xl',
              )}
            >
              {slide.title}
            </h4>
            {bullets.length > 0 && centered ? (
              <p className="mt-2 text-xs text-text-secondary sm:text-sm">{bullets.join(' · ')}</p>
            ) : null}
            {bullets.length > 0 && !centered ? (
              <ul className="mt-1 flex list-disc flex-col gap-1 overflow-hidden pl-4 text-xs text-text-primary sm:text-sm">
                {bullets.map((bullet, index) => (
                  <li key={index}>{bullet}</li>
                ))}
              </ul>
            ) : null}
          </>
        )}
      </div>
      {slide.notes ? (
        <p className="whitespace-pre-wrap text-xs text-text-secondary">{slide.notes}</p>
      ) : null}
    </section>
  );
}

/**
 * Slide deck editor: a slide rail with add/reorder/duplicate/delete controls,
 * per-slide layout/title/bullets/notes/image fields and a live 16:9 preview.
 */
export default function SlidesEditor({ content, onChange }: SlidesEditorProps) {
  const t = useOfficeLocalize();
  const [selectedId, setSelectedId] = useState<string | null>(content.slides[0]?.id ?? null);
  const activeSlide =
    content.slides.find((slide) => slide.id === selectedId) ?? content.slides[0] ?? null;

  const handleAdd = () => {
    const next = addSlide(content);
    onChange(next);
    setSelectedId(next.slides[next.slides.length - 1]?.id ?? null);
  };

  const handleDuplicate = (slideId: string) => {
    const next = duplicateSlide(content, slideId);
    onChange(next);
    const originalIndex = content.slides.findIndex((slide) => slide.id === slideId);
    setSelectedId(next.slides[originalIndex + 1]?.id ?? slideId);
  };

  const handleDelete = (slideId: string) => {
    const next = removeSlide(content, slideId);
    onChange(next);
    if (selectedId === slideId) {
      setSelectedId(next.slides[0]?.id ?? null);
    }
  };

  return (
    <div className="grid gap-4 lg:grid-cols-[15rem_minmax(0,1fr)]">
      <aside aria-label={t(L.tabSlides)} className="flex flex-col gap-2">
        <Button type="button" variant="outline" size="sm" onClick={handleAdd}>
          <Plus className="size-3.5" aria-hidden="true" />
          {t(L.slidesAdd)}
        </Button>
        {content.slides.length > 0 ? (
          <ol className="flex flex-col gap-2">
            {content.slides.map((slide, index) => {
              const selected = activeSlide?.id === slide.id;
              const label = t(L.slideLabel, { 0: index + 1 });
              return (
                <li
                  key={slide.id}
                  aria-current={selected ? 'true' : undefined}
                  className={cn(
                    'flex flex-col gap-1 rounded-lg border p-2',
                    selected
                      ? 'border-border-heavy bg-surface-tertiary'
                      : 'border-border-light bg-surface-primary',
                  )}
                >
                  <button
                    type="button"
                    aria-label={label}
                    aria-pressed={selected}
                    onClick={() => setSelectedId(slide.id)}
                    className="flex flex-col items-start gap-0.5 rounded text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
                  >
                    <span className="text-xs font-semibold text-text-primary">{label}</span>
                    <span className="line-clamp-2 text-xs text-text-secondary">
                      {slide.title || '—'}
                    </span>
                  </button>
                  <div className="flex items-center gap-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={t(L.slideMoveUp)}
                      disabled={index === 0}
                      onClick={() => onChange(moveSlide(content, slide.id, 'up'))}
                    >
                      <ArrowUp className="size-3.5" aria-hidden="true" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={t(L.slideMoveDown)}
                      disabled={index === content.slides.length - 1}
                      onClick={() => onChange(moveSlide(content, slide.id, 'down'))}
                    >
                      <ArrowDown className="size-3.5" aria-hidden="true" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={t(L.slideDuplicate)}
                      onClick={() => handleDuplicate(slide.id)}
                    >
                      <Copy className="size-3.5" aria-hidden="true" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={t(L.slideDelete)}
                      onClick={() => handleDelete(slide.id)}
                    >
                      <Trash2 className="size-3.5" aria-hidden="true" />
                    </Button>
                  </div>
                </li>
              );
            })}
          </ol>
        ) : null}
      </aside>

      {activeSlide == null ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-border-light bg-surface-secondary p-8 text-center text-sm text-text-secondary">
          <p>{t(L.slidesEmpty)}</p>
          <Button type="button" variant="outline" size="sm" onClick={handleAdd}>
            <Plus className="size-3.5" aria-hidden="true" />
            {t(L.slidesAdd)}
          </Button>
        </div>
      ) : (
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <div className="flex flex-col gap-3">
            <label className="flex flex-col gap-1 text-xs text-text-secondary">
              {t(L.slideLayoutLabel)}
              <select
                aria-label={t(L.slideLayoutLabel)}
                value={activeSlide.layout}
                onChange={(event) =>
                  onChange(
                    updateSlide(content, activeSlide.id, {
                      layout: event.target.value as SlideLayout,
                    }),
                  )
                }
                className="h-9 rounded-lg border border-border-light bg-surface-primary px-2 text-sm text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
              >
                {LAYOUT_LABELS.map((item) => (
                  <option key={item.layout} value={item.layout}>
                    {t(L[item.label])}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-xs text-text-secondary">
              {t(L.slideTitleLabel)}
              <Input
                aria-label={t(L.slideTitleLabel)}
                value={activeSlide.title}
                onChange={(event) =>
                  onChange(updateSlide(content, activeSlide.id, { title: event.target.value }))
                }
              />
            </label>
            <label className="flex flex-col gap-1 text-xs text-text-secondary">
              {t(L.slideBulletsLabel)}
              <Textarea
                aria-label={t(L.slideBulletsLabel)}
                value={activeSlide.bullets.join('\n')}
                rows={5}
                onChange={(event) =>
                  onChange(
                    updateSlide(content, activeSlide.id, {
                      bullets: event.target.value.split('\n'),
                    }),
                  )
                }
              />
            </label>
            <label className="flex flex-col gap-1 text-xs text-text-secondary">
              {t(L.slideNotesLabel)}
              <Textarea
                aria-label={t(L.slideNotesLabel)}
                value={activeSlide.notes ?? ''}
                rows={3}
                onChange={(event) =>
                  onChange(updateSlide(content, activeSlide.id, { notes: event.target.value }))
                }
              />
            </label>
            {activeSlide.layout === 'image' ? (
              <div className="grid gap-2 sm:grid-cols-2">
                <label className="flex flex-col gap-1 text-xs text-text-secondary sm:col-span-2">
                  {t(L.slideImageUrlLabel)}
                  <Input
                    aria-label={t(L.slideImageUrlLabel)}
                    value={activeSlide.image?.url ?? ''}
                    placeholder="https://... or data:image/..."
                    onChange={(event) =>
                      onChange(
                        updateSlide(content, activeSlide.id, {
                          image: event.target.value
                            ? { url: event.target.value, alt: activeSlide.image?.alt ?? '' }
                            : null,
                        }),
                      )
                    }
                  />
                </label>
                <label className="flex flex-col gap-1 text-xs text-text-secondary">
                  {t(L.slideImageAltLabel)}
                  <Input
                    aria-label={t(L.slideImageAltLabel)}
                    value={activeSlide.image?.alt ?? ''}
                    onChange={(event) =>
                      onChange(
                        updateSlide(content, activeSlide.id, {
                          image: activeSlide.image
                            ? { ...activeSlide.image, alt: event.target.value }
                            : null,
                        }),
                      )
                    }
                  />
                </label>
              </div>
            ) : null}
          </div>
          <SlidePreview slide={activeSlide} />
        </div>
      )}
    </div>
  );
}
