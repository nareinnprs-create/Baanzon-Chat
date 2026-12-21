export const EDIT_OPERATIONS = [
  'inpaint',
  'remove_object',
  'outpaint',
  'replace_background',
  'upscale',
  'variation',
] as const;
export type EditOperation = (typeof EDIT_OPERATIONS)[number];

export const EDIT_QUALITIES = ['auto', 'low', 'medium', 'high'] as const;
export type EditQuality = (typeof EDIT_QUALITIES)[number];

export const EDIT_SIZES = ['auto', '1:1', '3:2', '2:3', '16:9', '9:16'] as const;
export type EditSize = (typeof EDIT_SIZES)[number];

export const EDIT_COUNTS = [1, 2, 3, 4] as const;

export const MASK_OPERATIONS: ReadonlySet<EditOperation> = new Set(['inpaint', 'remove_object']);
export const PROMPT_REQUIRED_OPERATIONS: ReadonlySet<EditOperation> = new Set([
  'inpaint',
  'remove_object',
  'replace_background',
]);

export interface MaskPoint {
  x: number;
  y: number;
}

export type MaskTool = 'brush' | 'eraser' | 'rect';

export interface MaskStroke {
  tool: MaskTool;
  /** Brush diameter as a fraction of min(width, height). */
  size?: number;
  points: MaskPoint[];
}

export type ImageEditSource =
  | { kind: 'file'; fileId: string; url: string; name?: string }
  | { kind: 'data'; dataUrl: string; url: string; name?: string };

export interface ImageEditResultImage {
  fileId: string | null;
  url: string;
  mime: string;
  bytes: number;
  width: number | null;
  height: number | null;
  seed: number | null;
  revisedPrompt: string | null;
  model?: string;
  provider?: string;
}

export interface ImageEditResponse {
  operation: EditOperation;
  prompt: string;
  revisedPrompt: string | null;
  seed: number | null;
  model: string;
  provider: string;
  images: ImageEditResultImage[];
  usage?: { count: number; requested: number };
}

export interface ImageEditHistoryImage {
  fileId?: string;
  url: string;
  mime: string;
  bytes?: number;
  width?: number;
  height?: number;
  seed?: number | null;
  revisedPrompt?: string;
}

export interface ImageEditHistoryEdit {
  id: string;
  operation: EditOperation;
  prompt: string;
  revisedPrompt?: string | null;
  seed?: number | null;
  model?: string;
  provider?: string;
  createdAt?: string;
  images: ImageEditHistoryImage[];
}

export interface HistoryGalleryItem {
  key: string;
  editId: string;
  operation: EditOperation;
  prompt: string;
  createdAt?: string;
  image: ImageEditHistoryImage;
}

export interface ExistingImage {
  fileId: string;
  url: string;
  filename?: string;
  model?: string;
  createdAt?: string;
}

export interface UsageState {
  used: number;
  cap: number;
}

export interface EditImageButtonSource {
  url?: string;
  fileId?: string;
  file?: File;
}
