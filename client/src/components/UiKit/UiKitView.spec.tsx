import '@testing-library/jest-dom';
import userEvent from '@testing-library/user-event';
import { render, screen, within } from '@testing-library/react';
import UiKitView from './UiKitView';

const SECTION_TITLES = [
  'Buttons',
  'Inputs and selects',
  'Badges and chips',
  'Cards and elevation',
  'Dialogs and popovers',
  'Empty, loading and error states',
  'Typography scale',
  'Color tokens',
  'Spacing scale',
  'Radius scale',
  'Motion',
  'Icons',
];

describe('UiKitView', () => {
  it('renders the catalogue heading and one labelled section per group', () => {
    render(<UiKitView />);

    expect(screen.getByRole('main')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'UI Kit' })).toBeInTheDocument();

    for (const title of SECTION_TITLES) {
      const heading = screen.getByRole('heading', { level: 2, name: title });
      const section = heading.closest('section');
      expect(section).not.toBeNull();
      expect(section).toHaveAttribute('aria-labelledby', heading.id);
    }
  });

  it('exposes accessible buttons, fields and async states', () => {
    render(<UiKitView />);

    expect(screen.getByRole('button', { name: 'Primary action' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Settings' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Disabled' })).toBeDisabled();

    const saving = screen.getByRole('button', { name: /Saving/ });
    expect(saving).toBeDisabled();
    expect(saving).toHaveAttribute('aria-busy', 'true');

    const email = screen.getByLabelText('Email address');
    expect(email).toHaveAttribute('type', 'email');

    const workspace = screen.getByLabelText('Workspace name');
    expect(workspace).toHaveAttribute('aria-invalid', 'true');
    const errorId = workspace.getAttribute('aria-describedby');
    expect(errorId).toBeTruthy();
    expect(document.getElementById(errorId as string)).toHaveTextContent(
      'Use at least three characters.',
    );

    expect(screen.getByLabelText('Disabled field')).toBeDisabled();
    expect(screen.getByLabelText('Plan')).toBeInTheDocument();

    const loading = screen.getByText('Loading…').closest('[role="status"]');
    expect(loading).not.toBeNull();
    expect(screen.getByRole('alert')).toHaveTextContent('Error:');
    expect(screen.getByText('No items yet')).toBeInTheDocument();
  });

  it('opens the dialog preview and returns focus to its trigger on close', async () => {
    const user = userEvent.setup();
    render(<UiKitView />);

    const trigger = screen.getByRole('button', { name: 'Open dialog preview' });
    await user.click(trigger);

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Dialog title')).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it('opens the dropdown menu preview', async () => {
    const user = userEvent.setup();
    render(<UiKitView />);

    await user.click(screen.getByRole('button', { name: 'Open menu preview' }));
    const menu = await screen.findByRole('menu');
    expect(within(menu).getByText('Notifications')).toBeInTheDocument();
    expect(within(menu).getByText('Delete')).toBeInTheDocument();
  });
});
