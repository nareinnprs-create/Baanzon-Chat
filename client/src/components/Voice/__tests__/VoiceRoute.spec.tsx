import { RecoilRoot } from 'recoil';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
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

  it('redirects /voice to the conversation-backed overlay entry inside the router', () => {
    function ChatProbe() {
      const location = useLocation();
      return <div data-testid="chat-probe">{`${location.pathname}${location.search}`}</div>;
    }
    render(
      <RecoilRoot>
        <MemoryRouter initialEntries={['/voice']}>
          <Routes>
            <Route path="/voice" element={<VoiceRoute />} />
            <Route path="/c/:conversationId" element={<ChatProbe />} />
          </Routes>
        </MemoryRouter>
      </RecoilRoot>,
    );
    expect(screen.getByTestId('chat-probe')).toHaveTextContent('/c/new?voice=1');
  });
});
