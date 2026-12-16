import type {
  ProjectListItem,
  RfqAvailabilityResult,
  SuggestedAlternativesLookupResultDto,
} from '@forethread/api-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';

import type { AllocationMap } from './availability';
import { StepLineItems } from './StepLineItems';
import type { WizardLineItem } from './wizard-types';

// FOR-416: a line for a Master Catalogue item offers Suggested Alternatives,
// shown as similar items nobody has checked, and the buyer may swap one in.

const mockLookup = vi.hoisted(() => vi.fn());

vi.mock('@forethread/api-client', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  lookupSuggestedAlternatives: mockLookup,
}));
vi.mock('@forethread/i18n', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) =>
      opts && 'count' in opts ? `${key}:${String(opts.count)}` : key,
  }),
}));
vi.mock('../../services/rfqs.service', () => ({
  useRfqMaterialSuggestions: () => ({
    data: { results: [], frequentlyUsed: [], recentlyUsed: [] },
    isLoading: false,
  }),
}));
vi.mock('@forethread/ui-components', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  MaterialSearchPanel: () => null,
}));

const projects = [{ id: 'p1', name: 'Alpha Construction' }] as ProjectListItem[];

const line = (over: Partial<WizardLineItem>): WizardLineItem => ({
  key: 'k-1',
  source: 'CATALOG',
  materialName: 'Switch 1 Gang White',
  quantity: 4,
  uom: 'ea',
  projectId: 'p1',
  ...over,
});

const answer: SuggestedAlternativesLookupResultDto = {
  items: [
    {
      materialId: 'm-clipsal',
      internalId: 'FT-000101',
      alternatives: [
        {
          id: 'm-hpm',
          internalId: 'FT-000202',
          name: 'HPM Switch 1 Gang White',
          manufacturer: 'HPM',
          manufacturerPartNumber: 'HPM770',
          uom: 'ea',
          imageUrl: null,
          description: 'A switch by HPM',
          similarity: 0.92,
        },
      ],
    },
    { materialId: 'm-lonely', internalId: 'FT-000303', alternatives: [] },
  ],
};

function Harness({
  initial,
  allocations = new Map(),
  availability,
}: {
  initial: WizardLineItem[];
  allocations?: AllocationMap;
  availability?: RfqAvailabilityResult;
}) {
  const [items, setItems] = useState(initial);
  const [cover, setCover] = useState(allocations);
  return (
    <>
      <StepLineItems
        items={items}
        onItemsChange={setItems}
        projects={projects}
        materials={[]}
        search=""
        onSearchChange={() => undefined}
        onOpenAddFromBom={() => undefined}
        onOpenAddFromMaterialList={() => undefined}
        onCheckAvailability={() => undefined}
        availability={availability}
        availabilityChecked={!!availability}
        availabilityLoading={false}
        allocations={cover}
        onAllocationsChange={setCover}
      />
      <output data-testid="state">{JSON.stringify(items)}</output>
      <output data-testid="cover">{JSON.stringify([...cover.keys()])}</output>
    </>
  );
}

function renderHarness(
  initial: WizardLineItem[],
  allocations?: AllocationMap,
  availability?: RfqAvailabilityResult,
) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <Harness initial={initial} allocations={allocations} availability={availability} />
    </QueryClientProvider>,
  );
}

const state = () => JSON.parse(screen.getByTestId('state').textContent ?? '[]') as WizardLineItem[];

beforeEach(() => {
  mockLookup.mockReset();
  mockLookup.mockResolvedValue(answer);
});

describe('StepLineItems — Suggested Alternatives (FOR-416)', () => {
  it('opens the similar items of a Master Catalogue line, never calling them interchangeable', async () => {
    renderHarness([line({ materialId: 'm-clipsal' })]);

    const open = await screen.findByTestId('line-alternatives-k-1');
    expect(open).toHaveTextContent('create.alternatives.open:1');
    expect(screen.getByTestId('line-internal-id-k-1')).toHaveTextContent('FT-000101');
    expect(mockLookup).toHaveBeenCalledWith(['m-clipsal']);

    fireEvent.click(open);
    const item = screen.getByTestId('line-alternatives-k-1-item-m-hpm');
    expect(item).toHaveTextContent('create.alternatives.badge');
    expect(item).toHaveTextContent('HPM Switch 1 Gang White');
    expect(item).toHaveTextContent('FT-000202');
    expect(item).toHaveTextContent('HPM');
  });

  it('swaps the alternative in: the line names that item and its Internal ID', async () => {
    const cover: AllocationMap = new Map([
      [
        'k-1',
        new Map([
          ['v-1', { lineKey: 'k-1', vendorId: 'v-1', bulkOrderLineItemId: 'b-1', quantity: 2 }],
        ]),
      ],
    ]);
    mockLookup.mockImplementation((ids: string[]) =>
      Promise.resolve(
        ids.includes('m-hpm')
          ? { items: [{ materialId: 'm-hpm', internalId: 'FT-000202', alternatives: [] }] }
          : answer,
      ),
    );
    renderHarness([line({ materialId: 'm-clipsal', description: 'A switch by Clipsal' })], cover);

    fireEvent.click(await screen.findByTestId('line-alternatives-k-1'));
    fireEvent.click(screen.getByTestId('line-alternatives-k-1-swap-m-hpm'));

    expect(state()[0]).toMatchObject({
      key: 'k-1',
      materialId: 'm-hpm',
      materialName: 'HPM Switch 1 Gang White',
      description: 'A switch by HPM',
      quantity: 4,
      uom: 'ea',
      projectId: 'p1',
    });
    // Bulk-order cover was checked for the old item.
    expect(screen.getByTestId('cover')).toHaveTextContent('[]');
    expect(screen.queryByTestId('line-alternatives-k-1-list')).not.toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByTestId('line-internal-id-k-1')).toHaveTextContent('FT-000202'),
    );
    expect(
      within(screen.getByTestId('line-item-k-1')).getByText('HPM Switch 1 Gang White'),
    ).toBeInTheDocument();
  });

  it('asks for a new availability check after a swap: the old answer was for the old item', async () => {
    renderHarness([line({ materialId: 'm-clipsal' })], undefined, {
      vendors: [],
      items: [],
    } as unknown as RfqAvailabilityResult);
    const open = await screen.findByTestId('line-alternatives-k-1');
    expect(screen.queryByTestId('row-check-0')).not.toBeInTheDocument();

    fireEvent.click(open);
    fireEvent.click(screen.getByTestId('line-alternatives-k-1-swap-m-hpm'));

    expect(screen.getByTestId('row-check-0')).toBeInTheDocument();
  });

  it('asks in parts when the RFQ has more items than one lookup takes', async () => {
    renderHarness(
      Array.from({ length: 201 }, (_, i) => line({ key: `k-${i}`, materialId: `m-${i}` })),
    );
    await waitFor(() => expect(mockLookup).toHaveBeenCalledTimes(2));
    expect(mockLookup.mock.calls.map(([ids]) => (ids as string[]).length)).toEqual([200, 1]);
  });

  it('says so when a Master Catalogue line has no similar items', async () => {
    renderHarness([line({ materialId: 'm-lonely' })]);

    expect(await screen.findByTestId('line-alternatives-k-1-none')).toHaveTextContent(
      'create.alternatives.none',
    );
    expect(screen.queryByTestId('line-alternatives-k-1')).not.toBeInTheDocument();
  });

  it('offers nothing on a private material line or a free-text line', async () => {
    renderHarness([
      line({ key: 'k-private', materialId: 'm-private', materialName: 'Our own switch' }),
      line({ key: 'k-bom', source: 'BOM', materialId: undefined, materialName: 'Cable' }),
    ]);

    await waitFor(() => expect(mockLookup).toHaveBeenCalledWith(['m-private']));
    expect(screen.getByTestId('line-item-k-private')).toHaveTextContent('Our own switch');
    expect(screen.queryByTestId('line-alternatives-k-private')).not.toBeInTheDocument();
    expect(screen.queryByTestId('line-alternatives-k-private-none')).not.toBeInTheDocument();
    expect(screen.queryByTestId('line-internal-id-k-private')).not.toBeInTheDocument();
    expect(screen.queryByTestId('line-alternatives-k-bom-none')).not.toBeInTheDocument();
  });
});
