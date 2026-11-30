import { PoStatus } from '@prisma/client';

/**
 * The PO statuses an invoice may bill against (CONTEXT.md, "Billable PO"): the
 * order has been sent to the vendor and is not dead.
 *
 * Out: DRAFT / PENDING_APPROVAL / APPROVED (the vendor has never received it),
 * DECLINED / CANCELLED / CANCELLED_BY_VENDOR (there is no order to bill), and
 * SPLIT (the vendorless parent of a multi-vendor award, never issued).
 *
 * INVOICED and CLOSED stay in on purpose, so a second or corrected invoice can
 * land on the same PO; over-billing shows up in the line-level match.
 */
export const BILLABLE_PO_STATUSES: readonly PoStatus[] = [
  PoStatus.SENT,
  PoStatus.ACKNOWLEDGED,
  PoStatus.ACCEPTED,
  PoStatus.SCHEDULED_FOR_DELIVERY,
  PoStatus.LATE_FOR_DELIVERY,
  PoStatus.PARTIALLY_DELIVERED,
  PoStatus.DELIVERED,
  PoStatus.NOT_DELIVERED,
  PoStatus.CHANGE_PENDING,
  PoStatus.DISPUTE,
  PoStatus.INVOICED,
  PoStatus.CLOSED,
];

export function isBillablePoStatus(status: PoStatus): boolean {
  return BILLABLE_PO_STATUSES.includes(status);
}
