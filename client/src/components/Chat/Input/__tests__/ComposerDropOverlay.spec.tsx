import { render, screen } from '@testing-library/react';
import ComposerDropOverlay from '../ComposerDropOverlay';

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

describe('ComposerDropOverlay', () => {
  it('renders nothing when inactive', () => {
    render(<ComposerDropOverlay visible={false} />);
    expect(screen.queryByTestId('composer-drop-overlay')).not.toBeInTheDocument();
  });

  it('announces the drop target while dragging files', () => {
    render(<ComposerDropOverlay visible />);
    const overlay = screen.getByTestId('composer-drop-overlay');
    expect(overlay).toHaveAttribute('role', 'status');
    expect(overlay).toHaveAttribute('aria-live', 'polite');
    expect(overlay).toHaveTextContent('com_ui_upload_files');
    expect(overlay).toHaveTextContent('com_ui_drag_drop');
  });
});
