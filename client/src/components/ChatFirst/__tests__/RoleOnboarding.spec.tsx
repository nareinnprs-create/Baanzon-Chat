import { Provider, createStore } from 'jotai';
import { fireEvent, render, screen } from '@testing-library/react';
import {
  chatFirstRoleAtom,
  roleOnboardingCompletedAtom,
  roleOnboardingDismissedAtom,
} from '../state';
import RoleOnboarding from '../RoleOnboarding';

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

describe('RoleOnboarding', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('shows once when no role is selected and persists the chosen role', () => {
    const store = createStore();
    render(
      <Provider store={store}>
        <RoleOnboarding />
      </Provider>,
    );
    expect(screen.getByTestId('chat-first-role-onboarding')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('role-onboarding-student'));
    expect(store.get(chatFirstRoleAtom)).toBe('student');
    expect(store.get(roleOnboardingDismissedAtom)).toBe(true);
    expect(screen.queryByTestId('chat-first-role-onboarding')).not.toBeInTheDocument();
    const completion = store.get(roleOnboardingCompletedAtom);
    expect(completion).toMatchObject({ role: 'student', skipped: false });
    expect(typeof completion?.completedAt).toBe('string');
    expect(Number.isNaN(Date.parse(completion!.completedAt))).toBe(false);
    const persisted = JSON.parse(
      localStorage.getItem('baanzon.chatFirst.roleOnboardingCompleted') ?? 'null',
    );
    expect(persisted).toMatchObject({ role: 'student', skipped: false });
  });

  it('can be skipped and stays hidden on later renders', () => {
    const store = createStore();
    render(
      <Provider store={store}>
        <RoleOnboarding />
      </Provider>,
    );
    fireEvent.click(screen.getByTestId('role-onboarding-dismiss'));
    expect(store.get(roleOnboardingDismissedAtom)).toBe(true);
    expect(store.get(roleOnboardingCompletedAtom)).toMatchObject({
      role: null,
      skipped: true,
    });
    expect(screen.queryByTestId('chat-first-role-onboarding')).not.toBeInTheDocument();

    const secondStore = createStore();
    render(
      <Provider store={secondStore}>
        <RoleOnboarding />
      </Provider>,
    );
    expect(secondStore.get(roleOnboardingDismissedAtom)).toBe(true);
    expect(screen.queryByTestId('chat-first-role-onboarding')).not.toBeInTheDocument();
  });

  it('stays hidden when a role is already selected', () => {
    const store = createStore();
    store.set(chatFirstRoleAtom, 'research');
    render(
      <Provider store={store}>
        <RoleOnboarding />
      </Provider>,
    );
    expect(screen.queryByTestId('chat-first-role-onboarding')).not.toBeInTheDocument();
  });
});
