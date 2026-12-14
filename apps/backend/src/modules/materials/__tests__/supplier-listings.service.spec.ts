import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';

import { SupplierListingsService } from '../supplier-listings.service';

const mockPrisma = {
  material: { findUnique: jest.fn() },
  company: { findUnique: jest.fn() },
  supplierListing: {
    findMany: jest.fn(),
    findUnique: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
  },
};

const superAdmin = { id: 'sa-1', email: 'sa@test.com', role: 'SUPER_ADMIN', companyId: null };
const companyAdmin = { id: 'u-1', email: 'u@test.com', role: 'COMPANY_ADMIN', companyId: 'c-1' };

const NOW = new Date('2026-12-11T10:00:00.000Z');

const row = (over: Record<string, unknown> = {}) => ({
  id: 'sl-1',
  materialId: 'm-1',
  supplierId: 'v-1',
  supplierCode: 'TLE-2.5TPS',
  productName: '2.5mm TPS cable 100M DRUM',
  manufacturer: null as string | null,
  manufacturerPartNumber: null as string | null,
  barcode: null as string | null,
  imageUrl: null as string | null,
  sellingUnit: 'drum',
  packQuantity: null as Prisma.Decimal | null,
  createdById: 'sa-1',
  createdAt: NOW,
  updatedAt: NOW,
  supplier: { id: 'v-1', legalName: 'TLE Electrical' },
  ...over,
});

const dto = (over: Record<string, unknown> = {}) => ({
  id: 'sl-1',
  materialId: 'm-1',
  supplier: { id: 'v-1', name: 'TLE Electrical' },
  supplierCode: 'TLE-2.5TPS',
  productName: '2.5mm TPS cable 100M DRUM',
  manufacturer: null as string | null,
  manufacturerPartNumber: null as string | null,
  barcode: null as string | null,
  imageUrl: null as string | null,
  sellingUnit: 'drum',
  packQuantity: null as number | null,
  createdAt: NOW.toISOString(),
  updatedAt: NOW.toISOString(),
  ...over,
});

const uniqueViolation = () =>
  new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
    code: 'P2002',
    clientVersion: 'test',
  });

/** findUnique is used for three lookups; answer each by the shape of its `where`. */
function stubListingLookups(found: {
  forSupplier?: unknown;
  byCode?: unknown;
  byId?: unknown;
}): void {
  mockPrisma.supplierListing.findUnique.mockImplementation(
    ({ where }: { where: Record<string, unknown> }) => {
      if ('materialId_supplierId' in where) return Promise.resolve(found.forSupplier ?? null);
      if ('supplierId_supplierCode' in where) return Promise.resolve(found.byCode ?? null);
      return Promise.resolve(found.byId ?? null);
    },
  );
}

describe('SupplierListingsService', () => {
  let service: SupplierListingsService;

  beforeEach(() => {
    jest.resetAllMocks();
    service = new SupplierListingsService(mockPrisma as never);
    mockPrisma.material.findUnique.mockResolvedValue({ id: 'm-1', companyId: null, uom: 'm' });
    mockPrisma.company.findUnique.mockResolvedValue({ id: 'v-1', type: 'VENDOR' });
    stubListingLookups({});
  });

  describe('list', () => {
    it("returns the item's listings ordered by supplier name", async () => {
      mockPrisma.supplierListing.findMany.mockResolvedValue([row()]);

      await expect(service.list('m-1', superAdmin as never)).resolves.toEqual([dto()]);
      expect(mockPrisma.supplierListing.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { materialId: 'm-1' },
          orderBy: [{ supplier: { legalName: 'asc' } }, { id: 'asc' }],
        }),
      );
    });

    it('is refused for anyone but the super admin', async () => {
      await expect(service.list('m-1', companyAdmin as never)).rejects.toThrow(ForbiddenException);
      expect(mockPrisma.supplierListing.findMany).not.toHaveBeenCalled();
    });

    it('404s for an unknown material', async () => {
      mockPrisma.material.findUnique.mockResolvedValue(null);
      await expect(service.list('nope', superAdmin as never)).rejects.toThrow(NotFoundException);
    });
  });

  describe('create', () => {
    const input = {
      supplierId: 'v-1',
      supplierCode: '  TLE-2.5TPS ',
      productName: ' 2.5mm TPS cable 100M DRUM ',
      sellingUnit: ' drum ',
    };

    it('creates a trimmed listing on a Master Catalogue item', async () => {
      mockPrisma.supplierListing.create.mockResolvedValue(row());

      await expect(service.create('m-1', input, superAdmin as never)).resolves.toEqual(dto());
      expect(mockPrisma.supplierListing.create.mock.calls[0][0].data).toEqual({
        materialId: 'm-1',
        supplierId: 'v-1',
        supplierCode: 'TLE-2.5TPS',
        productName: '2.5mm TPS cable 100M DRUM',
        sellingUnit: 'drum',
        packQuantity: null,
        createdById: 'sa-1',
      });
    });

    it('stores the selling unit as its code from the unit list, with the Pack Quantity', async () => {
      mockPrisma.supplierListing.create.mockResolvedValue(
        row({ packQuantity: new Prisma.Decimal('100') }),
      );

      const result = await service.create(
        'm-1',
        { ...input, sellingUnit: 'Drums', packQuantity: 100 },
        superAdmin as never,
      );

      expect(result).toEqual(dto({ packQuantity: 100 }));
      expect(mockPrisma.supplierListing.create.mock.calls[0][0].data).toMatchObject({
        sellingUnit: 'drum',
        packQuantity: 100,
      });
    });

    it('refuses a selling unit that is not on the unit list, naming it', async () => {
      await expect(
        service.create('m-1', { ...input, sellingUnit: 'hogshead' }, superAdmin as never),
      ).rejects.toThrow('"hogshead" is not in the unit list');
      expect(mockPrisma.supplierListing.create).not.toHaveBeenCalled();
    });

    it('refuses a Pack Quantity without a selling unit', async () => {
      await expect(
        service.create(
          'm-1',
          { supplierId: 'v-1', supplierCode: 'A1', packQuantity: 100 },
          superAdmin as never,
        ),
      ).rejects.toThrow('A Pack Quantity needs a selling unit');
    });

    it("refuses a Pack Quantity while the item's own unit is not on the list", async () => {
      mockPrisma.material.findUnique.mockResolvedValue({ id: 'm-1', companyId: null, uom: '4ft' });
      await expect(
        service.create('m-1', { ...input, packQuantity: 100 }, superAdmin as never),
      ).rejects.toThrow('Give the item a Base Unit from the unit list');
      expect(mockPrisma.supplierListing.create).not.toHaveBeenCalled();
    });

    it('refuses a Pack Quantity other than 1 when the listing sells in the Base Unit', async () => {
      await expect(
        service.create(
          'm-1',
          { ...input, sellingUnit: 'm', packQuantity: 100 },
          superAdmin as never,
        ),
      ).rejects.toThrow('its Pack Quantity can only be 1');

      mockPrisma.supplierListing.create.mockResolvedValue(row({ sellingUnit: 'm' }));
      await expect(
        service.create('m-1', { ...input, sellingUnit: 'm', packQuantity: 1 }, superAdmin as never),
      ).resolves.toBeDefined();
    });

    it('stores a missing name and unit as null', async () => {
      mockPrisma.supplierListing.create.mockResolvedValue(
        row({ productName: null, sellingUnit: null }),
      );

      await service.create(
        'm-1',
        { supplierId: 'v-1', supplierCode: 'A1', productName: '  ' },
        superAdmin as never,
      );
      expect(mockPrisma.supplierListing.create.mock.calls[0][0].data).toMatchObject({
        productName: null,
        sellingUnit: null,
      });
    });

    it('is refused for anyone but the super admin', async () => {
      await expect(service.create('m-1', input, companyAdmin as never)).rejects.toThrow(
        ForbiddenException,
      );
      expect(mockPrisma.supplierListing.create).not.toHaveBeenCalled();
    });

    it("refuses a company's private material", async () => {
      mockPrisma.material.findUnique.mockResolvedValue({ id: 'm-1', companyId: 'c-1', uom: 'm' });
      await expect(service.create('m-1', input, superAdmin as never)).rejects.toThrow(
        BadRequestException,
      );
      expect(mockPrisma.supplierListing.create).not.toHaveBeenCalled();
    });

    it('404s when the supplier does not exist or is not a vendor', async () => {
      mockPrisma.company.findUnique.mockResolvedValueOnce(null);
      await expect(service.create('m-1', input, superAdmin as never)).rejects.toThrow(
        NotFoundException,
      );

      mockPrisma.company.findUnique.mockResolvedValueOnce({ id: 'c-9', type: 'CONTRACTOR' });
      await expect(service.create('m-1', input, superAdmin as never)).rejects.toThrow(
        NotFoundException,
      );
      expect(mockPrisma.supplierListing.create).not.toHaveBeenCalled();
    });

    it('refuses a blank code', async () => {
      await expect(
        service.create('m-1', { supplierId: 'v-1', supplierCode: '   ' }, superAdmin as never),
      ).rejects.toThrow(BadRequestException);
    });

    it('refuses a second listing for the same supplier on one item', async () => {
      stubListingLookups({ forSupplier: { id: 'sl-0' } });
      await expect(service.create('m-1', input, superAdmin as never)).rejects.toThrow(
        'This item already has a listing for this supplier',
      );
      expect(mockPrisma.supplierListing.create).not.toHaveBeenCalled();
    });

    it('refuses a code the supplier already uses, naming the item that has it', async () => {
      stubListingLookups({
        byCode: { id: 'sl-7', material: { internalId: 'FT-000042', name: 'TPS cable 2.5mm' } },
      });
      const attempt = service.create('m-1', input, superAdmin as never);
      await expect(attempt).rejects.toThrow(ConflictException);
      await expect(attempt).rejects.toThrow('FT-000042 TPS cable 2.5mm');
      expect(mockPrisma.supplierListing.create).not.toHaveBeenCalled();
    });

    it('attaches an unmatched listing that already holds the code, keeping its loaded data', async () => {
      stubListingLookups({ byCode: { id: 'sl-9', materialId: null } });
      mockPrisma.supplierListing.update.mockResolvedValue(
        row({ id: 'sl-9', barcode: '9336700010645', productName: 'Loaded name' }),
      );

      const result = await service.create(
        'm-1',
        { supplierId: 'v-1', supplierCode: 'TLE-2.5TPS', sellingUnit: 'Drums', packQuantity: 100 },
        superAdmin as never,
      );

      expect(mockPrisma.supplierListing.create).not.toHaveBeenCalled();
      expect(mockPrisma.supplierListing.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'sl-9' },
          // A person made the match, so what a match run left behind is cleared.
          data: expect.objectContaining({
            materialId: 'm-1',
            matchMethod: 'MANUAL',
            matchStatus: null,
            sellingUnit: 'drum',
            packQuantity: 100,
          }),
        }),
      );
      expect(result.barcode).toBe('9336700010645');
    });

    it('turns a unique violation from a race into a conflict', async () => {
      mockPrisma.supplierListing.create.mockRejectedValue(uniqueViolation());
      await expect(service.create('m-1', input, superAdmin as never)).rejects.toThrow(
        ConflictException,
      );
    });
  });

  describe('update', () => {
    it('changes only the supplied fields', async () => {
      stubListingLookups({ byId: row() });
      mockPrisma.supplierListing.update.mockResolvedValue(row({ sellingUnit: 'roll' }));

      const result = await service.update(
        'm-1',
        'sl-1',
        { sellingUnit: ' roll ' },
        superAdmin as never,
      );

      expect(result).toEqual(dto({ sellingUnit: 'roll' }));
      expect(mockPrisma.supplierListing.update.mock.calls[0][0]).toMatchObject({
        where: { id: 'sl-1' },
        data: { sellingUnit: 'roll', packQuantity: null },
      });
    });

    it('sets a Pack Quantity against the unit the listing already has', async () => {
      stubListingLookups({ byId: row() });
      mockPrisma.supplierListing.update.mockResolvedValue(
        row({ packQuantity: new Prisma.Decimal('100.5') }),
      );

      const result = await service.update(
        'm-1',
        'sl-1',
        { packQuantity: 100.5 },
        superAdmin as never,
      );

      expect(result).toEqual(dto({ packQuantity: 100.5 }));
      expect(mockPrisma.supplierListing.update.mock.calls[0][0].data).toEqual({
        sellingUnit: 'drum',
        packQuantity: 100.5,
      });
    });

    it('clears a Pack Quantity sent as null', async () => {
      stubListingLookups({ byId: row({ packQuantity: new Prisma.Decimal('100') }) });
      mockPrisma.supplierListing.update.mockResolvedValue(row());

      await service.update('m-1', 'sl-1', { packQuantity: null }, superAdmin as never);
      expect(mockPrisma.supplierListing.update.mock.calls[0][0].data).toEqual({
        sellingUnit: 'drum',
        packQuantity: null,
      });
    });

    it('refuses to clear the selling unit while a Pack Quantity is kept', async () => {
      stubListingLookups({ byId: row({ packQuantity: new Prisma.Decimal('100') }) });
      await expect(
        service.update('m-1', 'sl-1', { sellingUnit: '' }, superAdmin as never),
      ).rejects.toThrow('A Pack Quantity needs a selling unit');
      expect(mockPrisma.supplierListing.update).not.toHaveBeenCalled();
    });

    it('refuses a kept Pack Quantity when the unit is changed to the Base Unit', async () => {
      stubListingLookups({ byId: row({ packQuantity: new Prisma.Decimal('100') }) });
      await expect(
        service.update('m-1', 'sl-1', { sellingUnit: 'm' }, superAdmin as never),
      ).rejects.toThrow('its Pack Quantity can only be 1');
    });

    it('lets an older listing keep a unit that is not on the list, but not gain a new one', async () => {
      stubListingLookups({ byId: row({ sellingUnit: 'hogshead' }) });
      mockPrisma.supplierListing.update.mockResolvedValue(row({ sellingUnit: 'hogshead' }));

      await service.update(
        'm-1',
        'sl-1',
        { sellingUnit: 'hogshead', productName: 'Renamed' },
        superAdmin as never,
      );
      expect(mockPrisma.supplierListing.update.mock.calls[0][0].data).toMatchObject({
        sellingUnit: 'hogshead',
      });

      await expect(
        service.update('m-1', 'sl-1', { sellingUnit: 'firkin' }, superAdmin as never),
      ).rejects.toThrow('"firkin" is not in the unit list');
      await expect(
        service.update('m-1', 'sl-1', { packQuantity: 5 }, superAdmin as never),
      ).rejects.toThrow('"hogshead" is not in the unit list');
    });

    it('clears a name sent as an empty string', async () => {
      stubListingLookups({ byId: row() });
      mockPrisma.supplierListing.update.mockResolvedValue(row({ productName: null }));

      await service.update('m-1', 'sl-1', { productName: '' }, superAdmin as never);
      expect(mockPrisma.supplierListing.update.mock.calls[0][0].data).toEqual({
        productName: null,
      });
    });

    it('lets a listing keep its own code', async () => {
      stubListingLookups({ byId: row(), byCode: { id: 'sl-1', material: { name: 'x' } } });
      mockPrisma.supplierListing.update.mockResolvedValue(row());

      await expect(
        service.update('m-1', 'sl-1', { supplierCode: 'TLE-2.5TPS' }, superAdmin as never),
      ).resolves.toEqual(dto());
    });

    it("refuses a code another of the supplier's listings uses", async () => {
      stubListingLookups({
        byId: row(),
        byCode: { id: 'sl-7', material: { internalId: null, name: 'Other item' } },
      });
      await expect(
        service.update('m-1', 'sl-1', { supplierCode: 'TAKEN' }, superAdmin as never),
      ).rejects.toThrow('This supplier already uses this code for Other item');
      expect(mockPrisma.supplierListing.update).not.toHaveBeenCalled();
    });

    it('404s for a listing that belongs to another item', async () => {
      stubListingLookups({ byId: row({ materialId: 'm-2' }) });
      await expect(
        service.update('m-1', 'sl-1', { sellingUnit: 'roll' }, superAdmin as never),
      ).rejects.toThrow(NotFoundException);
    });

    it('is refused for anyone but the super admin', async () => {
      await expect(
        service.update('m-1', 'sl-1', { sellingUnit: 'roll' }, companyAdmin as never),
      ).rejects.toThrow(ForbiddenException);
    });

    it("refuses a code held by one of the supplier's unmatched listings", async () => {
      stubListingLookups({
        byId: row(),
        byCode: { id: 'sl-9', material: null },
      });

      await expect(
        service.update('m-1', 'sl-1', { supplierCode: 'OTHER' }, superAdmin as never),
      ).rejects.toThrow(/unmatched listing/);
    });

    it('turns a unique violation from a race into a conflict', async () => {
      stubListingLookups({ byId: row() });
      mockPrisma.supplierListing.update.mockRejectedValue(uniqueViolation());
      await expect(
        service.update('m-1', 'sl-1', { supplierCode: 'NEW' }, superAdmin as never),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe('remove', () => {
    it('deletes the listing', async () => {
      stubListingLookups({ byId: row() });
      mockPrisma.supplierListing.delete.mockResolvedValue(row());

      await expect(service.remove('m-1', 'sl-1', superAdmin as never)).resolves.toEqual({
        success: true,
      });
      expect(mockPrisma.supplierListing.delete).toHaveBeenCalledWith({ where: { id: 'sl-1' } });
    });

    it('404s for an unknown listing', async () => {
      await expect(service.remove('m-1', 'nope', superAdmin as never)).rejects.toThrow(
        NotFoundException,
      );
      expect(mockPrisma.supplierListing.delete).not.toHaveBeenCalled();
    });

    it('is refused for anyone but the super admin', async () => {
      await expect(service.remove('m-1', 'sl-1', companyAdmin as never)).rejects.toThrow(
        ForbiddenException,
      );
    });
  });

  describe('findBySupplierCode', () => {
    it('finds the listing and its Catalogue Item by supplier and trimmed code', async () => {
      const material = { id: 'm-1', internalId: 'FT-000042', name: 'TPS cable 2.5mm', uom: 'm' };
      stubListingLookups({ byCode: { ...row(), material } });

      await expect(service.findBySupplierCode('v-1', ' TLE-2.5TPS ')).resolves.toEqual({
        ...dto(),
        material,
      });
      expect(mockPrisma.supplierListing.findUnique.mock.calls[0][0].where).toEqual({
        supplierId_supplierCode: { supplierId: 'v-1', supplierCode: 'TLE-2.5TPS' },
      });
    });

    it('returns an unmatched listing with no item', async () => {
      stubListingLookups({ byCode: { ...row({ materialId: null }), material: null } });

      await expect(service.findBySupplierCode('v-1', 'TLE-2.5TPS')).resolves.toEqual({
        ...dto({ materialId: null }),
        material: null,
      });
    });

    it('returns null when the supplier has no listing under the code', async () => {
      await expect(service.findBySupplierCode('v-1', 'UNKNOWN')).resolves.toBeNull();
    });

    it('returns null for a blank code without querying', async () => {
      await expect(service.findBySupplierCode('v-1', '  ')).resolves.toBeNull();
      expect(mockPrisma.supplierListing.findUnique).not.toHaveBeenCalled();
    });
  });
});
