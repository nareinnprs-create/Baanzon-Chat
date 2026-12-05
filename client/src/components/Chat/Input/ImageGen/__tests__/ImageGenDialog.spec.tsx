import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import ImageGenDialog from '../ImageGenDialog';

const mockAttachFiles = jest.fn();

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));
jest.mock('~/hooks/AuthContext', () => ({
  useAuthContext: () => ({ token: 'tok-123' }),
}));
jest.mock('~/hooks/Files/useFileUploadRouter', () => () => mockAttachFiles);

/** jsdom has no fetch/Response globals; the dialog calls ok/json()/blob(). */
const response = ({ ok, json, blob }: { ok: boolean; json?: unknown; blob?: Blob }) =>
  ({
    ok,
    status: ok ? 200 : 402,
    headers: { get: () => null },
    json: async () => json ?? {},
    blob: async () => blob ?? new Blob(),
  }) as unknown as Response;

/**
 * The dialog reads the brand kit and the usage cap when it opens, so the mock
 * answers by URL: a blanket `mockResolvedValueOnce` would be consumed by those
 * GETs instead of the generate POST.
 */
function mockFetch(generate: (init?: RequestInit) => Response) {
  const fetchMock = jest.fn((url: string, init?: RequestInit) => {
    if (String(url) === '/api/images/generate') {
      return Promise.resolve(generate(init));
    }
    return Promise.resolve(response({ ok: true, json: {} }));
  });
  (global as { fetch?: unknown }).fetch = fetchMock;
  return fetchMock;
}

describe('ImageGenDialog', () => {
  beforeEach(() => {
    mockAttachFiles.mockClear();
    global.URL.createObjectURL = jest.fn(() => 'blob:generated');
    global.URL.revokeObjectURL = jest.fn();
    mockFetch(() =>
      response({ ok: true, blob: new Blob(['PNG fake'], { type: 'image/png' }) }),
    );
  });
  afterEach(() => {
    jest.restoreAllMocks();
  });

  const promptBox = () => screen.getByRole('textbox', { name: 'com_ui_image_gen_prompt' });

  it('generates an image and previews it', async () => {
    const post = mockFetch(() =>
      response({ ok: true, blob: new Blob(['PNG fake'], { type: 'image/png' }) }),
    );
    render(<ImageGenDialog open onClose={() => {}} />);
    fireEvent.change(promptBox(), { target: { value: 'a sunrise over water' } });
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_image_gen_generate' }));
    await waitFor(() => {
      expect(post).toHaveBeenCalledWith(
        '/api/images/generate',
        expect.objectContaining({
          method: 'POST',
          headers: expect.objectContaining({ Authorization: 'Bearer tok-123' }),
        }),
      );
      expect(screen.getByRole('img', { name: 'a sunrise over water (1)' })).toHaveAttribute(
        'src',
        'blob:generated',
      );
    });
  });

  it('surfaces the server message on cap/config errors', async () => {
    mockFetch(() =>
      response({
        ok: false,
        json: { message: 'Daily image limit reached (5/day)' },
      }),
    );
    render(<ImageGenDialog open onClose={() => {}} />);
    fireEvent.change(promptBox(), { target: { value: 'x' } });
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_image_gen_generate' }));
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Daily image limit reached (5/day)');
    });
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });

  it('hands the generated blob to the standard file pipeline', async () => {
    mockFetch(() => response({ ok: true, blob: new Blob(['jpegdata'], { type: 'image/jpeg' }) }));
    render(<ImageGenDialog open onClose={jest.fn()} />);
    fireEvent.change(promptBox(), { target: { value: 'sunset' } });
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_image_gen_generate' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'com_ui_image_gen_add' })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_image_gen_add' }));
    await waitFor(() => {
      expect(mockAttachFiles).toHaveBeenCalledWith([
        expect.objectContaining({ type: 'image/jpeg' }),
      ]);
    });
    expect(mockAttachFiles.mock.calls[0][0][0]).toBeInstanceOf(File);
  });

  it('runs one request per selected variation', async () => {
    const post = mockFetch(() =>
      response({ ok: true, blob: new Blob(['PNG fake'], { type: 'image/png' }) }),
    );
    render(<ImageGenDialog open onClose={() => {}} />);
    fireEvent.change(promptBox(), { target: { value: 'sunset' } });
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_image_gen_generate' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'com_ui_image_gen_add' })).toBeInTheDocument();
    });
    const posts = post.mock.calls.filter(([url]) => url === '/api/images/generate');
    expect(posts).toHaveLength(1);
  });
});
