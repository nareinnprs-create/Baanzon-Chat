import type { Slide, SlideLayout, SlidesContent } from './types';
import { nextEntityId } from './model';

export function createSlide(id: string, layout: SlideLayout = 'bullets'): Slide {
  return {
    id,
    layout,
    title: '',
    bullets: [''],
    notes: '',
    image: null,
  };
}

export function addSlide(content: SlidesContent, layout: SlideLayout = 'bullets'): SlidesContent {
  const id = nextEntityId(
    'slide',
    content.slides.map((slide) => slide.id),
  );
  return { ...content, slides: [...content.slides, createSlide(id, layout)] };
}

export function updateSlide(
  content: SlidesContent,
  slideId: string,
  patch: Partial<Slide>,
): SlidesContent {
  return {
    ...content,
    slides: content.slides.map((slide) =>
      slide.id === slideId ? { ...slide, ...patch, id: slide.id } : slide,
    ),
  };
}

export function moveSlide(
  content: SlidesContent,
  slideId: string,
  direction: 'up' | 'down',
): SlidesContent {
  const index = content.slides.findIndex((slide) => slide.id === slideId);
  if (index === -1) {
    return content;
  }
  const target = direction === 'up' ? index - 1 : index + 1;
  if (target < 0 || target >= content.slides.length) {
    return content;
  }
  const slides = [...content.slides];
  const [moved] = slides.splice(index, 1);
  slides.splice(target, 0, moved);
  return { ...content, slides };
}

export function duplicateSlide(content: SlidesContent, slideId: string): SlidesContent {
  const index = content.slides.findIndex((slide) => slide.id === slideId);
  if (index === -1) {
    return content;
  }
  const id = nextEntityId(
    'slide',
    content.slides.map((slide) => slide.id),
  );
  const source = content.slides[index];
  const clone: Slide = {
    ...source,
    id,
    bullets: [...source.bullets],
    image: source.image ? { ...source.image } : null,
  };
  const slides = [...content.slides];
  slides.splice(index + 1, 0, clone);
  return { ...content, slides };
}

export function removeSlide(content: SlidesContent, slideId: string): SlidesContent {
  return { ...content, slides: content.slides.filter((slide) => slide.id !== slideId) };
}
