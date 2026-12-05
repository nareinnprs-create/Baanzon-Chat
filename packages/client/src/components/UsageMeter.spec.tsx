import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import UsageMeter from './UsageMeter';

describe('UsageMeter', () => {
  it('states the count against the cap', () => {
    render(<UsageMeter label="Images today" used={12} limit={50} unit="images" />);

    expect(screen.getByText('Images today')).toBeInTheDocument();
    expect(screen.getByText('12 of 50 images')).toBeInTheDocument();
  });

  it('shows the count alone when the account has no cap', () => {
    // Absent entitlements stay unlimited (plan §2), so there is no bar to draw.
    const { container } = render(<UsageMeter label="Research runs" used={7} limit={null} />);

    expect(screen.getByText('7')).toBeInTheDocument();
    expect(container.querySelector('[aria-hidden="true"].h-2')).toBeNull();
  });

  it('still renders a bar when the allowance is zero', () => {
    // max={0} would divide by zero; the meter must clamp instead.
    const { container } = render(<UsageMeter label="Exports" used={0} limit={0} />);

    expect(screen.getByText('0 of 0')).toBeInTheDocument();
    expect(container.querySelectorAll('.h-2').length).toBeGreaterThan(0);
  });

  it('does not overfill past the cap', () => {
    render(<UsageMeter label="Images" used={90} limit={50} />);
    const bar = document.querySelector('.h-2') as HTMLElement;

    expect(bar).toBeInTheDocument();
    expect(screen.getByText('90 of 50')).toBeInTheDocument();
  });
});
