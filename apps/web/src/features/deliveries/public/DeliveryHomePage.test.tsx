import { act, render, screen, fireEvent } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@forethread/i18n', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

vi.mock('@forethread/ui-components', () => ({
  Alert: ({ title, children }: { title?: ReactNode; children: ReactNode }) => (
    <div role="alert">
      {title}
      {children}
    </div>
  ),
  Button: ({ children, onClick, ...rest }: Record<string, unknown>) => (
    <button
      type="button"
      onClick={onClick as () => void}
      data-testid={rest['data-testid'] as string}
    >
      {children as ReactNode}
    </button>
  ),
}));

import { rememberDeliveryPo } from './deliveryApp';
import DeliveryHomePage from './DeliveryHomePage';

function renderPage() {
  return render(
    <MemoryRouter>
      <DeliveryHomePage />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  localStorage.clear();
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => true });
});

describe('DeliveryHomePage (FOR-425)', () => {
  it('tells the person to scan the PO QR code', () => {
    renderPage();
    expect(screen.getByText('portal.app.scanHint')).toBeInTheDocument();
    expect(screen.queryByTestId('delivery-recent-list')).not.toBeInTheDocument();
  });

  it('lists the POs this phone opened, linking back to their delivery pages', () => {
    rememberDeliveryPo('tok-a', 'PO-0001');
    rememberDeliveryPo('tok b', null);
    renderPage();

    const links = screen.getAllByRole('link');
    expect(links[0]).toHaveAttribute('href', '/delivery/tok%20b');
    expect(links[0]).toHaveTextContent('portal.app.untitledPo');
    expect(links[1]).toHaveAttribute('href', '/delivery/tok-a');
    expect(links[1]).toHaveTextContent('PO-0001');
  });

  it('shows the offline notice with no connection', () => {
    Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => false });
    renderPage();
    expect(screen.getByText('portal.offline.title')).toBeInTheDocument();
  });

  it("offers Chrome's install prompt when the browser allows it", async () => {
    renderPage();
    const prompt = vi.fn().mockResolvedValue(undefined);
    const event = Object.assign(new Event('beforeinstallprompt'), {
      prompt,
      userChoice: Promise.resolve({ outcome: 'accepted' as const }),
    });
    act(() => {
      window.dispatchEvent(event);
    });

    fireEvent.click(screen.getByTestId('delivery-install-button'));
    expect(prompt).toHaveBeenCalled();
    await act(async () => {
      await event.userChoice;
    });
    expect(screen.queryByTestId('delivery-install-hint')).not.toBeInTheDocument();
  });
});
