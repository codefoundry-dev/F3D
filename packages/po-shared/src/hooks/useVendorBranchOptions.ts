import { getVendorBranches } from '@forethread/api-client';
import { useQuery } from '@tanstack/react-query';

/**
 * The buying company's own branches of a vendor (FOR-418), for the PO wizard's
 * branch field. Shares the vendor profile's query key so the two stay in step.
 * `enabled` is the caller's `vendor.branch.read` permission.
 */
export function useVendorBranchOptions(vendorId: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: ['vendors', 'branches', vendorId],
    queryFn: () => getVendorBranches(vendorId as string),
    enabled: enabled && !!vendorId,
  });
}
