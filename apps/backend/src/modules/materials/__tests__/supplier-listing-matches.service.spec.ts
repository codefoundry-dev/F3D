import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';

import { GeminiError } from '../../gemini/gemini.types';
import { SupplierListingMatchesService } from '../supplier-listing-matches.service';

const tx = { catalogueItemAlternative: { deleteMany: jest.fn(), createMany: jest.fn() } };
const mockPrisma = {
  $executeRaw: jest.fn(),
  $transaction: jest.fn(),
  company: { findUnique: jest.fn() },
  material: { findMany: jest.fn(), createMany: jest.fn() },
  materialCategory: { upsert: jest.fn() },
  supplierListing: { findMany: jest.fn(), count: jest.fn() },
  supplierListingMatchRun: {
    create: jest.fn(),
    update: jest.fn(),
    updateMany: jest.fn(),
    findFirst: jest.fn(),
    findMany: jest.fn(),
  },
};
const mockGemini = { isConfigured: jest.fn(), generate: jest.fn() };

const superAdmin = { id: 'sa-1', email: 'sa@test.com', role: 'SUPER_ADMIN', companyId: null };
const companyAdmin = { id: 'u-1', email: 'u@test.com', role: 'COMPANY_ADMIN', companyId: 'c-1' };
const NOW = new Date('2026-12-13T10:00:00.000Z');

const listing = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  supplierId: 'v-1',
  supplierCode: id.toUpperCase(),
  productName: 'Product',
  manufacturer: null,
  manufacturerPartNumber: null,
  barcode: null,
  sellingUnit: null,
  imageUrl: null,
  packQuantity: null,
  matchRejectedMaterialIds: [],
  ...over,
});
const item = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  name: 'Item',
  manufacturer: null,
  brand: null,
  manufacturerPartNumber: null,
  upc: null,
  uom: 'ea',
  subCategory: null,
  description: null,
  category: { name: 'Uncategorised' },
  ...over,
});
const runRow = (over: Record<string, unknown> = {}) => ({
  id: 'run-1',
  status: 'RUNNING',
  supplierId: null,
  supplier: null,
  createItems: false,
  useAi: false,
  consideredCount: 0,
  attachedBarcodeCount: 0,
  attachedPartCount: 0,
  newItemCount: 0,
  newItemUnitAssumedCount: 0,
  attachedNewItemCount: 0,
  reviewCount: 0,
  noMatchCount: 0,
  alternativeCount: 0,
  alternativePairCount: 0,
  packSuggestionCount: 0,
  aiJudgedCount: 0,
  aiFailedCount: 0,
  error: null,
  createdAt: NOW,
  finishedAt: null,
  ...over,
});

const OPTIONS = { supplierId: null, createItems: false, useAi: false };

/** What the run recorded on its row when it finished. */
const recorded = (): Record<string, unknown> =>
  mockPrisma.supplierListingMatchRun.update.mock.calls.at(-1)[0].data;

/** The arrays bound to one raw statement's unnest(), in column order. */
const bound = (call: number): string[][] =>
  (mockPrisma.$executeRaw.mock.calls[call][0].values as unknown[]).filter(Array.isArray);

/** Every raw statement whose text contains the fragment. */
const statements = (fragment: string): number[] =>
  mockPrisma.$executeRaw.mock.calls
    .map(([sql], i) => ((sql.strings as string[]).join('?').includes(fragment) ? i : -1))
    .filter((i) => i >= 0);

describe('SupplierListingMatchesService', () => {
  let service: SupplierListingMatchesService;

  /** The unmatched listings, then the listings already attached to items. */
  const givenListings = (unmatched: unknown[], attached: unknown[] = []) =>
    mockPrisma.supplierListing.findMany
      .mockResolvedValueOnce(unmatched)
      .mockResolvedValueOnce(attached);

  beforeEach(() => {
    jest.resetAllMocks();
    service = new SupplierListingMatchesService(mockPrisma as never, mockGemini as never);
    mockGemini.isConfigured.mockReturnValue(true);
    mockPrisma.material.findMany.mockResolvedValue([]);
    mockPrisma.materialCategory.upsert.mockResolvedValue({ id: 'cat-0' });
    mockPrisma.supplierListingMatchRun.update.mockResolvedValue({});
    mockPrisma.$transaction.mockImplementation((fn: (client: typeof tx) => unknown) => fn(tx));
    mockPrisma.supplierListingMatchRun.create.mockImplementation(
      ({ data }: { data: Record<string, unknown> }) => Promise.resolve(runRow(data)),
    );
  });

  describe('start', () => {
    beforeEach(() => {
      mockPrisma.supplierListingMatchRun.findFirst.mockResolvedValue(null);
      mockPrisma.supplierListing.findMany.mockResolvedValue([]);
    });

    it('is for the super admin only', async () => {
      await expect(service.start({}, companyAdmin as never)).rejects.toThrow(ForbiddenException);
      await expect(service.overview(companyAdmin as never)).rejects.toThrow(ForbiddenException);
    });

    it('refuses a supplier that is not a vendor', async () => {
      mockPrisma.company.findUnique.mockResolvedValue({ type: 'CONTRACTOR' });

      await expect(service.start({ supplierId: 'c-9' }, superAdmin as never)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('refuses a second run while one is under way', async () => {
      mockPrisma.supplierListingMatchRun.findFirst.mockResolvedValue({ id: 'run-0' });

      await expect(service.start({}, superAdmin as never)).rejects.toThrow(ConflictException);
      expect(mockPrisma.supplierListingMatchRun.create).not.toHaveBeenCalled();
    });

    it('returns the run at once, still running, with new items off and the model on by default', async () => {
      const run = await service.start({}, superAdmin as never);

      expect(run).toMatchObject({
        id: 'run-1',
        status: 'RUNNING',
        createItems: false,
        useAi: true,
      });
      expect(mockPrisma.supplierListingMatchRun.create.mock.calls[0][0].data).toMatchObject({
        supplierId: null,
        createdById: 'sa-1',
      });
    });

    it('runs without the model when none is set up', async () => {
      mockGemini.isConfigured.mockReturnValue(false);

      const run = await service.start({ useAi: true }, superAdmin as never);

      expect(run.useAi).toBe(false);
    });
  });

  describe('a run', () => {
    it('attaches a listing with the same barcode, or the same manufacturer and part number', async () => {
      givenListings([
        listing('l-1', { barcode: '4055143349765' }),
        listing('l-2', { manufacturer: 'WAGO', manufacturerPartNumber: '750 833' }),
      ]);
      mockPrisma.material.findMany.mockResolvedValue([
        item('m-1', { upc: '4055143349765' }),
        item('m-2', { brand: 'Wago Terminals', manufacturerPartNumber: '750-833' }),
      ]);

      await service.execute('run-1', OPTIONS, 'sa-1');

      expect(recorded()).toMatchObject({
        status: 'DONE',
        consideredCount: 2,
        attachedBarcodeCount: 1,
        attachedPartCount: 1,
        reviewCount: 0,
        noMatchCount: 0,
      });
      const [attach] = statements('material_id = t.material_id');
      expect(bound(attach)).toEqual([
        ['l-1', 'l-2'],
        ['m-1', 'm-2'],
        ['BARCODE', 'MANUFACTURER_PART'],
      ]);
    });

    it('holds a second listing from a supplier the item already lists', async () => {
      givenListings(
        [listing('l-1', { barcode: '4055143349765' })],
        [{ materialId: 'm-1', supplierId: 'v-1' }],
      );
      mockPrisma.material.findMany.mockResolvedValue([item('m-1', { upc: '4055143349765' })]);

      await service.execute('run-1', OPTIONS, 'sa-1');

      expect(recorded()).toMatchObject({ attachedBarcodeCount: 0, reviewCount: 1 });
      expect(statements('material_id = t.material_id')).toEqual([]);
      const [outcome] = statements('match_candidates = t.candidates');
      expect(bound(outcome)[1]).toEqual(['REVIEW']);
      expect(JSON.parse(bound(outcome)[2][0])).toEqual([
        {
          materialId: 'm-1',
          relation: 'SAME',
          confidence: 0.95,
          reason: 'SUPPLIER_ALREADY_LISTED',
        },
      ]);
    });

    it('holds a listing with candidates and records the one that matches nothing', async () => {
      givenListings([
        listing('l-1', { productName: 'Junction Box 20mm Shallow 1 Way JB1-20' }),
        listing('l-2', { productName: 'Ceiling Rose White' }),
      ]);
      mockPrisma.material.findMany.mockResolvedValue([
        item('m-1', { name: 'Junction Box Shallow 20mm', manufacturerPartNumber: 'JB1-20' }),
      ]);

      await service.execute('run-1', OPTIONS, 'sa-1');

      expect(recorded()).toMatchObject({ reviewCount: 1, noMatchCount: 1 });
      const [outcome] = statements('match_candidates = t.candidates');
      expect(bound(outcome).slice(0, 2)).toEqual([
        ['l-1', 'l-2'],
        ['REVIEW', 'NO_MATCH'],
      ]);
      // The best candidate's confidence is what the review queue sorts by.
      const top = bound(outcome)[3];
      expect(Number(top[0])).toBeGreaterThanOrEqual(0.5);
      expect(top[1]).toBeNull();
      expect(mockGemini.generate).not.toHaveBeenCalled();
    });

    it("compares listings with an item's checked attribute values (FOR-429)", async () => {
      const given = (value: string) => {
        givenListings([listing('l-1', { productName: 'MCB 1P 50A C Curve' })]);
        mockPrisma.material.findMany.mockResolvedValue([
          item('m-1', {
            name: 'MCB 1P C Curve',
            subCategory: 'Miniature circuit breaker MCB',
            category: { name: 'Power Distribution' },
            attributeValues: [{ name: 'Rated current', value, checkedAt: new Date() }],
          }),
        ]);
      };

      given('50 A');
      await service.execute('run-1', OPTIONS, 'sa-1');
      expect(recorded()).toMatchObject({ reviewCount: 1, noMatchCount: 0 });

      mockPrisma.supplierListingMatchRun.update.mockClear();
      given('25 A');
      await service.execute('run-1', OPTIONS, 'sa-1');
      expect(recorded()).toMatchObject({ reviewCount: 0, noMatchCount: 1 });
      expect(mockPrisma.material.findMany.mock.calls[0][0].select).toHaveProperty(
        'attributeValues',
      );
    });

    it('does not offer or attach an item a person rejected for the listing', async () => {
      givenListings([
        listing('l-1', {
          productName: 'Junction Box 20mm Shallow 1 Way JB1-20',
          matchRejectedMaterialIds: ['m-1'],
        }),
        listing('l-2', { barcode: '4044918465533', matchRejectedMaterialIds: ['m-2'] }),
      ]);
      mockPrisma.material.findMany.mockResolvedValue([
        item('m-1', { name: 'Junction Box Shallow 20mm', manufacturerPartNumber: 'JB1-20' }),
        item('m-2', { name: 'Controller', upc: '4044918465533' }),
      ]);

      await service.execute('run-1', OPTIONS, 'sa-1');

      expect(recorded()).toMatchObject({
        attachedBarcodeCount: 0,
        reviewCount: 0,
        noMatchCount: 2,
      });
      expect(statements('material_id = t.material_id')).toHaveLength(0);
      const [outcome] = statements('match_candidates = t.candidates');
      expect(bound(outcome)[2].map((json) => JSON.parse(json))).toEqual([[], []]);
    });

    it('creates no items unless asked', async () => {
      givenListings([listing('l-1', { manufacturer: 'WAGO', manufacturerPartNumber: '750-833' })]);

      await service.execute('run-1', OPTIONS, 'sa-1');

      expect(mockPrisma.material.createMany).not.toHaveBeenCalled();
      expect(recorded()).toMatchObject({ newItemCount: 0, noMatchCount: 1 });
    });

    it('makes one new item for a product two suppliers list, and attaches both', async () => {
      const product = {
        productName: 'Building Wire 2.5mm² Red 100M DRUM',
        manufacturer: 'APEC Cables',
        manufacturerPartNumber: 'IVM205',
      };
      givenListings([
        listing('l-1', product),
        listing('l-2', { ...product, supplierId: 'v-2', manufacturerPartNumber: 'ivm-205' }),
        listing('l-3', { productName: 'Unbranded thing' }),
      ]);

      await service.execute('run-1', { ...OPTIONS, createItems: true }, 'sa-1');

      const created = mockPrisma.material.createMany.mock.calls[0][0].data;
      expect(created).toHaveLength(1);
      expect(created[0]).toMatchObject({
        name: 'Building Wire 2.5mm² Red 100M DRUM',
        manufacturer: 'APEC Cables',
        manufacturerPartNumber: 'IVM205',
        categoryId: 'cat-0',
        // Counted in the unit the drum holds, not assumed.
        uom: 'm',
        status: 'PUBLIC',
        companyId: null,
        createdById: 'sa-1',
      });
      expect(recorded()).toMatchObject({
        newItemCount: 1,
        newItemUnitAssumedCount: 0,
        attachedNewItemCount: 2,
        noMatchCount: 1,
        packSuggestionCount: 2,
      });
      const [attach] = statements('material_id = t.material_id');
      expect(bound(attach)).toEqual([
        ['l-1', 'l-2'],
        [created[0].id, created[0].id],
        ['NEW_ITEM', 'NEW_ITEM'],
      ]);
    });

    it('reports a new item whose unit had to be assumed', async () => {
      givenListings([
        listing('l-1', {
          productName: 'Controller PROFIBUS Slave',
          manufacturer: 'WAGO',
          manufacturerPartNumber: '750-833',
        }),
      ]);

      await service.execute('run-1', { ...OPTIONS, createItems: true }, 'sa-1');

      expect(mockPrisma.material.createMany.mock.calls[0][0].data[0].uom).toBe('ea');
      expect(recorded()).toMatchObject({ newItemCount: 1, newItemUnitAssumedCount: 1 });
    });

    it('does not make an item of a listing the catalogue may already hold', async () => {
      givenListings([
        listing('l-1', {
          productName: 'Junction Box Shallow 20mm 1 Way',
          manufacturer: 'Tripac',
          manufacturerPartNumber: 'JB1-20',
        }),
      ]);
      // Same part number, but the item names no manufacturer: a person decides.
      mockPrisma.material.findMany.mockResolvedValue([
        item('m-1', { name: 'Junction Box 20mm', manufacturerPartNumber: 'JB1-20' }),
      ]);

      await service.execute('run-1', { ...OPTIONS, createItems: true }, 'sa-1');

      expect(mockPrisma.material.createMany).not.toHaveBeenCalled();
      expect(recorded()).toMatchObject({ newItemCount: 0, reviewCount: 1 });
    });

    it("takes the model's judgement on a word-only score, and never attaches on it", async () => {
      givenListings([listing('l-1', { productName: 'Plain Coupling Grey 25mm Screwed' })]);
      mockPrisma.material.findMany.mockResolvedValue([item('m-1', { name: 'Coupling 25mm Grey' })]);
      mockGemini.generate.mockResolvedValue({
        text: '```json\n{"matches":[{"listing":1,"same":1,"confidence":0.97,"alternatives":[]}]}\n```',
      });

      await service.execute('run-1', { ...OPTIONS, useAi: true }, 'sa-1');

      expect(recorded()).toMatchObject({ aiJudgedCount: 1, aiFailedCount: 0, reviewCount: 1 });
      expect(statements('material_id = t.material_id')).toEqual([]);
      const [outcome] = statements('match_candidates = t.candidates');
      expect(JSON.parse(bound(outcome)[2][0])).toEqual([
        { materialId: 'm-1', relation: 'SAME', confidence: 0.97, reason: 'AI' },
      ]);
    });

    it('keeps the scores when the model fails, and stops asking once its quota is used up', async () => {
      const many = Array.from({ length: 200 }, (_, i) =>
        listing(`l-${i}`, { productName: 'Plain Coupling Grey 25mm Screwed' }),
      );
      givenListings(many);
      mockPrisma.material.findMany.mockResolvedValue([item('m-1', { name: 'Coupling 25mm Grey' })]);
      mockGemini.generate.mockRejectedValue(new GeminiError('QUOTA_EXHAUSTED', 'quota'));

      await service.execute('run-1', { ...OPTIONS, useAi: true }, 'sa-1');

      // 200 listings are 7 batches; only the first round of 3 is sent.
      expect(mockGemini.generate).toHaveBeenCalledTimes(3);
      expect(recorded()).toMatchObject({
        status: 'DONE',
        aiJudgedCount: 0,
        aiFailedCount: 200,
        reviewCount: 200,
      });
    });

    it('records a failed run with its error', async () => {
      mockPrisma.supplierListing.findMany.mockRejectedValue(new Error('connection lost'));

      await service.execute('run-1', OPTIONS, 'sa-1');

      expect(recorded()).toMatchObject({ status: 'FAILED', error: 'connection lost' });
    });

    it('limits the run to one supplier when asked', async () => {
      givenListings([]);

      await service.execute('run-1', { ...OPTIONS, supplierId: 'v-7' }, 'sa-1');

      expect(mockPrisma.supplierListing.findMany.mock.calls[0][0].where).toEqual({
        materialId: null,
        supplierId: 'v-7',
      });
      expect(recorded()).toMatchObject({ status: 'DONE', consideredCount: 0 });
    });
  });

  describe('Suggested Alternative pairs (FOR-416)', () => {
    const switches = [
      item('m-1', { name: 'Switch 1 Gang White', manufacturer: 'Clipsal' }),
      item('m-2', { name: 'Switch 1 Gang White', manufacturer: 'HPM' }),
      item('m-3', { name: 'Switch 1 Gang White', manufacturer: 'Legrand', uom: 'pack' }),
    ];

    it('are found afresh on every run, also with no listing to match', async () => {
      givenListings([]);
      mockPrisma.material.findMany.mockResolvedValue(switches);

      await service.execute('run-1', OPTIONS, 'sa-1');

      // Only the run's own pairs go: those kept from a listing stay.
      expect(tx.catalogueItemAlternative.deleteMany).toHaveBeenCalledWith({
        where: { source: 'NAME' },
      });
      const rows = tx.catalogueItemAlternative.createMany.mock.calls[0][0].data;
      // m-3 is counted in another Base Unit, so it is no one's alternative.
      expect(rows).toEqual(
        expect.arrayContaining([
          { materialId: 'm-1', alternativeId: 'm-2', similarity: 1, source: 'NAME' },
          { materialId: 'm-2', alternativeId: 'm-1', similarity: 1, source: 'NAME' },
        ]),
      );
      expect(rows).toHaveLength(2);
      expect(recorded()).toMatchObject({ status: 'DONE', alternativePairCount: 1 });
    });

    it('read only live Master Catalogue items', async () => {
      givenListings([]);

      await service.execute('run-1', OPTIONS, 'sa-1');

      expect(mockPrisma.material.findMany.mock.calls[0][0].where).toEqual({
        companyId: null,
        status: 'PUBLIC',
        mergedIntoId: null,
      });
      expect(recorded()).toMatchObject({ alternativePairCount: 0 });
    });

    it('count an item the run created in its Base Unit', async () => {
      givenListings([
        listing('l-1', {
          productName: 'Switch 1 Gang White',
          manufacturer: 'HPM',
          manufacturerPartNumber: 'HPM770',
          sellingUnit: 'ea',
        }),
      ]);
      mockPrisma.material.findMany.mockResolvedValue([switches[0]]);

      await service.execute('run-1', { ...OPTIONS, createItems: true }, 'sa-1');

      const rows = tx.catalogueItemAlternative.createMany.mock.calls[0][0].data;
      expect(rows).toEqual(
        expect.arrayContaining([expect.objectContaining({ materialId: 'm-1', source: 'NAME' })]),
      );
      expect(recorded()).toMatchObject({ newItemCount: 1, alternativePairCount: 1 });
    });
  });

  describe('overview', () => {
    it('returns the recent runs and what is waiting', async () => {
      mockPrisma.supplierListingMatchRun.findMany.mockResolvedValue([
        runRow({
          status: 'DONE',
          supplierId: 'v-1',
          supplier: { id: 'v-1', legalName: 'WAGO' },
          consideredCount: 133,
          attachedBarcodeCount: 4,
          reviewCount: 9,
          finishedAt: NOW,
        }),
      ]);
      mockPrisma.supplierListing.count.mockResolvedValueOnce(1625).mockResolvedValueOnce(633);

      const overview = await service.overview(superAdmin as never);

      expect(overview).toMatchObject({ aiAvailable: true, unmatched: 1625, heldForReview: 633 });
      expect(overview.runs[0]).toMatchObject({
        status: 'DONE',
        supplier: { id: 'v-1', name: 'WAGO' },
        considered: 133,
        attachedByBarcode: 4,
        heldForReview: 9,
        finishedAt: NOW.toISOString(),
      });
    });
  });

  it('closes a run the server stopped in the middle of', async () => {
    mockPrisma.supplierListingMatchRun.updateMany.mockResolvedValue({ count: 1 });

    await service.onModuleInit();

    expect(mockPrisma.supplierListingMatchRun.updateMany.mock.calls[0][0]).toMatchObject({
      where: { status: 'RUNNING' },
      data: { status: 'FAILED', error: 'INTERRUPTED' },
    });
  });
});
