import { getDefaultStore } from 'jotai';
import userEvent from '@testing-library/user-event';
import { render, screen, waitFor } from '@testing-library/react';
import { PERSONALIZATION_BUILTIN_STYLES } from 'librechat-data-provider';
import PersonalizationStyleIndicator from '../PersonalizationStyleIndicator';
import { indicatorLoadedAtom, indicatorProfileAtom } from '../atoms';
import { getPersonalizationProfile } from '../api';

jest.mock('../api', () => ({
  getPersonalizationProfile: jest.fn(),
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string, values?: Record<string, string | number>) =>
    values ? `${key}:${JSON.stringify(values)}` : key,
}));

const mockedGetProfile = getPersonalizationProfile as jest.MockedFunction<
  typeof getPersonalizationProfile
>;

function resetAtoms() {
  const store = getDefaultStore();
  store.set(indicatorProfileAtom, null);
  store.set(indicatorLoadedAtom, false);
}

const profileResponse = (profile: Record<string, unknown>) => ({
  profile: {
    customInstructions: '',
    responseStyle: 'default' as const,
    customStyleId: null,
    applyToNewChats: true,
    savedInfo: [],
    pronunciation: [],
    ...profile,
  },
  styles: {
    builtIn: [...PERSONALIZATION_BUILTIN_STYLES],
    custom: [
      {
        id: 'style_1',
        name: 'Editor',
        instructions: 'Edit for clarity.',
      },
    ],
  },
});

describe('PersonalizationStyleIndicator', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    resetAtoms();
  });

  it('renders nothing when no style is selected', async () => {
    mockedGetProfile.mockResolvedValueOnce(profileResponse({ responseStyle: 'default' }) as never);
    const { container } = render(<PersonalizationStyleIndicator />);
    await waitFor(() => expect(mockedGetProfile).toHaveBeenCalledTimes(1));
    expect(container).toBeEmptyDOMElement();
  });

  it('renders nothing when personalization is paused', async () => {
    mockedGetProfile.mockResolvedValueOnce(
      profileResponse({ responseStyle: 'concise', applyToNewChats: false }) as never,
    );
    const { container } = render(<PersonalizationStyleIndicator />);
    await waitFor(() => expect(mockedGetProfile).toHaveBeenCalledTimes(1));
    expect(container).toBeEmptyDOMElement();
  });

  it('shows the built-in style label and calls onClick when clicked', async () => {
    const user = userEvent.setup();
    const onClick = jest.fn();
    mockedGetProfile.mockResolvedValueOnce(profileResponse({ responseStyle: 'tutor' }) as never);
    render(<PersonalizationStyleIndicator onClick={onClick} />);
    const button = await screen.findByRole('button', {
      name: 'com_ui_personalization_indicator_label:{"style":"com_ui_personalization_style_tutor"}',
    });
    expect(button).toHaveTextContent('com_ui_personalization_style_tutor');
    await user.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('shows the custom style name', async () => {
    mockedGetProfile.mockResolvedValueOnce(
      profileResponse({ responseStyle: 'custom', customStyleId: 'style_1' }) as never,
    );
    render(<PersonalizationStyleIndicator />);
    expect(await screen.findByText('Editor')).toBeInTheDocument();
  });

  it('renders nothing when the profile request fails', async () => {
    mockedGetProfile.mockRejectedValueOnce(new Error('offline'));
    const { container } = render(<PersonalizationStyleIndicator />);
    await waitFor(() => expect(mockedGetProfile).toHaveBeenCalledTimes(1));
    expect(container).toBeEmptyDOMElement();
  });
});
