import {
  attachReviewedListing,
  type AttachReviewedListingInput,
  type CatalogueItemMergeDto,
  type CatalogueItemMergeInput,
  type CatalogueItemSummaryDto,
  createItemForListing,
  type CreateItemForListingInput,
  getMaterials,
  getSupplierListingReviews,
  type ListingPackInput,
  mergeCatalogueItems,
  previewCatalogueItemMerge,
  queryKeys,
  rejectListingCandidates,
  setListingPack,
  type SupplierListingReviewQueryParams,
  type SupplierListingReviewQueueDto,
} from '@forethread/api-client';
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
  type UseQueryResult,
} from '@tanstack/react-query';

/** The listings waiting for a person, with their candidate items (FOR-415). Super admin only. */
export function useSupplierListingReviews(
  params: SupplierListingReviewQueryParams,
  enabled = true,
): UseQueryResult<SupplierListingReviewQueueDto> {
  return useQuery<SupplierListingReviewQueueDto>({
    queryKey: queryKeys.materials.supplierListingReviews(params),
    queryFn: () => getSupplierListingReviews(params),
    enabled,
    placeholderData: keepPreviousData,
  });
}

/**
 * The decisions a person makes on a listing. Errors are returned to the card
 * that made the call (not toasted), so it can show them next to its buttons.
 * Every decision changes the queue and the catalogue, so both are read again.
 */
export function useSupplierListingReviewMutations() {
  const queryClient = useQueryClient();
  const quiet = { skipErrorHandler: true };
  const onSuccess = () =>
    void queryClient.invalidateQueries({ queryKey: queryKeys.materials.all() });

  const attach = useMutation({
    mutationFn: ({ id, input }: { id: string; input: AttachReviewedListingInput }) =>
      attachReviewedListing(id, input, quiet),
    onSuccess,
  });
  const createItem = useMutation({
    mutationFn: ({ id, input }: { id: string; input: CreateItemForListingInput }) =>
      createItemForListing(id, input, quiet),
    onSuccess,
  });
  const reject = useMutation({
    mutationFn: (id: string) => rejectListingCandidates(id, quiet),
    onSuccess,
  });
  const setPack = useMutation({
    mutationFn: ({ id, input }: { id: string; input: ListingPackInput }) =>
      setListingPack(id, input, quiet),
    onSuccess,
  });

  return { attach, createItem, reject, setPack };
}

/** Live Master Catalogue items matching a name or Internal ID, for the item pickers. */
export function useCatalogueItemSearch(search: string): UseQueryResult<CatalogueItemSummaryDto[]> {
  const params = { search, status: 'PUBLIC', limit: 8 };
  return useQuery({
    queryKey: queryKeys.materials.list(params),
    queryFn: () => getMaterials(params),
    enabled: search.length >= 2,
    placeholderData: keepPreviousData,
    select: (page): CatalogueItemSummaryDto[] =>
      page.items.map((m) => ({
        id: m.id,
        internalId: m.internalId ?? null,
        name: m.name,
        manufacturer: m.manufacturer ?? m.brand ?? null,
        manufacturerPartNumber: m.manufacturerPartNumber ?? null,
        uom: m.uom ?? '',
        imageUrl: m.imageUrl ?? null,
      })),
  });
}

/** What merging the first item into the second would move, once both are chosen. */
export function useCatalogueItemMergePreview(
  retiredId: string | undefined,
  survivingId: string | undefined,
): UseQueryResult<CatalogueItemMergeDto> {
  return useQuery<CatalogueItemMergeDto>({
    queryKey: queryKeys.materials.catalogueItemMergePreview(retiredId ?? '', survivingId ?? ''),
    queryFn: () =>
      previewCatalogueItemMerge(
        { retiredId: retiredId ?? '', survivingId: survivingId ?? '' },
        { skipErrorHandler: true },
      ),
    enabled: Boolean(retiredId && survivingId),
  });
}

export function useMergeCatalogueItems() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CatalogueItemMergeInput) =>
      mergeCatalogueItems(input, { skipErrorHandler: true }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: queryKeys.materials.all() }),
  });
}
