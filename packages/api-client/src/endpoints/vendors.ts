import type { AxiosRequestConfig } from 'axios';

import { getApiClient } from '../client';

import { VENDORS_PATHS } from './paths';

export interface InviteVendorDto {
  companyName: string;
  companyEmail: string;
  userName: string;
  userEmail: string;
  /** Optional Vendor Categories for the assignment this invite creates. */
  categories?: string[];
}

export interface InviteVendorResponse {
  message: string;
  vendorCompanyId: string;
  alreadyExisted: boolean;
}

export interface VendorRepresentativeItem {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  position: string | null;
  /** `INACTIVE` reps are unsendable — they must never be offered as, or swept
   *  into, an RFQ recipient selection (CONTEXT.md → Sales Rep). */
  status: VendorRepresentativeStatus;
  createdAt: string;
}

export interface VendorListItem {
  id: string;
  userId: string | null;
  companyId: string;
  companyName: string;
  companyEmail: string | null;
  contactName: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  status: 'INVITED' | 'ACTIVE';
  assignedAt: string;
  specialisations: string[];
  categories: string[];
  representatives: VendorRepresentativeItem[];
  /** Set for a one-off vendor (FOR-395): the only project it can be used on. */
  oneOffProject?: { id: string; name: string } | null;
}

export interface VendorListParams {
  page?: number;
  limit?: number;
  search?: string;
  status?: string;
  /** @deprecated Legacy free-text filter over the vendor's self-declared
   *  specialisations. Use `category` — see ADR-0018. */
  specialisation?: string;
  /** Comma-separated VendorCategory keys, optionally including
   *  {@link UNCATEGORISED}. Matches a vendor carrying any of them. */
  category?: string;
  dateFrom?: string;
  dateTo?: string;
  sortBy?: string;
  sortDir?: 'asc' | 'desc';
  /** One-off vendors (FOR-395) are hidden unless asked for: `true` includes all of them. */
  includeOneOff?: boolean;
  /** Comma-separated project ids whose one-off vendors to include (RFQ/PO wizards). */
  projectIds?: string;
  /** Only one-off vendors (with `projectIds`: the project Vendors tab). */
  oneOffOnly?: boolean;
}

/** Filter sentinel for vendors carrying no Vendor Category at all (ADR-0018). */
export const UNCATEGORISED = 'UNCATEGORISED';

export interface PaginatedVendorsResponse {
  items: VendorListItem[];
  meta: { page: number; limit: number; total: number; totalPages: number };
}

export async function inviteVendor(
  dto: InviteVendorDto,
  config?: AxiosRequestConfig,
): Promise<InviteVendorResponse> {
  const { data } = await getApiClient().post<{ data: InviteVendorResponse }>(
    VENDORS_PATHS.INVITE,
    dto,
    config,
  );
  return data.data;
}

export async function getVendors(params?: VendorListParams): Promise<PaginatedVendorsResponse> {
  const { data } = await getApiClient().get<{ data: PaginatedVendorsResponse }>(
    VENDORS_PATHS.ROOT,
    { params },
  );
  return data.data;
}

// ── Vendor Categories (ADR-0018) ─────────────────────────────────────────────

/**
 * Sets the Vendor Categories the calling contractor applies to a vendor.
 * Replace-semantics — the array becomes the whole set, and `[]` clears it.
 * Scoped to the caller's own assignment; other contractors are unaffected.
 */
export async function updateVendorCategories(
  vendorId: string,
  categories: string[],
): Promise<{ vendorId: string; categories: string[] }> {
  const { data } = await getApiClient().patch<{
    data: { vendorId: string; categories: string[] };
  }>(VENDORS_PATHS.categories(vendorId), { categories });
  return data.data;
}

export interface ResolveVendorSelectionInput {
  category?: string;
  search?: string;
  /** Projects of the RFQ being built: their one-off vendors are included (FOR-395). */
  projectIds?: string[];
}

/** A vendor matched by {@link resolveVendorSelection}, carrying enough to render
 *  it in the picker even though it may lie beyond the loaded page. `reps` are
 *  the *sendable* reps only — deactivated ones are already excluded — and are
 *  full records so the Selected panel can name them rather than falling back to
 *  "all contacts". */
export interface ResolvedVendor {
  companyId: string;
  companyName: string;
  companyEmail: string | null;
  categories: string[];
  specialisations: string[];
  reps: { id: string; name: string; email: string; position: string | null }[];
}

export interface ResolvedVendorSelection {
  vendors: ResolvedVendor[];
}

/**
 * Resolves a category filter to every matching vendor id plus their sendable
 * rep ids — the backing call for the RFQ wizard's "Add All".
 *
 * Unpaginated on purpose: the browser only ever holds a page of vendors, so
 * resolving this client-side would silently cap the selection. Deactivated reps
 * are excluded server-side, so the result is safe to select wholesale.
 */
export async function resolveVendorSelection(
  input: ResolveVendorSelectionInput,
): Promise<ResolvedVendorSelection> {
  const { data } = await getApiClient().post<{ data: ResolvedVendorSelection }>(
    VENDORS_PATHS.RESOLVE_SELECTION,
    input,
  );
  return data.data;
}

// ── One-off vendors (FOR-395) ────────────────────────────────────────────────

export interface CreateOneOffVendorInput {
  projectId: string;
  legalName: string;
  contactEmail: string;
  contactPhone?: string;
}

export interface OneOffVendorResult {
  companyId: string;
  companyName?: string;
  /** Null when the email matched a vendor that is already a full vendor. */
  oneOffProject: { id: string; name: string } | null;
  /** True when the email matched a vendor the company already had. */
  alreadyAssigned?: boolean;
}

/** Add a vendor for one project only: name + email, no portal invite. */
export async function createOneOffVendor(
  input: CreateOneOffVendorInput,
  config?: AxiosRequestConfig,
): Promise<OneOffVendorResult> {
  const { data } = await getApiClient().post<{ data: OneOffVendorResult }>(
    VENDORS_PATHS.ONE_OFF,
    input,
    config,
  );
  return data.data;
}

/** Make a one-off vendor a full vendor of the company. */
export async function promoteOneOffVendor(vendorId: string): Promise<OneOffVendorResult> {
  const { data } = await getApiClient().post<{ data: OneOffVendorResult }>(
    VENDORS_PATHS.promote(vendorId),
  );
  return data.data;
}

// ── Vendor Profile ───────────────────────────────────────────────────────────

export interface VendorProfile {
  id: string;
  legalName: string;
  tradeName: string | null;
  abn: string | null;
  taxCode: string | null;
  legalAddress: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  website: string | null;
  logoUrl: string | null;
  /** The vendor's own descriptive claim — drives nothing (ADR-0018). */
  specialisations: string[];
  /** The *viewing contractor's* classification of this vendor. Empty for a
   *  vendor viewing itself, and never another contractor's categories. */
  categories: string[];
  /** Set when the viewing contractor holds this vendor as a one-off (FOR-395). */
  oneOffProject?: { id: string; name: string } | null;
  warehouseLocations: WarehouseLocation[];
  representatives: VendorRepresentative[];
}

export interface WarehouseLocation {
  id: string;
  name: string;
  city: string;
  postcode: string;
  address: string;
}

export type VendorRepresentativeStatus = 'INVITED' | 'ACTIVE' | 'INACTIVE';

export interface VendorRepresentative {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  position: string;
  department: string | null;
  status?: VendorRepresentativeStatus;
  createdAt?: string;
  /** True when an activation invitation has been sent and not yet accepted */
  invitePending?: boolean;
}

export interface VendorRepresentativeDetail {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  position: string;
  department: string | null;
  avatarUrl: string | null;
  role: string;
  status: VendorRepresentativeStatus;
  createdAt: string;
  invitePending: boolean;
  invitedByName: string | null;
  companyId: string;
  companyName: string;
}

export interface UpdateVendorProfileInput {
  legalName?: string;
  tradeName?: string;
  abn?: string;
  taxCode?: string;
  legalAddress?: string;
  contactEmail?: string;
  contactPhone?: string;
  website?: string;
  specialisations?: string[];
}

export interface CreateWarehouseInput {
  name: string;
  city: string;
  postcode: string;
  address: string;
}

interface VendorProfileRaw extends Omit<VendorProfile, 'representatives'> {
  users?: VendorRepresentative[];
  representatives?: VendorRepresentative[];
}

export async function getVendorProfile(id: string): Promise<VendorProfile> {
  const { data } = await getApiClient().get<{ data: VendorProfileRaw }>(VENDORS_PATHS.profile(id));
  const raw = data.data;
  return {
    ...raw,
    representatives: raw.representatives ?? raw.users ?? [],
  };
}

export async function updateVendorProfile(
  id: string,
  input: UpdateVendorProfileInput,
): Promise<VendorProfile> {
  const { data } = await getApiClient().patch<{ data: VendorProfile }>(
    VENDORS_PATHS.profile(id),
    input,
  );
  return data.data;
}

/**
 * Upload a vendor's logo. Works for the vendor itself and for a contractor the
 * vendor is assigned to — unlike `uploadCompanyLogo`, which only accepts the
 * caller's own company.
 */
export async function uploadVendorLogo(
  id: string,
  file: File,
): Promise<{ id: string; logoUrl: string }> {
  const formData = new FormData();
  formData.append('file', file);
  const { data } = await getApiClient().post<{ data: { id: string; logoUrl: string } }>(
    VENDORS_PATHS.logo(id),
    formData,
    { headers: { 'Content-Type': 'multipart/form-data' } },
  );
  return data.data;
}

export async function addWarehouse(
  vendorId: string,
  input: CreateWarehouseInput,
): Promise<WarehouseLocation> {
  const { data } = await getApiClient().post<{ data: WarehouseLocation }>(
    VENDORS_PATHS.warehouses(vendorId),
    input,
  );
  return data.data;
}

export async function updateWarehouse(
  vendorId: string,
  warehouseId: string,
  input: CreateWarehouseInput,
): Promise<WarehouseLocation> {
  const { data } = await getApiClient().patch<{ data: WarehouseLocation }>(
    VENDORS_PATHS.warehouse(vendorId, warehouseId),
    input,
  );
  return data.data;
}

export async function deleteWarehouse(vendorId: string, warehouseId: string): Promise<void> {
  await getApiClient().delete(VENDORS_PATHS.warehouse(vendorId, warehouseId));
}

// ── Vendor Branches (ADR-0022, FOR-417) ──────────────────────────────────────

/** A Sales Rep assigned to a Vendor Branch. */
export interface VendorBranchContact {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  position: string | null;
  status: VendorRepresentativeStatus;
}

/**
 * A trading location of a vendor as the *viewing contractor* records it. Each
 * contractor keeps its own branches; another company's are never returned.
 */
export interface VendorBranch {
  id: string;
  name: string;
  code: string;
  address: string;
  region: string | null;
  bankAccountName: string | null;
  bankBsb: string | null;
  bankAccountNumber: string | null;
  contacts: VendorBranchContact[];
  createdAt: string;
  updatedAt: string;
}

/** Creates or edits a branch. An edit replaces every field; `contactIds`
 *  becomes the whole set of reps assigned to the branch. */
export interface VendorBranchInput {
  name: string;
  code: string;
  address: string;
  region?: string;
  bankAccountName?: string;
  bankBsb?: string;
  bankAccountNumber?: string;
  contactIds?: string[];
}

export async function getVendorBranches(vendorId: string): Promise<VendorBranch[]> {
  const { data } = await getApiClient().get<{ data: VendorBranch[] }>(
    VENDORS_PATHS.branches(vendorId),
  );
  return data.data;
}

export async function createVendorBranch(
  vendorId: string,
  input: VendorBranchInput,
  config?: AxiosRequestConfig,
): Promise<VendorBranch> {
  const { data } = await getApiClient().post<{ data: VendorBranch }>(
    VENDORS_PATHS.branches(vendorId),
    input,
    config,
  );
  return data.data;
}

export async function updateVendorBranch(
  vendorId: string,
  branchId: string,
  input: VendorBranchInput,
  config?: AxiosRequestConfig,
): Promise<VendorBranch> {
  const { data } = await getApiClient().patch<{ data: VendorBranch }>(
    VENDORS_PATHS.branch(vendorId, branchId),
    input,
    config,
  );
  return data.data;
}

export async function deleteVendorBranch(vendorId: string, branchId: string): Promise<void> {
  await getApiClient().delete(VENDORS_PATHS.branch(vendorId, branchId));
}

// ── Representatives ──────────────────────────────────────────────────────────

export async function getRepresentatives(vendorId: string): Promise<VendorRepresentative[]> {
  const { data } = await getApiClient().get<{ data: VendorRepresentative[] }>(
    VENDORS_PATHS.representatives(vendorId),
  );
  return data.data;
}

export interface CreateVendorRepresentativeInput {
  name: string;
  email: string;
  phone?: string;
  position?: string;
}

/**
 * Adds a representative to a vendor company WITHOUT sending an invitation email
 * (FOR-272). Email uniqueness is enforced server-side (409 on duplicate).
 */
export async function addVendorRepresentative(
  vendorId: string,
  input: CreateVendorRepresentativeInput,
  config?: AxiosRequestConfig,
): Promise<{
  id: string;
  name: string;
  email: string;
  phone: string | null;
  position: string;
  status: string;
}> {
  const { data } = await getApiClient().post<{
    data: {
      id: string;
      name: string;
      email: string;
      phone: string | null;
      position: string;
      status: string;
    };
  }>(VENDORS_PATHS.representatives(vendorId), input, config);
  return data.data;
}

// ── Vendor User Invitation ───────────────────────────────────────────────────

export interface InviteVendorUserInput {
  name: string;
  email: string;
  position?: string;
}

export async function inviteVendorUser(
  companyId: string,
  input: InviteVendorUserInput,
  config?: AxiosRequestConfig,
): Promise<{ id: string; name: string; email: string }> {
  const { data } = await getApiClient().post<{
    data: { id: string; name: string; email: string };
  }>(VENDORS_PATHS.inviteUser(companyId), input, config);
  return data.data;
}

/**
 * Sends (first invite) or re-sends the activation invitation to an existing
 * representative. Buyer- and vendor-accessible (ADR-0016).
 */
export async function resendVendorUserInvitation(
  companyId: string,
  userId: string,
  config?: AxiosRequestConfig,
): Promise<void> {
  await getApiClient().post(
    VENDORS_PATHS.resendUserInvitation(companyId, userId),
    undefined,
    config,
  );
}

/**
 * Revokes a pending invitation; the representative reverts to a contact-only
 * record (it is NOT deleted — use removeVendorRepresentative for that).
 */
export async function cancelVendorUserInvitation(
  companyId: string,
  userId: string,
  config?: AxiosRequestConfig,
): Promise<void> {
  await getApiClient().delete(VENDORS_PATHS.cancelUserInvitation(companyId, userId), config);
}

export async function getVendorRepresentative(
  vendorId: string,
  userId: string,
): Promise<VendorRepresentativeDetail> {
  const { data } = await getApiClient().get<{ data: VendorRepresentativeDetail }>(
    VENDORS_PATHS.representative(vendorId, userId),
  );
  return data.data;
}

/**
 * Deletes a never-activated representative. 409 when the rep is ACTIVE or is
 * a selected contact on any RFQ (ADR-0016).
 */
export async function removeVendorRepresentative(vendorId: string, userId: string): Promise<void> {
  await getApiClient().delete(VENDORS_PATHS.representative(vendorId, userId));
}

// ── Supplier directory import (FOR-419) ───────────────────────────────────────

export type VendorImportField =
  | 'vendorName'
  | 'vendorEmail'
  | 'vendorPhone'
  | 'vendorAddress'
  | 'branchName'
  | 'branchCode'
  | 'branchAddress'
  | 'branchRegion'
  | 'contactName'
  | 'contactEmail'
  | 'contactPhone'
  | 'contactPosition';

/** Field → the header of the file column it is read from, or null for none. */
export type VendorImportMapping = Record<VendorImportField, string | null>;

export interface VendorImportPreviewDto {
  fileName: string;
  headers: string[];
  sampleRows: string[][];
  rowCount: number;
  suggestedMapping: VendorImportMapping;
  /** `AI`: the model read the file. `HEADERS`: matched on the header labels only. */
  suggestedBy: 'AI' | 'HEADERS';
}

export type VendorImportRowError =
  | 'NO_VENDOR_NAME'
  | 'VENDOR_EMAIL_INVALID'
  | 'VENDOR_NAME_AMBIGUOUS'
  | 'BRANCH_INCOMPLETE'
  | 'CONTACT_INCOMPLETE'
  | 'CONTACT_EMAIL_INVALID'
  | 'CONTACT_EMAIL_IN_USE'
  | 'CONTACT_EMAIL_ON_OTHER_VENDOR'
  | 'VALUE_TOO_LONG';

export interface VendorImportBranchDto {
  /** `EXISTING`: already there, left as it is. */
  action: 'CREATE' | 'EXISTING';
  name: string;
  code: string;
  address: string;
  region: string | null;
  rows: number[];
}

export interface VendorImportContactDto {
  action: 'CREATE' | 'EXISTING';
  name: string;
  email: string;
  phone: string | null;
  position: string | null;
  branchCodes: string[];
  rows: number[];
}

export interface VendorImportVendorDto {
  /**
   * `CREATE`: a new vendor. `ADD`: already on the platform, added to your
   * vendors. `EXISTING`: already one of your vendors.
   */
  action: 'CREATE' | 'ADD' | 'EXISTING';
  vendorId: string | null;
  name: string;
  email: string | null;
  phone: string | null;
  branches: VendorImportBranchDto[];
  contacts: VendorImportContactDto[];
  rows: number[];
}

export interface VendorImportCountsDto {
  vendorsCreated: number;
  vendorsAdded: number;
  vendorsExisting: number;
  branchesCreated: number;
  branchesExisting: number;
  contactsCreated: number;
  contactsExisting: number;
  rowsImported: number;
  rowsSkipped: number;
}

/** What an import would do (`saved` false) or did (`saved` true). */
export interface VendorImportReviewDto {
  saved: boolean;
  fileName: string;
  rowCount: number;
  counts: VendorImportCountsDto;
  vendors: VendorImportVendorDto[];
  skippedRows: Array<{ row: number; vendorName: string | null; reasons: VendorImportRowError[] }>;
}

export interface VendorImportInput {
  file: File;
  mapping: VendorImportMapping;
}

// The preview waits for the mapping suggestion; the save writes every row.
const VENDOR_IMPORT_TIMEOUT_MS = 120_000;

async function postVendorImport<T>(
  path: string,
  file: File,
  mapping: VendorImportMapping | null,
  config?: AxiosRequestConfig,
): Promise<T> {
  const form = new FormData();
  form.append('file', file);
  // Sent as one JSON string so it survives the multipart boundary as a value.
  if (mapping) form.append('mapping', JSON.stringify(mapping));
  const { data } = await getApiClient().post<{ data: T }>(path, form, {
    headers: { 'Content-Type': 'multipart/form-data' },
    timeout: VENDOR_IMPORT_TIMEOUT_MS,
    ...config,
  });
  return data.data;
}

/** Read a supplier list's columns and get a suggested mapping. Nothing is saved. */
export function previewVendorImport(
  file: File,
  config?: AxiosRequestConfig,
): Promise<VendorImportPreviewDto> {
  return postVendorImport(VENDORS_PATHS.IMPORT_PREVIEW, file, null, config);
}

/** What importing the file with this mapping would create. Nothing is saved. */
export function reviewVendorImport(
  input: VendorImportInput,
  config?: AxiosRequestConfig,
): Promise<VendorImportReviewDto> {
  return postVendorImport(VENDORS_PATHS.IMPORT_REVIEW, input.file, input.mapping, config);
}

/** Import the file: vendors, branches and contact-only reps. Sends no emails. */
export function runVendorImport(
  input: VendorImportInput,
  config?: AxiosRequestConfig,
): Promise<VendorImportReviewDto> {
  return postVendorImport(VENDORS_PATHS.IMPORT, input.file, input.mapping, config);
}
