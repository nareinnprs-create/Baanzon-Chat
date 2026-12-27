import React from 'react';
import { RecoilRoot } from 'recoil';
import userEvent from '@testing-library/user-event';
import { render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import OnboardingFlow, {
  ONBOARDING_MODE_KEY,
  ONBOARDING_STATUS_KEY,
  ONBOARDING_TASK_KEY,
} from '../OnboardingFlow';
import { LANGUAGE_CHOICES } from '~/components/Chat/LanguageFirst';

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

function renderFlow(props: React.ComponentProps<typeof OnboardingFlow> = {}) {
  return render(
    <RecoilRoot>
      <OnboardingFlow {...props} />
    </RecoilRoot>,
  );
}

describe('OnboardingFlow', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('opens as an accessible dialog on first run', () => {
    renderFlow();
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog).toHaveAccessibleName('com_ui_language_first_title');
    expect(screen.getByTestId('onboarding-language-hi')).toBeInTheDocument();
    expect(screen.getByTestId('onboarding-skip')).toBeInTheDocument();
    expect(screen.getByTestId('onboarding-next')).toBeInTheDocument();
  });

  it('portals the overlay to document.body outside transformed ancestors', () => {
    const { container } = render(
      <RecoilRoot>
        <div className="transform-gpu">
          <OnboardingFlow />
        </div>
      </RecoilRoot>,
    );
    const dialog = screen.getByTestId('onboarding-dialog');
    const backdrop = screen.getByTestId('onboarding-backdrop');
    expect(container.contains(dialog)).toBe(false);
    expect(dialog.closest('.transform-gpu')).toBeNull();
    expect(backdrop.parentElement).toBe(document.body);
    expect(backdrop).toHaveClass('fixed', 'inset-0', 'z-[200]');
    expect(screen.getByTestId('onboarding-close')).toBeInTheDocument();
  });

  it('keeps the footer actions outside the scrollable dialog body', () => {
    renderFlow();
    const dialog = screen.getByTestId('onboarding-dialog');
    const body = dialog.querySelector('.overflow-y-auto');
    expect(dialog).toHaveClass('flex', 'flex-col', 'overflow-hidden');
    expect(body).not.toBeNull();
    expect(body?.contains(screen.getByTestId('onboarding-skip'))).toBe(false);
    expect(body?.contains(screen.getByTestId('onboarding-next'))).toBe(false);
    expect(body).toHaveClass('overflow-y-auto');
    expect(screen.getByTestId('onboarding-language-grid')).toHaveClass(
      'grid-cols-2',
      'sm:grid-cols-4',
      'overflow-y-auto',
    );
  });

  it('offers English plus all 15 Indian languages', () => {
    renderFlow();
    expect(LANGUAGE_CHOICES.map(({ code }) => code)).toEqual([
      'en-US',
      'hi',
      'ta',
      'te',
      'bn',
      'mr',
      'kn',
      'ml',
      'gu',
      'pa',
      'or',
      'as',
      'ur',
      'mai',
      'sat',
      'ks',
    ]);
    expect(screen.getAllByTestId(/^onboarding-language-(?!grid$)/)).toHaveLength(16);
    for (const { code } of LANGUAGE_CHOICES) {
      expect(screen.getByTestId(`onboarding-language-${code}`)).toBeInTheDocument();
    }
  });

  it('selects an added language and clears the previous selection', async () => {
    renderFlow();
    await userEvent.click(screen.getByTestId('onboarding-language-hi'));
    await userEvent.click(screen.getByTestId('onboarding-language-or'));
    expect(window.localStorage.getItem('baanzon.languagePicked')).toBe('or');
    expect(screen.getByTestId('onboarding-language-or')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('onboarding-language-hi')).toHaveAttribute('aria-pressed', 'false');
  });

  it('stays hidden once the flow has been completed or skipped', () => {
    window.localStorage.setItem(ONBOARDING_STATUS_KEY, 'done');
    const { rerender } = renderFlow();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    window.localStorage.setItem(ONBOARDING_STATUS_KEY, 'skipped');
    rerender(
      <RecoilRoot>
        <OnboardingFlow />
      </RecoilRoot>,
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('remembers the chosen language for the app and first-run behavior', async () => {
    renderFlow();
    await userEvent.click(screen.getByTestId('onboarding-language-hi'));
    expect(window.localStorage.getItem('baanzon.languagePicked')).toBe('hi');
    expect(screen.getByTestId('onboarding-language-hi')).toHaveAttribute('aria-pressed', 'true');
  });

  it('walks language, mode and task steps and persists preferences', async () => {
    const onTaskSelect = jest.fn();
    renderFlow({ onTaskSelect });

    await userEvent.click(screen.getByTestId('onboarding-language-ta'));
    await userEvent.click(screen.getByTestId('onboarding-next'));

    expect(screen.getByRole('heading', { name: 'com_ui_preferences' })).toBeInTheDocument();
    await userEvent.click(screen.getByTestId('onboarding-mode-reasoning'));
    expect(window.localStorage.getItem(ONBOARDING_MODE_KEY)).toBe('reasoning');
    expect(screen.getByTestId('onboarding-mode-reasoning')).toHaveAttribute('aria-pressed', 'true');

    await userEvent.click(screen.getByTestId('onboarding-next'));
    expect(screen.getByRole('heading', { name: 'com_ui_examples' })).toBeInTheDocument();
    await userEvent.click(screen.getByTestId('onboarding-task-1'));

    expect(onTaskSelect).toHaveBeenCalledWith('com_ui_starter_2');
    expect(window.localStorage.getItem(ONBOARDING_TASK_KEY)).toBe('com_ui_starter_2');
    expect(window.localStorage.getItem(ONBOARDING_STATUS_KEY)).toBe('done');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('can go back between steps', async () => {
    renderFlow();
    await userEvent.click(screen.getByTestId('onboarding-next'));
    expect(screen.getByTestId('onboarding-back')).toBeInTheDocument();
    await userEvent.click(screen.getByTestId('onboarding-back'));
    expect(screen.getByTestId('onboarding-language-en-US')).toBeInTheDocument();
  });

  it('skips and remembers the skip so it does not return', async () => {
    const onClose = jest.fn();
    renderFlow({ onClose });
    await userEvent.click(screen.getByTestId('onboarding-skip'));
    expect(window.localStorage.getItem(ONBOARDING_STATUS_KEY)).toBe('skipped');
    expect(onClose).toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('closes with Escape and marks the flow skipped', async () => {
    renderFlow();
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(window.localStorage.getItem(ONBOARDING_STATUS_KEY)).toBe('skipped');
  });

  it('finishes from the last step with Done', async () => {
    renderFlow();
    await userEvent.click(screen.getByTestId('onboarding-next'));
    await userEvent.click(screen.getByTestId('onboarding-next'));
    await userEvent.click(screen.getByTestId('onboarding-done'));
    expect(window.localStorage.getItem(ONBOARDING_STATUS_KEY)).toBe('done');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
