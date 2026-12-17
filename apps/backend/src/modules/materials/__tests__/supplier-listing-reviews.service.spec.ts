import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';

import { SupplierListingReviewsService } from '../supplier-listing-reviews.service';

const tx = {
  material: { create: jest.fn(), findUniqueOrThrow: jest.fn() },
  supplierListing: { update: jest.fn() },
};
const mockPrisma = {
  $transaction: jest.fn(),
  material: { findFirst: jest.fn(), findMany: jest.fn() },
  materialCategory: { findUnique: jest.fn(), upsert: jest.fn() },
  supplierListing: {
    findMany: jest.fn(),
    findUnique: jest.fn(),
    count: jest.fn(),
    update: jest.fn(),
  },
};
const mockAudit = { log: jest.fn() };
const mockAlternatives = { keepFromListing: jest.fn() };

const superAdmin = { id: 'sa-1', email: 'sa@test.com', role: 'SUPER_ADMIN', companyId: null };
const companyAdmin = { id: 'u-1', email: 'u@test.com', role: 'COMPANY_ADMIN', companyId: 'c-1' };

const item = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  internalId: `FT-${id}`,
  name: `Item ${id}`,
  manufacturer: 'Clipsal',
  brand: null,
  manufacturerPartNumber: 'P1',
  uom: 'm',
  imageUrl: null,
  status: 'PUBLIC',
  companyId: null,
  mergedInto: null,
  ...over,
});
const candidate = (materialId: string, confidence: number, relation = 'SAME') => ({
  materialId,
  relation,
  confidence,
  reason: 'NAME',
});
const listing = (over: Record<string, unknown> = {}) => ({
  id: 'l-1',
  materialId: null,
  material: null,
  supplierId: 'v-1',
  supplier: { id: 'v-1', legalName: 'Uniquip' },
  supplierCode: 'TC25',
  productName: 'Cable 2.5mm 100M DRUM',
  manufacturer: null,
  manufacturerPartNumber: null,
  barcode: '9300000000017',
  imageUrl: 'https://example.test/tc25.jpg',
  sellingUnit: null,
  packQuantity: null,
  suggestedPackQuantity: new Prisma.Decimal(100),
  suggestedSellingUnit: 'drum',
  suggestedBaseUnit: 'm',
  matchStatus: 'REVIEW',
  matchCandidates: [
    candidate('m-1', 0.8),
    candidate('m-2', 0.6),
    candidate('m-9', 0.9, 'ALTERNATIVE'),
  ],
  matchRejectedMaterialIds: ['m-0'],
  ...over,
});

describe('SupplierListingReviewsService', () => {
  let service: SupplierListingReviewsService;

  beforeEach(() => {
    jest.resetAllMocks();
    service = new SupplierListingReviewsService(
      mockPrisma as never,
      mockAudit as never,
      mockAlternatives as never,
    );
    mockPrisma.$transaction.mockImplementation((fn: (client: typeof tx) => unknown) => fn(tx));
    mockPrisma.supplierListing.update.mockResolvedValue({});
    tx.supplierListing.update.mockResolvedValue({});
  });

  it('is for the super admin only', async () => {
    const calls = [
      service.queue({}, companyAdmin as never),
      service.attach('l-1', { materialId: 'm-1' }, companyAdmin as never),
      service.createItem('l-1', { name: 'X', uom: 'm' }, companyAdmin as never),
      service.reject('l-1', companyAdmin as never),
      service.setPack('l-1', {}, companyAdmin as never),
    ];
    for (const call of calls) await expect(call).rejects.toThrow(ForbiddenException);
    expect(mockPrisma.supplierListing.findUnique).not.toHaveBeenCalled();
  });

  describe('queue', () => {
    const givenQueue = (rows: unknown[], suppliers: unknown[] = []) => {
      mockPrisma.supplierListing.findMany
        .mockResolvedValueOnce(rows)
        .mockResolvedValueOnce(suppliers);
      mockPrisma.supplierListing.count
        .mockResolvedValueOnce(rows.length)
        .mockResolvedValueOnce(633)
        .mockResolvedValueOnce(863)
        .mockResolvedValueOnce(4);
    };

    it('lists held listings by their best candidate, with the candidates best first', async () => {
      givenQueue(
        [listing({ matchCandidates: [candidate('m-2', 0.6), candidate('m-1', 0.8)] })],
        [
          { supplier: { id: 'v-2', legalName: 'WAGO' } },
          { supplier: { id: 'v-1', legalName: 'Uniquip' } },
        ],
      );
      mockPrisma.material.findMany.mockResolvedValue([item('m-1'), item('m-2')]);

      const result = await service.queue({}, superAdmin as never);

      const args = mockPrisma.supplierListing.findMany.mock.calls[0][0];
      expect(args.where.AND[0]).toEqual({ materialId: null, matchStatus: 'REVIEW' });
      expect(args.orderBy[0]).toEqual({ matchTopConfidence: { sort: 'desc', nulls: 'last' } });
      expect(result.items[0].candidates.map((c) => [c.item.internalId, c.confidence])).toEqual([
        ['FT-m-1', 0.8],
        ['FT-m-2', 0.6],
      ]);
      expect(result.items[0]).toMatchObject({
        supplier: { id: 'v-1', name: 'Uniquip' },
        suggestedPackQuantity: 100,
        suggestedSellingUnit: 'drum',
        item: null,
      });
      expect(result.counts).toEqual({ REVIEW: 633, NO_MATCH: 863, PACK: 4 });
      expect(result.suppliers.map((s) => s.name)).toEqual(['Uniquip', 'WAGO']);
      expect(result.meta).toEqual({ page: 1, limit: 20, total: 1, totalPages: 1 });
    });

    it('filters by supplier and searches code, name, part number and barcode', async () => {
      givenQueue([]);

      await service.queue(
        { supplierId: 'v-1', search: ' tc25 ', page: 2, limit: 500 },
        superAdmin as never,
      );

      const args = mockPrisma.supplierListing.findMany.mock.calls[0][0];
      expect(args.where.AND[1]).toEqual({ supplierId: 'v-1' });
      const searched = args.where.AND[2].OR.flatMap((clause: object) => Object.keys(clause));
      expect(searched).toEqual([
        'supplierCode',
        'productName',
        'manufacturerPartNumber',
        'barcode',
      ]);
      expect(args.where.AND[2].OR[0].supplierCode).toEqual({
        contains: 'tc25',
        mode: 'insensitive',
      });
      // The page size is capped.
      expect(args).toMatchObject({ skip: 100, take: 100 });
    });

    it('shows a merged-away candidate as its surviving item, and drops one that left the catalogue', async () => {
      givenQueue([
        listing({
          matchCandidates: [
            candidate('m-old', 0.7),
            candidate('m-keep', 0.5),
            candidate('m-gone', 0.9),
          ],
        }),
      ]);
      mockPrisma.material.findMany.mockResolvedValue([
        item('m-old', { status: 'ARCHIVED', mergedInto: item('m-keep') }),
        item('m-keep'),
        item('m-gone', { status: 'ARCHIVED' }),
      ]);

      const result = await service.queue({}, superAdmin as never);

      // One row for the surviving item, at the better of the two scores.
      expect(result.items[0].candidates.map((c) => [c.item.id, c.confidence])).toEqual([
        ['m-keep', 0.7],
      ]);
    });

    it('lists attached listings whose pack quantity waits for a person, with their item', async () => {
      givenQueue([listing({ materialId: 'm-1', material: item('m-1'), matchStatus: null })]);

      const result = await service.queue({ view: 'PACK' }, superAdmin as never);

      const args = mockPrisma.supplierListing.findMany.mock.calls[0][0];
      expect(args.where.AND[0]).toEqual({
        materialId: { not: null },
        packQuantity: null,
        suggestedPackQuantity: { not: null },
      });
      expect(result.items[0].item).toMatchObject({ id: 'm-1', uom: 'm' });
      expect(result.items[0].candidates).toEqual([]);
      expect(mockPrisma.material.findMany).not.toHaveBeenCalled();
    });
  });

  describe('attach', () => {
    beforeEach(() => {
      mockPrisma.supplierListing.findUnique
        .mockResolvedValueOnce(listing())
        .mockResolvedValue(null);
      mockPrisma.material.findFirst.mockResolvedValue(item('m-1'));
    });

    it('confirms a candidate with the pack quantity the person checked, and records who and what', async () => {
      const result = await service.attach(
        'l-1',
        { materialId: 'm-1', sellingUnit: 'Drums', packQuantity: 100 },
        superAdmin as never,
      );

      // Only a live Master Catalogue item can take a listing.
      expect(mockPrisma.material.findFirst.mock.calls[0][0].where).toEqual({
        id: 'm-1',
        companyId: null,
        status: 'PUBLIC',
        mergedIntoId: null,
      });
      expect(mockPrisma.supplierListing.update).toHaveBeenCalledWith({
        where: { id: 'l-1' },
        data: {
          materialId: 'm-1',
          matchMethod: 'MANUAL',
          matchStatus: null,
          matchCandidates: Prisma.DbNull,
          matchTopConfidence: null,
          sellingUnit: 'drum',
          packQuantity: 100,
          suggestedPackQuantity: null,
          suggestedSellingUnit: null,
          suggestedBaseUnit: null,
        },
      });
      expect(mockAudit.log).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'SUPPLIER_LISTING_MATCH_CONFIRMED',
          performedById: 'sa-1',
          targetId: 'l-1',
          targetLabel: 'Uniquip TC25',
          metadata: expect.objectContaining({
            materialId: 'm-1',
            internalId: 'FT-m-1',
            candidate: { confidence: 0.8, reason: 'NAME' },
            packQuantity: 100,
          }),
        }),
      );
      expect(result).toMatchObject({ listingId: 'l-1', item: { id: 'm-1', internalId: 'FT-m-1' } });
      // The run's Suggested Alternative candidates become the item's (FOR-416).
      expect(mockAlternatives.keepFromListing).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'm-1', uom: 'm', manufacturer: 'Clipsal' }),
        listing().matchCandidates,
      );
    });

    it('attaches to an item the run did not offer, and keeps the suggestion when no quantity is given', async () => {
      mockPrisma.material.findFirst.mockResolvedValue(item('m-7'));

      await service.attach('l-1', { materialId: 'm-7' }, superAdmin as never);

      const { data } = mockPrisma.supplierListing.update.mock.calls[0][0];
      expect(data).toMatchObject({ materialId: 'm-7', sellingUnit: null, packQuantity: null });
      expect(data).not.toHaveProperty('suggestedPackQuantity');
      expect(mockAudit.log.mock.calls[0][0].metadata.candidate).toBeNull();
    });

    it('refuses a listing that is already attached', async () => {
      mockPrisma.supplierListing.findUnique
        .mockReset()
        .mockResolvedValue(listing({ materialId: 'm-3' }));

      await expect(
        service.attach('l-1', { materialId: 'm-1' }, superAdmin as never),
      ).rejects.toThrow(ConflictException);
      expect(mockPrisma.supplierListing.update).not.toHaveBeenCalled();
    });

    it('refuses an item that is private, archived or merged away, and an unknown listing', async () => {
      mockPrisma.material.findFirst.mockResolvedValue(null);
      await expect(
        service.attach('l-1', { materialId: 'm-x' }, superAdmin as never),
      ).rejects.toThrow(NotFoundException);

      mockPrisma.supplierListing.findUnique.mockReset().mockResolvedValue(null);
      await expect(
        service.attach('l-x', { materialId: 'm-1' }, superAdmin as never),
      ).rejects.toThrow(NotFoundException);
      expect(mockAudit.log).not.toHaveBeenCalled();
    });

    it('refuses an item that already lists the supplier, also when two requests race', async () => {
      mockPrisma.supplierListing.findUnique
        .mockReset()
        .mockResolvedValueOnce(listing())
        .mockResolvedValueOnce({ id: 'l-other' });
      await expect(
        service.attach('l-1', { materialId: 'm-1' }, superAdmin as never),
      ).rejects.toThrow(/FT-m-1 Item m-1 already has a listing from this supplier/);

      mockPrisma.supplierListing.findUnique
        .mockReset()
        .mockResolvedValueOnce(listing())
        .mockResolvedValueOnce(null);
      mockPrisma.supplierListing.update.mockRejectedValue(
        new Prisma.PrismaClientKnownRequestError('dup', { code: 'P2002', clientVersion: '5' }),
      );
      await expect(
        service.attach('l-1', { materialId: 'm-1' }, superAdmin as never),
      ).rejects.toThrow(ConflictException);
      expect(mockAudit.log).not.toHaveBeenCalled();
    });

    it('refuses a pack quantity with no selling unit, and a unit that is not on the list', async () => {
      await expect(
        service.attach('l-1', { materialId: 'm-1', packQuantity: 100 }, superAdmin as never),
      ).rejects.toThrow(BadRequestException);

      mockPrisma.supplierListing.findUnique.mockReset().mockResolvedValueOnce(listing());
      await expect(
        service.attach('l-1', { materialId: 'm-1', sellingUnit: 'bucketful' }, superAdmin as never),
      ).rejects.toThrow(BadRequestException);
      expect(mockPrisma.supplierListing.update).not.toHaveBeenCalled();
    });
  });

  describe('createItem', () => {
    beforeEach(() => {
      mockPrisma.supplierListing.findUnique.mockResolvedValue(
        listing({ manufacturer: 'APEC Cables', manufacturerPartNumber: 'IVM105' }),
      );
      mockPrisma.materialCategory.upsert.mockResolvedValue({ id: 'cat-0' });
      tx.material.create.mockResolvedValue({ id: 'm-new' });
      tx.material.findUniqueOrThrow.mockResolvedValue(item('m-new', { internalId: 'FT-061900' }));
    });

    it('makes a Master Catalogue item from the listing and attaches it', async () => {
      const result = await service.createItem(
        'l-1',
        { name: ' Building Wire 2.5mm ', uom: 'metres', sellingUnit: 'drum', packQuantity: 100 },
        superAdmin as never,
      );

      expect(tx.material.create.mock.calls[0][0].data).toEqual({
        name: 'Building Wire 2.5mm',
        categoryId: 'cat-0',
        uom: 'm',
        upc: '9300000000017',
        manufacturer: 'APEC Cables',
        manufacturerPartNumber: 'IVM105',
        imageUrl: 'https://example.test/tc25.jpg',
        status: 'PUBLIC',
        companyId: null,
        createdById: 'sa-1',
      });
      expect(tx.supplierListing.update.mock.calls[0][0].data).toMatchObject({
        materialId: 'm-new',
        matchMethod: 'NEW_ITEM',
        matchStatus: null,
        sellingUnit: 'drum',
        packQuantity: 100,
      });
      // The Internal ID is the one the database assigned.
      expect(result.item?.internalId).toBe('FT-061900');
      expect(mockAlternatives.keepFromListing).toHaveBeenCalledWith(
        { id: 'm-new', uom: 'm', manufacturer: 'APEC Cables', brand: null },
        listing().matchCandidates,
        tx,
      );
      expect(mockAudit.log).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'SUPPLIER_LISTING_ITEM_CREATED',
          performedById: 'sa-1',
          metadata: expect.objectContaining({ materialId: 'm-new', internalId: 'FT-061900' }),
        }),
      );
    });

    it('takes the manufacturer, part number and category the person typed', async () => {
      mockPrisma.materialCategory.findUnique.mockResolvedValue({ id: 'cat-7' });

      await service.createItem(
        'l-1',
        {
          name: 'Wire',
          uom: 'm',
          categoryId: 'cat-7',
          manufacturer: ' Olex ',
          manufacturerPartNumber: '',
        },
        superAdmin as never,
      );

      expect(tx.material.create.mock.calls[0][0].data).toMatchObject({
        categoryId: 'cat-7',
        manufacturer: 'Olex',
        manufacturerPartNumber: null,
      });
      expect(mockPrisma.materialCategory.upsert).not.toHaveBeenCalled();
    });

    it('refuses a pack unit as Base Unit, an unknown unit, a blank name and an unknown category', async () => {
      const attempt = (dto: Record<string, unknown>) =>
        service.createItem('l-1', { name: 'Wire', uom: 'm', ...dto } as never, superAdmin as never);

      await expect(attempt({ uom: 'drum' })).rejects.toThrow(/"drum" cannot be a Base Unit/);
      await expect(attempt({ uom: 'bucketful' })).rejects.toThrow(BadRequestException);
      await expect(attempt({ name: '   ' })).rejects.toThrow(BadRequestException);
      mockPrisma.materialCategory.findUnique.mockResolvedValue(null);
      await expect(attempt({ categoryId: 'cat-x' })).rejects.toThrow(NotFoundException);
      expect(mockPrisma.$transaction).not.toHaveBeenCalled();
    });

    it('refuses a listing that is already attached', async () => {
      mockPrisma.supplierListing.findUnique.mockResolvedValue(listing({ materialId: 'm-3' }));

      await expect(
        service.createItem('l-1', { name: 'Wire', uom: 'm' }, superAdmin as never),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe('reject', () => {
    it('takes the listing out of the held list and remembers the items that were refused', async () => {
      mockPrisma.supplierListing.findUnique.mockResolvedValue(listing());

      const result = await service.reject('l-1', superAdmin as never);

      expect(mockPrisma.supplierListing.update).toHaveBeenCalledWith({
        where: { id: 'l-1' },
        data: {
          matchStatus: 'NO_MATCH',
          // A Suggested Alternative candidate is not a claim that it is the same item.
          matchCandidates: [candidate('m-9', 0.9, 'ALTERNATIVE')],
          matchTopConfidence: null,
          matchRejectedMaterialIds: ['m-0', 'm-1', 'm-2'],
        },
      });
      expect(mockAudit.log).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'SUPPLIER_LISTING_MATCH_REJECTED',
          performedById: 'sa-1',
          metadata: { rejectedMaterialIds: ['m-1', 'm-2'] },
        }),
      );
      expect(result).toEqual({ listingId: 'l-1', item: null });
    });

    it('refuses a listing that is already attached', async () => {
      mockPrisma.supplierListing.findUnique.mockResolvedValue(listing({ materialId: 'm-3' }));

      await expect(service.reject('l-1', superAdmin as never)).rejects.toThrow(ConflictException);
    });
  });

  describe('setPack', () => {
    const attached = (over: Record<string, unknown> = {}) =>
      listing({ materialId: 'm-1', material: item('m-1'), matchStatus: null, ...over });

    it('confirms or corrects the pack quantity against the Base Unit of the item', async () => {
      mockPrisma.supplierListing.findUnique.mockResolvedValue(attached());

      const result = await service.setPack(
        'l-1',
        { sellingUnit: 'drum', packQuantity: 250 },
        superAdmin as never,
      );

      expect(mockPrisma.supplierListing.update.mock.calls[0][0].data).toEqual({
        sellingUnit: 'drum',
        packQuantity: 250,
        suggestedPackQuantity: null,
        suggestedSellingUnit: null,
        suggestedBaseUnit: null,
      });
      expect(mockAudit.log).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'SUPPLIER_LISTING_PACK_QUANTITY_SET',
          performedById: 'sa-1',
          metadata: expect.objectContaining({
            dismissed: false,
            suggestedPackQuantity: 100,
            packQuantity: 250,
          }),
        }),
      );
      expect(result.item?.id).toBe('m-1');
    });

    it('dismisses the suggestion when no quantity is given, changing nothing else', async () => {
      mockPrisma.supplierListing.findUnique.mockResolvedValue(attached());

      await service.setPack('l-1', {}, superAdmin as never);

      expect(mockPrisma.supplierListing.update.mock.calls[0][0].data).toEqual({
        suggestedPackQuantity: null,
        suggestedSellingUnit: null,
        suggestedBaseUnit: null,
      });
      expect(mockAudit.log.mock.calls[0][0].metadata.dismissed).toBe(true);
    });

    it('refuses a quantity other than one when the listing sells in the Base Unit', async () => {
      mockPrisma.supplierListing.findUnique.mockResolvedValue(attached());

      await expect(
        service.setPack('l-1', { sellingUnit: 'm', packQuantity: 5 }, superAdmin as never),
      ).rejects.toThrow(BadRequestException);
      expect(mockPrisma.supplierListing.update).not.toHaveBeenCalled();
    });

    it('refuses an unknown listing and one that is not attached', async () => {
      mockPrisma.supplierListing.findUnique.mockResolvedValue(null);
      await expect(service.setPack('l-x', {}, superAdmin as never)).rejects.toThrow(
        NotFoundException,
      );

      mockPrisma.supplierListing.findUnique.mockResolvedValue(listing());
      await expect(service.setPack('l-1', {}, superAdmin as never)).rejects.toThrow(
        ConflictException,
      );
    });
  });
});
