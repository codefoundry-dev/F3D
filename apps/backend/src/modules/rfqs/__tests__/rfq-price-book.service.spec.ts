import { RfqPriceBookService } from '../rfq-price-book.service';

const mockPrisma = { rfq: { findUnique: jest.fn() } };
const mockPrices = { pricesFor: jest.fn() };

const priced = (materialId: string, price: string) => ({
  materialId,
  status: 'PRICED',
  price,
  sellingUnit: 'drum',
  baseUnit: 'm',
  packQuantity: '100',
  supplierCode: `C-${materialId}`,
});

describe('RfqPriceBookService (FOR-423)', () => {
  const service = new RfqPriceBookService(mockPrisma as never, mockPrices as never);

  beforeEach(() => jest.resetAllMocks());

  it("prices each line per its own unit from the buyer's book for the invited branch", async () => {
    mockPrisma.rfq.findUnique.mockResolvedValue({
      companyId: 'buyer-co',
      lineItems: [
        { id: 'li-drum', materialId: 'm-1', unit: 'drum' },
        { id: 'li-metre', materialId: 'm-1', unit: 'm' },
        { id: 'li-kg', materialId: 'm-1', unit: 'kg' },
        { id: 'li-free', materialId: null, unit: 'each' },
        { id: 'li-none', materialId: 'm-2', unit: 'drum' },
      ],
      invitedVendors: [{ branchId: 'br-1' }],
    });
    mockPrices.pricesFor.mockResolvedValue({
      targets: [
        {
          vendorId: 'v-1',
          branchId: 'br-1',
          priceBookId: 'pb-1',
          items: [priced('m-1', '250'), { ...priced('m-2', '0'), status: 'NO_PRICE', price: null }],
        },
      ],
    });

    const prices = await service.forInvitation('rfq-1', 'v-1');

    expect(mockPrices.pricesFor).toHaveBeenCalledWith('buyer-co', {
      targets: [{ vendorId: 'v-1', branchId: 'br-1' }],
      materialIds: ['m-1', 'm-1', 'm-1', 'm-2'],
    });
    expect(Object.fromEntries(prices)).toEqual({
      'li-drum': 250,
      'li-metre': 2.5,
      'li-kg': null,
      'li-none': null,
    });
  });

  it('reads the vendor-wide book when the invitation names no branch', async () => {
    mockPrisma.rfq.findUnique.mockResolvedValue({
      companyId: 'buyer-co',
      lineItems: [{ id: 'li-1', materialId: 'm-1', unit: 'drum' }],
      invitedVendors: [],
    });
    mockPrices.pricesFor.mockResolvedValue({ targets: [] });

    const prices = await service.forInvitation('rfq-1', 'v-1');

    expect(mockPrices.pricesFor).toHaveBeenCalledWith('buyer-co', {
      targets: [{ vendorId: 'v-1', branchId: null }],
      materialIds: ['m-1'],
    });
    expect(prices.get('li-1')).toBeNull();
  });

  it('reads nothing for an RFQ that does not exist or has no catalogue lines', async () => {
    mockPrisma.rfq.findUnique.mockResolvedValueOnce(null);
    expect((await service.forInvitation('missing', 'v-1')).size).toBe(0);

    mockPrisma.rfq.findUnique.mockResolvedValueOnce({
      companyId: 'buyer-co',
      lineItems: [{ id: 'li-1', materialId: null, unit: 'each' }],
      invitedVendors: [],
    });
    expect((await service.forInvitation('rfq-1', 'v-1')).size).toBe(0);
    expect(mockPrices.pricesFor).not.toHaveBeenCalled();
  });
});
