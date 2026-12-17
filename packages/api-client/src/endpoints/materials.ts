import { AxiosRequestConfig } from 'axios';

import { getApiClient } from '../client';

import { MATERIALS_PATHS } from './paths';
import type { PaginationMeta } from './users';

// ── Request interfaces ───────────────────────────────────────────────────────

export interface MaterialListQueryParams {
  page?: number;
  limit?: number;
  search?: string;
  categoryId?: string;
  /** 'PUBLIC' | 'PRIVATE' | 'PENDING_APPROVAL' | 'ARCHIVED' */
  status?: string;
  /** Facet filters (US 4.01) — backend matches these on the materials list. */
  manufacturer?: string;
  uom?: string;
  materialType?: string;
  countryOfOrigin?: string;
  /** Sortable columns: 'name' | 'createdAt' (defaults to 'name' on the backend). */
  sortBy?: string;
  sortDir?: 'asc' | 'desc';
  /** When true, restricts the list to the current user's favourited materials (US 4.03). */
  favourite?: boolean;
  /** When true, only Master Catalogue items whose unit is not on the unit list (FOR-411). */
  unitNotInList?: boolean;
}

export interface CreateMaterialInput {
  name: string;
  /** Required by the API. Optional here only so the legacy `unitOfMeasure` alias
   *  (used by the BOM "create private material" modal) keeps compiling; the
   *  catalogue create wizard always supplies it. */
  uom?: string;
  /** @deprecated Legacy alias for `uom`; normalized to `uom` before the request. */
  unitOfMeasure?: string;
  /** Required by the API. The catalogue create wizard always supplies it. */
  categoryId?: string;
  /** @deprecated No backing column on the catalogue model; stripped before send. */
  code?: string;
  description?: string;
  // ── Rich Core-identification + Additional-properties fields (US 4.01 P2) ──
  upc?: string;
  manufacturer?: string;
  sku?: string;
  brand?: string;
  manufacturerPartNumber?: string;
  subCategory?: string;
  imageUrl?: string;
  materialType?: string;
  itemType?: string;
  countryOfOrigin?: string;
  manufacturerSeriesModel?: string;
  gradeClass?: string;
  standardNorm?: string;
  colourFinish?: string;
  size?: string;
  pricePerUnit?: number;
  currency?: string;
  /** Accounting cost code; pre-fills the per-line cost code on RFQ/PO lines. */
  costCode?: string;
  /** Tax classification code. */
  taxCode?: string;
  dimensions?: MaterialDimensions;
  properties?: MaterialProperties;
}

// ── Response interfaces ──────────────────────────────────────────────────────

export interface MaterialCategoryDto {
  id: string;
  name: string;
  /** Inactive categories stay on existing materials but aren't offered for new ones (FOR-362). */
  isActive: boolean;
  /** Materials currently filed under the category. */
  materialCount: number;
}

export interface MaterialListItemDto {
  id: string;
  name: string;
  categoryId: string | null;
  categoryName: string | null;
  status: string;
  createdAt: string;
  updatedAt: string;
  /**
   * Legacy aliases kept optional. The materials list endpoint returns `uom`
   * (not `unitOfMeasure`) and no longer returns `code`; these remain on the type
   * so older consumers/tests that referenced them keep compiling.
   */
  code?: string | null;
  unitOfMeasure?: string;
  description?: string | null;
  /**
   * Rich catalogue attributes surfaced on the list (FOR-228 / US 4.01). All
   * optional so existing consumers that only read name/category are unaffected.
   */
  uom?: string;
  upc?: string | null;
  sku?: string | null;
  /** Internal ID (`FT-000123`). Master Catalogue items only; null for a company's private material. */
  internalId?: string | null;
  brand?: string | null;
  manufacturer?: string | null;
  manufacturerPartNumber?: string | null;
  subCategory?: string | null;
  materialType?: string | null;
  countryOfOrigin?: string | null;
  /** Decimal serialised as a string, e.g. "12.50"; null when not priced. */
  pricePerUnit?: string | null;
  currency?: string;
  costCode?: string | null;
  taxCode?: string | null;
  imageUrl?: string | null;
  /**
   * Owning company of a private material; null for the global PUBLIC catalogue
   * (US 4.03). Lets the UI distinguish a company's own contributions.
   */
  companyId?: string | null;
  /** Whether the current user has favourited this material (US 4.03). */
  isFavourite?: boolean;
}

export interface PaginatedMaterialsResponse {
  items: MaterialListItemDto[];
  meta: PaginationMeta;
}

/**
 * Distinct facet option lists for the catalogue filter dropdowns (US 4.04).
 * Each array holds the sorted, de-duplicated values present across the user's
 * visible catalogue.
 */
export interface MaterialFacetsDto {
  manufacturers: string[];
  uoms: string[];
  materialTypes: string[];
  /** The Material Types in use in each category, by category id (FOR-434). */
  materialTypesByCategory: Record<string, string[]>;
  countriesOfOrigin: string[];
  /**
   * Master Catalogue items whose unit is not on the fixed unit list (FOR-411).
   * Counted for the super admin only; 0 for everyone else.
   */
  unitsToFix: number;
}

// ── Detail / update shapes (US 4.01) ──────────────────────────────────────────

export interface MaterialDimensionValue {
  value: number | null;
  uom: string | null;
}

export interface MaterialPackaging {
  packagingUnit?: string | null;
  unitsPerPackage?: number | null;
  weightPerPackage?: number | null;
}

export interface MaterialDimensions {
  length?: MaterialDimensionValue;
  width?: MaterialDimensionValue;
  height?: MaterialDimensionValue;
  diameter?: MaterialDimensionValue;
  thickness?: MaterialDimensionValue;
  volume?: MaterialDimensionValue;
  weightPerUnit?: MaterialDimensionValue;
  packaging?: MaterialPackaging;
}

export type MaterialProperties = Record<string, string | number | null>;

/** One attribute of a material's type, with its checked value or the one read from the text. */
export interface MaterialAttributeDto {
  name: string;
  /** MUST agree for two items to be the same, COMPARE when both state it, INFO is for reading. */
  level: 'MUST' | 'COMPARE' | 'INFO';
  value: string | null;
  /** When a super admin checked the value; null when it is only read from the text. */
  checkedAt: string | null;
}

export interface CheckMaterialAttributeInput {
  name: string;
  /** Null: checked, and the value is not known. */
  value: string | null;
}

export interface MaterialDetailDto {
  id: string;
  name: string;
  categoryId: string;
  categoryName: string;
  uom: string;
  upc: string | null;
  manufacturer: string | null;
  description: string | null;
  sku: string | null;
  /** Internal ID (`FT-000123`). Master Catalogue items only; null for a company's private material. */
  internalId?: string | null;
  brand: string | null;
  manufacturerPartNumber: string | null;
  subCategory: string | null;
  imageUrl: string | null;
  materialType: string | null;
  itemType: string | null;
  countryOfOrigin: string | null;
  manufacturerSeriesModel: string | null;
  gradeClass: string | null;
  standardNorm: string | null;
  colourFinish: string | null;
  size: string | null;
  pricePerUnit: string | null;
  currency: string;
  costCode: string | null;
  taxCode: string | null;
  dimensions: MaterialDimensions | null;
  properties: MaterialProperties | null;
  status: string;
  createdAt: string;
  updatedAt: string;
  createdBy: { id: string; name: string } | null;
  /**
   * Owning company of a private material; null for the global PUBLIC catalogue
   * (US 4.03).
   */
  companyId?: string | null;
  /** Whether the current user has favourited this material (US 4.03). */
  isFavourite?: boolean;
  /** The attributes of its type (category > sub-category); empty when the type has none. */
  attributes?: MaterialAttributeDto[];
}

export interface UpdateMaterialInput {
  name?: string;
  categoryId?: string;
  uom?: string;
  upc?: string;
  manufacturer?: string;
  description?: string;
  sku?: string;
  brand?: string;
  manufacturerPartNumber?: string;
  subCategory?: string;
  imageUrl?: string;
  materialType?: string;
  itemType?: string;
  countryOfOrigin?: string;
  manufacturerSeriesModel?: string;
  gradeClass?: string;
  standardNorm?: string;
  colourFinish?: string;
  size?: string;
  pricePerUnit?: number;
  currency?: string;
  costCode?: string;
  taxCode?: string;
  dimensions?: MaterialDimensions;
  properties?: MaterialProperties;
  /**
   * Optional note explaining WHY an edit is proposed. Recorded only when editing a
   * PUBLIC catalogue material (which is captured as a change request), US 4.01 Phase 3.
   */
  changeReason?: string;
}

export interface RejectMaterialInput {
  reason?: string;
}

/** Summary returned by POST /v1/materials/catalogue-import (FOR-228). */
export interface CatalogueImportSummary {
  total: number;
  created: number;
  updated: number;
  skipped: number;
  categoriesCreated: number;
  /**
   * The material list the imported rows were collected into, named after the
   * uploaded file. Null for a Super-Admin import — those rows publish straight
   * into the shared public catalogue, which is not list-scoped.
   */
  materialList: { id: string; name: string } | null;
}

// ── Duplicate detection (US 4.01 Phase 3) ─────────────────────────────────────

export interface DuplicateCandidateInput {
  name: string;
  sku?: string | null;
  upc?: string | null;
}

export type DuplicateMatchField = 'name' | 'sku' | 'upc';

export interface MaterialDuplicateMatch {
  id: string;
  name: string;
  /** Human-facing code shown in the wizard (SKU when present, else a short id). */
  code: string;
  status: string;
  matchedOn: DuplicateMatchField[];
}

/** Matches for a single candidate row, keyed back to its submitted index. */
export interface MaterialDuplicateResult {
  index: number;
  matches: MaterialDuplicateMatch[];
}

export interface DetectMaterialDuplicatesResponse {
  results: MaterialDuplicateResult[];
}

// ── Material change requests (US 4.01 Phase 3) ────────────────────────────────

export interface MaterialFieldChange {
  from: string | number | null;
  to: string | number | null;
}

/** A proposed edit to a PUBLIC material awaiting Super-Admin review. */
export interface MaterialChangeRequestDto {
  id: string;
  materialId: string;
  materialName: string;
  status: string;
  changes: Record<string, MaterialFieldChange>;
  reason: string | null;
  requestedBy: { id: string; name: string } | null;
  resolvedBy: { id: string; name: string } | null;
  resolvedAt: string | null;
  createdAt: string;
}

// ── Search suggestions (US 4.04 catalogue autocomplete) ───────────────────────

export interface MaterialSuggestionsParams {
  /** Search term: matches name / UPC / manufacturer. */
  q?: string;
  /** Max rows per group (results / recentlyUsed / frequentlyUsed). Default 8. */
  limit?: number;
}

/** A single autocomplete row (mirrors backend MaterialSuggestionDto). */
export interface MaterialSuggestionDto {
  id: string;
  name: string;
  categoryName: string | null;
  uom: string | null;
  description: string | null;
  imageUrl: string | null;
}

/** Grouped autocomplete payload. The two usage groups are empty when the user
 *  has no usage history yet. */
export interface MaterialSuggestionsResponse {
  results: MaterialSuggestionDto[];
  frequentlyUsed: MaterialSuggestionDto[];
  recentlyUsed: MaterialSuggestionDto[];
}

// ── Endpoint functions ───────────────────────────────────────────────────────

export async function getMaterials(
  params?: MaterialListQueryParams,
  config?: AxiosRequestConfig,
): Promise<PaginatedMaterialsResponse> {
  const { data } = await getApiClient().get<{ data: PaginatedMaterialsResponse }>(
    MATERIALS_PATHS.ROOT,
    { params, ...config },
  );
  return data.data;
}

export async function getMaterialCategories(
  config?: AxiosRequestConfig,
): Promise<MaterialCategoryDto[]> {
  const { data } = await getApiClient().get<{ data: MaterialCategoryDto[] }>(
    MATERIALS_PATHS.CATEGORIES,
    config,
  );
  return data.data;
}

/**
 * Distinct filter facet values for the catalogue dropdowns (manufacturer / UoM /
 * material type / country of origin), derived from the whole visible catalogue
 * (GET /v1/materials/facets) — not a single page of results.
 */
export async function getMaterialFacets(config?: AxiosRequestConfig): Promise<MaterialFacetsDto> {
  const { data } = await getApiClient().get<{ data: MaterialFacetsDto }>(
    MATERIALS_PATHS.FACETS,
    config,
  );
  return data.data;
}

/**
 * Catalogue search autocomplete (US 4.04). Returns three groups:
 *  - `results`: name / UPC / manufacturer contains-match on visible materials.
 *  - `recentlyUsed` / `frequentlyUsed`: the caller's own usage signal (empty
 *    arrays when the user has no usage history yet).
 */
export async function getMaterialSuggestions(
  params?: MaterialSuggestionsParams,
  config?: AxiosRequestConfig,
): Promise<MaterialSuggestionsResponse> {
  const { data } = await getApiClient().get<{ data: MaterialSuggestionsResponse }>(
    MATERIALS_PATHS.SUGGESTIONS,
    { params, ...config },
  );
  return data.data;
}

/** POST /v1/materials/categories — Super Admin only (FOR-362). */
export async function createMaterialCategory(
  input: { name: string },
  config?: AxiosRequestConfig,
): Promise<MaterialCategoryDto> {
  const { data } = await getApiClient().post<{ data: MaterialCategoryDto }>(
    MATERIALS_PATHS.CATEGORIES,
    input,
    config,
  );
  return data.data;
}

/** PATCH /v1/materials/categories/:id — rename and/or (de)activate (FOR-362). */
export async function updateMaterialCategory(
  id: string,
  input: { name?: string; isActive?: boolean },
  config?: AxiosRequestConfig,
): Promise<MaterialCategoryDto> {
  const { data } = await getApiClient().patch<{ data: MaterialCategoryDto }>(
    MATERIALS_PATHS.categoryById(id),
    input,
    config,
  );
  return data.data;
}

export async function createMaterial(
  input: CreateMaterialInput,
  config?: AxiosRequestConfig,
): Promise<MaterialDetailDto> {
  // Normalize the legacy aliases: map `unitOfMeasure` → `uom` and drop the
  // unbacked `code`, so the request body matches the backend CreateMaterialDto
  // (which runs under `forbidNonWhitelisted` and would 400 on stray fields).
  const { unitOfMeasure, code: _code, uom, ...rest } = input;
  const body = { ...rest, uom: uom ?? unitOfMeasure };
  const { data } = await getApiClient().post<{ data: MaterialDetailDto }>(
    MATERIALS_PATHS.ROOT,
    body,
    config,
  );
  return data.data;
}

/**
 * Bulk-imports the materials from a confirmed CATALOGUE extraction (FOR-228).
 * The backend reads the extraction's edited result and upserts the catalogue
 * (SKU-keyed), returning a summary of what changed.
 */
export async function importCatalogue(
  extractionId: string,
  config?: AxiosRequestConfig,
): Promise<CatalogueImportSummary> {
  const { data } = await getApiClient().post<{ data: CatalogueImportSummary }>(
    MATERIALS_PATHS.CATALOGUE_IMPORT,
    { extractionId },
    config,
  );
  return data.data;
}

// ── Material detail / lifecycle (US 4.01) ─────────────────────────────────────

export async function getMaterial(
  id: string,
  config?: AxiosRequestConfig,
): Promise<MaterialDetailDto> {
  const { data } = await getApiClient().get<{ data: MaterialDetailDto }>(
    MATERIALS_PATHS.byId(id),
    config,
  );
  return data.data;
}

export async function updateMaterial(
  id: string,
  input: UpdateMaterialInput,
  config?: AxiosRequestConfig,
): Promise<MaterialDetailDto> {
  const { data } = await getApiClient().patch<{ data: MaterialDetailDto }>(
    MATERIALS_PATHS.byId(id),
    input,
    config,
  );
  return data.data;
}

export async function approveMaterial(
  id: string,
  config?: AxiosRequestConfig,
): Promise<MaterialDetailDto> {
  const { data } = await getApiClient().patch<{ data: MaterialDetailDto }>(
    MATERIALS_PATHS.approve(id),
    undefined,
    config,
  );
  return data.data;
}

export async function rejectMaterial(
  id: string,
  input?: RejectMaterialInput,
  config?: AxiosRequestConfig,
): Promise<MaterialDetailDto> {
  const { data } = await getApiClient().patch<{ data: MaterialDetailDto }>(
    MATERIALS_PATHS.reject(id),
    input ?? {},
    config,
  );
  return data.data;
}

export async function archiveMaterial(
  id: string,
  config?: AxiosRequestConfig,
): Promise<MaterialDetailDto> {
  const { data } = await getApiClient().patch<{ data: MaterialDetailDto }>(
    MATERIALS_PATHS.archive(id),
    undefined,
    config,
  );
  return data.data;
}

export async function restoreMaterial(
  id: string,
  config?: AxiosRequestConfig,
): Promise<MaterialDetailDto> {
  const { data } = await getApiClient().patch<{ data: MaterialDetailDto }>(
    MATERIALS_PATHS.restore(id),
    undefined,
    config,
  );
  return data.data;
}

export async function deleteMaterial(
  id: string,
  config?: AxiosRequestConfig,
): Promise<{ success: true }> {
  const { data } = await getApiClient().delete<{ data: { success: true } }>(
    MATERIALS_PATHS.byId(id),
    config,
  );
  return data.data;
}

// ── Duplicate detection + change requests (US 4.01 Phase 3) ───────────────────

/**
 * Check a batch of candidate rows (upload/import wizard) against the existing
 * catalogue, returning the colliding materials per candidate index.
 */
export async function detectMaterialDuplicates(
  // Inline candidate rows, or { extractionId } to have the backend check every
  // row of a stored extraction result — a 60k-row upload never round-trips.
  input: DuplicateCandidateInput[] | { extractionId: string },
  config?: AxiosRequestConfig,
): Promise<DetectMaterialDuplicatesResponse> {
  const body = Array.isArray(input) ? { candidates: input } : input;
  const { data } = await getApiClient().post<{ data: DetectMaterialDuplicatesResponse }>(
    MATERIALS_PATHS.DETECT_DUPLICATES,
    body,
    config,
  );
  return data.data;
}

/** List pending material change requests (Super-Admin Pending tab edit-diff cards). */
export async function getMaterialChangeRequests(
  params?: { status?: string },
  config?: AxiosRequestConfig,
): Promise<MaterialChangeRequestDto[]> {
  const { data } = await getApiClient().get<{ data: MaterialChangeRequestDto[] }>(
    MATERIALS_PATHS.CHANGE_REQUESTS,
    { params, ...config },
  );
  return data.data;
}

/** Approve a pending change request — applies the diff to the live material. */
export async function approveMaterialChangeRequest(
  id: string,
  config?: AxiosRequestConfig,
): Promise<MaterialChangeRequestDto> {
  const { data } = await getApiClient().patch<{ data: MaterialChangeRequestDto }>(
    MATERIALS_PATHS.changeRequestApprove(id),
    undefined,
    config,
  );
  return data.data;
}

/** Reject a pending change request — discards it (material stays untouched). */
export async function rejectMaterialChangeRequest(
  id: string,
  input?: { reason?: string },
  config?: AxiosRequestConfig,
): Promise<MaterialChangeRequestDto> {
  const { data } = await getApiClient().patch<{ data: MaterialChangeRequestDto }>(
    MATERIALS_PATHS.changeRequestReject(id),
    input ?? {},
    config,
  );
  return data.data;
}

// ── Supplier Listings (FOR-410, ADR-0021) ─────────────────────────────────────

/**
 * One supplier's own record of a Catalogue Item: the supplier's product code,
 * the name they use for the product and the unit they sell it in.
 */
export interface SupplierListingDto {
  id: string;
  /** Null while the listing is unmatched (not yet attached to a Catalogue Item). */
  materialId: string | null;
  supplier: { id: string; name: string };
  supplierCode: string;
  /** The supplier's own name for the product. */
  productName: string | null;
  manufacturer: string | null;
  manufacturerPartNumber: string | null;
  barcode: string | null;
  imageUrl: string | null;
  /** A code from the fixed unit list. */
  sellingUnit: string | null;
  /** Pack Quantity: how many of the item's Base Unit one selling unit holds. */
  packQuantity: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateSupplierListingInput {
  supplierId: string;
  supplierCode: string;
  productName?: string;
  sellingUnit?: string;
  /** Null clears it. */
  packQuantity?: number | null;
}

/** The supplier cannot be changed on an existing listing. */
export type UpdateSupplierListingInput = Partial<Omit<CreateSupplierListingInput, 'supplierId'>>;

/** A Master Catalogue item's supplier listings, by supplier name (super admin). */
export async function getSupplierListings(
  materialId: string,
  config?: AxiosRequestConfig,
): Promise<SupplierListingDto[]> {
  const { data } = await getApiClient().get<{ data: SupplierListingDto[] }>(
    MATERIALS_PATHS.supplierListings(materialId),
    config,
  );
  return data.data;
}

export async function createSupplierListing(
  materialId: string,
  input: CreateSupplierListingInput,
  config?: AxiosRequestConfig,
): Promise<SupplierListingDto> {
  const { data } = await getApiClient().post<{ data: SupplierListingDto }>(
    MATERIALS_PATHS.supplierListings(materialId),
    input,
    config,
  );
  return data.data;
}

export async function updateSupplierListing(
  materialId: string,
  listingId: string,
  input: UpdateSupplierListingInput,
  config?: AxiosRequestConfig,
): Promise<SupplierListingDto> {
  const { data } = await getApiClient().patch<{ data: SupplierListingDto }>(
    MATERIALS_PATHS.supplierListingById(materialId, listingId),
    input,
    config,
  );
  return data.data;
}

export async function deleteSupplierListing(
  materialId: string,
  listingId: string,
  config?: AxiosRequestConfig,
): Promise<{ success: true }> {
  const { data } = await getApiClient().delete<{ data: { success: true } }>(
    MATERIALS_PATHS.supplierListingById(materialId, listingId),
    config,
  );
  return data.data;
}

// ── Checked attribute values (FOR-429) ────────────────────────────────────────

/** Check or correct one attribute value. Answers with all of the item's attributes. */
export async function checkMaterialAttribute(
  materialId: string,
  input: CheckMaterialAttributeInput,
  config?: AxiosRequestConfig,
): Promise<MaterialAttributeDto[]> {
  const { data } = await getApiClient().put<{ data: MaterialAttributeDto[] }>(
    MATERIALS_PATHS.attributes(materialId),
    input,
    config,
  );
  return data.data;
}

/** Forget a checked value, so the one read from the text is used again. */
export async function uncheckMaterialAttribute(
  materialId: string,
  name: string,
  config?: AxiosRequestConfig,
): Promise<MaterialAttributeDto[]> {
  const { data } = await getApiClient().delete<{ data: MaterialAttributeDto[] }>(
    MATERIALS_PATHS.attributes(materialId),
    { ...config, params: { name } },
  );
  return data.data;
}

// ── Supplier Listing loads (FOR-413) ──────────────────────────────────────────

export type SupplierListingLoadField =
  | 'supplierCode'
  | 'productName'
  | 'sellingUnit'
  | 'manufacturer'
  | 'manufacturerPartNumber'
  | 'barcode'
  | 'imageUrl';

/** Field → the header of the file column it is read from, or null for none. */
export type SupplierListingLoadMapping = Record<SupplierListingLoadField, string | null>;

export type SupplierListingLoadSource = 'FILE' | 'WEBSITE';

export type SupplierListingSkipReason = 'NO_CODE' | 'NO_NAME' | 'CODE_TOO_LONG' | 'DUPLICATE_CODE';

export interface SupplierListingLoadPreviewDto {
  fileName: string;
  headers: string[];
  sampleRows: string[][];
  rowCount: number;
  suggestedMapping: SupplierListingLoadMapping;
}

/** One load run and its report. */
export interface SupplierListingLoadDto {
  id: string;
  supplier: { id: string; name: string };
  source: SupplierListingLoadSource;
  fileName: string | null;
  rowCount: number;
  created: number;
  updated: number;
  unchanged: number;
  skipped: number;
  /** Rows loaded without a selling unit because the file's unit is not in the list. */
  unitNotRecognised: number;
  /** The skipped rows, up to a cap; `skipped` is the full number. */
  skippedRows: Array<{
    row: number;
    supplierCode: string | null;
    reason: SupplierListingSkipReason;
  }>;
  createdAt: string;
}

export interface SupplierListingLoadsOverviewDto {
  loads: SupplierListingLoadDto[];
  suppliers: Array<{
    supplier: { id: string; name: string };
    listings: number;
    /** Listings not yet attached to a Catalogue Item. */
    unmatched: number;
  }>;
}

// A supplier's file can hold tens of thousands of rows.
const LISTING_LOAD_TIMEOUT_MS = 300_000;

/** Recent load runs and each supplier's listing counts (super admin). */
export async function getSupplierListingLoads(
  config?: AxiosRequestConfig,
): Promise<SupplierListingLoadsOverviewDto> {
  const { data } = await getApiClient().get<{ data: SupplierListingLoadsOverviewDto }>(
    MATERIALS_PATHS.SUPPLIER_LISTING_LOADS,
    config,
  );
  return data.data;
}

/** Read a supplier file's columns and get a suggested mapping. Nothing is saved. */
export async function previewSupplierListingLoad(
  file: File,
  config?: AxiosRequestConfig,
): Promise<SupplierListingLoadPreviewDto> {
  const form = new FormData();
  form.append('file', file);
  const { data } = await getApiClient().post<{ data: SupplierListingLoadPreviewDto }>(
    MATERIALS_PATHS.SUPPLIER_LISTING_LOADS_PREVIEW,
    form,
    {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: LISTING_LOAD_TIMEOUT_MS,
      ...config,
    },
  );
  return data.data;
}

export interface RunSupplierListingLoadInput {
  file: File;
  supplierId: string;
  source: SupplierListingLoadSource;
  mapping: SupplierListingLoadMapping;
}

/** Load the file into the supplier's listings and return the run's report. */
export async function runSupplierListingLoad(
  input: RunSupplierListingLoadInput,
  config?: AxiosRequestConfig,
): Promise<SupplierListingLoadDto> {
  const form = new FormData();
  form.append('file', input.file);
  form.append('supplierId', input.supplierId);
  form.append('source', input.source);
  // Sent as one JSON string so it survives the multipart boundary as a value.
  form.append('mapping', JSON.stringify(input.mapping));
  const { data } = await getApiClient().post<{ data: SupplierListingLoadDto }>(
    MATERIALS_PATHS.SUPPLIER_LISTING_LOADS,
    form,
    {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: LISTING_LOAD_TIMEOUT_MS,
      ...config,
    },
  );
  return data.data;
}

// ── Favourites (US 4.03) ──────────────────────────────────────────────────────

/** Add a material to the current user's favourites (PUT — idempotent). */
export async function favouriteMaterial(
  id: string,
  config?: AxiosRequestConfig,
): Promise<{ success: true }> {
  const { data } = await getApiClient().put<{ data: { success: true } }>(
    MATERIALS_PATHS.favourite(id),
    undefined,
    config,
  );
  return data.data;
}

/** Remove a material from the current user's favourites (DELETE — no-op safe). */
export async function unfavouriteMaterial(
  id: string,
  config?: AxiosRequestConfig,
): Promise<{ success: true }> {
  const { data } = await getApiClient().delete<{ data: { success: true } }>(
    MATERIALS_PATHS.favourite(id),
    config,
  );
  return data.data;
}

// ── Supplier Listing matching (FOR-414) ───────────────────────────────────────

export type SupplierListingMatchRunStatus = 'RUNNING' | 'DONE' | 'FAILED';

/** One match run and its report. The counts are of listings unless they say items. */
export interface SupplierListingMatchRunDto {
  id: string;
  status: SupplierListingMatchRunStatus;
  /** The one supplier the run was limited to, or null for every supplier. */
  supplier: { id: string; name: string } | null;
  createItems: boolean;
  useAi: boolean;
  /** Unmatched listings the run looked at. */
  considered: number;
  attachedByBarcode: number;
  attachedByPart: number;
  /** Catalogue Items the run created. */
  newItems: number;
  /** New items whose Base Unit was assumed to be "each". */
  newItemsUnitAssumed: number;
  /** Listings attached to an item this run created. */
  attachedToNewItems: number;
  heldForReview: number;
  noMatch: number;
  /** Listings with at least one Suggested Alternative candidate. */
  withAlternatives: number;
  /** Suggested Alternative pairs between items after the run, each counted once (FOR-416). */
  alternativePairs: number;
  /** Listings a pack quantity was read from the name for. */
  packSuggestions: number;
  aiJudged: number;
  aiFailed: number;
  error: string | null;
  createdAt: string;
  finishedAt: string | null;
}

export interface SupplierListingMatchRunsOverviewDto {
  runs: SupplierListingMatchRunDto[];
  /** False when no model is set up; a run then scores without one. */
  aiAvailable: boolean;
  /** Listings not attached to a Catalogue Item. */
  unmatched: number;
  /** Of those, the ones held for a person with candidate items. */
  heldForReview: number;
}

export interface StartSupplierListingMatchInput {
  supplierId?: string;
  createItems?: boolean;
  useAi?: boolean;
}

/** Recent match runs and the listings still waiting (super admin). */
export async function getSupplierListingMatches(
  config?: AxiosRequestConfig,
): Promise<SupplierListingMatchRunsOverviewDto> {
  const { data } = await getApiClient().get<{ data: SupplierListingMatchRunsOverviewDto }>(
    MATERIALS_PATHS.SUPPLIER_LISTING_MATCHES,
    config,
  );
  return data.data;
}

/** Start a match run. It finishes in the background: read the overview for its report. */
export async function startSupplierListingMatch(
  input: StartSupplierListingMatchInput,
  config?: AxiosRequestConfig,
): Promise<SupplierListingMatchRunDto> {
  const { data } = await getApiClient().post<{ data: SupplierListingMatchRunDto }>(
    MATERIALS_PATHS.SUPPLIER_LISTING_MATCHES,
    input,
    config,
  );
  return data.data;
}

// ── Match review queue and item merge (FOR-415) ──────────────────────────────
// Mirrors the shapes in shared-types `material.dto.ts`.

export type SupplierListingReviewView = 'REVIEW' | 'NO_MATCH' | 'PACK';

export type SupplierListingCandidateReason =
  | 'BARCODE'
  | 'MANUFACTURER_PART'
  | 'BARCODE_OTHER_MANUFACTURER'
  | 'SUPPLIER_ALREADY_LISTED'
  | 'PART_NUMBER'
  | 'PART_IN_NAME'
  | 'SUPPLIER_CODE_IS_PART'
  | 'NAME'
  | 'AI';

/** A Catalogue Item as the review queue and the merge show it. */
export interface CatalogueItemSummaryDto {
  id: string;
  internalId: string | null;
  name: string;
  manufacturer: string | null;
  manufacturerPartNumber: string | null;
  /** The item's Base Unit. */
  uom: string;
  imageUrl: string | null;
}

export interface SupplierListingReviewCandidateDto {
  item: CatalogueItemSummaryDto;
  /** 0–1. */
  confidence: number;
  reason: SupplierListingCandidateReason;
}

/** One listing in the review queue. */
export interface SupplierListingReviewDto {
  id: string;
  supplier: { id: string; name: string };
  supplierCode: string;
  productName: string | null;
  manufacturer: string | null;
  manufacturerPartNumber: string | null;
  barcode: string | null;
  imageUrl: string | null;
  sellingUnit: string | null;
  packQuantity: number | null;
  /** A pack quantity read from the name, waiting for a person. */
  suggestedPackQuantity: number | null;
  suggestedSellingUnit: string | null;
  suggestedBaseUnit: string | null;
  /** The items a run found, best first. Empty outside the REVIEW list. */
  candidates: SupplierListingReviewCandidateDto[];
  /** The item the listing is attached to. Set in the PACK list only. */
  item: CatalogueItemSummaryDto | null;
}

export interface SupplierListingReviewQueueDto {
  items: SupplierListingReviewDto[];
  meta: PaginationMeta;
  counts: Record<SupplierListingReviewView, number>;
  suppliers: Array<{ id: string; name: string }>;
}

export interface SupplierListingReviewQueryParams {
  view?: SupplierListingReviewView;
  supplierId?: string;
  search?: string;
  page?: number;
  limit?: number;
}

/** The selling unit and Pack Quantity a person confirms or corrects. */
export interface ListingPackInput {
  sellingUnit?: string | null;
  packQuantity?: number | null;
}

export interface AttachReviewedListingInput extends ListingPackInput {
  materialId: string;
}

export interface CreateItemForListingInput extends ListingPackInput {
  name: string;
  /** The item's Base Unit: a code from the unit list. */
  uom: string;
  categoryId?: string;
  manufacturer?: string | null;
  manufacturerPartNumber?: string | null;
}

export interface SupplierListingDecisionDto {
  listingId: string;
  item: CatalogueItemSummaryDto | null;
}

export type CatalogueItemMergeBlocker =
  | 'SAME_ITEM'
  | 'NOT_MASTER_ITEM'
  | 'ALREADY_MERGED'
  | 'DIFFERENT_BASE_UNIT'
  | 'SUPPLIER_LISTED_ON_BOTH';

/** What a merge moves to the surviving item. Document lines are draft lines only. */
export interface CatalogueItemMergeCountsDto {
  listings: number;
  materialRequestLines: number;
  rfqLines: number;
  purchaseOrderLines: number;
  bomLines: number;
  materialListItems: number;
  favourites: number;
}

export interface CatalogueItemMergeDto {
  retired: CatalogueItemSummaryDto;
  surviving: CatalogueItemSummaryDto;
  counts: CatalogueItemMergeCountsDto;
  /** Empty when the merge can go ahead. */
  blockers: Array<{ code: CatalogueItemMergeBlocker; suppliers?: string[] }>;
}

export interface CatalogueItemMergeInput {
  retiredId: string;
  survivingId: string;
}

/** The listings waiting for a person, with their candidate items (super admin). */
export async function getSupplierListingReviews(
  params?: SupplierListingReviewQueryParams,
  config?: AxiosRequestConfig,
): Promise<SupplierListingReviewQueueDto> {
  const { data } = await getApiClient().get<{ data: SupplierListingReviewQueueDto }>(
    MATERIALS_PATHS.SUPPLIER_LISTING_REVIEWS,
    { params, ...config },
  );
  return data.data;
}

/** Confirm a candidate, or attach the listing to another item. */
export async function attachReviewedListing(
  listingId: string,
  input: AttachReviewedListingInput,
  config?: AxiosRequestConfig,
): Promise<SupplierListingDecisionDto> {
  const { data } = await getApiClient().post<{ data: SupplierListingDecisionDto }>(
    MATERIALS_PATHS.SUPPLIER_LISTING_REVIEW_ATTACH(listingId),
    input,
    config,
  );
  return data.data;
}

/** Make the listing a new Catalogue Item. */
export async function createItemForListing(
  listingId: string,
  input: CreateItemForListingInput,
  config?: AxiosRequestConfig,
): Promise<SupplierListingDecisionDto> {
  const { data } = await getApiClient().post<{ data: SupplierListingDecisionDto }>(
    MATERIALS_PATHS.SUPPLIER_LISTING_REVIEW_NEW_ITEM(listingId),
    input,
    config,
  );
  return data.data;
}

/** None of the candidates is this listing's item. */
export async function rejectListingCandidates(
  listingId: string,
  config?: AxiosRequestConfig,
): Promise<SupplierListingDecisionDto> {
  const { data } = await getApiClient().post<{ data: SupplierListingDecisionDto }>(
    MATERIALS_PATHS.SUPPLIER_LISTING_REVIEW_REJECT(listingId),
    undefined,
    config,
  );
  return data.data;
}

/** Confirm or correct an attached listing's pack quantity; with none, dismiss the suggestion. */
export async function setListingPack(
  listingId: string,
  input: ListingPackInput,
  config?: AxiosRequestConfig,
): Promise<SupplierListingDecisionDto> {
  const { data } = await getApiClient().post<{ data: SupplierListingDecisionDto }>(
    MATERIALS_PATHS.SUPPLIER_LISTING_REVIEW_PACK(listingId),
    input,
    config,
  );
  return data.data;
}

/** What merging one item into another would move, and anything that stops it. */
export async function previewCatalogueItemMerge(
  params: CatalogueItemMergeInput,
  config?: AxiosRequestConfig,
): Promise<CatalogueItemMergeDto> {
  const { data } = await getApiClient().get<{ data: CatalogueItemMergeDto }>(
    MATERIALS_PATHS.CATALOGUE_ITEM_MERGES_PREVIEW,
    { params, ...config },
  );
  return data.data;
}

/** Merge one Catalogue Item into another. Cannot be undone. */
export async function mergeCatalogueItems(
  input: CatalogueItemMergeInput,
  config?: AxiosRequestConfig,
): Promise<CatalogueItemMergeDto> {
  const { data } = await getApiClient().post<{ data: CatalogueItemMergeDto }>(
    MATERIALS_PATHS.CATALOGUE_ITEM_MERGES,
    input,
    config,
  );
  return data.data;
}

// ── Suggested Alternatives (FOR-416) ─────────────────────────────────────────

/**
 * A Master Catalogue item from another manufacturer that matching found very
 * similar. Nobody has checked the pair: show it as a similar item, never as an
 * interchangeable one.
 */
export interface SuggestedAlternativeDto {
  id: string;
  internalId: string | null;
  name: string;
  manufacturer: string | null;
  manufacturerPartNumber: string | null;
  /** The Base Unit, the same as the item asked about. */
  uom: string;
  imageUrl: string | null;
  description: string | null;
  /** 0–1: how alike the two names are. */
  similarity: number;
}

export interface SuggestedAlternativesForItemDto {
  materialId: string;
  internalId: string | null;
  /** Empty when matching found none. */
  alternatives: SuggestedAlternativeDto[];
}

/** Only Master Catalogue items are answered; a private material is left out. */
export interface SuggestedAlternativesLookupResultDto {
  items: SuggestedAlternativesForItemDto[];
}

export async function lookupSuggestedAlternatives(
  materialIds: string[],
  config?: AxiosRequestConfig,
): Promise<SuggestedAlternativesLookupResultDto> {
  const { data } = await getApiClient().post<{ data: SuggestedAlternativesLookupResultDto }>(
    MATERIALS_PATHS.SUGGESTED_ALTERNATIVES,
    { materialIds },
    config,
  );
  return data.data;
}
