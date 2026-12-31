import { Provider as JotaiProvider, createStore } from 'jotai';
import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import Orb from '../Orb';
import { VoiceOrbStage, VoiceTranscript } from '../VoiceVisuals';
import { voiceMicLevelAtom, voiceOutputLevelAtom } from '../atoms';
import { formatVoiceDuration } from '../labels';

function renderWithAtoms(node: ReactNode, mic = 0, output = 0) {
  const store = createStore();
  store.set(voiceMicLevelAtom, mic);
  store.set(voiceOutputLevelAtom, output);
  return render(<JotaiProvider store={store}>{node}</JotaiProvider>);
}

describe('Orb v2 visuals', () => {
  it('marks the orb with status and interrupted classes', () => {
    render(<Orb status="offline" />);
    expect(screen.getByTestId('diya-orb')).toHaveClass('diya-orb--offline');
    expect(screen.getByTestId('diya-orb')).toHaveAttribute('data-status', 'offline');

    render(<Orb status="listening" interrupted />);
    const interrupted = screen.getAllByTestId('diya-orb')[1];
    expect(interrupted).toHaveClass('diya-orb--interrupted');
  });

  it('drives the stage level from output while speaking and mic while listening', () => {
    const { rerender } = renderWithAtoms(<VoiceOrbStage status="speaking" />, 0.1, 0.9);
    expect(screen.getByTestId('diya-orb')).toHaveStyle({ '--diya-level': '0.9' });

    rerender(
      <JotaiProvider store={createStore()}>
        <VoiceOrbStage status="listening" />
      </JotaiProvider>,
    );
    const store = createStore();
    store.set(voiceMicLevelAtom, 0.4);
    store.set(voiceOutputLevelAtom, 0.9);
    rerender(
      <JotaiProvider store={store}>
        <VoiceOrbStage status="listening" />
      </JotaiProvider>,
    );
    expect(screen.getByTestId('diya-orb')).toHaveStyle({ '--diya-level': '0.4' });
  });

  it('renders transcripts with dir=auto and a visual thumbnail when attached', () => {
    render(
      <VoiceTranscript
        transcripts={[
          {
            id: 'u1',
            role: 'user',
            text: 'مرحبا',
            final: true,
            at: 1,
            visual: {
              sources: ['camera'],
              frames: 1,
              thumbnail: 'data:image/jpeg;base64,AAAA',
            },
          },
        ]}
      />,
    );
    expect(screen.getByText('مرحبا')).toHaveAttribute('dir', 'auto');
    expect(screen.getByTestId('voice-transcript-visual-thumb')).toHaveAttribute(
      'src',
      'data:image/jpeg;base64,AAAA',
    );
  });

  it('formats durations with locale-aware units', () => {
    expect(formatVoiceDuration(120)).toMatch(/2/);
    expect(formatVoiceDuration(80)).toMatch(/1/);
    expect(formatVoiceDuration(45)).toMatch(/45/);
  });
});
