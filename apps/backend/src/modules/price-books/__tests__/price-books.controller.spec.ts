import { PriceBooksController } from '../price-books.controller';

const service = {
  list: jest.fn(),
  previewFile: jest.fn(),
  previewImport: jest.fn(),
  importFile: jest.fn(),
  deleteRows: jest.fn(),
  get: jest.fn(),
  rows: jest.fn(),
};
const prices = { lookup: jest.fn() };
const user = { id: 'u-1', email: 'u@x.com', role: 'COMPANY_ADMIN', companyId: 'c-1' } as never;
const file = { buffer: Buffer.from('a'), originalname: 'p.csv' } as Express.Multer.File;

describe('PriceBooksController', () => {
  const controller = new PriceBooksController(service as never, prices as never);

  it('passes a line-price lookup to the prices service (FOR-422)', async () => {
    const body = { targets: [{ vendorId: 'v-1' }], materialIds: ['m-1'] };
    prices.lookup.mockResolvedValue({ targets: [] });

    await expect(controller.linePrices(body as never, user)).resolves.toEqual({ targets: [] });
    expect(prices.lookup).toHaveBeenCalledWith(body, user);
  });

  beforeEach(() => jest.resetAllMocks());

  it('passes each route to the service with the caller', async () => {
    service.list.mockResolvedValue([]);
    service.get.mockResolvedValue({ id: 'b-1' });
    service.rows.mockResolvedValue({ items: [] });
    service.previewFile.mockReturnValue({ headers: [] });

    await expect(controller.list(user)).resolves.toEqual([]);
    await expect(controller.get('b-1', user)).resolves.toEqual({ id: 'b-1' });
    await expect(controller.rows('b-1', { view: 'UNMATCHED' } as never, user)).resolves.toEqual({
      items: [],
    });
    expect(controller.previewFile(file, user)).toEqual({ headers: [] });

    expect(service.get).toHaveBeenCalledWith('b-1', user);
    expect(service.rows).toHaveBeenCalledWith('b-1', { view: 'UNMATCHED' }, user);
    expect(service.previewFile).toHaveBeenCalledWith(file, user);
  });

  it('reads the multipart fields as strings, empty when missing', async () => {
    service.importFile.mockResolvedValue({ id: 'imp-1' });

    await controller.importFile(file, { vendorId: 'v-1', mapping: '{}' }, user);
    expect(service.importFile).toHaveBeenCalledWith(
      file,
      { vendorId: 'v-1', branchId: '', mapping: '{}' },
      user,
    );

    await controller.importFile(file, undefined, user);
    expect(service.importFile).toHaveBeenLastCalledWith(
      file,
      { vendorId: '', branchId: '', mapping: '' },
      user,
    );
  });

  it('previews an import with the same fields, through the service that writes nothing', async () => {
    service.previewImport.mockResolvedValue({ changed: 1 });

    await expect(
      controller.previewImport(file, { vendorId: 'v-1', branchId: 'br-1', mapping: '{}' }, user),
    ).resolves.toEqual({ changed: 1 });
    expect(service.previewImport).toHaveBeenCalledWith(
      file,
      { vendorId: 'v-1', branchId: 'br-1', mapping: '{}' },
      user,
    );
    expect(service.importFile).not.toHaveBeenCalled();
  });

  it('deletes the named rows of the book', async () => {
    service.deleteRows.mockResolvedValue({ deleted: 2 });
    await expect(controller.deleteRows('b-1', { rowIds: ['r-1', 'r-2'] }, user)).resolves.toEqual({
      deleted: 2,
    });
    expect(service.deleteRows).toHaveBeenCalledWith('b-1', ['r-1', 'r-2'], user);
  });
});
