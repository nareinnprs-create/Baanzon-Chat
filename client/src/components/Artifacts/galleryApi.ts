import { apiBaseUrl, request } from 'librechat-data-provider';

export interface ArtifactGalleryEntry {
  id: string;
  artifactId: string;
  title: string;
  type: string;
  language: string | null;
  authorName: string;
  authorId: string;
  remixes: number;
  publishedAt: string | null;
  preview?: string;
  content?: string;
}

const galleryBase = () => `${apiBaseUrl()}/api/artifacts/gallery`;

export const artifactGalleryApi = {
  list: (params?: { search?: string; type?: string }) => {
    const query = new URLSearchParams();
    if (params?.search) query.set('search', params.search);
    if (params?.type) query.set('type', params.type);
    const suffix = query.toString() ? `?${query.toString()}` : '';
    return request.get<{ items: ArtifactGalleryEntry[] }>(`${galleryBase()}${suffix}`);
  },
  get: (entryId: string) =>
    request.get<{ entry: ArtifactGalleryEntry }>(
      `${galleryBase()}/${encodeURIComponent(entryId)}`,
    ),
  publish: (artifactId: string) =>
    request.post<{ entry: ArtifactGalleryEntry }>(
      `${apiBaseUrl()}/api/artifacts/${encodeURIComponent(artifactId)}/publish`,
      {},
    ),
  unpublish: (artifactId: string) =>
    request.delete<{ unpublished: boolean }>(
      `${apiBaseUrl()}/api/artifacts/${encodeURIComponent(artifactId)}/publish`,
    ),
  remix: (entryId: string, title?: string) =>
    request.post<{ artifact: { id: string; title: string }; remixedFrom: string }>(
      `${galleryBase()}/${encodeURIComponent(entryId)}/remix`,
      title ? { title } : {},
    ),
};
