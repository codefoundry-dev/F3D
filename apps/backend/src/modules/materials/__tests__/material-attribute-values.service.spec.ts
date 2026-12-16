import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';

import {
  MaterialAttributeValuesService,
  tidyAttributeValue,
} from '../material-attribute-values.service';

const mockPrisma = {
  material: { findUnique: jest.fn() },
  materialAttributeValue: { upsert: jest.fn(), deleteMany: jest.fn() },
};
const superAdmin = { id: 'sa-1', role: 'SUPER_ADMIN', companyId: null } as never;
const companyAdmin = { id: 'u-1', role: 'COMPANY_ADMIN', companyId: 'c-1' } as never;

const breaker = (over: Record<string, unknown> = {}) => ({
  name: 'MCB 3 Pole 63A C Curve 6kA',
  description: null,
  subCategory: 'Miniature circuit breaker MCB',
  companyId: null,
  category: { name: 'Power Distribution' },
  attributeValues: [],
  ...over,
});

describe('tidyAttributeValue', () => {
  it.each([
    ['2.5mm2', '2.5 mm²'],
    ['2.5 MM²', '2.5 mm²'],
    ['63a', '63 A'],
    ['  6 ka ', '6 kA'],
    ['20 - 25mm', '20 - 25 mm'],
    ['10G', '10G'],
    ['3 poles', '3 poles'],
    ['Type   2', 'Type 2'],
    ['IP66', 'IP66'],
    ['   ', null],
    [null, null],
  ])('%p → %p', (raw, tidy) => {
    expect(tidyAttributeValue(raw)).toBe(tidy);
  });
});

describe('MaterialAttributeValuesService', () => {
  let service: MaterialAttributeValuesService;
  const given = (item: unknown) => mockPrisma.material.findUnique.mockResolvedValue(item);

  beforeEach(() => {
    jest.resetAllMocks();
    service = new MaterialAttributeValuesService(mockPrisma as never);
    given(breaker());
  });

  it('is for the super admin only', async () => {
    const dto = { name: 'Rated current', value: '40A' };
    await expect(service.check('m-1', dto, companyAdmin)).rejects.toThrow(ForbiddenException);
    await expect(service.uncheck('m-1', dto.name, companyAdmin)).rejects.toThrow(
      ForbiddenException,
    );
    expect(mockPrisma.material.findUnique).not.toHaveBeenCalled();
  });

  it('refuses an unknown item, a private material and an attribute of another type', async () => {
    const dto = { name: 'Rated current', value: '40A' };
    given(null);
    await expect(service.check('m-1', dto, superAdmin)).rejects.toThrow(NotFoundException);
    given(breaker({ companyId: 'c-1' }));
    await expect(service.check('m-1', dto, superAdmin)).rejects.toThrow(BadRequestException);
    given(breaker());
    await expect(
      service.check('m-1', { name: 'Conductor size', value: '2.5' }, superAdmin),
    ).rejects.toThrow(BadRequestException);
    expect(mockPrisma.materialAttributeValue.upsert).not.toHaveBeenCalled();
  });

  it('saves the tidied value with who checked it, and answers with it in use', async () => {
    const checkedAt = new Date('2026-12-16T10:00:00Z');
    mockPrisma.material.findUnique
      .mockResolvedValueOnce(breaker())
      .mockResolvedValueOnce(
        breaker({ attributeValues: [{ name: 'Rated current', value: '40 A', checkedAt }] }),
      );

    const attributes = await service.check(
      'm-1',
      { name: 'Rated current', value: '40a' },
      superAdmin,
    );

    const { where, create, update } = mockPrisma.materialAttributeValue.upsert.mock.calls[0][0];
    expect(where).toEqual({ materialId_name: { materialId: 'm-1', name: 'Rated current' } });
    expect(create).toMatchObject({ materialId: 'm-1', value: '40 A', checkedById: 'sa-1' });
    expect(update).toMatchObject({ value: '40 A', checkedById: 'sa-1' });
    expect(attributes.find((a) => a.name === 'Rated current')).toMatchObject({
      value: '40 A',
      checkedAt: checkedAt.toISOString(),
    });
  });

  it('saves an empty value as "not known"', async () => {
    await service.check('m-1', { name: 'Rated current', value: ' ' }, superAdmin);

    expect(mockPrisma.materialAttributeValue.upsert.mock.calls[0][0].create.value).toBeNull();
  });

  it('forgets one checked value and reads the text again', async () => {
    const attributes = await service.uncheck('m-1', 'Rated current', superAdmin);

    expect(mockPrisma.materialAttributeValue.deleteMany).toHaveBeenCalledWith({
      where: { materialId: 'm-1', name: 'Rated current' },
    });
    expect(attributes.find((a) => a.name === 'Rated current')).toMatchObject({
      value: '63 A',
      checkedAt: null,
    });
  });

  it.each([undefined, '', '  '])('never forgets every value when the name is %p', async (name) => {
    await expect(service.uncheck('m-1', name, superAdmin)).rejects.toThrow(BadRequestException);
    expect(mockPrisma.materialAttributeValue.deleteMany).not.toHaveBeenCalled();
  });
});
