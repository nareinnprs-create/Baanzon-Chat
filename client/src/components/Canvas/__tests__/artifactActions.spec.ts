const mockRestore = jest.fn();
const mockCompare = jest.fn();
const mockExport = jest.fn();
const mockDelete = jest.fn();

jest.mock('librechat-data-provider', () => ({
  dataService: {
    restoreArtifactVersion: (...args: unknown[]) => mockRestore(...args),
    compareArtifactVersions: (...args: unknown[]) => mockCompare(...args),
    exportArtifact: (...args: unknown[]) => mockExport(...args),
    deleteArtifactVersion: (...args: unknown[]) => mockDelete(...args),
  },
}));

import { createCanvasArtifactActions } from '../artifactActions';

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
});
