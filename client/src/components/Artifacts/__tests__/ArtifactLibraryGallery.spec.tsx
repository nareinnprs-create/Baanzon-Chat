import { dataService } from 'librechat-data-provider';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import ArtifactLibrary from '../ArtifactLibrary';
import { artifactGalleryApi } from '../galleryApi';

jest.mock('librechat-data-provider', () => {
  const actual =
    jest.requireActual<typeof import('librechat-data-provider')>('librechat-data-provider');
  return { ...actual, dataService: { ...actual.dataService } };
});

jest.mock('../galleryApi', () => ({
  artifactGalleryApi: {
    list: jest.fn(),
    publish: jest.fn(),
    unpublish: jest.fn(),
    remix: jest.fn(),
  },
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));
jest.mock('~/utils', () => ({
  cn: (...classes: Array<string | false | null | undefined>) => classes.filter(Boolean).join(' '),
}));

const galleryApi = artifactGalleryApi as jest.Mocked<typeof artifactGalleryApi>;

const artifact = {
  id: 'art-1',
  title: 'Launch plan',
  type: 'document' as const,
  conversationId: null,
  currentVersion: 2,
  metadata: null,
  createdAt: null,
  updatedAt: null,
};
const remixed = { ...artifact, id: 'art-2', title: 'Launch plan (remix)' };
const versions = [
  {
    version: 2,
    language: 'canvas',
    createdBy: 'user-1',
    createdAt: '2026-12-26T00:00:00.000Z',
    size: 10,
  },
];
const entry = {
  id: 'entry-1',
  artifactId: 'art-1',
  title: 'Launch plan',
  type: 'document',
  language: 'canvas',
  authorName: 'Owner',
  authorId: 'user-1',
  remixes: 0,
  publishedAt: '2026-12-26T00:00:00.000Z',
  preview: 'preview',
};

describe('ArtifactLibrary gallery and publish', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest
      .spyOn(dataService, 'listArtifacts')
      .mockResolvedValueOnce({ artifacts: [artifact] })
      .mockResolvedValue({ artifacts: [artifact, remixed] });
    jest.spyOn(dataService, 'listArtifactVersions').mockResolvedValue({ versions });
    galleryApi.list.mockResolvedValue({ items: [entry] });
    galleryApi.publish.mockResolvedValue({ entry });
    galleryApi.unpublish.mockResolvedValue({ unpublished: true });
    galleryApi.remix.mockResolvedValue({
      artifact: { id: 'art-2', title: 'Launch plan (remix)' },
      remixedFrom: 'entry-1',
    });
  });

  it('publishes and unpublishes the selected artifact', async () => {
    render(<ArtifactLibrary />);
    fireEvent.click(await screen.findByTestId('artifact-library-item'));
    const publish = screen.getByTestId('artifact-publish');
    fireEvent.click(publish);
    await waitFor(() => expect(galleryApi.publish).toHaveBeenCalledWith('art-1'));
    await waitFor(() =>
      expect(screen.getByTestId('artifact-publish')).toHaveTextContent(
        'com_ui_artifact_library_unpublish',
      ),
    );
    fireEvent.click(screen.getByTestId('artifact-publish'));
    await waitFor(() => expect(galleryApi.unpublish).toHaveBeenCalledWith('art-1'));
  });

  it('opens the public gallery and remixes an entry into the library', async () => {
    render(<ArtifactLibrary />);
    fireEvent.click(await screen.findByTestId('artifact-library-item'));
    fireEvent.click(screen.getByTestId('artifact-gallery-toggle'));
    await waitFor(() => expect(galleryApi.list).toHaveBeenCalled());
    expect(await screen.findByTestId('artifact-gallery-item')).toHaveTextContent('Launch plan');

    fireEvent.click(screen.getByTestId('artifact-gallery-remix-entry-1'));
    await waitFor(() => expect(galleryApi.remix).toHaveBeenCalledWith('entry-1'));
    await waitFor(() => expect(dataService.listArtifacts).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Launch plan (remix)' })).toBeInTheDocument(),
    );
  });

  it('reports publish and gallery failures', async () => {
    galleryApi.publish.mockRejectedValueOnce(new Error('nope'));
    galleryApi.list.mockRejectedValueOnce(new Error('offline'));
    render(<ArtifactLibrary />);
    fireEvent.click(await screen.findByTestId('artifact-library-item'));
    fireEvent.click(screen.getByTestId('artifact-publish'));
    expect(await screen.findByText('com_ui_artifact_library_publish_failed')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('artifact-gallery-toggle'));
    expect(
      await screen.findByText('com_ui_artifact_library_gallery_failed'),
    ).toBeInTheDocument();
  });
});
