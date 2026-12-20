/* eslint-disable i18next/no-literal-string */
import React from 'react';
import { RecoilRoot } from 'recoil';
import userEvent from '@testing-library/user-event';
import { render, screen } from '@testing-library/react';
import CodeBlock from '~/components/Messages/Content/CodeBlock';

jest.mock('~/Providers', () => ({
  ...jest.requireActual('~/Providers'),
  useMessageContext: () => ({ messageId: 'm1', conversationId: 'c1', partIndex: 0 }),
  useToolCallsMapContext: () => ({}),
}));

beforeAll(() => {
  class MockIntersectionObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  Object.defineProperty(globalThis, 'IntersectionObserver', {
    writable: true,
    configurable: true,
    value: MockIntersectionObserver,
  });
});

function renderCode() {
  return render(
    <RecoilRoot>
      <CodeBlock
        lang="javascript"
        codeChildren={<span className="hljs-keyword">const</span>}
        allowExecution={false}
      />
    </RecoilRoot>,
  );
}

describe('CodeBlock wrap toggle', () => {
  it('shows the language label and starts unwrapped', () => {
    renderCode();

    expect(screen.getByText('javascript')).toBeInTheDocument();
    expect(screen.getByTestId('code-block')).toHaveAttribute('data-wrapped', 'false');
    expect(screen.getAllByTestId('code-wrap-toggle')[0]).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByTestId('code-block').querySelector('code')).toHaveClass('!whitespace-pre');
  });

  it('wraps long lines and unwraps again on toggle', async () => {
    const user = userEvent.setup();
    renderCode();

    const toggle = screen.getAllByTestId('code-wrap-toggle')[0];
    await user.click(toggle);

    expect(screen.getByTestId('code-block')).toHaveAttribute('data-wrapped', 'true');
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('code-block').querySelector('code')).toHaveClass(
      'whitespace-pre-wrap',
      'break-words',
    );

    await user.click(toggle);
    expect(screen.getByTestId('code-block')).toHaveAttribute('data-wrapped', 'false');
  });
});
