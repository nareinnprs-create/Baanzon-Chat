import { fireEvent, render, screen } from '@testing-library/react';
import type { VoiceTranscript as VoiceTranscriptLine } from '../types';
import {
  VoiceActionBar,
  VoiceErrorAlert,
  VoiceOrbStage,
  VoiceStatusPill,
  VoiceTranscript,
  VoiceWaveform,
} from '../VoiceVisuals';
import { VOICE_LABELS as L } from '../labels';

const transcripts: VoiceTranscriptLine[] = [
  { id: 'u1', role: 'user', text: 'Hello Diya', final: true, at: 1 },
  { id: 'a1', role: 'assistant', text: 'Hi there', final: true, at: 2 },
  { id: 'u2', role: 'user', text: 'Still talking', final: false, at: 3 },
];

describe('shared voice visuals', () => {
  it('renders the live status pill with its label and screen-reader hint', () => {
    render(<VoiceStatusPill status="listening" hint={L.announceListening} />);

    const status = screen.getByTestId('voice-status');
    expect(status).toHaveAttribute('role', 'status');
    expect(status).toHaveAttribute('aria-live', 'polite');
    expect(status).toHaveTextContent(L.statusListening);
    expect(status).toHaveTextContent(L.announceListening);
  });

  it('renders the waveform as decorative and animates only on motion-safe speaking', () => {
    const { rerender } = render(<VoiceWaveform status="idle" />);
    const idle = screen.getByTestId('voice-waveform');
    expect(idle).toHaveAttribute('aria-hidden', 'true');
    expect(idle.querySelectorAll('span')).toHaveLength(16);
    expect(idle.querySelector('.animate-pulse')).toBeNull();

    rerender(<VoiceWaveform status="speaking" />);
    const speaking = screen.getByTestId('voice-waveform');
    expect(speaking.querySelectorAll('.motion-safe\\:animate-pulse').length).toBeGreaterThan(0);
    expect(speaking.querySelector('.animate-pulse')).toBeNull();
  });

  it('renders the orb stage with the orb and level meter, toggling on click', () => {
    const onToggle = jest.fn();
    render(<VoiceOrbStage status="idle" micLevel={0.4} onToggle={onToggle} />);

    fireEvent.click(screen.getByTestId('diya-orb'));
    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('voice-waveform')).toBeInTheDocument();
  });

  it('renders transcript roles, interim ellipsis and the empty hint', () => {
    const { rerender } = render(<VoiceTranscript transcripts={[]} />);
    expect(screen.getByTestId('voice-transcript-empty')).toHaveTextContent(L.transcriptEmpty);

    rerender(<VoiceTranscript transcripts={transcripts} />);
    expect(screen.getAllByText(L.speakerYou).length).toBeGreaterThan(0);
    expect(screen.getByText(L.speakerAssistant)).toBeInTheDocument();
    expect(screen.getByText('Hello Diya')).toBeInTheDocument();
    expect(screen.getByText(/Still talking/)).toBeInTheDocument();
  });

  it('distinguishes quota warnings from errors and shows retry only when provided', () => {
    const onRetry = jest.fn();
    const { rerender } = render(
      <VoiceErrorAlert error={L.quotaReached} testId="quota-alert" onRetry={onRetry} />,
    );
    expect(screen.getByTestId('quota-alert')).toHaveTextContent(L.quotaTitle);
    expect(screen.getByTestId('quota-alert')).toHaveTextContent(L.quotaReached);
    fireEvent.click(screen.getByRole('button', { name: L.retry }));
    expect(onRetry).toHaveBeenCalledTimes(1);

    rerender(<VoiceErrorAlert error={L.turnUnavailable} testId="error-alert" />);
    expect(screen.getByTestId('error-alert')).toHaveTextContent(L.errorTitle);
    expect(screen.getByTestId('error-alert')).toHaveTextContent(L.turnUnavailable);
    expect(screen.queryByRole('button', { name: L.retry })).not.toBeInTheDocument();
  });

  it('shows mute, interrupt and end controls according to the session status', () => {
    const onToggleMute = jest.fn();
    const onInterrupt = jest.fn();
    const onEnd = jest.fn();
    const { rerender } = render(
      <VoiceActionBar
        status="idle"
        onToggleMute={onToggleMute}
        onInterrupt={onInterrupt}
        onEnd={onEnd}
      />,
    );
    expect(screen.queryByRole('button', { name: L.mute })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: L.bargeIn })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: L.endSession }));
    expect(onEnd).toHaveBeenCalledTimes(1);

    rerender(
      <VoiceActionBar
        status="speaking"
        muted
        onToggleMute={onToggleMute}
        onInterrupt={onInterrupt}
      />,
    );
    const unmute = screen.getByRole('button', { name: L.unmute });
    expect(unmute).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(unmute);
    expect(onToggleMute).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: L.bargeIn }));
    expect(onInterrupt).toHaveBeenCalledTimes(1);
  });
});
