import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';

import { CatalogueItemMergesService } from '../catalogue-item-merges.service';

const table = () => ({ count: jest.fn(), updateMany: jest.fn(), deleteMany: jest.fn() });
const mockPrisma = {
  $transaction: jest.fn(),
  material: { findMany: jest.fn(), update: jest.fn(), updateMany: jest.fn() },
  supplierListing: { ...table(), findMany: jest.fn() },
  materialRequestLineItem: table(),
  rfqLineItem: table(),
  poLineItem: table(),
  bomItem: table(),
  materialListItem: table(),
  materialFavourite: table(),
  materialAttributeValue: { findMany: jest.fn(), updateMany: jest.fn() },
};
const mockAudit = { log: jest.fn() };

const superAdmin = { id: 'sa-1', email: 'sa@test.com', role: 'SUPER_ADMIN', companyId: null };
const companyAdmin = { id: 'u-1', email: 'u@test.com', role: 'COMPANY_ADMIN', companyId: 'c-1' };

const item = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  internalId: `FT-${id}`,
  name: `Item ${id}`,
  manufacturer: 'Clipsal',
  brand: null,
  manufacturerPartNumber: `MPN-${id}`,
  upc: `UPC-${id}`,
  uom: 'ea',
  imageUrl: null,
  status: 'PUBLIC',
  companyId: null,
  mergedIntoId: null,
  ...over,
});
const PAIR = { retiredId: 'old', survivingId: 'keep' };
/** In the order the counts are reported. */
const MOVED = [
  mockPrisma.supplierListing,
  mockPrisma.materialRequestLineItem,
  mockPrisma.rfqLineItem,
  mockPrisma.poLineItem,
  mockPrisma.bomItem,
  mockPrisma.materialListItem,
  mockPrisma.materialFavourite,
];
const COUNTS = {
  listings: 1,
  materialRequestLines: 2,
  rfqLines: 3,
  purchaseOrderLines: 4,
  bomLines: 5,
  materialListItems: 6,
  favourites: 7,
};

describe('CatalogueItemMergesService', () => {
  let service: CatalogueItemMergesService;

  const givenItems = (...items: unknown[]) => mockPrisma.material.findMany.mockResolvedValue(items);

  beforeEach(() => {
    jest.resetAllMocks();
    service = new CatalogueItemMergesService(mockPrisma as never, mockAudit as never);
    mockPrisma.$transaction.mockImplementation((fn: (client: typeof mockPrisma) => unknown) =>
      fn(mockPrisma),
    );
    mockPrisma.supplierListing.findMany.mockResolvedValue([]);
    MOVED.forEach((model, i) => {
      model.count.mockResolvedValue(i + 1);
      model.updateMany.mockResolvedValue({ count: i + 1 });
      model.deleteMany.mockResolvedValue({ count: 0 });
    });
    mockPrisma.materialAttributeValue.findMany.mockResolvedValue([]);
    givenItems(item('old'), item('keep'));
  });

  it('moves the checked attribute values the surviving item does not have (FOR-429)', async () => {
    mockPrisma.materialAttributeValue.findMany.mockResolvedValue([{ name: 'Rated current' }]);

    await service.merge(PAIR, superAdmin as never);

    expect(mockPrisma.materialAttributeValue.updateMany).toHaveBeenCalledWith({
      where: { materialId: 'old', name: { notIn: ['Rated current'] } },
      data: { materialId: 'keep' },
    });
  });

  it('is for the super admin only', async () => {
    await expect(service.preview(PAIR, companyAdmin as never)).rejects.toThrow(ForbiddenException);
    await expect(service.merge(PAIR, companyAdmin as never)).rejects.toThrow(ForbiddenException);
    expect(mockPrisma.material.findMany).not.toHaveBeenCalled();
  });

  it('refuses an item that does not exist', async () => {
    givenItems(item('keep'));

    await expect(service.preview(PAIR, superAdmin as never)).rejects.toThrow(NotFoundException);
  });

  describe('preview', () => {
    it('counts what would move, draft document lines only, and changes nothing', async () => {
      const result = await service.preview(PAIR, superAdmin as never);

      expect(result).toMatchObject({
        retired: { id: 'old', internalId: 'FT-old' },
        surviving: { id: 'keep', internalId: 'FT-keep' },
        counts: COUNTS,
        blockers: [],
      });
      expect(mockPrisma.materialRequestLineItem.count.mock.calls[0][0].where).toEqual({
        materialId: 'old',
        materialRequest: { status: 'DRAFT' },
      });
      expect(mockPrisma.rfqLineItem.count.mock.calls[0][0].where).toEqual({
        materialId: 'old',
        rfq: { status: 'DRAFT' },
      });
      expect(mockPrisma.poLineItem.count.mock.calls[0][0].where).toEqual({
        materialId: 'old',
        purchaseOrder: { status: 'DRAFT' },
      });
      expect(mockPrisma.$transaction).not.toHaveBeenCalled();
    });

    it.each([
      ['the same item twice', [item('old')], { retiredId: 'old', survivingId: 'old' }, 'SAME_ITEM'],
      [
        'an item already merged away',
        [item('old', { mergedIntoId: 'x', status: 'ARCHIVED' }), item('keep')],
        PAIR,
        'ALREADY_MERGED',
      ],
      [
        'a private material',
        [item('old', { companyId: 'c-1', status: 'PRIVATE' }), item('keep')],
        PAIR,
        'NOT_MASTER_ITEM',
      ],
      [
        'an archived item',
        [item('old'), item('keep', { status: 'ARCHIVED' })],
        PAIR,
        'NOT_MASTER_ITEM',
      ],
      [
        'items counted in different Base Units',
        [item('old', { uom: 'm' }), item('keep')],
        PAIR,
        'DIFFERENT_BASE_UNIT',
      ],
    ])('says why it cannot merge %s', async (_label, items, pair, code) => {
      givenItems(...items);

      const result = await service.preview(pair, superAdmin as never);

      expect(result.blockers.map((b) => b.code)).toEqual([code]);
    });

    it('names the suppliers that have a listing on both items', async () => {
      mockPrisma.supplierListing.findMany.mockResolvedValue([
        { supplier: { legalName: 'Sparky Direct' } },
      ]);

      const result = await service.preview(PAIR, superAdmin as never);

      expect(mockPrisma.supplierListing.findMany.mock.calls[0][0].where).toEqual({
        materialId: 'old',
        supplier: { supplierListings: { some: { materialId: 'keep' } } },
      });
      expect(result.blockers).toEqual([
        { code: 'SUPPLIER_LISTED_ON_BOTH', suppliers: ['Sparky Direct'] },
      ]);
    });
  });

  describe('merge', () => {
    it('refuses while anything blocks it', async () => {
      givenItems(item('old', { uom: 'm' }), item('keep'));

      await expect(service.merge(PAIR, superAdmin as never)).rejects.toThrow(ConflictException);
      expect(mockPrisma.$transaction).not.toHaveBeenCalled();
      expect(mockAudit.log).not.toHaveBeenCalled();
    });

    it('moves the listings and the draft lines, and leaves issued documents on the retired item', async () => {
      const result = await service.merge(PAIR, superAdmin as never);

      expect(mockPrisma.supplierListing.updateMany).toHaveBeenCalledWith({
        where: { materialId: 'old' },
        data: { materialId: 'keep' },
      });
      expect(mockPrisma.materialRequestLineItem.updateMany).toHaveBeenCalledWith({
        where: { materialId: 'old', materialRequest: { status: 'DRAFT' } },
        data: { materialId: 'keep' },
      });
      // A draft line will print the surviving item's codes.
      expect(mockPrisma.rfqLineItem.updateMany).toHaveBeenCalledWith({
        where: { materialId: 'old', rfq: { status: 'DRAFT' } },
        data: { materialId: 'keep', upc: 'UPC-keep', manufacturerPartNumber: 'MPN-keep' },
      });
      expect(mockPrisma.poLineItem.updateMany).toHaveBeenCalledWith({
        where: { materialId: 'old', purchaseOrder: { status: 'DRAFT' } },
        data: { materialId: 'keep', upc: 'UPC-keep', manufacturerPartNumber: 'MPN-keep' },
      });
      expect(mockPrisma.bomItem.updateMany).toHaveBeenCalledWith({
        where: { matchedMaterialId: 'old' },
        data: { matchedMaterialId: 'keep' },
      });
      expect(result.counts).toEqual(COUNTS);
      expect(result.blockers).toEqual([]);
    });

    it('keeps one entry where a saved list or a person already has the surviving item', async () => {
      await service.merge(PAIR, superAdmin as never);

      expect(mockPrisma.materialListItem.deleteMany).toHaveBeenCalledWith({
        where: { materialId: 'old', list: { items: { some: { materialId: 'keep' } } } },
      });
      expect(mockPrisma.materialFavourite.deleteMany).toHaveBeenCalledWith({
        where: {
          materialId: 'old',
          user: { materialFavourites: { some: { materialId: 'keep' } } },
        },
      });
      const order = (fn: jest.Mock) => fn.mock.invocationCallOrder[0];
      expect(order(mockPrisma.materialListItem.deleteMany)).toBeLessThan(
        order(mockPrisma.materialListItem.updateMany),
      );
      expect(order(mockPrisma.materialFavourite.deleteMany)).toBeLessThan(
        order(mockPrisma.materialFavourite.updateMany),
      );
    });

    it('retires the item with its Internal ID kept, pointing at the survivor, and records who and when', async () => {
      await service.merge(PAIR, superAdmin as never);

      // Items merged into the retired one earlier now lead straight to the survivor.
      expect(mockPrisma.material.updateMany).toHaveBeenCalledWith({
        where: { mergedIntoId: 'old' },
        data: { mergedIntoId: 'keep' },
      });
      const retire = mockPrisma.material.update.mock.calls[0][0];
      expect(retire.where).toEqual({ id: 'old' });
      expect(retire.data).toMatchObject({
        status: 'ARCHIVED',
        mergedIntoId: 'keep',
        mergedById: 'sa-1',
      });
      expect(retire.data.mergedAt).toBeInstanceOf(Date);
      expect(retire.data).not.toHaveProperty('internalId');
      expect(mockAudit.log).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'CATALOGUE_ITEMS_MERGED',
          performedById: 'sa-1',
          targetType: 'Material',
          targetId: 'keep',
          targetLabel: 'FT-keep Item keep',
          metadata: expect.objectContaining({
            retiredId: 'old',
            retiredInternalId: 'FT-old',
            survivingInternalId: 'FT-keep',
          }),
        }),
      );
    });
  });
});
