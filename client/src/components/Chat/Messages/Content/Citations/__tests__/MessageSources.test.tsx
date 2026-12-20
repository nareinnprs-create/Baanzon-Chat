import React from 'react';
import userEvent from '@testing-library/user-event';
import { render, screen, within } from '@testing-library/react';
import { flattenSearchResults } from '../types';
import MessageSources from '../MessageSources';

const searchResults = {
  '0': {
    organic: [
      {
        link: 'https://www.example.com/a',
        title: 'First source',
        snippet: 'Snippet for the first source',
      },
      {
        link: 'https://docs.example.org/b',
        title: 'Second source',
        snippet: 'Snippet for the second source',
      },
    ],
    references: [
      {
        link: 'https://www.example.com/a',
        title: 'Duplicate source',
        type: 'link',
      },
    ],
  },
} as unknown as Parameters<typeof MessageSources>[0]['searchResults'];

describe('flattenSearchResults', () => {
  it('flattens turns in order and drops duplicate links', () => {
    const sources = flattenSearchResults(searchResults);

    expect(sources).toHaveLength(2);
    expect(sources[0]).toMatchObject({
      title: 'First source',
      link: 'https://www.example.com/a',
    });
    expect(sources[1]).toMatchObject({ title: 'Second source' });
  });

  it('returns an empty list when there are no search results', () => {
    expect(flattenSearchResults(undefined)).toEqual([]);
    expect(flattenSearchResults(null)).toEqual([]);
  });
});

describe('MessageSources', () => {
  it('renders nothing without citation data', () => {
    const { container } = render(<MessageSources searchResults={undefined} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('opens the source drawer with every citation card from the sources button', async () => {
    const user = userEvent.setup();
    render(<MessageSources searchResults={searchResults} />);

    expect(screen.getByTestId('message-sources')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Sources 2' }));

    const drawer = await screen.findByTestId('source-drawer');
    expect(within(drawer).getByRole('dialog')).toHaveAttribute('aria-modal', 'true');
    expect(within(drawer).getAllByTestId('citation-card')).toHaveLength(2);
    expect(within(drawer).getByText('First source')).toBeInTheDocument();
    expect(within(drawer).getByText('Snippet for the first source')).toBeInTheDocument();
  });

  it('opens the drawer at the chosen domain chip and closes on Escape', async () => {
    const user = userEvent.setup();
    render(<MessageSources searchResults={searchResults} />);

    await user.click(screen.getByRole('button', { name: /Sources 2: docs\.example\.org/ }));
    expect(await screen.findByTestId('source-drawer')).toBeInTheDocument();

    await user.keyboard('{Escape}');
    expect(screen.queryByTestId('source-drawer')).not.toBeInTheDocument();
  });

  it('closes the drawer from its close button', async () => {
    const user = userEvent.setup();
    render(<MessageSources searchResults={searchResults} />);

    await user.click(screen.getByRole('button', { name: 'Sources 2' }));
    const drawer = await screen.findByTestId('source-drawer');
    await user.click(within(drawer).getByRole('button', { name: 'Close' }));

    expect(screen.queryByTestId('source-drawer')).not.toBeInTheDocument();
  });
});
