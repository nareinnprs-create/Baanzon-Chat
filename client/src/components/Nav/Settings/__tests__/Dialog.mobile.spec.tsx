import userEvent from '@testing-library/user-event';
import { render, screen } from 'test/layout-test-utils';
import { SettingsDialog } from '../index';

jest.mock('@librechat/client', () => ({
  ...jest.requireActual('@librechat/client'),
  useMediaQuery: () => true,
}));

jest.mock('../Content', () => ({
  __esModule: true,
  default: ({ activeTab }: { activeTab: string }) => <div data-testid="content">{activeTab}</div>,
}));

describe('SettingsDialog mobile navigation', () => {
  it('opens a tab detail view and returns to the tab list', async () => {
    render(<SettingsDialog open onOpenChange={jest.fn()} />);
    expect(screen.getByRole('heading', { name: /settings/i, level: 2 })).toBeInTheDocument();
    expect(screen.queryByTestId('content')).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('tab', { name: 'Chat' }));
    expect(screen.getByRole('button', { name: 'Back' })).toBeInTheDocument();
    expect(screen.getByTestId('content')).toHaveTextContent('chat');

    await userEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.queryByTestId('content')).not.toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Chat' })).toBeInTheDocument();
  });
});
