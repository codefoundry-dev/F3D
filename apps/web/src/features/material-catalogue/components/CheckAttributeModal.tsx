import { type MaterialAttributeDto } from '@forethread/api-client';
import { useTranslation } from '@forethread/i18n';
import { Button, GridModal, Input } from '@forethread/ui-components';
import MaterialCatalogueIcon from '@forethread/ui-components/assets/icons/material-catalogue.svg?react';
import { type FormEvent, useState } from 'react';

import { useMaterialAttributeMutations } from '../hooks/useMaterialAttributeMutations';

export interface CheckAttributeModalProps {
  materialId: string;
  attribute: MaterialAttributeDto;
  onClose: () => void;
}

/** Confirm the value shown, type the right one, or go back to the one read from the text. */
export function CheckAttributeModal({ materialId, attribute, onClose }: CheckAttributeModalProps) {
  const { t } = useTranslation(['materialCatalogue']);
  const { check, uncheck, errorText } = useMaterialAttributeMutations(materialId);
  const [value, setValue] = useState(attribute.value ?? '');

  const typed = value.trim();
  const busy = check.isPending || uncheck.isPending;
  const error = check.error ?? uncheck.error;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    uncheck.reset();
    check.mutate({ name: attribute.name, value: typed || null }, { onSuccess: onClose });
  };
  const handleUndo = () => {
    check.reset();
    uncheck.mutate(attribute.name, { onSuccess: onClose });
  };

  return (
    <GridModal
      onClose={onClose}
      icon={<MaterialCatalogueIcon className="size-6 text-gray-700" />}
      title={t('attributes.modal.title')}
      description={t('attributes.modal.subtitle')}
    >
      <form
        onSubmit={handleSubmit}
        className="space-y-4"
        data-testid="check-attribute-form"
        noValidate
      >
        <div className="space-y-1.5">
          <label htmlFor="check-attribute-value" className="text-sm font-medium text-foreground">
            {attribute.name}
          </label>
          <Input
            id="check-attribute-value"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            maxLength={255}
            aria-describedby="check-attribute-hint"
            data-testid="check-attribute-value"
          />
          <p id="check-attribute-hint" className="text-xs text-muted-foreground">
            {t('attributes.modal.hint')}
          </p>
        </div>

        {error && (
          <p role="alert" className="text-sm text-destructive">
            {errorText(error)}
          </p>
        )}

        <div className="space-y-2 pt-2">
          <Button
            type="submit"
            className="w-full"
            isLoading={check.isPending}
            disabled={busy}
            data-testid="check-attribute-save"
          >
            {typed ? t('attributes.modal.save') : t('attributes.modal.saveNotKnown')}
          </Button>
          {attribute.checkedAt && (
            <Button
              type="button"
              variant="outline"
              className="w-full"
              onClick={handleUndo}
              isLoading={uncheck.isPending}
              disabled={busy}
              data-testid="check-attribute-undo"
            >
              {t('attributes.modal.undo')}
            </Button>
          )}
          <Button type="button" variant="outline" className="w-full" onClick={onClose}>
            {t('attributes.modal.cancel')}
          </Button>
        </div>
      </form>
    </GridModal>
  );
}
