import { dataService } from 'librechat-data-provider';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import ArtifactLibrary from '../ArtifactLibrary';

jest.mock('librechat-data-provider', () => {
  const actual =
    jest.requireActual<typeof import('librechat-data-provider')>('librechat-data-provider');
  return { ...actual, dataService: { ...actual.dataService } };
});

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string, options?: Record<string, unknown>) =>
    jest.requireActual('~/locales/i18n').default.t(key, options),
}));
jest.mock('~/utils', () => ({
  cn: (...classes: Array<string | false | null | undefined>) => classes.filter(Boolean).join(' '),
}));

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

const versions = [
  {
    version: 2,
    language: 'canvas',
    createdBy: 'user-1',
    createdAt: '2026-12-26T00:00:00.000Z',
    size: 10,
  },
  {
    version: 1,
    language: 'canvas',
    createdBy: 'user-1',
    createdAt: '2026-12-25T00:00:00.000Z',
    size: 8,
  },
];

describe('ArtifactLibrary', () => {
  beforeEach(() => {
    jest.spyOn(dataService, 'listArtifacts').mockResolvedValue({ artifacts: [artifact] });
    jest.spyOn(dataService, 'listArtifactVersions').mockResolvedValue({ versions });
  });

  it('lists artifacts, shows revisions and deletes a single revision', async () => {
    const deleteVersion = jest
      .spyOn(dataService, 'deleteArtifactVersion')
      .mockResolvedValue({ deleted: true, version: 1 });
    render(<ArtifactLibrary />);

    const item = await screen.findByTestId('artifact-library-item');
    expect(item).toHaveTextContent('Launch plan');
    fireEvent.click(item);

    expect(await screen.findByText('Version 2')).toBeInTheDocument();
    expect(screen.getByText('Version 1')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open in Canvas' })).toHaveAttribute(
      'href',
      '/canvas?artifactId=art-1',
    );

    fireEvent.click(screen.getByTestId('artifact-library-delete-version-1'));
    await waitFor(() => expect(deleteVersion).toHaveBeenCalledWith('art-1', 1));
    expect(dataService.listArtifactVersions).toHaveBeenCalledTimes(2);
  });

  it('shows load and delete failures with retry affordances', async () => {
    jest
      .spyOn(dataService, 'listArtifacts')
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ artifacts: [artifact] });
    const { unmount } = render(<ArtifactLibrary />);

    expect(await screen.findByText('Could not load your artifacts.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByTestId('artifact-library-item')).toBeInTheDocument();
    unmount();

    jest.spyOn(dataService, 'deleteArtifactVersion').mockRejectedValue(new Error('nope'));
    render(<ArtifactLibrary />);
    fireEvent.click(await screen.findByTestId('artifact-library-item'));
    fireEvent.click(await screen.findByTestId('artifact-library-delete-version-2'));

    expect(await screen.findByText('Could not delete that revision.')).toBeInTheDocument();
  });
});
