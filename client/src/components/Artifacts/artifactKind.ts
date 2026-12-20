import type { TranslationKeys } from '~/hooks';
import type { Artifact } from '~/common';

/** New keys pending their translation.json entries; keeps `useLocalize` typed. */
export const pendingArtifactLabel = (key: string): TranslationKeys => key as TranslationKeys;

/** Local classification helpers for artifact preview selection. */
export function isImageArtifact(artifact: Artifact | null | undefined): boolean {
  if (!artifact) {
    return false;
  }
  if ((artifact.type ?? '').toLowerCase().startsWith('image/')) {
    return true;
  }
  const content = (artifact.content ?? '').trim();
  return (
    /^data:image\//i.test(content) ||
    /^https?:\/\/\S+\.(png|jpe?g|gif|webp|svg)(\?|#|$)/i.test(content)
  );
}

export function isMarkdownArtifact(artifact: Artifact | null | undefined): boolean {
  const type = (artifact?.type ?? '').toLowerCase();
  return type === 'text/markdown' || type === 'text/md';
}

/** Normalizes artifact image content (data URI, URL, raw SVG, or base64). */
export function imageSourceFromArtifact(artifact: Artifact): string | null {
  const content = (artifact.content ?? '').trim();
  if (content.length === 0) {
    return null;
  }
  if (/^(data:|https?:|blob:|\/)/i.test(content)) {
    return content;
  }
  if (content.startsWith('<svg') || content.startsWith('<?xml')) {
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(content)}`;
  }
  const type = (artifact.type ?? '').toLowerCase();
  const mime = type.startsWith('image/') ? type : 'image/png';
  return `data:${mime};base64,${content}`;
}
