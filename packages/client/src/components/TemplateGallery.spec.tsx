import { Image } from 'lucide-react';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import TemplateGallery, { type TemplateItem } from './TemplateGallery';

const items: TemplateItem[] = [
  { id: 'poster', title: 'Poster', description: 'A tall announcement', icon: Image },
  { id: 'logo', title: 'Logo', description: 'A square mark' },
];

describe('TemplateGallery', () => {
  it('renders every template as a button with its description', () => {
    render(<TemplateGallery items={items} onSelect={() => undefined} />);

    expect(screen.getByRole('button', { name: /Poster/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Logo/ })).toBeInTheDocument();
    expect(screen.getByText('A tall announcement')).toBeInTheDocument();
  });

  it('hands the selected template back to the caller', () => {
    const onSelect = jest.fn();
    render(<TemplateGallery items={items} onSelect={onSelect} />);

    fireEvent.click(screen.getByRole('button', { name: /Logo/ }));

    expect(onSelect).toHaveBeenCalledWith(items[1]);
  });

  it('keeps the icon decorative so the title is not read twice', () => {
    const { container } = render(<TemplateGallery items={items} onSelect={() => undefined} />);

    expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
  });
});
