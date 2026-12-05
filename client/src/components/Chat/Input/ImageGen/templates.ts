import { Image, Megaphone, Package, Presentation, Share2, Ticket } from 'lucide-react';
import type { BrandKit } from 'librechat-data-provider';
import type { TemplateItem } from '@librechat/client';
import type { LucideIcon } from 'lucide-react';

/** Replaced with the active brand kit's colours, or dropped when none is set. */
const BRAND_PLACEHOLDER = '{{brand}}';

export interface ImageTemplate extends TemplateItem {
  icon: LucideIcon;
  prompt: string;
  size: string;
  style: string;
}

/**
 * Six starting points instead of a blank prompt. Each one sets the prompt, the
 * aspect ratio and the style together, because a poster in 1:1 or a logo in
 * photo style is a template that has to be undone before it helps.
 */
export const IMAGE_TEMPLATES: ImageTemplate[] = [
  {
    id: 'poster',
    title: 'com_ui_image_template_poster_title',
    description: 'com_ui_image_template_poster_desc',
    icon: Megaphone,
    prompt:
      'A vertical event poster with a bold headline area at the top and clear space at the bottom for details. {{brand}}',
    size: '2:3',
    style: 'illustration',
  },
  {
    id: 'logo',
    title: 'com_ui_image_template_logo_title',
    description: 'com_ui_image_template_logo_desc',
    icon: Ticket,
    prompt:
      'A flat vector logo mark on a plain background, simple geometric shapes, no text or lettering. {{brand}}',
    size: '1:1',
    style: 'logo',
  },
  {
    id: 'product',
    title: 'com_ui_image_template_product_title',
    description: 'com_ui_image_template_product_desc',
    icon: Package,
    prompt:
      'A studio product photograph on a seamless background with soft shadow and even lighting. {{brand}}',
    size: '1:1',
    style: 'photo',
  },
  {
    id: 'social',
    title: 'com_ui_image_template_social_title',
    description: 'com_ui_image_template_social_desc',
    icon: Share2,
    prompt:
      'A square social media post with a strong central subject and generous margins for a caption. {{brand}}',
    size: '1:1',
    style: '3d',
  },
  {
    id: 'invitation',
    title: 'com_ui_image_template_invitation_title',
    description: 'com_ui_image_template_invitation_desc',
    icon: Image,
    prompt:
      'An elegant invitation card with a decorative border, centred empty space for the wording, and a calm background. {{brand}}',
    size: '2:3',
    style: 'illustration',
  },
  {
    id: 'thumbnail',
    title: 'com_ui_image_template_thumbnail_title',
    description: 'com_ui_image_template_thumbnail_desc',
    icon: Presentation,
    prompt:
      'A bold video thumbnail with one clear subject on the right and high-contrast empty space on the left for a title. {{brand}}',
    size: '16:9',
    style: '3d',
  },
];

/**
 * Turns a template plus the account's brand kit into the form state the dialog
 * submits. The kit line is dropped rather than left as a placeholder when the
 * account has not customised anything, so the shipped identity stays implicit.
 */
export function applyTemplate(
  template: ImageTemplate,
  kit: BrandKit | null,
): { prompt: string; size: string; style: string } {
  const brand =
    kit == null
      ? ''
      : `Use the brand colours ${kit.colors.primary} for the main shapes, ${kit.colors.accent} for the accent and ${kit.colors.surface} as the background.`;
  const prompt = template.prompt
    .replace(BRAND_PLACEHOLDER, brand)
    .replace(/\s+/g, ' ')
    .trim();

  return { prompt, size: template.size, style: template.style };
}
