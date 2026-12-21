import { fireEvent, render, screen } from '@testing-library/react';
import type { LiveVisualFrame, LiveVisualSourceState } from '../types';
import type { LiveVisualHandle } from '../useLiveVisual';
import { LIVE_LABELS as L, liveErrorMessage } from '../labels';
import LiveVisualControls from '../LiveVisualControls';

const OFF: LiveVisualSourceState = { status: 'off', error: null, frame: null };

function makeFrame(source: 'camera' | 'screen'): LiveVisualFrame {
  return {
    id: `${source}-1`,
    source,
    dataUrl: `data:image/jpeg;base64,${source}`,
    mimeType: 'image/jpeg',
    width: 640,
    height: 360,
    capturedAt: 1,
  };
}

function makeHandle(overrides: Partial<LiveVisualHandle> = {}): LiveVisualHandle {
  return {
    camera: OFF,
    screen: OFF,
    cameraSupported: true,
    screenSupported: true,
    frames: [],
    error: null,
    startCamera: jest.fn(() => Promise.resolve()),
    stopCamera: jest.fn(),
    toggleCamera: jest.fn(),
    startScreen: jest.fn(() => Promise.resolve()),
    stopScreen: jest.fn(),
    toggleScreen: jest.fn(),
    stopAll: jest.fn(),
    captureNow: jest.fn(() => Promise.resolve()),
    dismissError: jest.fn(),
    getAttachment: jest.fn(() => null),
    ...overrides,
  };
}

describe('LiveVisualControls', () => {
  it('renders keyboard-accessible camera and screen toggles with aria-pressed off', () => {
    const live = makeHandle();
    render(<LiveVisualControls live={live} />);

    const camera = screen.getByRole('button', { name: L.cameraStart });
    const share = screen.getByRole('button', { name: L.screenStart });
    expect(camera.tagName).toBe('BUTTON');
    expect(share.tagName).toBe('BUTTON');
    expect(camera).toHaveAttribute('aria-pressed', 'false');
    expect(share).toHaveAttribute('aria-pressed', 'false');
    camera.focus();
    expect(camera).toHaveFocus();
    expect(screen.getByRole('button', { name: L.snapshot })).toBeDisabled();
    expect(screen.queryByTestId('voice-live-status')).not.toBeInTheDocument();
    expect(screen.queryByTestId('voice-live-preview')).not.toBeInTheDocument();

    fireEvent.click(camera);
    fireEvent.click(share);
    expect(live.toggleCamera).toHaveBeenCalledTimes(1);
    expect(live.toggleScreen).toHaveBeenCalledTimes(1);
  });

  it('shows live status, privacy hint, preview thumbnail and stop controls', () => {
    const frame = makeFrame('camera');
    const live = makeHandle({
      camera: { status: 'live', error: null, frame },
      frames: [frame],
    });
    render(<LiveVisualControls live={live} />);

    const camera = screen.getByRole('button', { name: L.cameraStop });
    expect(camera).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('voice-live-status')).toHaveTextContent(L.statusCamera);
    expect(screen.getByTestId('voice-live-privacy')).toHaveTextContent(L.privacy);
    const img = screen.getByRole('img', { name: L.previewCamera });
    expect(img).toHaveAttribute('src', frame.dataUrl);
    expect(screen.getByTestId('voice-live-preview-source')).toHaveTextContent(L.badgeCamera);

    fireEvent.click(screen.getByRole('button', { name: L.snapshot }));
    expect(live.captureNow).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: L.stopAll }));
    expect(live.stopAll).toHaveBeenCalledTimes(1);
  });

  it('prefers the screen preview and reports both sources when both are live', () => {
    const cameraFrame = makeFrame('camera');
    const screenFrame = makeFrame('screen');
    const live = makeHandle({
      camera: { status: 'live', error: null, frame: cameraFrame },
      screen: { status: 'live', error: null, frame: screenFrame },
      frames: [screenFrame, cameraFrame],
    });
    render(<LiveVisualControls live={live} />);

    expect(screen.getByTestId('voice-live-status')).toHaveTextContent(L.statusBoth);
    expect(screen.getByRole('img', { name: L.previewScreen })).toHaveAttribute(
      'src',
      screenFrame.dataUrl,
    );
    expect(screen.getByTestId('voice-live-preview-source')).toHaveTextContent(L.badgeScreen);
  });

  it('shows requesting status while a permission prompt is open', () => {
    const live = makeHandle({
      camera: { status: 'requesting', error: null, frame: null },
    });
    render(<LiveVisualControls live={live} />);

    expect(screen.getByTestId('voice-live-status')).toHaveTextContent(L.requestingCamera);
    expect(screen.getByRole('button', { name: L.cameraStart })).toBeDisabled();
  });

  it('surfaces permission errors with retry and dismiss controls', () => {
    const live = makeHandle({
      camera: { status: 'error', error: 'denied', frame: null },
      error: { source: 'camera', code: 'denied' },
    });
    render(<LiveVisualControls live={live} />);

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(liveErrorMessage('camera', 'denied'));
    fireEvent.click(screen.getByRole('button', { name: L.retry }));
    expect(live.startCamera).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: L.dismiss }));
    expect(live.dismissError).toHaveBeenCalledTimes(1);
  });

  it('shows unsupported fallback hints and disables unsupported toggles', () => {
    const live = makeHandle({
      cameraSupported: false,
      screenSupported: false,
    });
    render(<LiveVisualControls live={live} />);

    expect(screen.getByTestId('voice-live-unsupported')).toHaveTextContent(L.cameraUnsupported);
    expect(screen.getByTestId('voice-live-unsupported')).toHaveTextContent(L.screenUnsupported);
    expect(screen.getByRole('button', { name: L.cameraStart })).toBeDisabled();
    expect(screen.getByRole('button', { name: L.screenStart })).toBeDisabled();
  });
});
