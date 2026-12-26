import { fireEvent, render, screen } from '@testing-library/react';
import ShareTargetHandler, {
  formatSharedText,
  parseShareParams,
} from '~/components/Offline/ShareTargetHandler';

jest.mock('~/hooks/useLocalize', () => ({
  __esModule: true,
  default: () => (key: string) => key,
}));

describe('ShareTargetHandler', () => {
  it('parses share_target query params and ignores empty searches', () => {
    expect(parseShareParams('')).toBeNull();
    expect(parseShareParams('?foo=bar')).toBeNull();
    expect(parseShareParams('?title=Hi&text=Body&url=https%3A%2F%2Fexample.com')).toEqual({
      title: 'Hi',
      text: 'Body',
      url: 'https://example.com',
    });
    expect(parseShareParams('?text=%20%20')).toBeNull();
  });

  it('formats non-empty shared fields as newline-separated text', () => {
    expect(formatSharedText({ title: 'Hi', text: '', url: 'https://example.com' })).toBe(
      'Hi\nhttps://example.com',
    );
    expect(formatSharedText({ title: '', text: 'only text', url: '' })).toBe('only text');
  });

  it('previews shared content and hands it to onShare', () => {
    const onShare = jest.fn();
    render(
      <ShareTargetHandler
        search="?title=Hello&text=World&url=https%3A%2F%2Fexample.com"
        onShare={onShare}
      />,
    );

    expect(screen.getByTestId('share-target')).toBeInTheDocument();
    expect(screen.getByTestId('share-target-preview')).toHaveTextContent(
      'Hello World https://example.com',
    );

    fireEvent.click(screen.getByTestId('share-target-use'));

    expect(onShare).toHaveBeenCalledWith({
      title: 'Hello',
      text: 'World',
      url: 'https://example.com',
    });
    expect(screen.queryByTestId('share-target')).not.toBeInTheDocument();
  });

  it('can be dismissed and renders nothing without share params', () => {
    const { rerender, container } = render(<ShareTargetHandler search="?text=hello" />);
    expect(screen.getByTestId('share-target')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('share-target-dismiss'));
    expect(screen.queryByTestId('share-target')).not.toBeInTheDocument();

    rerender(<ShareTargetHandler search="" />);
    expect(container).toBeEmptyDOMElement();
  });

  it('updates the preview when the query string changes while mounted', () => {
    const { rerender } = render(<ShareTargetHandler search="?text=first" />);
    expect(screen.getByTestId('share-target-preview')).toHaveTextContent('first');

    rerender(<ShareTargetHandler search="?text=second&url=https%3A%2F%2Fexample.com" />);
    expect(screen.getByTestId('share-target-preview')).toHaveTextContent(
      'second https://example.com',
    );

    rerender(<ShareTargetHandler search="" />);
    expect(screen.queryByTestId('share-target')).not.toBeInTheDocument();
  });
});
