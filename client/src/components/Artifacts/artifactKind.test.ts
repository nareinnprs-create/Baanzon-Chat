import type { Artifact } from '~/common';
import { imageSourceFromArtifact, isImageArtifact, isMarkdownArtifact } from './artifactKind';

const makeArtifact = (overrides: Partial<Artifact> = {}): Artifact => ({
  id: 'artifact-1',
  lastUpdateTime: 0,
  ...overrides,
});

describe('artifactKind', () => {
  it('detects markdown artifacts by MIME type', () => {
    expect(isMarkdownArtifact(makeArtifact({ type: 'text/markdown' }))).toBe(true);
    expect(isMarkdownArtifact(makeArtifact({ type: 'text/md' }))).toBe(true);
    expect(isMarkdownArtifact(makeArtifact({ type: 'text/html' }))).toBe(false);
  });

  it('detects image artifacts by MIME type or content', () => {
    expect(isImageArtifact(makeArtifact({ type: 'image/png' }))).toBe(true);
    expect(isImageArtifact(makeArtifact({ content: 'data:image/jpeg;base64,AAAA' }))).toBe(true);
    expect(isImageArtifact(makeArtifact({ content: 'https://example.com/photo.png' }))).toBe(true);
    expect(isImageArtifact(makeArtifact({ type: 'text/html', content: '<h1>Hi</h1>' }))).toBe(
      false,
    );
  });

  it('normalizes image content into a renderable source', () => {
    expect(imageSourceFromArtifact(makeArtifact({ type: 'image/png', content: 'AAAA' }))).toBe(
      'data:image/png;base64,AAAA',
    );
    expect(
      imageSourceFromArtifact(
        makeArtifact({
          type: 'image/svg+xml',
          content: '<svg xmlns="http://www.w3.org/2000/svg" />',
        }),
      ),
    ).toMatch(/^data:image\/svg\+xml;charset=utf-8,/);
    expect(imageSourceFromArtifact(makeArtifact({ type: 'image/png', content: '  ' }))).toBeNull();
  });
});
