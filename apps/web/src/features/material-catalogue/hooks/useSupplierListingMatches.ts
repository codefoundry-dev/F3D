import {
  getSupplierListingMatches,
  queryKeys,
  startSupplierListingMatch,
  type StartSupplierListingMatchInput,
  type SupplierListingMatchRunsOverviewDto,
} from '@forethread/api-client';
import { useMutation, useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';

/** How often the page asks again while a run is under way. */
const RUNNING_REFETCH_MS = 3000;

/**
 * Recent match runs and the listings still waiting (FOR-414). Super admin
 * only. A run finishes in the background, so while one is under way the
 * overview is read again every few seconds.
 */
export function useSupplierListingMatches(
  enabled = true,
): UseQueryResult<SupplierListingMatchRunsOverviewDto> {
  return useQuery<SupplierListingMatchRunsOverviewDto>({
    queryKey: queryKeys.materials.supplierListingMatches(),
    queryFn: () => getSupplierListingMatches(),
    enabled,
    refetchInterval: (query) =>
      query.state.data?.runs[0]?.status === 'RUNNING' ? RUNNING_REFETCH_MS : false,
  });
}

/** Start a run. The error is returned to the page, which shows it by the button. */
export function useStartSupplierListingMatch() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: StartSupplierListingMatchInput) =>
      startSupplierListingMatch(input, { skipErrorHandler: true }),
    onSettled: () => {
      // Listing counts change as the run attaches listings.
      void queryClient.invalidateQueries({ queryKey: queryKeys.materials.all() });
    },
  });
}
