import type { VendorBranch, VendorRepresentative } from '@forethread/api-client';
import { useTranslation } from '@forethread/i18n';
import { Button, ConfirmDialog, Spinner } from '@forethread/ui-components';
import DeleteIcon from '@forethread/ui-components/assets/icons/delete.svg?react';
import EditIcon from '@forethread/ui-components/assets/icons/edit-without-line.svg?react';
import PlusIcon from '@forethread/ui-components/assets/icons/plus.svg?react';
import { useState } from 'react';

import { useDeleteVendorBranch, useVendorBranches } from '../services/vendors.service';

import { VendorBranchModal } from './VendorBranchModal';

interface VendorBranchesSectionProps {
  vendorId: string;
  /** The vendor's Sales Reps, offered as branch contacts. */
  representatives: VendorRepresentative[];
  /** False for a user who may see branches but not change them. */
  canManage: boolean;
}

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="text-xs text-muted-foreground mb-1">{label}</p>
      <div className="text-sm text-foreground break-words">{children}</div>
    </div>
  );
}

/**
 * The branches a contractor has recorded for one of its vendors (ADR-0022,
 * FOR-417). Buyer-only: a branch is the contractor's own record, private to
 * its company, and the vendor's own profile page never renders this.
 */
export function VendorBranchesSection({
  vendorId,
  representatives,
  canManage,
}: VendorBranchesSectionProps) {
  const { t } = useTranslation(['vendors', 'common']);
  const { data: branches, isLoading, isError } = useVendorBranches(vendorId);
  const deleteMutation = useDeleteVendorBranch();

  const [isAdding, setIsAdding] = useState(false);
  const [editing, setEditing] = useState<VendorBranch | null>(null);
  const [removing, setRemoving] = useState<VendorBranch | null>(null);

  const paymentLine = (b: VendorBranch) =>
    [
      b.bankAccountName,
      b.bankBsb && `${t('branches.bankBsb')} ${b.bankBsb}`,
      b.bankAccountNumber && `${t('branches.bankAccountNumber')} ${b.bankAccountNumber}`,
    ]
      .filter(Boolean)
      .join(' · ');

  return (
    <section className="mb-8" data-testid="vendor-branches">
      <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
        <div>
          <h3 className="text-lg font-bold text-foreground">{t('branches.title')}</h3>
          <p className="text-xs text-muted-foreground mt-0.5">{t('branches.subtitle')}</p>
        </div>
        {canManage && (
          <Button size="sm" className="gap-1.5" onClick={() => setIsAdding(true)}>
            <PlusIcon className="w-4 h-4" />
            {t('branches.add')}
          </Button>
        )}
      </div>

      {isLoading && <Spinner size="sm" />}
      {isError && <p className="text-sm text-destructive">{t('branches.loadError')}</p>}
      {branches?.length === 0 && (
        <p className="text-sm text-muted-foreground">{t('branches.empty')}</p>
      )}

      <div className="space-y-2">
        {branches?.map((b) => (
          <div
            key={b.id}
            className="rounded-[10px] border-[0.8px] border-solid border-foreground/10 p-4"
            data-testid="vendor-branch"
          >
            <div className="flex items-start justify-between gap-3 mb-3">
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <span className="text-sm font-semibold text-foreground break-words">{b.name}</span>
                <span className="px-2 py-0.5 text-xs font-medium bg-muted text-foreground rounded-full">
                  {b.code}
                </span>
                {b.region && <span className="text-xs text-muted-foreground">{b.region}</span>}
              </div>
              {canManage && (
                <div className="flex items-center gap-1 shrink-0">
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={t('branches.edit')}
                    title={t('branches.edit')}
                    onClick={() => setEditing(b)}
                  >
                    <EditIcon className="w-4 h-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={t('branches.remove')}
                    title={t('branches.remove')}
                    onClick={() => setRemoving(b)}
                  >
                    <DeleteIcon className="w-4 h-4" />
                  </Button>
                </div>
              )}
            </div>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3 md:gap-6">
              <Detail label={t('branches.address')}>{b.address}</Detail>
              <Detail label={t('branches.contacts')}>
                {b.contacts.length === 0 ? (
                  <span className="text-muted-foreground">{t('branches.noContacts')}</span>
                ) : (
                  b.contacts.map((c) => (
                    <div key={c.id} className="truncate" title={c.email}>
                      {c.name}
                    </div>
                  ))
                )}
              </Detail>
              <Detail label={t('branches.paymentDetails')}>
                {paymentLine(b) || (
                  <span className="text-muted-foreground">{t('branches.noPaymentDetails')}</span>
                )}
              </Detail>
            </div>
          </div>
        ))}
      </div>
      <hr className="border-border mt-6" />

      {(isAdding || editing) && (
        <VendorBranchModal
          vendorId={vendorId}
          branch={editing ?? undefined}
          representatives={representatives}
          onClose={() => {
            setIsAdding(false);
            setEditing(null);
          }}
        />
      )}

      {removing && (
        <ConfirmDialog
          title={t('branches.removeConfirm.title')}
          message={t('branches.removeConfirm.message', {
            name: removing.name,
            code: removing.code,
          })}
          confirmLabel={t('branches.removeConfirm.confirm')}
          cancelLabel={t('common:cancel')}
          confirmVariant="bg-destructive text-destructive-foreground hover:bg-destructive/90"
          onConfirm={() => {
            deleteMutation.mutate({ vendorId, branchId: removing.id });
            setRemoving(null);
          }}
          onCancel={() => setRemoving(null)}
        />
      )}
    </section>
  );
}
