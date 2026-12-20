import { RecoilRoot } from 'recoil';
import { render, screen } from '@testing-library/react';
import { VOICE_LABELS as L } from '../labels';
import VoiceRoute from '~/routes/VoiceRoute';

jest.mock('~/hooks/AuthContext', () => ({
  useAuthToken: () => 'tok-123',
}));

jest.mock('~/components/Chat/Menus/OpenSidebar', () => ({
  __esModule: true,
  default: () => <button data-testid="voice-open-sidebar-button" />,
}));

jest.mock('~/components/Voice/useDiyaChatTurn', () => ({
  __esModule: true,
  default: () => jest.fn(),
}));

describe('VoiceRoute workspace', () => {
  it('renders the mobile-safe workspace shell with header, unsupported state, recent and help', () => {
    render(
      <RecoilRoot>
        <VoiceRoute />
      </RecoilRoot>,
    );

    expect(screen.getByRole('region', { name: L.title })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: L.title })).toBeInTheDocument();
    expect(screen.getByText(L.description)).toBeInTheDocument();
    expect(screen.getByTestId('voice-unsupported')).toHaveTextContent(L.unsupportedTitle);
    expect(screen.getByRole('heading', { name: L.recentHeading })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: L.helpTitle })).toBeInTheDocument();
    expect(screen.queryByTestId('diya-orb')).not.toBeInTheDocument();
  });
});
