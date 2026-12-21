import { getDefaultStore } from 'jotai';
import userEvent from '@testing-library/user-event';
import { PERSONALIZATION_BUILTIN_STYLES } from 'librechat-data-provider';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import {
  createDefaultProfileDraft,
  createDefaultStyleList,
  personalizationStylesAtom,
  previewErrorAtom,
  previewPromptAtom,
  previewStatusAtom,
  profileDraftAtom,
  profileLoadErrorAtom,
  profileLoadStatusAtom,
  profileSaveStatusAtom,
  resetStatusAtom,
  styleEditorAtom,
  styleStatusAtom,
} from '../atoms';
import {
  createPersonalizationStyle,
  deletePersonalizationStyle,
  getPersonalizationProfile,
  previewPersonalizationPrompt,
  resetPersonalizationProfile,
  updatePersonalizationProfile,
  updatePersonalizationStyle,
} from '../api';
import PersonalizationSettings from '../PersonalizationSettings';

jest.mock('../api', () => ({
  getPersonalizationProfile: jest.fn(),
  updatePersonalizationProfile: jest.fn(),
  resetPersonalizationProfile: jest.fn(),
  getPersonalizationStyles: jest.fn(),
  createPersonalizationStyle: jest.fn(),
  updatePersonalizationStyle: jest.fn(),
  deletePersonalizationStyle: jest.fn(),
  previewPersonalizationPrompt: jest.fn(),
  getPersonalizationErrorMessage: (error: unknown) =>
    error instanceof Error ? error.message : undefined,
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string, values?: Record<string, string | number>) => {
    if (!values) {
      return key;
    }
    return `${key}:${JSON.stringify(values)}`;
  },
}));

const mockedGetProfile = getPersonalizationProfile as jest.MockedFunction<
  typeof getPersonalizationProfile
>;
const mockedUpdateProfile = updatePersonalizationProfile as jest.MockedFunction<
  typeof updatePersonalizationProfile
>;
const mockedResetProfile = resetPersonalizationProfile as jest.MockedFunction<
  typeof resetPersonalizationProfile
>;
const mockedCreateStyle = createPersonalizationStyle as jest.MockedFunction<
  typeof createPersonalizationStyle
>;
const mockedUpdateStyle = updatePersonalizationStyle as jest.MockedFunction<
  typeof updatePersonalizationStyle
>;
const mockedDeleteStyle = deletePersonalizationStyle as jest.MockedFunction<
  typeof deletePersonalizationStyle
>;
const mockedPreview = previewPersonalizationPrompt as jest.MockedFunction<
  typeof previewPersonalizationPrompt
>;

const customStyle = {
  id: 'style_1',
  name: 'Editor',
  description: 'Tightens prose',
  instructions: 'Edit for clarity.',
  createdAt: '2026-12-20T00:00:00.000Z',
  updatedAt: '2026-12-20T00:00:00.000Z',
};

const baseProfile = {
  customInstructions: 'Use metric units.',
  responseStyle: 'default' as 'default' | 'custom',
  customStyleId: null as string | null,
  applyToNewChats: true,
  savedInfo: [{ key: 'Role', value: 'Engineer' }],
  pronunciation: [{ term: 'SQL', pronunciation: 'sequel' }],
};

const baseStyles = () => ({
  builtIn: [...PERSONALIZATION_BUILTIN_STYLES],
  custom: [customStyle],
});

function resetAtoms() {
  const store = getDefaultStore();
  store.set(profileDraftAtom, createDefaultProfileDraft());
  store.set(profileLoadStatusAtom, 'idle');
  store.set(profileLoadErrorAtom, null);
  store.set(profileSaveStatusAtom, { state: 'idle' });
  store.set(resetStatusAtom, { state: 'idle' });
  store.set(personalizationStylesAtom, createDefaultStyleList());
  store.set(styleEditorAtom, null);
  store.set(styleStatusAtom, { state: 'idle' });
  store.set(previewPromptAtom, '');
  store.set(previewStatusAtom, 'idle');
  store.set(previewErrorAtom, null);
}

async function renderLoaded(profile = baseProfile, styles = baseStyles()) {
  mockedGetProfile.mockResolvedValueOnce({ profile, styles });
  render(<PersonalizationSettings />);
  return screen.findByLabelText('com_ui_personalization_custom_instructions');
}

jest.setTimeout(30000);

describe('PersonalizationSettings', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    resetAtoms();
    mockedGetProfile.mockResolvedValue({ profile: baseProfile, styles: baseStyles() });
  });

  it('loads and renders instructions, style previews, saved info, and pronunciation with labels', async () => {
    const textarea = await renderLoaded();
    expect(textarea).toHaveValue('Use metric units.');
    expect(
      screen.getByText('com_ui_personalization_char_count:{"current":17,"max":4000}'),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('radio', { name: /com_ui_personalization_style_tutor/ }),
    ).toBeInTheDocument();
    expect(screen.getByText('com_ui_personalization_style_concise_preview')).toBeInTheDocument();
    expect(screen.getByLabelText('com_ui_personalization_saved_info_key')).toHaveValue('Role');
    expect(screen.getByLabelText('com_ui_personalization_saved_info_value')).toHaveValue(
      'Engineer',
    );
    expect(screen.getByLabelText('com_ui_personalization_pronunciation_term')).toHaveValue('SQL');
    expect(screen.getByLabelText('com_ui_personalization_pronunciation_text')).toHaveValue(
      'sequel',
    );
    expect(mockedGetProfile).toHaveBeenCalledTimes(1);
  });

  it('saves edited instructions, selected built-in style, and apply-to-new-chats toggle', async () => {
    const user = userEvent.setup();
    await renderLoaded();
    const textarea = screen.getByLabelText('com_ui_personalization_custom_instructions');
    fireEvent.change(textarea, { target: { value: 'Answer in English.' } });
    await user.click(screen.getByRole('radio', { name: /com_ui_personalization_style_tutor/ }));
    await user.click(
      screen.getByRole('switch', { name: 'com_ui_personalization_apply_to_new_chats' }),
    );

    const savedProfile = {
      ...baseProfile,
      customInstructions: 'Answer in English.',
      responseStyle: 'tutor' as const,
      applyToNewChats: false,
    };
    mockedUpdateProfile.mockResolvedValueOnce({ profile: savedProfile, styles: baseStyles() });

    await user.click(screen.getByTestId('personalization-save'));

    await waitFor(() => expect(mockedUpdateProfile).toHaveBeenCalledTimes(1));
    expect(mockedUpdateProfile).toHaveBeenCalledWith({
      customInstructions: 'Answer in English.',
      responseStyle: 'tutor',
      customStyleId: null,
      applyToNewChats: false,
      savedInfo: [{ key: 'Role', value: 'Engineer' }],
      pronunciation: [{ term: 'SQL', pronunciation: 'sequel' }],
    });
    expect(await screen.findByText('com_ui_personalization_saved')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /com_ui_personalization_style_tutor/ })).toBeChecked();
  });

  it('shows an error state when saving fails and keeps the draft', async () => {
    const user = userEvent.setup();
    await renderLoaded();
    const textarea = screen.getByLabelText('com_ui_personalization_custom_instructions');
    fireEvent.change(textarea, { target: { value: 'Draft instruction' } });
    mockedUpdateProfile.mockRejectedValueOnce(new Error('Server unavailable'));

    await user.click(screen.getByTestId('personalization-save'));

    expect(await screen.findByText('Server unavailable')).toBeInTheDocument();
    expect(textarea).toHaveValue('Draft instruction');
  });

  it('validates duplicate saved info before calling the API', async () => {
    const user = userEvent.setup();
    await renderLoaded();
    await user.click(screen.getByRole('button', { name: 'com_ui_personalization_add_info' }));
    fireEvent.change(screen.getAllByLabelText('com_ui_personalization_saved_info_key')[1], {
      target: { value: 'role' },
    });
    fireEvent.change(screen.getAllByLabelText('com_ui_personalization_saved_info_value')[1], {
      target: { value: 'Designer' },
    });

    await user.click(screen.getByTestId('personalization-save'));

    expect(
      await screen.findByText('com_ui_personalization_error_saved_info_duplicate'),
    ).toBeInTheDocument();
    expect(mockedUpdateProfile).not.toHaveBeenCalled();
  });

  it('creates a custom style, selects it, and saves the custom response style', async () => {
    const user = userEvent.setup();
    await renderLoaded();
    const created = {
      ...customStyle,
      id: 'style_2',
      name: 'Stand-up',
      description: '',
      instructions: 'Three bullets: status, risks, next step.',
    };
    mockedCreateStyle.mockResolvedValueOnce({
      style: created,
      styles: { builtIn: [...PERSONALIZATION_BUILTIN_STYLES], custom: [customStyle, created] },
    });
    mockedUpdateProfile.mockResolvedValueOnce({
      profile: {
        ...baseProfile,
        responseStyle: 'custom',
        customStyleId: 'style_2',
      },
      styles: { builtIn: [...PERSONALIZATION_BUILTIN_STYLES], custom: [customStyle, created] },
    });

    await user.click(screen.getByRole('button', { name: 'com_ui_personalization_new_style' }));
    fireEvent.change(screen.getByLabelText('com_ui_personalization_style_name'), {
      target: { value: 'Stand-up' },
    });
    fireEvent.change(screen.getByLabelText('com_ui_personalization_style_instructions'), {
      target: { value: 'Three bullets: status, risks, next step.' },
    });
    await user.click(screen.getByRole('button', { name: 'com_ui_personalization_save_style' }));

    await waitFor(() => expect(mockedCreateStyle).toHaveBeenCalledTimes(1));
    expect(mockedCreateStyle).toHaveBeenCalledWith({
      name: 'Stand-up',
      description: '',
      instructions: 'Three bullets: status, risks, next step.',
    });
    expect(await screen.findByText('com_ui_personalization_style_created')).toBeInTheDocument();

    const radio = await screen.findByRole('radio', { name: /Stand-up/ });
    await user.click(radio);
    await user.click(screen.getByTestId('personalization-save'));

    await waitFor(() => expect(mockedUpdateProfile).toHaveBeenCalledTimes(1));
    expect(mockedUpdateProfile).toHaveBeenCalledWith(
      expect.objectContaining({ responseStyle: 'custom', customStyleId: 'style_2' }),
    );
  });

  it('edits and deletes custom styles and resets the draft when the active style is deleted', async () => {
    const user = userEvent.setup();
    await renderLoaded(
      { ...baseProfile, responseStyle: 'custom', customStyleId: 'style_1' },
      baseStyles(),
    );
    mockedUpdateStyle.mockResolvedValueOnce({
      style: { ...customStyle, name: 'Copy editor' },
      styles: {
        builtIn: [...PERSONALIZATION_BUILTIN_STYLES],
        custom: [{ ...customStyle, name: 'Copy editor' }],
      },
    });
    await user.click(
      screen.getByRole('button', {
        name: 'com_ui_personalization_edit_style: Editor',
      }),
    );
    const nameInput = screen.getByLabelText('com_ui_personalization_style_name');
    fireEvent.change(nameInput, { target: { value: 'Copy editor' } });
    await user.click(screen.getByRole('button', { name: 'com_ui_personalization_save_style' }));
    await waitFor(() =>
      expect(mockedUpdateStyle).toHaveBeenCalledWith('style_1', {
        name: 'Copy editor',
        description: 'Tightens prose',
        instructions: 'Edit for clarity.',
      }),
    );
    expect(await screen.findByText('com_ui_personalization_style_updated')).toBeInTheDocument();

    mockedDeleteStyle.mockResolvedValueOnce({
      ok: true,
      deletedStyleId: 'style_1',
      profile: { ...baseProfile, responseStyle: 'default', customStyleId: null },
      styles: { builtIn: [...PERSONALIZATION_BUILTIN_STYLES], custom: [] },
    });
    await user.click(
      screen.getByRole('button', {
        name: 'com_ui_personalization_delete_style: Copy editor',
      }),
    );
    await waitFor(() => expect(mockedDeleteStyle).toHaveBeenCalledWith('style_1'));
    expect(await screen.findByText('com_ui_personalization_style_deleted')).toBeInTheDocument();
    expect(
      screen.getByRole('radio', { name: /com_ui_personalization_style_default/ }),
    ).toBeChecked();
  });

  it('resets defaults and shows success feedback', async () => {
    const user = userEvent.setup();
    await renderLoaded();
    mockedResetProfile.mockResolvedValueOnce({
      profile: {
        customInstructions: '',
        responseStyle: 'default',
        customStyleId: null,
        applyToNewChats: true,
        savedInfo: [],
        pronunciation: [],
      },
      styles: baseStyles(),
    });

    await user.click(screen.getByTestId('personalization-reset'));

    await waitFor(() => expect(mockedResetProfile).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('com_ui_personalization_reset_done')).toBeInTheDocument();
    expect(screen.getByLabelText('com_ui_personalization_custom_instructions')).toHaveValue('');
    expect(screen.getByText('com_ui_personalization_saved_info_empty')).toBeInTheDocument();
  });

  it('previews the personalization prompt from the current draft', async () => {
    const user = userEvent.setup();
    await renderLoaded();
    mockedPreview.mockResolvedValueOnce({ prompt: '# User personalization\n\nUse metric units.' });

    await user.click(screen.getByRole('button', { name: 'com_ui_personalization_preview_button' }));

    await waitFor(() => expect(mockedPreview).toHaveBeenCalledTimes(1));
    expect(mockedPreview).toHaveBeenCalledWith(
      expect.objectContaining({
        customInstructions: 'Use metric units.',
        responseStyle: 'default',
        customStyleId: null,
        customStyles: [expect.objectContaining({ id: 'style_1', name: 'Editor' })],
      }),
    );
    expect(await screen.findByTestId('personalization-preview')).toHaveTextContent(
      '# User personalization',
    );
  });

  it('shows load failure and retries', async () => {
    const user = userEvent.setup();
    mockedGetProfile.mockReset();
    mockedGetProfile.mockRejectedValueOnce(new Error('Network down'));
    render(<PersonalizationSettings />);
    expect(await screen.findByText('Network down')).toBeInTheDocument();
    mockedGetProfile.mockResolvedValueOnce({ profile: baseProfile, styles: baseStyles() });
    await user.click(screen.getByRole('button', { name: 'com_ui_personalization_retry' }));
    expect(
      await screen.findByLabelText('com_ui_personalization_custom_instructions'),
    ).toBeInTheDocument();
  });

  it('shows validation errors from the custom style editor', async () => {
    const user = userEvent.setup();
    await renderLoaded();
    await user.click(screen.getByRole('button', { name: 'com_ui_personalization_new_style' }));
    const form = screen.getByRole('form', { name: 'com_ui_personalization_new_style' });
    await user.click(
      within(form).getByRole('button', { name: 'com_ui_personalization_save_style' }),
    );
    expect(
      await screen.findByText('com_ui_personalization_style_name_required'),
    ).toBeInTheDocument();
    expect(mockedCreateStyle).not.toHaveBeenCalled();
  });
});
