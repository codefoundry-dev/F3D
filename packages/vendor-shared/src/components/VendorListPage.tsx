import { UNCATEGORISED } from '@forethread/api-client';
import { useTranslation } from '@forethread/i18n';
import { usePageTitleStore } from '@forethread/rfq-shared';
import { VendorCategory } from '@forethread/shared-types/client';
import {
  Spinner,
  EmptyState,
  TablePagination,
  type DotAction,
  ScrollTable,
} from '@forethread/ui-components';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { DEFAULT_PAGE_SIZE, PAGE_SIZE_OPTIONS, type SortField, type SortDir } from '../constants';
import type { VendorGroup } from '../hooks/useGroupedVendors';
import { useGroupedVendors } from '../hooks/useGroupedVendors';
import { useVendorActions } from '../hooks/useVendorActions';
import { useVendorSort } from '../hooks/useVendorSort';
import { useVendors } from '../services/vendors.service';
import { useVendorsStore } from '../state/vendors.store';

import { CompanyGroupRow } from './CompanyGroupRow';
import { VendorListToolbar } from './VendorListToolbar';
import { VendorModals } from './VendorModals';
import { VendorRow, type VendorRowSubject } from './VendorRow';
import { VendorTableHeader } from './VendorTableHeader';

interface VendorListPageProps {
  /**
   * Open the supplier list import (FOR-419). The button is shown only when
   * this is given: the app decides who may import.
   */
  onImportSuppliers?: () => void;
}

export default function VendorListPage({ onImportSuppliers }: VendorListPageProps = {}) {
  const { t } = useTranslation(['vendors', 'common']);
  const navigate = useNavigate();

  // App-bar breadcrumb / page title (top-level list page → single leaf crumb).
  const setPageTitle = usePageTitleStore((s) => s.setTitle);
  useEffect(() => {
    setPageTitle(t('title'), null, null, [{ label: t('title') }]);
    return () => setPageTitle(null);
  }, [setPageTitle, t]);

  // Pagination & filters
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string[]>([]);
  const [companyFilter, setCompanyFilter] = useState<string[]>([]);
  const [categoryFilter, setCategoryFilter] = useState<string[]>([]);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  // Sort
  const { sortField, sortDir, handleSort } = useVendorSort();

  // Expand / collapse
  const [expandedCompanies, setExpandedCompanies] = useState<Set<string>>(new Set());

  // Modal state
  const [isInviteModalOpen, setIsInviteModalOpen] = useState(false);
  const [isCreateCompanyModalOpen, setIsCreateCompanyModalOpen] = useState(false);
  const [successEmail, setSuccessEmail] = useState<string | null>(null);
  const [successAlreadyExisted, setSuccessAlreadyExisted] = useState(false);
  const [showOneOff, setShowOneOff] = useState(false);
  // Actions (mutations, dot menus, action/success modals)
  const vendorActions = useVendorActions({
    onNavigateToCompany: (companyId) => void navigate(`/vendors/${companyId}`),
    onNavigateToCompanyEdit: (companyId) => void navigate(`/vendors/${companyId}?edit=true`),
  });
  const { openEditModal } = useVendorsStore();

  // Query
  const { data, isLoading, isError, refetch } = useVendors({
    page,
    limit: pageSize,
    search: search || undefined,
    status: statusFilter.length === 1 ? statusFilter[0] : undefined,
    // Vendor Category is authoritative for filtering (ADR-0018); the vendor's
    // own `specialisations` claim drives nothing.
    category: categoryFilter.length > 0 ? categoryFilter.join(',') : undefined,
    dateFrom: dateFrom || undefined,
    dateTo: dateTo || undefined,
    sortBy: sortField ?? undefined,
    sortDir: sortDir ?? undefined,
    // One-off vendors (FOR-395) belong to a project and stay hidden unless asked for.
    includeOneOff: showOneOff || undefined,
  });

  // Grouped data
  const { companyOptions, filteredGroups } = useGroupedVendors(data?.items, companyFilter);

  const statusOptions = useMemo(
    () => [
      { value: 'INVITED', label: t('statuses.INVITED') },
      { value: 'ACTIVE', label: t('statuses.ACTIVE') },
    ],
    [t],
  );

  const categoryOptions = useMemo(
    () => [
      ...Object.values(VendorCategory).map((cat) => ({
        value: cat,
        label: t(`vendorCategories.${cat}` as 'vendorCategories.ELECTRICAL'),
      })),
      // Category is only mandatory on the create-new path, so untagged vendors
      // exist by design — they must be reachable, not invisible (ADR-0018).
      { value: UNCATEGORISED, label: t('filters.uncategorised') },
    ],
    [t],
  );

  const toggleCompanyExpand = (companyId: string) => {
    setExpandedCompanies((prev) => {
      const next = new Set(prev);
      if (next.has(companyId)) {
        next.delete(companyId);
      } else {
        next.add(companyId);
      }
      return next;
    });
  };

  const onSortWithPageReset = (field: Parameters<typeof handleSort>[0]) => {
    handleSort(field);
    setPage(1);
  };

  return (
    <div className="p-4 md:p-8">
      <div className="bg-card rounded-lg border border-border p-4 md:p-6">
        <VendorListToolbar
          search={search}
          onSearchChange={(v) => {
            setSearch(v);
            setPage(1);
          }}
          companyOptions={companyOptions}
          companyFilter={companyFilter}
          onCompanyFilterChange={setCompanyFilter}
          statusOptions={statusOptions}
          statusFilter={statusFilter}
          onStatusFilterChange={(v) => {
            setStatusFilter(v);
            setPage(1);
          }}
          categoryOptions={categoryOptions}
          categoryFilter={categoryFilter}
          onCategoryFilterChange={(v) => {
            setCategoryFilter(v);
            setPage(1);
          }}
          dateFrom={dateFrom}
          dateTo={dateTo}
          onDateFromChange={(v) => {
            setDateFrom(v);
            setPage(1);
          }}
          onDateToChange={(v) => {
            setDateTo(v);
            setPage(1);
          }}
          onDateClear={() => {
            setDateFrom('');
            setDateTo('');
            setPage(1);
          }}
          showOneOff={showOneOff}
          onShowOneOffChange={(v) => {
            setShowOneOff(v);
            setPage(1);
          }}
          onInviteVendor={() => setIsInviteModalOpen(true)}
          onCreateCompany={() => setIsCreateCompanyModalOpen(true)}
          onImportSuppliers={onImportSuppliers}
        />

        {isLoading ? (
          <div className="flex items-center justify-center h-48">
            <Spinner size="md" />
          </div>
        ) : isError ? (
          <div className="flex items-center justify-center h-48 text-destructive text-sm">
            {t('failedToLoad')}
          </div>
        ) : !data?.items.length ? (
          <div className="py-12">
            <EmptyState title={t('noVendorsFound')} description={t('addFirstVendor')} />
          </div>
        ) : (
          <VendorTable
            groups={filteredGroups}
            expandedCompanies={expandedCompanies}
            onToggleCompany={toggleCompanyExpand}
            sortField={sortField}
            sortDir={sortDir}
            onSort={onSortWithPageReset}
            getCompanyRowActions={vendorActions.getCompanyRowActions}
            getVendorRowActions={vendorActions.getVendorRowActions}
            onEditVendor={openEditModal}
            onViewCompany={(companyId: string) => void navigate(`/vendors/${companyId}`)}
            onViewUser={(companyId: string, userId: string) =>
              void navigate(`/vendors/${companyId}/representatives/${userId}`)
            }
          />
        )}

        {data && data.meta.total > 0 && (
          <TablePagination
            page={data.meta.page}
            totalItems={data.meta.total}
            pageSize={pageSize}
            pageSizeOptions={[...PAGE_SIZE_OPTIONS]}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
            rowsPerPageLabel={t('common:rowsPerPage')}
            showingLabel={({ from, to, total }) => t('common:showingItems', { from, to, total })}
            backLabel={t('common:back')}
            nextLabel={t('common:next')}
            className=""
          />
        )}
      </div>

      <VendorModals
        isInviteModalOpen={isInviteModalOpen}
        onCloseInviteModal={() => setIsInviteModalOpen(false)}
        onInviteSuccess={(email, alreadyExisted) => {
          setSuccessEmail(email);
          setSuccessAlreadyExisted(alreadyExisted);
        }}
        isCreateCompanyModalOpen={isCreateCompanyModalOpen}
        onCloseCreateCompanyModal={() => setIsCreateCompanyModalOpen(false)}
        successEmail={successEmail}
        successAlreadyExisted={successAlreadyExisted}
        onCloseSuccessModal={() => {
          setSuccessEmail(null);
          void refetch();
        }}
        vendorActions={vendorActions}
      />
    </div>
  );
}

/* ── Vendor Table (table wrapper with header + grouped rows) ── */

interface VendorTableProps {
  groups: VendorGroup[];
  expandedCompanies: Set<string>;
  onToggleCompany: (companyId: string) => void;
  sortField: SortField | null;
  sortDir: SortDir | null;
  onSort: (field: SortField) => void;
  getCompanyRowActions: (companyId: string, group?: VendorGroup) => DotAction[];
  getVendorRowActions: (vendor: VendorRowSubject) => DotAction[];
  onEditVendor: (userId: string) => void;
  onViewCompany: (companyId: string) => void;
  onViewUser: (companyId: string, userId: string) => void;
}

function VendorTable({
  groups,
  expandedCompanies,
  onToggleCompany,
  sortField,
  sortDir,
  onSort,
  getCompanyRowActions,
  getVendorRowActions,
  onEditVendor,
  onViewCompany,
  onViewUser,
}: VendorTableProps) {
  return (
    <ScrollTable className="border border-border rounded-lg">
      <table className="w-full min-w-[800px] text-sm">
        <VendorTableHeader sortField={sortField} sortDir={sortDir} onSort={onSort} />
        <tbody className="divide-y divide-border">
          {groups.map((group) => {
            const isExpanded = expandedCompanies.has(group.companyId);
            return (
              <VendorGroupSection
                key={group.companyId}
                group={group}
                isExpanded={isExpanded}
                onToggle={() => onToggleCompany(group.companyId)}
                getCompanyRowActions={getCompanyRowActions}
                getVendorRowActions={getVendorRowActions}
                onEditVendor={onEditVendor}
                onViewCompany={onViewCompany}
                onViewUser={onViewUser}
              />
            );
          })}
        </tbody>
      </table>
    </ScrollTable>
  );
}

/* ── Vendor Group Section (company header + vendor rows) ── */

interface VendorGroupSectionProps {
  group: VendorGroup;
  isExpanded: boolean;
  onToggle: () => void;
  getCompanyRowActions: (companyId: string, group?: VendorGroup) => DotAction[];
  getVendorRowActions: (vendor: VendorRowSubject) => DotAction[];
  onEditVendor: (userId: string) => void;
  onViewCompany: (companyId: string) => void;
  onViewUser: (companyId: string, userId: string) => void;
}

function VendorGroupSection({
  group,
  isExpanded,
  onToggle,
  getCompanyRowActions,
  getVendorRowActions,
  onEditVendor,
  onViewCompany,
  onViewUser,
}: VendorGroupSectionProps) {
  const vendor = group.vendors[0];

  return (
    <>
      <CompanyGroupRow
        companyName={group.companyName}
        companyId={group.companyId}
        categories={group.categories}
        oneOffProjectName={group.oneOffProject?.name ?? null}
        isExpanded={isExpanded}
        onToggle={onToggle}
        actions={getCompanyRowActions(group.companyId, group)}
        onView={() => onViewCompany(group.companyId)}
      />
      {isExpanded &&
        vendor &&
        vendor.representatives.map((rep) => (
          <VendorRow
            key={rep.id}
            vendor={{
              ...vendor,
              userId: rep.id,
              contactName: rep.name,
              contactEmail: rep.email,
              contactPhone: rep.phone ?? null,
              status: rep.status,
              assignedAt: rep.createdAt ?? vendor.assignedAt,
            }}
            actions={getVendorRowActions({
              ...vendor,
              userId: rep.id,
              contactName: rep.name,
              contactEmail: rep.email,
              status: rep.status,
            })}
            onView={() => onViewUser(group.companyId, rep.id)}
            onEdit={onEditVendor}
          />
        ))}
    </>
  );
}
