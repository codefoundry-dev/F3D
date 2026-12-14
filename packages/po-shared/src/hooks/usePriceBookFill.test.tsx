const mockLookup = vi.hoisted(() => vi.fn());

vi.mock('@forethread/api-client', () => ({
  lookupPriceBookPrices: mockLookup,
  queryKeys: {
    priceBooks: { linePrices: (input: object) => ['price-books', 'line-prices', input] },
  },
}));

import type { PriceBookItemPriceDto, PriceBookLookupInput } from '@forethread/api-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { useForm } from 'react-hook-form';

import { EMPTY_LINE_ITEM, type FormValues } from '../schemas/create-po.schema';

import { usePriceBookFill } from './usePriceBookFill';

/** Vendor v-1 sells the switch at 4.50 each; v-2 at 5.00; v-3 has no book. */
const BOOKS: Record<string, Partial<PriceBookItemPriceDto>> = {
  'v-1': { status: 'PRICED', price: '4.50', sellingUnit: 'ea', baseUnit: 'ea', packQuantity: '1' },
  'v-2': { status: 'PRICED', price: '5.00', sellingUnit: 'ea', baseUnit: 'ea', packQuantity: '1' },
};

function answer(input: PriceBookLookupInput) {
  return Promise.resolve({
    targets: input.targets.map((target) => ({
      vendorId: target.vendorId,
      branchId: target.branchId ?? null,
      priceBookId: BOOKS[target.vendorId] ? `book-${target.vendorId}` : null,
      items: input.materialIds.map((materialId) => ({
        materialId,
        status: 'NO_PRICE_BOOK',
        price: null,
        sellingUnit: null,
        baseUnit: 'ea',
        packQuantity: null,
        supplierCode: null,
        ...BOOKS[target.vendorId],
      })),
    })),
  });
}

function setup({ enabled = true, unitPrice = 0 } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return renderHook(
    () => {
      const form = useForm<FormValues>({
        defaultValues: {
          vendorId: '',
          vendorBranchId: '',
          lineItems: [
            {
              ...EMPTY_LINE_ITEM,
              materialName: 'Light switch',
              materialId: 'm-switch',
              unitOfMeasure: 'ea',
              quantityOrdered: 10,
              unitPrice,
            },
          ],
        },
      });
      return { form, fill: usePriceBookFill({ form, enabled }) };
    },
    { wrapper },
  );
}

const priceOf = (hook: ReturnType<typeof setup>) =>
  hook.result.current.form.getValues('lineItems.0.unitPrice');

describe('usePriceBookFill (FOR-422)', () => {
  beforeEach(() => {
    mockLookup.mockReset();
    mockLookup.mockImplementation(answer);
  });

  it('fills the price once a vendor is picked, and refills on a change of vendor', async () => {
    const hook = setup();
    act(() => hook.result.current.form.setValue('vendorId', 'v-1'));
    await waitFor(() => expect(priceOf(hook)).toBe(4.5));
    expect(mockLookup).toHaveBeenCalledWith({
      targets: [{ vendorId: 'v-1', branchId: null }],
      materialIds: ['m-switch'],
    });
    expect(hook.result.current.fill.hintFor(0)).toEqual({ kind: 'filled', price: 4.5, unit: 'ea' });

    // No price typed over it: the new vendor's price goes straight in.
    act(() => hook.result.current.form.setValue('vendorId', 'v-2'));
    await waitFor(() => expect(priceOf(hook)).toBe(5));
    expect(hook.result.current.fill.refillPrompt).toBeNull();

    // A vendor with no book takes the old book's price away, and says why.
    act(() => hook.result.current.form.setValue('vendorId', 'v-3'));
    await waitFor(() => expect(priceOf(hook)).toBe(0));
    expect(hook.result.current.fill.hintFor(0)).toMatchObject({ reason: 'NO_PRICE_BOOK' });
  });

  it('asks before replacing a price the buyer typed, and keeps it when told to', async () => {
    const hook = setup();
    act(() => hook.result.current.form.setValue('vendorId', 'v-1'));
    await waitFor(() => expect(priceOf(hook)).toBe(4.5));
    act(() => hook.result.current.form.setValue('lineItems.0.unitPrice', 3.99));

    act(() => hook.result.current.form.setValue('vendorId', 'v-2'));
    await waitFor(() => expect(hook.result.current.fill.refillPrompt?.editedCount).toBe(1));
    act(() => hook.result.current.fill.refillPrompt?.keep());
    await waitFor(() => expect(hook.result.current.fill.refillPrompt).toBeNull());
    expect(priceOf(hook)).toBe(3.99);
  });

  it('replaces a typed price when the buyer says so', async () => {
    const hook = setup();
    act(() => hook.result.current.form.setValue('vendorId', 'v-1'));
    await waitFor(() => expect(priceOf(hook)).toBe(4.5));
    act(() => hook.result.current.form.setValue('lineItems.0.unitPrice', 3.99));

    act(() => hook.result.current.form.setValue('vendorId', 'v-2'));
    await waitFor(() => expect(hook.result.current.fill.refillPrompt).not.toBeNull());
    act(() => hook.result.current.fill.refillPrompt?.replace());
    await waitFor(() => expect(priceOf(hook)).toBe(5));
    expect(hook.result.current.fill.refillPrompt).toBeNull();

    // Later edits are the buyer's again.
    act(() => hook.result.current.form.setValue('lineItems.0.unitPrice', 4.1));
    expect(priceOf(hook)).toBe(4.1);
  });

  it('keeps a price typed before any vendor was picked, without asking', async () => {
    const hook = setup({ unitPrice: 6 });
    act(() => hook.result.current.form.setValue('vendorId', 'v-1'));
    await waitFor(() => expect(mockLookup).toHaveBeenCalled());
    await waitFor(() =>
      expect(hook.result.current.fill.hintFor(0)).toMatchObject({ kind: 'filled' }),
    );
    expect(priceOf(hook)).toBe(6);
    expect(hook.result.current.fill.refillPrompt).toBeNull();
  });

  it('does nothing in change mode: an issued PO keeps its prices', async () => {
    const hook = setup({ enabled: false });
    act(() => hook.result.current.form.setValue('vendorId', 'v-1'));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(mockLookup).not.toHaveBeenCalled();
    expect(priceOf(hook)).toBe(0);
    expect(hook.result.current.fill.hintFor(0)).toBeNull();
  });
});
