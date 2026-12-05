import { DEFAULT_BRAND_KIT } from 'librechat-data-provider';
import type { BrandKit } from 'librechat-data-provider';
import { applyTemplate, IMAGE_TEMPLATES } from './templates';

const kit: BrandKit = {
  ...DEFAULT_BRAND_KIT,
  colors: { primary: '#111111', accent: '#222222', surface: '#333333' },
};

describe('applyTemplate', () => {
  it('sets prompt, size and style together', () => {
    const logo = IMAGE_TEMPLATES.find((template) => template.id === 'logo');
    expect(logo).toBeDefined();

    const applied = applyTemplate(logo!, null);

    expect(applied.size).toBe('1:1');
    expect(applied.style).toBe('logo');
    expect(applied.prompt).toContain('flat vector logo');
  });

  it('injects the brand colours when a kit is active', () => {
    const poster = IMAGE_TEMPLATES.find((template) => template.id === 'poster');

    const applied = applyTemplate(poster!, kit);

    expect(applied.prompt).toContain('#111111');
    expect(applied.prompt).toContain('#222222');
    expect(applied.prompt).toContain('#333333');
    expect(applied.prompt).not.toContain('{{brand}}');
  });

  it('drops the placeholder instead of leaving a stray token', () => {
    const applied = applyTemplate(IMAGE_TEMPLATES[0], null);

    expect(applied.prompt).not.toContain('{{brand}}');
    expect(applied.prompt).not.toContain('  ');
  });

  it('ships six templates, each with a distinct id and a usable prompt', () => {
    expect(IMAGE_TEMPLATES).toHaveLength(6);
    expect(new Set(IMAGE_TEMPLATES.map((template) => template.id)).size).toBe(6);
    for (const template of IMAGE_TEMPLATES) {
      expect(applyTemplate(template, kit).prompt.length).toBeGreaterThan(20);
    }
  });
});
