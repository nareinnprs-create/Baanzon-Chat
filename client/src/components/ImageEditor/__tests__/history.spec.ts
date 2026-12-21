import type { ImageEditHistoryEdit, ImageEditResponse } from '../types';
import { flattenHistory, mergeHistoryFromResponse } from '../state';

const historyEdit = (overrides: Partial<ImageEditHistoryEdit> = {}): ImageEditHistoryEdit => ({
  id: 'edit-1',
  operation: 'inpaint',
  prompt: 'add a hat',
  createdAt: '2026-01-01T00:00:00.000Z',
  images: [
    { fileId: 'f1', url: '/images/u1/f1.png', mime: 'image/png' },
    { fileId: 'f2', url: '/images/u1/f2.png', mime: 'image/png' },
  ],
  ...overrides,
});

describe('image editor history helpers', () => {
  it('flattens edits into one gallery item per image', () => {
    const items = flattenHistory([historyEdit()]);
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({
      key: 'edit-1-0',
      editId: 'edit-1',
      operation: 'inpaint',
      prompt: 'add a hat',
      image: { url: '/images/u1/f1.png' },
    });
    expect(items[1].key).toBe('edit-1-1');
  });

  it('skips images without a url', () => {
    const items = flattenHistory([
      historyEdit({
        images: [
          { url: '', mime: 'image/png' },
          { url: '/a.png', mime: 'image/png' },
        ],
      }),
    ]);
    expect(items).toHaveLength(1);
    expect(items[0].image.url).toBe('/a.png');
  });

  it('merges a response into history and de-duplicates by url', () => {
    const current = [
      historyEdit(),
      historyEdit({ id: 'edit-2', images: [{ url: '/images/u1/new.png', mime: 'image/png' }] }),
    ];
    const response: ImageEditResponse = {
      operation: 'variation',
      prompt: 'make it blue',
      revisedPrompt: 'revised',
      seed: 12,
      model: 'gpt-image-1',
      provider: 'openai',
      images: [
        {
          fileId: 'f3',
          url: '/images/u1/new.png',
          mime: 'image/png',
          bytes: 100,
          width: 64,
          height: 64,
          seed: 12,
          revisedPrompt: 'revised',
        },
      ],
    };
    const merged = mergeHistoryFromResponse(current, response);
    expect(merged).toHaveLength(2);
    expect(merged[0]).toMatchObject({
      operation: 'variation',
      prompt: 'make it blue',
      seed: 12,
      model: 'gpt-image-1',
      images: [{ fileId: 'f3', url: '/images/u1/new.png', width: 64, height: 64 }],
    });
    expect(merged[1].id).toBe('edit-1');
  });
});
