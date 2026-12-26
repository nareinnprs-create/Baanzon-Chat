import { dataService } from 'librechat-data-provider';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import type { TOptions } from 'i18next';
import { CANVAS_LABELS, parseCanvasDocument } from '~/components/Canvas';
import CanvasRoute from '../CanvasRoute';
import i18n from '~/locales/i18n';

let mockUserId: string | null = 'user-1';

jest.mock('librechat-data-provider', () => {
  const actual =
    jest.requireActual<typeof import('librechat-data-provider')>('librechat-data-provider');
  return { ...actual, dataService: { ...actual.dataService } };
});

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string, options?: Record<string, unknown>) =>
    jest.requireActual('~/locales/i18n').default.t(key, options),
  useAuthContext: () => ({ user: mockUserId ? { id: mockUserId } : null }),
}));

jest.mock('~/data-provider/Feedback', () => ({
  useCreateFeedbackReportMutation: () => ({ mutate: jest.fn(), isLoading: false }),
}));

const t = i18n.t.bind(i18n) as (key: string, options?: TOptions) => string;
const L = Object.fromEntries(
  Object.entries(CANVAS_LABELS).map(([name, key]) => [name, t(key)]),
) as Record<keyof typeof CANVAS_LABELS, string>;

const remoteDocument = {
  id: 'doc-remote',
  title: 'Remote title',
  blocks: [{ id: 'block-1', kind: 'paragraph', text: 'From the artifact library' }],
};

describe('CanvasRoute artifact wiring', () => {
  beforeEach(() => {
    localStorage.clear();
    mockUserId = 'user-1';
    window.history.replaceState({}, '', '/canvas');
  });

  afterEach(() => {
    window.history.replaceState({}, '', '/canvas');
  });

  it('loads the latest artifact revision when opened with artifactId', async () => {
    window.history.replaceState({}, '', '/canvas?artifactId=art-1');
    const getArtifact = jest.spyOn(dataService, 'getArtifact').mockResolvedValue({
      artifact: {
        id: 'art-1',
        title: 'Remote title',
        type: 'document',
        conversationId: null,
        currentVersion: 1,
        metadata: null,
        createdAt: null,
        updatedAt: null,
      },
      latestVersion: {
        id: 'version-1',
        artifactId: 'art-1',
        version: 1,
        content: JSON.stringify({ version: 1, ...remoteDocument }),
        language: 'canvas',
        createdBy: 'user-1',
        createdAt: null,
      },
    });

    render(<CanvasRoute />);

    expect(await screen.findByDisplayValue('Remote title')).toBeInTheDocument();
    expect(screen.getByDisplayValue('From the artifact library')).toBeInTheDocument();
    expect(getArtifact).toHaveBeenCalledWith('art-1');
  });

  it('persists a saved version back to the artifact as a new revision', async () => {
    window.history.replaceState({}, '', '/canvas?artifactId=art-1');
    jest.spyOn(dataService, 'getArtifact').mockResolvedValue({
      artifact: {
        id: 'art-1',
        title: 'Remote title',
        type: 'document',
        conversationId: null,
        currentVersion: 1,
        metadata: null,
        createdAt: null,
        updatedAt: null,
      },
      latestVersion: {
        id: 'version-1',
        artifactId: 'art-1',
        version: 1,
        content: JSON.stringify({ version: 1, ...remoteDocument }),
        language: 'canvas',
        createdBy: 'user-1',
        createdAt: null,
      },
    });
    const createVersion = jest.spyOn(dataService, 'createArtifactVersion').mockResolvedValue({
      version: {
        id: 'version-2',
        artifactId: 'art-1',
        version: 2,
        content: '{}',
        language: 'canvas',
        createdBy: 'user-1',
        createdAt: null,
      },
    });

    render(<CanvasRoute />);
    await screen.findByDisplayValue('Remote title');
    fireEvent.click(screen.getByRole('button', { name: L.createVersion }));

    await waitFor(() => expect(createVersion).toHaveBeenCalledTimes(1));
    expect(createVersion).toHaveBeenCalledWith(
      'art-1',
      expect.objectContaining({ language: 'canvas' }),
    );
    const saved = createVersion.mock.calls[0][1].content;
    expect(parseCanvasDocument(saved)).toMatchObject({
      id: 'doc-remote',
      title: 'Remote title',
    });
  });

  it('surfaces a load failure from the artifact API with retry', async () => {
    window.history.replaceState({}, '', '/canvas?artifactId=missing');
    const getArtifact = jest
      .spyOn(dataService, 'getArtifact')
      .mockRejectedValueOnce(new Error('Artifact not found'))
      .mockResolvedValueOnce({
        artifact: {
          id: 'missing',
          title: 'Recovered',
          type: 'document',
          conversationId: null,
          currentVersion: 1,
          metadata: null,
          createdAt: null,
          updatedAt: null,
        },
        latestVersion: {
          id: 'version-1',
          artifactId: 'missing',
          version: 1,
          content: JSON.stringify({
            version: 1,
            id: 'doc-1',
            title: 'Recovered',
            blocks: [],
          }),
          language: 'canvas',
          createdBy: 'user-1',
          createdAt: null,
        },
      });

    render(<CanvasRoute />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Artifact not found');
    fireEvent.click(screen.getByRole('button', { name: L.retry }));

    expect(await screen.findByDisplayValue('Recovered')).toBeInTheDocument();
    expect(getArtifact).toHaveBeenCalledTimes(2);
  });

  it('keeps the local sample when no artifactId is present or the user is signed out', () => {
    const getArtifact = jest.spyOn(dataService, 'getArtifact');
    mockUserId = null;
    window.history.replaceState({}, '', '/canvas?artifactId=art-1');

    render(<CanvasRoute />);

    expect(screen.getByDisplayValue('Untitled document')).toBeInTheDocument();
    expect(getArtifact).not.toHaveBeenCalled();
  });
});
