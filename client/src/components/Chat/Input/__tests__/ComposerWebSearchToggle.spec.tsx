import userEvent from '@testing-library/user-event';
import { render, screen } from '@testing-library/react';
import ComposerWebSearchToggle from '../ComposerWebSearchToggle';

jest.setTimeout(30000);

const mockDebouncedChange = jest.fn();
let mockWebSearch: { toggleState: boolean; debouncedChange: jest.Mock } | undefined = {
  toggleState: false,
  debouncedChange: mockDebouncedChange,
};
let mockHasAccess = true;

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
  useHasAccess: () => mockHasAccess,
}));

jest.mock('~/Providers', () => ({
  useBadgeRowContext: () => ({ webSearch: mockWebSearch }),
}));

describe('ComposerWebSearchToggle', () => {
  beforeEach(() => {
    mockHasAccess = true;
    mockWebSearch = { toggleState: false, debouncedChange: mockDebouncedChange };
  });

  it('renders an accessible toggle and flips web search on click', async () => {
    render(<ComposerWebSearchToggle />);

    const toggle = screen.getByTestId('composer-web-search-toggle');
    expect(toggle).toHaveAttribute('aria-label', 'com_ui_web_search');
    expect(toggle).toHaveAttribute('aria-pressed', 'false');

    await userEvent.click(toggle);
    expect(mockDebouncedChange).toHaveBeenCalledWith({ value: true });
  });

  it('reflects the active state', () => {
    mockWebSearch = { toggleState: true, debouncedChange: mockDebouncedChange };
    render(<ComposerWebSearchToggle />);
    expect(screen.getByTestId('composer-web-search-toggle')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('renders nothing without permission or badge context', () => {
    mockHasAccess = false;
    const { container } = render(<ComposerWebSearchToggle />);
    expect(container).toBeEmptyDOMElement();

    mockHasAccess = true;
    mockWebSearch = undefined;
    const { container: second } = render(<ComposerWebSearchToggle />);
    expect(second).toBeEmptyDOMElement();
  });

  it('honors the disabled prop', () => {
    render(<ComposerWebSearchToggle disabled />);
    expect(screen.getByTestId('composer-web-search-toggle')).toBeDisabled();
  });
});
