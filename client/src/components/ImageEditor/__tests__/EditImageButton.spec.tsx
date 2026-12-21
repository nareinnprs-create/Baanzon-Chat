import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ImageEditResponse } from '../types';
import EditImageButton from '../EditImageButton';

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

const editResponse: ImageEditResponse = {
  operation: 'variation',
  prompt: 'make it blue',
  revisedPrompt: 'make it blue. Create a variation.',
  seed: 5,
  model: 'gpt-image-1',
  provider: 'openai',
  images: [
    {
      fileId: 'out-1',
      url: '/images/u1/out.png',
      mime: 'image/png',
      bytes: 100,
      width: 64,
      height: 64,
      seed: 5,
      revisedPrompt: 'make it blue. Create a variation.',
    },
  ],
};

describe('EditImageButton / ImageEditDialog', () => {
  beforeEach(() => {
    (global as { fetch?: unknown }).fetch = jest.fn((url: string, init?: RequestInit) => {
      const target = String(url);
      if (target.startsWith('/api/images/edit/history')) {
        return Promise.resolve(response({ edits: [] }));
      }
      if (target === '/api/images/generate/usage') {
        return Promise.resolve(response({ used: 0, cap: 5 }));
      }
      if (target === '/api/images/edit' && init?.method === 'POST') {
        return Promise.resolve(response(editResponse));
      }
      return Promise.resolve(response({}));
    });
  });

  it('opens the edit dialog with the provided source and completes an edit', async () => {
    const onComplete = jest.fn();
    render(
      <EditImageButton
        source={{ fileId: 'f1', url: '/images/u1/f1.png' }}
        onComplete={onComplete}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Edit image/ }));

    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Edit image' })).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByRole('img', { name: 'Mask drawing canvas' })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Variation' }));
    fireEvent.change(screen.getByLabelText('Instructions'), {
      target: { value: 'make it blue' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Generate/ }));

    await waitFor(() => {
      expect(onComplete).toHaveBeenCalledWith(expect.objectContaining({ operation: 'variation' }));
    });
    const fetchMock = global.fetch as unknown as jest.Mock;
    const post = fetchMock.mock.calls.find(
      ([url, init]) => url === '/api/images/edit' && init?.method === 'POST',
    );
    expect(JSON.parse(String(post?.[1]?.body))).toMatchObject({
      operation: 'variation',
      prompt: 'make it blue',
      imageId: 'f1',
    });
  });

  it('renders an icon-only trigger with an accessible label', () => {
    render(<EditImageButton source={{ fileId: 'f1', url: '/images/u1/f1.png' }} iconOnly />);
    expect(screen.getByRole('button', { name: 'Edit image' })).toBeInTheDocument();
  });
});
