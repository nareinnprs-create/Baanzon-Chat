import { render, screen } from '@testing-library/react';
import type { TUserMemory } from 'librechat-data-provider';
import MemoryCard from '../MemoryCard';

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

const memory = (overrides: Partial<TUserMemory> = {}): TUserMemory => ({
  _id: 'memory-1',
  key: 'favourite_drink',
  value: 'masala chai',
  updated_at: '2026-12-20T00:00:00.000Z',
  ...overrides,
});

describe('MemoryCard metadata', () => {
  it('renders source, confidence, expiry and metadata entries', () => {
    render(
      <MemoryCard
        memory={memory({
          source: 'agent',
          confidence: 0.8,
          expiresAt: '2026-12-28T00:00:00.000Z',
          metadata: { tags: ['drink'], note: 'prefers less sugar' },
        })}
        hasUpdateAccess={false}
      />,
    );

    const metadata = screen.getByTestId('memory-metadata');
    expect(metadata).toHaveTextContent('agent');
    expect(metadata).toHaveTextContent('80%');
    expect(metadata).toHaveTextContent('com_files_expires');
    expect(metadata).toHaveTextContent('tags: ["drink"]');
    expect(metadata).toHaveTextContent('note: prefers less sugar');
  });

  it('hides the metadata row when no optional fields are present', () => {
    render(<MemoryCard memory={memory()} hasUpdateAccess={false} />);

    expect(screen.queryByTestId('memory-metadata')).not.toBeInTheDocument();
  });
});
