import type { VendorBranch, VendorRepresentative } from '@forethread/api-client';
import { useTranslation } from '@forethread/i18n';
import {
  AddressInput,
  Alert,
  Button,
  Checkbox,
  FormField,
  GridModal,
  Input,
} from '@forethread/ui-components';
import LocationIcon from '@forethread/ui-components/assets/icons/location.svg?react';
import { useState, type FormEvent } from 'react';

import { useAddressSearch } from '../hooks/useAddressSearch';
import { useSaveVendorBranch } from '../services/vendors.service';

interface VendorBranchModalProps {
  vendorId: string;
  /** The branch being edited; absent when adding one. */
  branch?: VendorBranch;
  /** The vendor's Sales Reps, offered as the branch's contacts. */
  representatives: VendorRepresentative[];
  onClose: () => void;
}

interface BranchForm {
  name: string;
  code: string;
  address: string;
  region: string;
  bankAccountName: string;
  bankBsb: string;
  bankAccountNumber: string;
  contactIds: string[];
}

type RequiredField = 'name' | 'code' | 'address';

/**
 * Add or edit a Vendor Branch (ADR-0022, FOR-417). The branch is saved to the
 * viewing contractor's own record of the vendor; nothing here touches the
 * vendor company itself.
 */
export function VendorBranchModal({
  vendorId,
  branch,
  representatives,
  onClose,
}: VendorBranchModalProps) {
  const { t } = useTranslation(['vendors', 'common']);
  const handleAddressSearch = useAddressSearch();
  const saveMutation = useSaveVendorBranch();

  const [form, setForm] = useState<BranchForm>({
    name: branch?.name ?? '',
    code: branch?.code ?? '',
    address: branch?.address ?? '',
    region: branch?.region ?? '',
    bankAccountName: branch?.bankAccountName ?? '',
    bankBsb: branch?.bankBsb ?? '',
    bankAccountNumber: branch?.bankAccountNumber ?? '',
    contactIds: branch?.contacts.map((c) => c.id) ?? [],
  });
  const [errors, setErrors] = useState<Partial<Record<RequiredField, string>>>({});
  const [showError, setShowError] = useState(false);

  const set = <K extends keyof BranchForm>(key: K, value: BranchForm[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    if (key in errors) setErrors((prev) => ({ ...prev, [key]: undefined }));
  };

  const toggleContact = (id: string, checked: boolean) =>
    set('contactIds', checked ? [...form.contactIds, id] : form.contactIds.filter((c) => c !== id));

  // A deactivated rep cannot be emailed, so is not offered. One already on the
  // branch stays listed so the user can see and untick it.
  const offeredReps = representatives.filter(
    (rep) => rep.status !== 'INACTIVE' || form.contactIds.includes(rep.id),
  );

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();

    const required: Partial<Record<RequiredField, string>> = {};
    if (!form.name.trim()) required.name = t('branches.modal.nameRequired');
    if (!form.code.trim()) required.code = t('branches.modal.codeRequired');
    if (!form.address.trim()) required.address = t('branches.modal.addressRequired');
    setErrors(required);
    if (Object.keys(required).length > 0) return;

    setShowError(false);
    const optional = (value: string) => value.trim() || undefined;

    saveMutation.mutate(
      {
        vendorId,
        branchId: branch?.id,
        input: {
          name: form.name.trim(),
          code: form.code.trim(),
          address: form.address.trim(),
          region: optional(form.region),
          bankAccountName: optional(form.bankAccountName),
          bankBsb: optional(form.bankBsb),
          bankAccountNumber: optional(form.bankAccountNumber),
          contactIds: form.contactIds,
        },
      },
      {
        onSuccess: onClose,
        onError: (error) => {
          if ((error as { statusCode?: number }).statusCode === 409) {
            setErrors((prev) => ({ ...prev, code: t('branches.modal.codeInUse') }));
          } else {
            setShowError(true);
          }
        },
      },
    );
  };

  const optionalLabel = (label: string) => `${label} ${t('branches.modal.optional')}`;

  return (
    <GridModal
      onClose={onClose}
      size="lg"
      scrollBody
      icon={<LocationIcon className="size-6 text-gray-700" />}
      title={branch ? t('branches.modal.editTitle') : t('branches.modal.addTitle')}
      description={t('branches.modal.description')}
      onSubmit={handleSubmit}
      actions={
        <>
          <Button type="submit" size="lg" isLoading={saveMutation.isPending} className="w-full">
            {t('branches.modal.save')}
          </Button>
          <Button variant="outline" size="lg" type="button" onClick={onClose} className="w-full">
            {t('common:cancel')}
          </Button>
        </>
      }
    >
      {showError && <Alert variant="destructive">{t('branches.modal.error')}</Alert>}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="md:col-span-2">
          <FormField label={t('branches.name')} error={errors.name}>
            <Input
              value={form.name}
              maxLength={255}
              placeholder={t('branches.modal.namePlaceholder')}
              onChange={(e) => set('name', e.target.value)}
              data-testid="branch-name"
            />
          </FormField>
        </div>
        <FormField label={t('branches.code')} error={errors.code}>
          <Input
            value={form.code}
            maxLength={50}
            placeholder={t('branches.modal.codePlaceholder')}
            onChange={(e) => set('code', e.target.value)}
            data-testid="branch-code"
          />
        </FormField>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="md:col-span-2">
          <FormField label={t('branches.address')} error={errors.address}>
            <AddressInput
              value={form.address}
              placeholder={t('branches.address')}
              searchFn={handleAddressSearch}
              onChange={(val) => set('address', val)}
            />
          </FormField>
        </div>
        <FormField label={optionalLabel(t('branches.region'))}>
          <Input
            value={form.region}
            maxLength={100}
            placeholder={t('branches.modal.regionPlaceholder')}
            onChange={(e) => set('region', e.target.value)}
            data-testid="branch-region"
          />
        </FormField>
      </div>

      <div>
        <p className="text-sm font-medium text-foreground mb-2">
          {optionalLabel(t('branches.contacts'))}
        </p>
        {offeredReps.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('branches.modal.noReps')}</p>
        ) : (
          <div className="grid grid-cols-1 gap-2 md:grid-cols-2" data-testid="branch-contacts">
            {offeredReps.map((rep) => (
              <Checkbox
                key={rep.id}
                checked={form.contactIds.includes(rep.id)}
                onChange={(checked) => toggleContact(rep.id, checked)}
                label={`${rep.name} (${rep.email})`}
              />
            ))}
          </div>
        )}
      </div>

      <div>
        <p className="text-sm font-medium text-foreground">
          {optionalLabel(t('branches.paymentDetails'))}
        </p>
        <p className="text-xs text-muted-foreground mt-0.5 mb-3">
          {t('branches.modal.paymentHint')}
        </p>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <FormField label={t('branches.bankAccountName')}>
            <Input
              value={form.bankAccountName}
              maxLength={255}
              autoComplete="off"
              onChange={(e) => set('bankAccountName', e.target.value)}
              data-testid="branch-account-name"
            />
          </FormField>
          <FormField label={t('branches.bankBsb')}>
            <Input
              value={form.bankBsb}
              maxLength={20}
              autoComplete="off"
              onChange={(e) => set('bankBsb', e.target.value)}
              data-testid="branch-bsb"
            />
          </FormField>
          <FormField label={t('branches.bankAccountNumber')}>
            <Input
              value={form.bankAccountNumber}
              maxLength={50}
              autoComplete="off"
              onChange={(e) => set('bankAccountNumber', e.target.value)}
              data-testid="branch-account-number"
            />
          </FormField>
        </div>
      </div>
    </GridModal>
  );
}
