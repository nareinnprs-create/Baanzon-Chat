import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import type { TConversation } from 'librechat-data-provider';
import ComposerModelChip from '../ComposerModelChip';

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

const conversation = {
  endpoint: 'Opraiz',
  model: 'baanzon-code',
  reasoning_effort: 'medium',
} as unknown as TConversation;

describe('ComposerModelChip', () => {
  it('shows the model, lane badge and current effort', () => {
    render(<ComposerModelChip conversation={conversation} />);
    expect(screen.getByTestId('composer-model-chip')).toHaveTextContent('baanzon-code');
    const badge = screen.getByTestId('composer-route-badge');
    expect(badge).toHaveAttribute('data-lane', 'code');
    expect(badge).toHaveTextContent('Code');
    const effort = screen.getByTestId('composer-effort-button');
    expect(effort).toHaveAttribute('data-effort', 'medium');
    expect(effort).toHaveTextContent('Medium');
  });

  it('cycles effort auto -> low -> medium -> high', () => {
    render(
      <ComposerModelChip
        conversation={{ ...conversation, reasoning_effort: 'auto' } as unknown as TConversation}
      />,
    );
    const effort = screen.getByTestId('composer-effort-button');
    expect(effort).toHaveAttribute('data-effort', 'auto');
    fireEvent.click(effort);
    expect(effort).toHaveAttribute('data-effort', 'low');
    fireEvent.click(effort);
    expect(effort).toHaveAttribute('data-effort', 'medium');
    fireEvent.click(effort);
    expect(effort).toHaveAttribute('data-effort', 'high');
  });
});
