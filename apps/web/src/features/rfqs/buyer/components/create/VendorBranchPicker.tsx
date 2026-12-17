import type { VendorBranch } from '@forethread/api-client';
import { useTranslation } from '@forethread/i18n';
import { useVendorBranches } from '@forethread/vendor-shared';

interface VendorBranchPickerProps {
  /** The vendor company the RFQ is going to. */
  vendorId: string;
  vendorName: string;
  /** The chosen branch id, or undefined for the vendor as a whole. */
  value: string | undefined;
  onChange: (branch: VendorBranch | null) => void;
}

/**
 * "Which branch of this vendor?" on a selected vendor of the RFQ wizard
 * (FOR-418). Lists the buying company's own branches of the vendor and renders
 * nothing when it has recorded none, so vendors without branches look as before.
 */
export function VendorBranchPicker({
  vendorId,
  vendorName,
  value,
  onChange,
}: VendorBranchPickerProps) {
  const { t } = useTranslation('rfqs');
  const { data: branches = [] } = useVendorBranches(vendorId);

  if (branches.length === 0) return null;

  return (
    <label className="mt-2 flex items-center gap-2 pl-11 text-xs text-muted-foreground">
      <span className="shrink-0">{t('create.vendors.branch')}</span>
      <select
        value={value ?? ''}
        onChange={(e) => onChange(branches.find((b) => b.id === e.target.value) ?? null)}
        aria-label={t('create.vendors.branchFor', { name: vendorName })}
        data-testid={`vendor-branch-${vendorId}`}
        className="h-8 max-md:h-11 min-w-0 flex-1 rounded-md border border-border bg-background px-2 text-xs max-md:text-base text-foreground focus:outline-none focus:border-foreground/40"
      >
        <option value="">{t('create.vendors.noBranch')}</option>
        {branches.map((branch) => (
          <option key={branch.id} value={branch.id}>
            {branch.name} ({branch.code})
          </option>
        ))}
      </select>
    </label>
  );
}
