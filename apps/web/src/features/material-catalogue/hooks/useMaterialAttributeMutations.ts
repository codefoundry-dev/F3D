import {
  checkMaterialAttribute,
  type CheckMaterialAttributeInput,
  type MaterialAttributeDto,
  type MaterialDetailDto,
  queryKeys,
  uncheckMaterialAttribute,
} from '@forethread/api-client';
import { useTranslation } from '@forethread/i18n';
import { toast } from '@forethread/ui-components';
import { useMutation, useQueryClient } from '@tanstack/react-query';

import { errorMessage } from './useMaterialMutations';

/**
 * Check, correct or uncheck an attribute value (FOR-429). Super admin only.
 * Errors are returned to the caller, so the modal can show them.
 */
export function useMaterialAttributeMutations(materialId: string) {
  const { t } = useTranslation(['materialCatalogue']);
  const queryClient = useQueryClient();

  const store = (attributes: MaterialAttributeDto[]) =>
    queryClient.setQueryData<MaterialDetailDto>(
      queryKeys.materials.detail(materialId),
      (material) => material && { ...material, attributes },
    );

  const check = useMutation({
    mutationFn: (input: CheckMaterialAttributeInput) =>
      checkMaterialAttribute(materialId, input, { skipErrorHandler: true }),
    onSuccess: (attributes, { name }) => {
      store(attributes);
      toast.success(t('attributes.toasts.checked', { name }));
    },
  });

  const uncheck = useMutation({
    mutationFn: (name: string) =>
      uncheckMaterialAttribute(materialId, name, { skipErrorHandler: true }),
    onSuccess: (attributes, name) => {
      store(attributes);
      toast.success(t('attributes.toasts.unchecked', { name }));
    },
  });

  return {
    check,
    uncheck,
    errorText: (error: unknown) => errorMessage(error, t('attributes.errors.saveFailed')),
  };
}
