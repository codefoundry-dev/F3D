import {
  getSupplierListingLoads,
  previewSupplierListingLoad,
  queryKeys,
  runSupplierListingLoad,
  type RunSupplierListingLoadInput,
  type SupplierListingLoadsOverviewDto,
} from '@forethread/api-client';
import { useMutation, useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';

/** Recent load runs and each supplier's listing counts (FOR-413). Super admin only. */
export function useSupplierListingLoads(
  enabled = true,
): UseQueryResult<SupplierListingLoadsOverviewDto> {
  return useQuery<SupplierListingLoadsOverviewDto>({
    queryKey: queryKeys.materials.supplierListingLoads(),
    queryFn: () => getSupplierListingLoads(),
    enabled,
  });
}

/**
 * Read a file's columns, then load it. Errors are returned to the page (not
 * toasted) so it can show them next to the step that failed.
 */
export function useSupplierListingLoadMutations() {
  const queryClient = useQueryClient();

  const preview = useMutation({
    mutationFn: (file: File) => previewSupplierListingLoad(file, { skipErrorHandler: true }),
  });

  const run = useMutation({
    mutationFn: (input: RunSupplierListingLoadInput) =>
      runSupplierListingLoad(input, { skipErrorHandler: true }),
    onSuccess: () => {
      // Listing counts changed, and so may any item page's listings.
      void queryClient.invalidateQueries({ queryKey: queryKeys.materials.all() });
    },
  });

  return { preview, run };
}
