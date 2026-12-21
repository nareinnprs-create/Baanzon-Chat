import { Provider } from 'jotai';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ImageEditHistoryEdit, ImageEditResponse } from '../types';
import ImageEditorWorkspace from '../ImageEditorWorkspace';

jest.setTimeout(30000);

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));
jest.mock('~/hooks/AuthContext', () => ({
  useAuthContext: () => ({ token: 'tok-123' }),
}));
jest.mock('~/utils', () => ({
  cn: (...classes: Array<string | false | null | undefined>) => classes.filter(Boolean).join(' '),
}));
jest.mock('~/utils/imageIntent', () => ({
  fileToReferenceDataUri: jest.fn().mockResolvedValue('data:image/png;base64,AAAA'),
}));

const response = (body: unknown, ok = true, status = 200) =>
  ({
    ok,
    status,
    headers: { get: () => null },
    json: async () => body,
    blob: async () => new Blob(),
  }) as unknown as Response;

const historyEdit: ImageEditHistoryEdit = {
  id: 'edit-1',
  operation: 'inpaint',
  prompt: 'add a hat',
  createdAt: '2026-01-01T00:00:00.000Z',
  images: [{ fileId: 'hist-1', url: '/images/u1/hist.png', mime: 'image/png' }],
};

const editResponse: ImageEditResponse = {
  operation: 'variation',
  prompt: 'make it blue',
  revisedPrompt: 'make it blue. Create a variation.',
  seed: 99,
  model: 'gpt-image-1',
  provider: 'openai',
  images: [
    {
      fileId: 'out-1',
      url: '/images/u1/out.png',
      mime: 'image/png',
      bytes: 1234,
      width: 128,
      height: 96,
      seed: 99,
      revisedPrompt: 'make it blue. Create a variation.',
    },
  ],
  usage: { count: 1, requested: 1 },
};

function mockFetch(options: {
  history?: ImageEditHistoryEdit[];
  existing?: Array<{ fileId: string; url: string; filename: string }>;
  edit?: ImageEditResponse;
  editOk?: boolean;
  editError?: { message: string };
}) {
  const fetchMock = jest.fn((url: string, init?: RequestInit) => {
    const target = String(url);
    if (target.startsWith('/api/images/edit/history')) {
      return Promise.resolve(response({ edits: options.history ?? [] }));
    }
    if (target === '/api/images/generate/usage') {
      return Promise.resolve(response({ used: 1, cap: 5 }));
    }
    if (target.startsWith('/api/images?')) {
      return Promise.resolve(response({ images: options.existing ?? [] }));
    }
    if (target === '/api/images/edit' && init?.method === 'POST') {
      if (options.editOk === false) {
        return Promise.resolve(
          response(options.editError ?? { message: 'Daily image limit reached' }, false, 402),
        );
      }
      return Promise.resolve(response(options.edit ?? editResponse));
    }
    return Promise.resolve(response({}));
  });
  (global as { fetch?: unknown }).fetch = fetchMock;
  return fetchMock;
}

function renderWorkspace() {
  return render(
    <Provider>
      <ImageEditorWorkspace />
    </Provider>,
  );
}

const postBodies = (fetchMock: jest.Mock): Array<Record<string, unknown>> =>
  fetchMock.mock.calls
    .filter(([url, init]) => url === '/api/images/edit' && init?.method === 'POST')
    .map(([, init]) => JSON.parse(String(init.body)) as Record<string, unknown>);

describe('ImageEditorWorkspace', () => {
  beforeEach(() => {
    global.URL.createObjectURL = jest.fn(() => 'blob:test');
    global.URL.revokeObjectURL = jest.fn();
  });

  it('shows history and loads a history image as the source', async () => {
    mockFetch({ history: [historyEdit] });
    renderWorkspace();

    expect(screen.getByText('Image Editor')).toBeInTheDocument();
    const historyButton = await screen.findByRole('button', {
      name: 'Use as source: Inpaint',
    });
    fireEvent.click(historyButton);

    expect(await screen.findByRole('img', { name: 'Mask drawing canvas' })).toBeInTheDocument();
    expect(screen.getByText('Paint over the area you want to change.')).toBeInTheDocument();
    expect(screen.getByText('Daily image usage')).toBeInTheDocument();
  });

  it('validates prompt and mask, then generates a variation from an existing image', async () => {
    const fetchMock = mockFetch({
      existing: [{ fileId: 'f1', url: '/images/u1/f1.png', filename: 'f1.png' }],
    });
    renderWorkspace();

    const generate = screen.getByRole('button', { name: /Generate/ });
    expect(generate).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: /Choose existing/ }));
    const thumb = await screen.findByRole('img', { name: 'f1.png' });
    fireEvent.click(thumb.closest('button') as HTMLButtonElement);

    fireEvent.click(screen.getByRole('button', { name: /Generate/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Describe the edit you want first.');

    fireEvent.change(screen.getByLabelText('Instructions'), {
      target: { value: 'make it blue' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Generate/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Paint over the area you want to edit first.',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Variation' }));
    fireEvent.click(screen.getByRole('button', { name: /Generate/ }));

    await waitFor(() => {
      expect(screen.getByRole('img', { name: 'After' })).toHaveAttribute(
        'src',
        '/images/u1/out.png',
      );
    });
    const bodies = postBodies(fetchMock);
    expect(bodies).toHaveLength(1);
    expect(bodies[0]).toMatchObject({
      operation: 'variation',
      prompt: 'make it blue',
      imageId: 'f1',
      size: 'auto',
      quality: 'auto',
      count: 1,
    });
    expect(bodies[0].maskStrokes).toBeUndefined();
    expect(screen.getByRole('button', { name: /Download/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Share/ })).toBeInTheDocument();
    expect(screen.getByText('99')).toBeInTheDocument();
    expect(screen.getByText('make it blue. Create a variation.')).toBeInTheDocument();
  });

  it('sends brush mask metadata for inpainting', async () => {
    const fetchMock = mockFetch({
      existing: [{ fileId: 'f1', url: '/images/u1/f1.png', filename: 'f1.png' }],
      edit: {
        ...editResponse,
        operation: 'inpaint',
        prompt: 'add a hat',
        images: [{ ...editResponse.images[0], revisedPrompt: 'add a hat' }],
      },
    });
    renderWorkspace();

    fireEvent.click(screen.getByRole('button', { name: /Choose existing/ }));
    const thumb = await screen.findByRole('img', { name: 'f1.png' });
    fireEvent.click(thumb.closest('button') as HTMLButtonElement);

    const canvas = screen.getByRole('img', { name: 'Mask drawing canvas' });
    jest.spyOn(canvas, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      right: 100,
      bottom: 100,
      width: 100,
      height: 100,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    } as DOMRect);
    fireEvent.pointerDown(canvas, { clientX: 20, clientY: 20, pointerId: 1 });
    fireEvent.pointerMove(canvas, { clientX: 60, clientY: 60, pointerId: 1 });
    fireEvent.pointerUp(canvas, { clientX: 60, clientY: 60, pointerId: 1 });

    fireEvent.change(screen.getByLabelText('Instructions'), {
      target: { value: 'add a hat' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Generate/ }));

    await waitFor(() => {
      expect(postBodies(fetchMock)).toHaveLength(1);
    });
    const body = postBodies(fetchMock)[0];
    expect(body.operation).toBe('inpaint');
    const strokes = body.maskStrokes as Array<{ tool: string; points: unknown[] }>;
    expect(strokes).toHaveLength(1);
    expect(strokes[0].tool).toBe('brush');
    expect(strokes[0].points.length).toBeGreaterThanOrEqual(1);
  });

  it('surfaces server errors and keeps the source image', async () => {
    mockFetch({
      existing: [{ fileId: 'f1', url: '/images/u1/f1.png', filename: 'f1.png' }],
      editOk: false,
      editError: { message: 'Daily image limit reached (5/day)' },
    });
    renderWorkspace();

    fireEvent.click(screen.getByRole('button', { name: /Choose existing/ }));
    const thumb = await screen.findByRole('img', { name: 'f1.png' });
    fireEvent.click(thumb.closest('button') as HTMLButtonElement);
    fireEvent.click(screen.getByRole('button', { name: 'Variation' }));
    fireEvent.click(screen.getByRole('button', { name: /Generate/ }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Daily image limit reached (5/day)');
    expect(screen.getByRole('img', { name: 'Mask drawing canvas' })).toBeInTheDocument();
  });
});
