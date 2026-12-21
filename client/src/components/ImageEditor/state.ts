import { atom } from 'jotai';
import type {
  EditOperation,
  EditQuality,
  EditSize,
  HistoryGalleryItem,
  ImageEditHistoryEdit,
  ImageEditResponse,
  ImageEditSource,
  MaskStroke,
  UsageState,
} from './types';

/** Feature-owned state for the Image Editor workspace and its embeddable dialog. */
export const imageEditSourceAtom = atom<ImageEditSource | null>(null);
export const imageEditOperationAtom = atom<EditOperation>('inpaint');
export const imageEditPromptAtom = atom('');
export const imageEditSizeAtom = atom<EditSize>('auto');
export const imageEditQualityAtom = atom<EditQuality>('auto');
export const imageEditCountAtom = atom<number>(1);
export const imageEditStrokesAtom = atom<MaskStroke[]>([]);
export const imageEditResultAtom = atom<ImageEditResponse | null>(null);
export const imageEditActiveIndexAtom = atom(0);
export const imageEditHistoryAtom = atom<ImageEditHistoryEdit[]>([]);
export const imageEditUsageAtom = atom<UsageState | null>(null);
export const imageEditOpenAtom = atom(false);
export const imageEditSeedAtom = atom<ImageEditSource | null>(null);

export function flattenHistory(edits: ImageEditHistoryEdit[]): HistoryGalleryItem[] {
  const items: HistoryGalleryItem[] = [];
  for (const edit of edits) {
    edit.images.forEach((image, index) => {
      if (!image?.url) {
        return;
      }
      items.push({
        key: `${edit.id}-${index}`,
        editId: edit.id,
        operation: edit.operation,
        prompt: edit.prompt,
        createdAt: edit.createdAt,
        image,
      });
    });
  }
  return items;
}

/** Adds a fresh edit response to the top of the history list, de-duplicating by URL. */
export function mergeHistoryFromResponse(
  current: ImageEditHistoryEdit[],
  response: ImageEditResponse,
): ImageEditHistoryEdit[] {
  const urls = new Set(response.images.map((image) => image.url));
  const filtered = current.filter((edit) => !edit.images.some((image) => urls.has(image.url)));
  const entry: ImageEditHistoryEdit = {
    id: `session-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    operation: response.operation,
    prompt: response.prompt,
    revisedPrompt: response.revisedPrompt,
    seed: response.seed,
    model: response.model,
    provider: response.provider,
    createdAt: new Date().toISOString(),
    images: response.images.map((image) => ({
      fileId: image.fileId ?? undefined,
      url: image.url,
      mime: image.mime,
      bytes: image.bytes,
      width: image.width ?? undefined,
      height: image.height ?? undefined,
      seed: image.seed,
      revisedPrompt: image.revisedPrompt ?? undefined,
    })),
  };
  return [entry, ...filtered];
}
