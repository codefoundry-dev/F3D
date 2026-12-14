import { ForbiddenException } from '@nestjs/common';
import { Prisma, UserRole } from '@prisma/client';

import { PriceBookPricesService, priceFor, pricePerUnit } from '../price-book-prices.service';

const mockPrisma = {
  priceBook: { findMany: jest.fn() },
  material: { findMany: jest.fn() },
  supplierListing: { findMany: jest.fn() },
  priceBookRow: { findMany: jest.fn() },
};
const mockPermissions = { getPermissionsForUser: jest.fn() };

const buyer = {
  id: 'u-1',
  email: 'po@buyer.com',
  role: UserRole.PROCUREMENT_OFFICER,
  companyId: 'comp-1',
};
const vendorUser = { id: 'vu-1', email: 'rep@vendor.com', role: UserRole.VENDOR, companyId: 'v-1' };

const dec = (v: string) => new Prisma.Decimal(v);

describe('PriceBookPricesService (FOR-422)', () => {
  const service = new PriceBookPricesService(mockPrisma as never, mockPermissions as never);

  beforeEach(() => {
    jest.resetAllMocks();
    mockPermissions.getPermissionsForUser.mockResolvedValue(new Set(['po.create']));
    mockPrisma.priceBook.findMany.mockResolvedValue([]);
    mockPrisma.material.findMany.mockResolvedValue([]);
    mockPrisma.supplierListing.findMany.mockResolvedValue([]);
    mockPrisma.priceBookRow.findMany.mockResolvedValue([]);
  });

  it('refuses a vendor user and a user who can raise neither POs nor RFQs', async () => {
    await expect(
      service.lookup({ targets: [], materialIds: [] }, vendorUser as never),
    ).rejects.toBeInstanceOf(ForbiddenException);

    mockPermissions.getPermissionsForUser.mockResolvedValue(new Set(['po.read']));
    await expect(
      service.lookup({ targets: [{ vendorId: 'v-1' }], materialIds: [] }, buyer as never),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('lets a user who can raise only RFQs look prices up', async () => {
    mockPermissions.getPermissionsForUser.mockResolvedValue(new Set(['rfq.create']));
    await expect(
      service.lookup({ targets: [{ vendorId: 'v-1' }], materialIds: [] }, buyer as never),
    ).resolves.toEqual({
      targets: [{ vendorId: 'v-1', branchId: null, priceBookId: null, items: [] }],
    });
  });

  it("prices each item per vendor and branch from the company's own books", async () => {
    mockPrisma.priceBook.findMany.mockResolvedValue([
      { id: 'book-a', vendorId: 'v-1', branchId: 'br-1' },
    ]);
    mockPrisma.material.findMany.mockResolvedValue([
      { id: 'm-cable', uom: 'm', mergedInto: null },
      { id: 'm-old', uom: 'ea', mergedInto: { id: 'm-switch', uom: 'ea' } },
    ]);
    mockPrisma.supplierListing.findMany.mockResolvedValue([
      {
        supplierId: 'v-1',
        materialId: 'm-cable',
        supplierCode: 'CBL-100',
        sellingUnit: 'drum',
        packQuantity: dec('100'),
      },
      {
        supplierId: 'v-1',
        materialId: 'm-switch',
        supplierCode: 'SW-1',
        sellingUnit: 'ea',
        packQuantity: null,
      },
    ]);
    mockPrisma.priceBookRow.findMany.mockResolvedValue([
      { priceBookId: 'book-a', supplierCode: 'CBL-100', price: dec('250.5'), unit: null },
      { priceBookId: 'book-a', supplierCode: 'SW-1', price: dec('4'), unit: 'ea' },
    ]);

    const result = await service.lookup(
      {
        targets: [
          { vendorId: 'v-1', branchId: 'br-1' },
          { vendorId: 'v-1', branchId: 'br-1' },
          { vendorId: 'v-2' },
        ],
        materialIds: ['m-cable', 'm-old', 'm-cable', 'm-private-elsewhere'],
      },
      buyer as never,
    );

    expect(mockPrisma.priceBook.findMany).toHaveBeenCalledWith({
      where: {
        companyId: 'comp-1',
        OR: [
          { vendorId: 'v-1', branchId: 'br-1' },
          { vendorId: 'v-2', branchId: null },
        ],
      },
      select: { id: true, vendorId: true, branchId: true },
    });
    // Only Master Catalogue items and the caller's own are read.
    expect(mockPrisma.material.findMany.mock.calls[0][0].where).toEqual({
      id: { in: ['m-cable', 'm-old', 'm-private-elsewhere'] },
      OR: [{ companyId: null }, { companyId: 'comp-1' }],
    });

    expect(result.targets).toHaveLength(2);
    const [branch, other] = result.targets;
    expect(branch.priceBookId).toBe('book-a');
    expect(branch.items).toEqual([
      {
        materialId: 'm-cable',
        status: 'PRICED',
        price: '250.50',
        sellingUnit: 'drum',
        baseUnit: 'm',
        packQuantity: '100',
        supplierCode: 'CBL-100',
      },
      // A merged item is priced as the item it was merged into.
      expect.objectContaining({ materialId: 'm-old', status: 'PRICED', packQuantity: '1' }),
      expect.objectContaining({ materialId: 'm-private-elsewhere', status: 'NO_PRICE' }),
    ]);
    expect(other).toEqual({
      vendorId: 'v-2',
      branchId: null,
      priceBookId: null,
      items: [
        expect.objectContaining({ materialId: 'm-cable', status: 'NO_PRICE_BOOK', price: null }),
        expect.objectContaining({ materialId: 'm-old', status: 'NO_PRICE_BOOK' }),
        expect.objectContaining({ materialId: 'm-private-elsewhere', status: 'NO_PRICE_BOOK' }),
      ],
    });
  });
});

describe('priceFor', () => {
  const item = { id: 'm-1', uom: 'm' };
  const row = { price: '120.0000', unit: null, code: 'C-1' };
  const listing = { sellingUnit: 'drum', packQuantity: dec('100.0000') };

  it('is NO_PRICE_BOOK without a book, NO_PRICE without a listing or a row', () => {
    expect(priceFor({ materialId: 'm-1', item, hasBook: false, listing, row }).status).toBe(
      'NO_PRICE_BOOK',
    );
    expect(priceFor({ materialId: 'm-1', item, hasBook: true, listing: null, row }).status).toBe(
      'NO_PRICE',
    );
    expect(priceFor({ materialId: 'm-1', item, hasBook: true, listing, row: null })).toEqual({
      materialId: 'm-1',
      status: 'NO_PRICE',
      price: null,
      sellingUnit: null,
      baseUnit: 'm',
      packQuantity: null,
      supplierCode: null,
    });
  });

  it('converts a drum price with the Pack Quantity', () => {
    expect(priceFor({ materialId: 'm-1', item, hasBook: true, listing, row })).toMatchObject({
      status: 'PRICED',
      price: '120.00',
      sellingUnit: 'drum',
      packQuantity: '100',
    });
  });

  it('prices in the Base Unit when the row says so, whatever the listing sells in', () => {
    expect(
      priceFor({ materialId: 'm-1', item, hasBook: true, listing, row: { ...row, unit: 'm' } }),
    ).toMatchObject({ status: 'PRICED', sellingUnit: 'm', packQuantity: '1' });
  });

  it('does not price a different unit without a Pack Quantity', () => {
    expect(
      priceFor({
        materialId: 'm-1',
        item,
        hasBook: true,
        listing: { sellingUnit: 'drum', packQuantity: null },
        row,
      }),
    ).toMatchObject({ status: 'NO_PACK_QUANTITY', price: '120.00', sellingUnit: 'drum' });
  });

  it("does not use the listing's Pack Quantity for a row priced in a third unit", () => {
    expect(
      priceFor({ materialId: 'm-1', item, hasBook: true, listing, row: { ...row, unit: 'coil' } }),
    ).toMatchObject({ status: 'NO_PACK_QUANTITY', sellingUnit: 'coil' });
  });

  it('is UNIT_UNKNOWN when a unit is not on the list', () => {
    expect(
      priceFor({ materialId: 'm-1', item: { id: 'm-1', uom: 'lot' }, hasBook: true, listing, row })
        .status,
    ).toBe('UNIT_UNKNOWN');
    expect(
      priceFor({
        materialId: 'm-1',
        item,
        hasBook: true,
        listing: { sellingUnit: null, packQuantity: null },
        row,
      }).status,
    ).toBe('UNIT_UNKNOWN');
  });
});

describe('pricePerUnit (FOR-423)', () => {
  const drum = {
    status: 'PRICED' as const,
    price: '100',
    sellingUnit: 'drum',
    baseUnit: 'm',
    packQuantity: '100',
  };

  it('is the price as it stands when the line is in the unit the price is per', () => {
    expect(pricePerUnit(drum, 'drum')).toBe(100);
    expect(pricePerUnit(drum, 'Drums')).toBe(100);
  });

  it('divides by the Pack Quantity when the line is in the Base Unit', () => {
    expect(pricePerUnit(drum, 'm')).toBe(1);
    expect(pricePerUnit({ ...drum, price: '10', packQuantity: '3' }, 'm')).toBe(3.3333);
  });

  it('is null for a line in a third unit, an unknown unit, or no price', () => {
    expect(pricePerUnit(drum, 'kg')).toBeNull();
    expect(pricePerUnit(drum, 'thingamajig')).toBeNull();
    expect(pricePerUnit(drum, null)).toBeNull();
    expect(pricePerUnit({ ...drum, status: 'NO_PRICE', price: null }, 'drum')).toBeNull();
    expect(pricePerUnit({ ...drum, status: 'NO_PACK_QUANTITY' }, 'drum')).toBeNull();
  });

  it('is null in the Base Unit when there is no Pack Quantity', () => {
    expect(pricePerUnit({ ...drum, packQuantity: null }, 'm')).toBeNull();
  });
});

describe('PriceBookPricesService.pricesFor (FOR-423)', () => {
  const service = new PriceBookPricesService(mockPrisma as never, mockPermissions as never);

  beforeEach(() => {
    jest.resetAllMocks();
    mockPrisma.priceBook.findMany.mockResolvedValue([]);
    mockPrisma.material.findMany.mockResolvedValue([]);
  });

  it("reads the named company's books with no permission check", async () => {
    await service.pricesFor('buyer-co', {
      targets: [{ vendorId: 'v-1', branchId: null }],
      materialIds: ['m-1'],
    });
    expect(mockPermissions.getPermissionsForUser).not.toHaveBeenCalled();
    expect(mockPrisma.priceBook.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ companyId: 'buyer-co' }) }),
    );
  });
});
