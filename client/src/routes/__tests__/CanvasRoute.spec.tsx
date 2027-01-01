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
    jest
      .spyOn(dataService, 'listArtifactVersions')
      .mockRejectedValue(new Error('versions unavailable'));
    jest
      .spyOn(dataService, 'getArtifactVersion')
      .mockRejectedValue(new Error('versions unavailable'));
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

  it('preloads persisted artifact revisions into the version list', async () => {
    window.history.replaceState({}, '', '/canvas?artifactId=art-1');
    jest.spyOn(dataService, 'getArtifact').mockResolvedValue({
      artifact: {
        id: 'art-1',
        title: 'Remote title',
        type: 'document',
        conversationId: null,
        currentVersion: 2,
        metadata: null,
        createdAt: null,
        updatedAt: null,
      },
      latestVersion: {
        id: 'version-2',
        artifactId: 'art-1',
        version: 2,
        content: JSON.stringify({ version: 1, ...remoteDocument }),
        language: 'canvas',
        createdBy: 'user-1',
        createdAt: null,
      },
    });
    jest
      .spyOn(dataService, 'listArtifactVersions')
      .mockResolvedValue({ versions: [{ version: 2 }, { version: 1 }] } as never);
    jest.spyOn(dataService, 'getArtifactVersion').mockImplementation(
      async (_id: string, version: number) =>
        ({
          version: {
            id: `version-${version}`,
            artifactId: 'art-1',
            version,
            content: JSON.stringify({
              version: 1,
              ...remoteDocument,
              title: version === 1 ? 'First title' : 'Remote title',
            }),
            language: 'canvas',
            createdBy: 'user-1',
            createdAt: `2026-01-0${version}T00:00:00.000Z`,
          },
        }) as never,
    );

    render(<CanvasRoute />);

    expect(await screen.findByDisplayValue('Remote title')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: L.versionsTab }));
    expect(screen.getByText('Version 1')).toBeInTheDocument();
    expect(screen.getByText('Version 2')).toBeInTheDocument();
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

  it('wires restore, compare and export to artifact endpoints for remote revisions', async () => {
    window.history.replaceState({}, '', '/canvas?artifactId=art-1');
    const localVersionDocument = {
      id: 'doc-remote',
      title: 'Old title',
      blocks: [{ id: 'block-1', kind: 'paragraph', text: 'Old text' }],
    };
    localStorage.setItem(
      'baanzon-canvas-document-v1:user-1',
      JSON.stringify({
        version: 1,
        document: localVersionDocument,
        comments: [],
        versions: [
          {
            id: 'version-1',
            label: 'Version 1',
            createdAt: '2026-01-01T00:00:00.000Z',
            document: localVersionDocument,
            remoteVersion: 1,
          },
        ],
      }),
    );
    jest.spyOn(dataService, 'getArtifact').mockResolvedValue({
      artifact: {
        id: 'art-1',
        title: 'Remote title',
        type: 'document',
        conversationId: null,
        currentVersion: 2,
        metadata: null,
        createdAt: null,
        updatedAt: null,
      },
      latestVersion: {
        id: 'version-2',
        artifactId: 'art-1',
        version: 2,
        content: JSON.stringify({ version: 1, ...remoteDocument }),
        language: 'canvas',
        createdBy: 'user-1',
        createdAt: null,
      },
    });
    const restore = jest.spyOn(dataService, 'restoreArtifactVersion').mockResolvedValue({
      version: {
        id: 'version-3',
        artifactId: 'art-1',
        version: 3,
        content: JSON.stringify({ version: 1, ...localVersionDocument }),
        language: 'canvas',
        createdBy: 'user-1',
        createdAt: null,
      },
      restoredFrom: 1,
    });
    const compare = jest.spyOn(dataService, 'compareArtifactVersions').mockResolvedValue({
      from: { version: 1, language: 'canvas', createdAt: null },
      to: { version: 2, language: 'canvas', createdAt: null },
      format: 'canvas',
      summary: { added: 0, removed: 0, changed: 1, unchanged: 0 },
      changes: [
        { kind: 'changed', blockId: 'block-1', text: 'Server text', previousText: 'Old text' },
      ],
      titleChanged: true,
      titleFrom: 'Old title',
      titleTo: 'Remote title',
    });
    const exportArtifact = jest
      .spyOn(dataService, 'exportArtifact')
      .mockResolvedValue('# Server export');
    const createObjectURL = jest.fn(() => 'blob:canvas');
    const revokeObjectURL = jest.fn();
    const originalCreate = Object.getOwnPropertyDescriptor(window.URL, 'createObjectURL');
    const originalRevoke = Object.getOwnPropertyDescriptor(window.URL, 'revokeObjectURL');
    Object.defineProperty(window.URL, 'createObjectURL', {
      configurable: true,
      value: createObjectURL,
    });
    Object.defineProperty(window.URL, 'revokeObjectURL', {
      configurable: true,
      value: revokeObjectURL,
    });
    const anchorClick = jest
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);

    try {
      render(<CanvasRoute />);
      await screen.findByDisplayValue('Remote title');

      fireEvent.click(screen.getByRole('tab', { name: L.versionsTab }));
      fireEvent.click(screen.getByRole('button', { name: L.compareVersion }));
      expect(await screen.findByText('Server text')).toBeInTheDocument();
      expect(compare).toHaveBeenCalledWith('art-1', { from: 1, to: 2 });

      fireEvent.click(screen.getByRole('button', { name: L.restoreVersion }));
      await waitFor(() => expect(restore).toHaveBeenCalledWith('art-1', 1, { expectedVersion: 2 }));
      expect(await screen.findByDisplayValue('Old title')).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: L.exportDocument }));
      await waitFor(() => expect(exportArtifact).toHaveBeenCalledTimes(1));
      expect(exportArtifact).toHaveBeenCalledWith('art-1', { format: 'md', version: 3 });
      await waitFor(() => expect(anchorClick).toHaveBeenCalledTimes(1));
    } finally {
      anchorClick.mockRestore();
      if (originalCreate) {
        Object.defineProperty(window.URL, 'createObjectURL', originalCreate);
      } else {
        Reflect.deleteProperty(window.URL, 'createObjectURL');
      }
      if (originalRevoke) {
        Object.defineProperty(window.URL, 'revokeObjectURL', originalRevoke);
      } else {
        Reflect.deleteProperty(window.URL, 'revokeObjectURL');
      }
    }
  });

  it('deletes a remote revision through the artifact API when a canvas version is deleted', async () => {
    window.history.replaceState({}, '', '/canvas?artifactId=art-1');
    const localVersionDocument = {
      id: 'doc-remote',
      title: 'Old title',
      blocks: [{ id: 'block-1', kind: 'paragraph', text: 'Old text' }],
    };
    localStorage.setItem(
      'baanzon-canvas-document-v1:user-1',
      JSON.stringify({
        version: 1,
        document: localVersionDocument,
        comments: [],
        versions: [
          {
            id: 'version-1',
            label: 'Version 1',
            createdAt: '2026-01-01T00:00:00.000Z',
            document: localVersionDocument,
            remoteVersion: 1,
          },
        ],
      }),
    );
    const getArtifact = jest.spyOn(dataService, 'getArtifact').mockResolvedValue({
      artifact: {
        id: 'art-1',
        title: 'Remote title',
        type: 'document',
        conversationId: null,
        currentVersion: 2,
        metadata: null,
        createdAt: null,
        updatedAt: null,
      },
      latestVersion: {
        id: 'version-2',
        artifactId: 'art-1',
        version: 2,
        content: JSON.stringify({ version: 1, ...remoteDocument }),
        language: 'canvas',
        createdBy: 'user-1',
        createdAt: null,
      },
    });
    const deleteVersion = jest
      .spyOn(dataService, 'deleteArtifactVersion')
      .mockResolvedValue({ deleted: true, version: 1 });

    render(<CanvasRoute />);
    await screen.findByDisplayValue('Remote title');
    fireEvent.click(screen.getByRole('tab', { name: L.versionsTab }));
    expect(screen.getByText('Version 1')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: L.deleteVersion }));

    await waitFor(() => expect(deleteVersion).toHaveBeenCalledWith('art-1', 1));
    await waitFor(() => expect(screen.queryByText('Version 1')).not.toBeInTheDocument());
    expect(getArtifact).toHaveBeenCalledTimes(2);
  });

  it('keeps the local version and announces an error when remote delete fails', async () => {
    window.history.replaceState({}, '', '/canvas?artifactId=art-1');
    const localVersionDocument = {
      id: 'doc-remote',
      title: 'Old title',
      blocks: [{ id: 'block-1', kind: 'paragraph', text: 'Old text' }],
    };
    localStorage.setItem(
      'baanzon-canvas-document-v1:user-1',
      JSON.stringify({
        version: 1,
        document: localVersionDocument,
        comments: [],
        versions: [
          {
            id: 'version-1',
            label: 'Version 1',
            createdAt: '2026-01-01T00:00:00.000Z',
            document: localVersionDocument,
            remoteVersion: 1,
          },
        ],
      }),
    );
    jest.spyOn(dataService, 'getArtifact').mockResolvedValue({
      artifact: {
        id: 'art-1',
        title: 'Remote title',
        type: 'document',
        conversationId: null,
        currentVersion: 2,
        metadata: null,
        createdAt: null,
        updatedAt: null,
      },
      latestVersion: {
        id: 'version-2',
        artifactId: 'art-1',
        version: 2,
        content: JSON.stringify({ version: 1, ...remoteDocument }),
        language: 'canvas',
        createdBy: 'user-1',
        createdAt: null,
      },
    });
    jest.spyOn(dataService, 'deleteArtifactVersion').mockRejectedValue(new Error('offline'));

    render(<CanvasRoute />);
    await screen.findByDisplayValue('Remote title');
    fireEvent.click(screen.getByRole('tab', { name: L.versionsTab }));
    fireEvent.click(screen.getByRole('button', { name: L.deleteVersion }));

    expect(await screen.findByText(L.versionDeleteFailed)).toBeInTheDocument();
    expect(screen.getByText('Version 1')).toBeInTheDocument();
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
