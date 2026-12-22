import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import CameraScanButton, {
  CAMERA_SCAN_EVENT,
  CAMERA_SCAN_STORAGE_KEY,
  queueCameraScan,
} from '~/components/Offline/CameraScanButton';

jest.mock('~/hooks/useLocalize', () => ({
  __esModule: true,
  default: () => (key: string) => key,
}));

describe('CameraScanButton', () => {
  beforeEach(() => {
    sessionStorage.clear();
  });

  afterEach(() => {
    sessionStorage.clear();
  });

  it('renders a rear-camera file input and opens it from the button', () => {
    render(<CameraScanButton />);
    const input = screen.getByTestId('camera-scan-input') as HTMLInputElement;
    const clickSpy = jest.spyOn(input, 'click').mockImplementation(() => undefined);

    expect(input).toHaveAttribute('type', 'file');
    expect(input).toHaveAttribute('accept', 'image/*');
    expect(input).toHaveAttribute('capture', 'environment');

    fireEvent.click(screen.getByTestId('camera-scan-button'));
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });

  it('passes the captured file to onCapture', async () => {
    const onCapture = jest.fn();
    render(<CameraScanButton onCapture={onCapture} />);
    const input = screen.getByTestId('camera-scan-input') as HTMLInputElement;
    const file = new File(['scan-bytes'], 'receipt.jpg', { type: 'image/jpeg' });

    fireEvent.change(input, { target: { files: [file] } });

    await waitFor(() => expect(onCapture).toHaveBeenCalledWith(file));
  });

  it('queues the scan in sessionStorage and emits the camera-scan event by default', async () => {
    const listener = jest.fn();
    window.addEventListener(CAMERA_SCAN_EVENT, listener);
    render(<CameraScanButton />);
    const input = screen.getByTestId('camera-scan-input') as HTMLInputElement;
    const file = new File(['scan-bytes'], 'notes.png', { type: 'image/png' });

    fireEvent.change(input, { target: { files: [file] } });

    await waitFor(() => expect(listener).toHaveBeenCalledTimes(1));
    const stored = JSON.parse(sessionStorage.getItem(CAMERA_SCAN_STORAGE_KEY) ?? '{}');
    expect(stored).toMatchObject({ fileName: 'notes.png', mimeType: 'image/png' });
    expect(stored.dataUrl).toMatch(/^data:image\/png;base64,/);
    expect((listener.mock.calls[0][0] as CustomEvent).detail.fileName).toBe('notes.png');
    window.removeEventListener(CAMERA_SCAN_EVENT, listener);
  });

  it('queueCameraScan reads the file as a data URL', async () => {
    const file = new File(['hello'], 'doc.txt', { type: 'text/plain' });
    const payload = await queueCameraScan(file);

    expect(payload.fileName).toBe('doc.txt');
    expect(payload.size).toBe(5);
    expect(payload.dataUrl).toMatch(/^data:text\/plain;base64,/);
  });
});
