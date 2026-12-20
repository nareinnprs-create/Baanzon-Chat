import React from 'react';
import userEvent from '@testing-library/user-event';
import { render, screen } from '@testing-library/react';
import { RecoilRoot, useRecoilValue, type MutableSnapshot } from 'recoil';
import FollowUpChips from '~/components/Chat/Messages/FollowUpChips';
import { ChatContext } from '~/Providers';
import store from '~/store';

const chatContext = (ask: jest.Mock) =>
  ({
    ask,
    index: 0,
  }) as unknown as React.ContextType<typeof ChatContext>;

function PromptProbe() {
  const prompt = useRecoilValue(store.activePromptByIndex(0));
  return <div data-testid="active-prompt">{prompt ?? ''}</div>;
}

function renderChips({
  autoSendPrompts,
  ask = jest.fn(() => true),
}: {
  autoSendPrompts: boolean;
  ask?: jest.Mock;
}) {
  const initializeState = ({ set }: MutableSnapshot) => {
    set(store.autoSendPrompts, autoSendPrompts);
  };
  const utils = render(
    <RecoilRoot initializeState={initializeState}>
      <ChatContext.Provider value={chatContext(ask)}>
        <FollowUpChips messageId="assistant-1" />
        <PromptProbe />
      </ChatContext.Provider>
    </RecoilRoot>,
  );
  return { ...utils, ask };
}

describe('FollowUpChips', () => {
  it('renders the three default follow-up suggestions after a settled response', () => {
    renderChips({ autoSendPrompts: false });

    expect(screen.getByTestId('follow-up-chips')).toHaveAttribute('data-message-id', 'assistant-1');
    expect(screen.getByRole('button', { name: 'Summarize' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Explain simpler' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next steps' })).toBeInTheDocument();
  });

  it('fills the composer instead of sending when auto-send is off', async () => {
    const user = userEvent.setup();
    const { ask } = renderChips({ autoSendPrompts: false });

    await user.click(screen.getByRole('button', { name: 'Explain simpler' }));

    expect(ask).not.toHaveBeenCalled();
    expect(screen.getByTestId('active-prompt')).toHaveTextContent('Explain that more simply.');
  });

  it('submits through the existing chat ask hook when auto-send is on', async () => {
    const user = userEvent.setup();
    const { ask } = renderChips({ autoSendPrompts: true });

    await user.click(screen.getByRole('button', { name: 'Next steps' }));

    expect(ask).toHaveBeenCalledWith({ text: 'What are the next steps?' });
  });
});
