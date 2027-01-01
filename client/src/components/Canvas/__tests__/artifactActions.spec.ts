const mockRestore = jest.fn();
const mockCompare = jest.fn();
const mockExport = jest.fn();
const mockDelete = jest.fn();
const mockListVersions = jest.fn();
const mockGetVersion = jest.fn();

jest.mock('librechat-data-provider', () => ({
  dataService: {
    restoreArtifactVersion: (...args: unknown[]) => mockRestore(...args),
    compareArtifactVersions: (...args: unknown[]) => mockCompare(...args),
    exportArtifact: (...args: unknown[]) => mockExport(...args),
    deleteArtifactVersion: (...args: unknown[]) => mockDelete(...args),
    listArtifactVersions: (...args: unknown[]) => mockListVersions(...args),
    getArtifactVersion: (...args: unknown[]) => mockGetVersion(...args),
  },
}));

import { createCanvasArtifactActions, loadCanvasArtifactVersions } from '../artifactActions';

describe('createCanvasArtifactActions', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('restores with expectedVersion and compares through the backend routes', async () => {
    mockRestore.mockResolvedValue({ version: { version: 5 }, restoredFrom: 2 });
    mockCompare.mockResolvedValue({ format: 'canvas', summary: {}, changes: [] });
    const actions = createCanvasArtifactActions('art 1', () => 4);

    await expect(actions.restore(2)).resolves.toEqual({ version: 5 });
    expect(mockRestore).toHaveBeenCalledWith('art 1', 2, { expectedVersion: 4 });

    await actions.compare(2, 4);
    expect(mockCompare).toHaveBeenCalledWith('art 1', { from: 2, to: 4 });
  });

  it('exports markdown from the backend and deletes a single revision', async () => {
    mockExport.mockResolvedValue('# Doc');
    mockDelete.mockResolvedValue({ deleted: true, version: 3 });
    const actions = createCanvasArtifactActions('art-1', () => 6);

    const exported = await actions.exportMarkdown({ id: 'd', title: 'My Doc', blocks: [] });
    expect(exported).toEqual({ content: '# Doc', filename: 'My-Doc.md' });
    expect(mockExport).toHaveBeenCalledWith('art-1', { format: 'md', version: 6 });

    await actions.removeVersion(3);
    expect(mockDelete).toHaveBeenCalledWith('art-1', 3);
  });

  it('omits expectedVersion when no revision is known yet', async () => {
    mockRestore.mockResolvedValue({ version: { version: 1 } });
    const actions = createCanvasArtifactActions('art-1', () => null);
    await actions.restore(1);
    expect(mockRestore).toHaveBeenCalledWith('art-1', 1);
  });

  it('preloads persisted revisions into canvas versions, including comments', async () => {
    mockListVersions.mockResolvedValue({
      versions: [{ version: 2 }, { version: 1 }, { version: 3 }],
    });
    const content = (title: string, comments?: unknown[]) =>
      JSON.stringify({
        id: 'doc-1',
        title,
        blocks: [{ id: 'b1', kind: 'paragraph', text: 'Hello' }],
        ...(comments ? { comments } : {}),
      });
    mockGetVersion.mockImplementation(async (_id: string, version: number) => {
      if (version === 2) {
        throw new Error('gone');
      }
      return {
        version: {
          version,
          createdAt: `2026-01-0${version}T00:00:00.000Z`,
          content: content(
            `V${version}`,
            version === 3
              ? [
                  {
                    id: 'c1',
                    blockId: 'b1',
                    anchor: { start: 0, end: 5, text: 'Hello' },
                    body: 'Note',
                    author: 'You',
                    createdAt: '2026-01-03T00:00:00.000Z',
                    resolved: false,
                  },
                ]
              : undefined,
          ),
        },
      };
    });

    const versions = await loadCanvasArtifactVersions('art-1');
    expect(versions.map((version) => version.remoteVersion)).toEqual([1, 3]);
    expect(versions[1].document.comments).toHaveLength(1);
    expect(versions[1].label).toBe('Version 3');
  });
});
