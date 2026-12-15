import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../prisma/prisma.service';
import { PriceBookPricesService, pricePerUnit } from '../price-books/price-book-prices.service';

/** The parts of an RFQ line a Price Book price needs. */
export interface PricedRfqLine {
  id: string;
  materialId: string | null;
  unit: string | null;
}

/**
 * Price-book prices for a vendor quoting on an RFQ (FOR-423).
 *
 * The buying company's Price Book for the invited vendor, and the branch the
 * RFQ went to, priced per each line's own unit. It is the starting value on
 * the vendor's quote form and is kept on the quote line, so the buyer can see
 * which quoted prices differ from it. It reads only: a quote never changes a
 * Price Book (CONTEXT.md, Decision 12).
 */
@Injectable()
export class RfqPriceBookService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly prices: PriceBookPricesService,
  ) {}

  /**
   * By RFQ line id: the price per the line's unit, or null when the company has
   * no price for it. Lines without a Catalogue Item are left out.
   */
  async linePrices(params: {
    companyId: string;
    vendorId: string;
    branchId: string | null;
    lines: PricedRfqLine[];
  }): Promise<Map<string, number | null>> {
    const result = new Map<string, number | null>();
    const priced = params.lines.filter((l): l is PricedRfqLine & { materialId: string } =>
      Boolean(l.materialId),
    );
    if (priced.length === 0) return result;

    const lookup = await this.prices.pricesFor(params.companyId, {
      targets: [{ vendorId: params.vendorId, branchId: params.branchId }],
      materialIds: priced.map((l) => l.materialId),
    });
    const items = new Map((lookup.targets[0]?.items ?? []).map((i) => [i.materialId, i]));
    for (const line of priced) {
      const item = items.get(line.materialId);
      result.set(line.id, item ? pricePerUnit(item, line.unit) : null);
    }
    return result;
  }

  /** {@link linePrices} for a vendor invited to an RFQ, read from the RFQ itself. */
  async forInvitation(rfqId: string, vendorId: string): Promise<Map<string, number | null>> {
    const rfq = await this.prisma.rfq.findUnique({
      where: { id: rfqId },
      select: {
        companyId: true,
        lineItems: { select: { id: true, materialId: true, unit: true } },
        invitedVendors: { where: { vendorId }, select: { branchId: true } },
      },
    });
    if (!rfq) return new Map();
    return this.linePrices({
      companyId: rfq.companyId,
      vendorId,
      branchId: rfq.invitedVendors[0]?.branchId ?? null,
      lines: rfq.lineItems,
    });
  }
}
