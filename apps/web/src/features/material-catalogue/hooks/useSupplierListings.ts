import {
  createSupplierListing,
  type CreateSupplierListingInput,
  deleteSupplierListing,
  getCompanies,
  getSupplierListings,
  queryKeys,
  type SupplierListingDto,
  updateSupplierListing,
  type UpdateSupplierListingInput,
} from '@forethread/api-client';
import { useTranslation } from '@forethread/i18n';
import { CompanyType } from '@forethread/shared-types/client';
import { toast } from '@forethread/ui-components';
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
  type UseQueryResult,
} from '@tanstack/react-query';

import { errorMessage } from './useMaterialMutations';

/** A Master Catalogue item's supplier listings (FOR-410). Super admin only. */
export function useSupplierListings(
  materialId: string,
  enabled = true,
): UseQueryResult<SupplierListingDto[]> {
  return useQuery<SupplierListingDto[]>({
    queryKey: queryKeys.materials.supplierListings(materialId),
    queryFn: () => getSupplierListings(materialId),
    enabled,
  });
}

/**
 * Vendor companies for the listing's supplier picker. `search` re-queries the
 * server, so a supplier beyond the first page can still be found.
 */
export function useSupplierOptions(search: string) {
  const params = { type: CompanyType.VENDOR, search: search || undefined, limit: 50 };
  return useQuery({
    queryKey: queryKeys.companies.list(params),
    queryFn: () => getCompanies(params),
    placeholderData: keepPreviousData,
    select: (page) => page.items.map((c) => ({ value: c.id, label: c.legalName })),
  });
}

/**
 * Add, edit and remove a listing. Save errors are returned to the caller (not
 * toasted) so the modal can show them next to the form.
 */
export function useSupplierListingMutations(materialId: string) {
  const { t } = useTranslation(['materialCatalogue']);
  const queryClient = useQueryClient();

  const invalidate = () =>
    void queryClient.invalidateQueries({
      queryKey: queryKeys.materials.supplierListings(materialId),
    });

  const create = useMutation({
    mutationFn: (input: CreateSupplierListingInput) =>
      createSupplierListing(materialId, input, { skipErrorHandler: true }),
    onSuccess: (l) => {
      invalidate();
      toast.success(t('supplierListings.toasts.created', { supplier: l.supplier.name }));
    },
  });

  const update = useMutation({
    mutationFn: ({ listingId, ...input }: UpdateSupplierListingInput & { listingId: string }) =>
      updateSupplierListing(materialId, listingId, input, { skipErrorHandler: true }),
    onSuccess: (l) => {
      invalidate();
      toast.success(t('supplierListings.toasts.updated', { supplier: l.supplier.name }));
    },
  });

  const remove = useMutation({
    mutationFn: (listingId: string) =>
      deleteSupplierListing(materialId, listingId, { skipErrorHandler: true }),
    onSuccess: () => {
      invalidate();
      toast.success(t('supplierListings.toasts.removed'));
    },
    onError: (error) => toast.error(errorMessage(error, t('supplierListings.errors.removeFailed'))),
  });

  return {
    create,
    update,
    remove,
    saveErrorText: (error: unknown) => errorMessage(error, t('supplierListings.errors.saveFailed')),
  };
}
