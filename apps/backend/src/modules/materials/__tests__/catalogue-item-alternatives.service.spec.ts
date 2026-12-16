import { Prisma } from '@prisma/client';

import { CatalogueItemAlternativesService } from '../catalogue-item-alternatives.service';

const mockPrisma = {
  material: { findMany: jest.fn() },
  catalogueItemAlternative: { findMany: jest.fn(), createMany: jest.fn() },
};

const source = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  internalId: `FT-${id}`,
  uom: 'ea',
  manufacturer: 'Clipsal',
  brand: null,
  ...over,
});
const alternative = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  internalId: `FT-${id}`,
  name: `Switch ${id}`,
  manufacturer: 'HPM',
  brand: null,
  manufacturerPartNumber: `P-${id}`,
  uom: 'ea',
  imageUrl: null,
  description: 'A switch',
  companyId: null,
  status: 'PUBLIC',
  mergedIntoId: null,
  ...over,
});
const pair = (materialId: string, alt: ReturnType<typeof alternative>, similarity = 0.9) => ({
  materialId,
  similarity: new Prisma.Decimal(similarity),
  alternative: alt,
});

describe('CatalogueItemAlternativesService', () => {
  let service: CatalogueItemAlternativesService;

  beforeEach(() => {
    jest.resetAllMocks();
    service = new CatalogueItemAlternativesService(mockPrisma as never);
  });

  describe('lookup', () => {
    it('answers only live Master Catalogue items, in the order asked', async () => {
      mockPrisma.material.findMany.mockResolvedValue([source('m-2'), source('m-1')]);
      mockPrisma.catalogueItemAlternative.findMany.mockResolvedValue([
        pair('m-1', alternative('a-1'), 0.95),
      ]);

      const result = await service.lookup(['m-1', 'private-1', 'm-2', 'm-1']);

      expect(mockPrisma.material.findMany.mock.calls[0][0].where).toEqual({
        id: { in: ['m-1', 'private-1', 'm-2'] },
        companyId: null,
        status: 'PUBLIC',
        mergedIntoId: null,
      });
      // The private material is left out; an item with no pairs says so with [].
      expect(result.items).toEqual([
        {
          materialId: 'm-1',
          internalId: 'FT-m-1',
          alternatives: [
            {
              id: 'a-1',
              internalId: 'FT-a-1',
              name: 'Switch a-1',
              manufacturer: 'HPM',
              manufacturerPartNumber: 'P-a-1',
              uom: 'ea',
              imageUrl: null,
              description: 'A switch',
              similarity: 0.95,
            },
          ],
        },
        { materialId: 'm-2', internalId: 'FT-m-2', alternatives: [] },
      ]);
    });

    it('drops an alternative that left the Master Catalogue, changed unit or now shares the maker', async () => {
      mockPrisma.material.findMany.mockResolvedValue([source('m-1')]);
      mockPrisma.catalogueItemAlternative.findMany.mockResolvedValue([
        pair('m-1', alternative('a-merged', { mergedIntoId: 'a-x', status: 'ARCHIVED' })),
        pair('m-1', alternative('a-private', { companyId: 'c-1', status: 'PRIVATE' })),
        pair('m-1', alternative('a-metre', { uom: 'm' })),
        pair('m-1', alternative('a-same-maker', { manufacturer: 'Clipsal Australia' })),
        pair('m-1', alternative('a-no-maker', { manufacturer: null })),
        pair('m-1', alternative('a-ok', { manufacturer: null, brand: 'Legrand' })),
      ]);

      const result = await service.lookup(['m-1']);

      expect(result.items[0].alternatives.map((a) => a.id)).toEqual(['a-ok']);
      expect(result.items[0].alternatives[0].manufacturer).toBe('Legrand');
    });

    it('offers five at most, best first as stored', async () => {
      mockPrisma.material.findMany.mockResolvedValue([source('m-1')]);
      mockPrisma.catalogueItemAlternative.findMany.mockResolvedValue(
        ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => pair('m-1', alternative(id))),
      );

      const result = await service.lookup(['m-1']);

      expect(result.items[0].alternatives.map((a) => a.id)).toEqual(['a', 'b', 'c', 'd', 'e']);
      expect(mockPrisma.catalogueItemAlternative.findMany.mock.calls[0][0].orderBy).toEqual([
        { similarity: 'desc' },
        { alternativeId: 'asc' },
      ]);
    });

    it('asks nothing for no ids, or when none is a Master Catalogue item', async () => {
      await expect(service.lookup([])).resolves.toEqual({ items: [] });
      expect(mockPrisma.material.findMany).not.toHaveBeenCalled();

      mockPrisma.material.findMany.mockResolvedValue([]);
      await expect(service.lookup(['private-1'])).resolves.toEqual({ items: [] });
      expect(mockPrisma.catalogueItemAlternative.findMany).not.toHaveBeenCalled();
    });
  });

  describe('keepFromListing', () => {
    const item = { id: 'm-1', uom: 'ea', manufacturer: 'Clipsal', brand: null };
    const candidate = (materialId: string, relation: 'SAME' | 'ALTERNATIVE', confidence = 0.8) => ({
      materialId,
      relation,
      confidence,
      reason: 'AI' as const,
    });

    it("keeps the listing's alternatives as the item's pairs, both ways round", async () => {
      mockPrisma.material.findMany.mockResolvedValue([
        { id: 'a-1', uom: 'ea', manufacturer: 'HPM', brand: null },
        { id: 'a-2', uom: 'm', manufacturer: 'HPM', brand: null },
        { id: 'a-3', uom: 'ea', manufacturer: 'Clipsal', brand: null },
      ]);

      const kept = await service.keepFromListing(item, [
        candidate('m-9', 'SAME'),
        candidate('a-1', 'ALTERNATIVE', 0.7),
        candidate('a-1', 'ALTERNATIVE', 0.9),
        candidate('a-2', 'ALTERNATIVE'),
        candidate('a-3', 'ALTERNATIVE'),
        candidate('m-1', 'ALTERNATIVE'),
      ]);

      expect(kept).toBe(1);
      expect(mockPrisma.material.findMany.mock.calls[0][0].where.id).toEqual({
        in: ['a-1', 'a-2', 'a-3'],
      });
      expect(mockPrisma.catalogueItemAlternative.createMany).toHaveBeenCalledWith({
        data: [
          { materialId: 'm-1', alternativeId: 'a-1', similarity: 0.9, source: 'LISTING' },
          { materialId: 'a-1', alternativeId: 'm-1', similarity: 0.9, source: 'LISTING' },
        ],
        skipDuplicates: true,
      });
    });

    it('writes nothing when the listing has no alternatives', async () => {
      await expect(service.keepFromListing(item, [candidate('m-9', 'SAME')])).resolves.toBe(0);
      expect(mockPrisma.material.findMany).not.toHaveBeenCalled();
      expect(mockPrisma.catalogueItemAlternative.createMany).not.toHaveBeenCalled();
    });

    it('writes through the transaction it is given', async () => {
      const tx = {
        material: {
          findMany: jest
            .fn()
            .mockResolvedValue([{ id: 'a-1', uom: 'ea', manufacturer: 'HPM', brand: null }]),
        },
        catalogueItemAlternative: { createMany: jest.fn() },
      };

      await service.keepFromListing(item, [candidate('a-1', 'ALTERNATIVE')], tx as never);

      expect(tx.catalogueItemAlternative.createMany).toHaveBeenCalled();
      expect(mockPrisma.catalogueItemAlternative.createMany).not.toHaveBeenCalled();
    });
  });
});
