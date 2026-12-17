import { QuickFilterBar } from '@forethread/ui-components';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

/**
 * FOR-428 — quick filters stay on one line on desktop and scroll sideways.
 * jsdom has no layout, so the scroller's widths are stubbed.
 */
function renderBar({ clientWidth, scrollWidth }: { clientWidth: number; scrollWidth: number }) {
  const widths = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(clientWidth);
  const scrollWidths = vi
    .spyOn(HTMLElement.prototype, 'scrollWidth', 'get')
    .mockReturnValue(scrollWidth);
  render(
    <QuickFilterBar label="Quick Filters:">
      <button type="button">All open</button>
      <button type="button">Closed</button>
    </QuickFilterBar>,
  );
  return () => {
    widths.mockRestore();
    scrollWidths.mockRestore();
  };
}

describe('QuickFilterBar', () => {
  it('renders the label and the chips', () => {
    const restore = renderBar({ clientWidth: 600, scrollWidth: 600 });
    expect(screen.getByText('Quick Filters:')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'All open' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Closed' })).toBeInTheDocument();
    restore();
  });

  it('shows no scroll arrows when every chip fits', () => {
    const restore = renderBar({ clientWidth: 600, scrollWidth: 600 });
    expect(screen.queryByRole('button', { name: 'Scroll filters right' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Scroll filters left' })).toBeNull();
    restore();
  });

  it('shows a right arrow that scrolls the hidden chips into view', () => {
    const restore = renderBar({ clientWidth: 300, scrollWidth: 900 });
    const scroller = screen.getByTestId('quick-filter-scroll');
    const scrollBy = vi.fn();
    scroller.scrollBy = scrollBy;

    expect(screen.queryByRole('button', { name: 'Scroll filters left' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Scroll filters right' }));

    expect(scrollBy).toHaveBeenCalledWith({ left: 210, behavior: 'smooth' });
    restore();
  });

  it('shows a left arrow once the chips are scrolled', () => {
    const restore = renderBar({ clientWidth: 300, scrollWidth: 900 });
    const scroller = screen.getByTestId('quick-filter-scroll');
    scroller.scrollLeft = 120;
    fireEvent.scroll(scroller);

    expect(screen.getByRole('button', { name: 'Scroll filters left' })).toBeInTheDocument();
    restore();
  });
});
