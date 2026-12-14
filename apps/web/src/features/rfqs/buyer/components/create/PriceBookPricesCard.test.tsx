import type { PriceBookLookupInput } from '@forethread/api-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';

import { PriceBookPricesCard } from './PriceBookPricesCard';
import type { WizardLineItem } from './wizard-types';

const mockLookup = vi.hoisted(() => vi.fn());

vi.mock('@forethread/i18n', () => ({
  useTranslation: () => ({
    t: (key: string, values?: Record<string, unknown>) =>
      values ? `${key} ${JSON.stringify(values)}` : key,
  }),
}));

vi.mock('@forethread/api-client', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  lookupPriceBookPrices: mockLookup,
}));

const items: WizardLineItem[] = [
  {
    key: 'l-cable',
    source: 'CATALOG',
    materialId: 'm-cable',
    materialName: 'TPS cable 2.5mm',
    quantity: 250,
    uom: 'm',
  },
  {
    key: 'l-switch',
    source: 'CATALOG',
    materialId: 'm-switch',
    materialName: 'Light switch',
    quantity: 10,
    uom: 'Each',
  },
  { key: 'l-manual', source: 'BOM', materialName: 'Site sign', quantity: 1, uom: 'ea' },
];

const vendors = [
  { companyId: 'v-1', companyName: 'Sparky Direct' },
  { companyId: 'v-2', companyName: 'Cable World' },
];

function renderCard(ui: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

describe('PriceBookPricesCard (FOR-422)', () => {
  beforeEach(() => {
    mockLookup.mockReset();
    mockLookup.mockImplementation((input: PriceBookLookupInput) =>
      Promise.resolve({
        targets: [
          {
            vendorId: 'v-1',
            branchId: 'br-1',
            priceBookId: 'book-1',
            items: [
              {
                materialId: 'm-cable',
                status: 'PRICED',
                price: '120.00',
                sellingUnit: 'drum',
                baseUnit: 'm',
                packQuantity: '100',
                supplierCode: 'C-1',
              },
              {
                materialId: 'm-switch',
                status: 'PRICED',
                price: '4.50',
                sellingUnit: 'ea',
                baseUnit: 'ea',
                packQuantity: '1',
                supplierCode: 'S-1',
              },
            ],
          },
          {
            vendorId: 'v-2',
            branchId: null,
            priceBookId: null,
            items: input.materialIds.map((materialId) => ({
              materialId,
              status: 'NO_PRICE_BOOK',
              price: null,
              sellingUnit: null,
              baseUnit: null,
              packQuantity: null,
              supplierCode: null,
            })),
          },
        ],
      }),
    );
  });

  it("shows each chosen vendor's price for each line, with the pack conversion", async () => {
    renderCard(
      <PriceBookPricesCard
        items={items}
        vendors={vendors}
        vendorBranches={{ 'v-1': { id: 'br-1', name: 'Brisbane', code: 'BNE' } }}
      />,
    );

    await waitFor(() =>
      expect(screen.getByTestId('price-book-cell-l-switch-v-1').textContent).toContain('4.50'),
    );
    expect(mockLookup).toHaveBeenCalledWith({
      targets: [
        { vendorId: 'v-1', branchId: 'br-1' },
        { vendorId: 'v-2', branchId: null },
      ],
      materialIds: ['m-cable', 'm-switch'],
    });

    const cable = screen.getByTestId('price-book-cell-l-cable-v-1').textContent ?? '';
    expect(cable).toContain('"needed":"250"');
    expect(cable).toContain('"packs":3');
    expect(cable).toContain('"covered":"300"');

    expect(screen.getByTestId('price-book-cell-l-cable-v-2').textContent).toBe(
      'create.review.priceBook.reason.NO_PRICE_BOOK',
    );
    expect(screen.getByTestId('price-book-cell-l-manual-v-1').textContent).toBe(
      'create.review.priceBook.reason.NO_ITEM',
    );
    expect(screen.getByText('Brisbane (BNE)')).toBeTruthy();
  });

  it('shows nothing without a vendor, a catalogue item, or permission to see prices', async () => {
    const { container, unmount } = renderCard(
      <PriceBookPricesCard items={items} vendors={[]} vendorBranches={{}} />,
    );
    expect(container.innerHTML).toBe('');
    unmount();

    mockLookup.mockRejectedValue(new Error('403'));
    renderCard(<PriceBookPricesCard items={items} vendors={vendors} vendorBranches={{}} />);
    await waitFor(() => expect(mockLookup).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByTestId('price-book-prices')).toBeNull());
  });
});
