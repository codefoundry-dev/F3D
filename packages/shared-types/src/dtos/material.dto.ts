import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsObject,
  IsOptional,
  IsPositive,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  ValidateNested,
} from 'class-validator';

import { MaterialChangeRequestStatus, MaterialStatus } from '../enums';

import { BasePaginationQueryDto } from './pagination.dto';

// ── Rich attribute shapes (US 4.01) ──────────────────────────────────────────

/** A single measured dimension: a numeric value paired with its unit of measure. */
export interface MaterialDimensionValue {
  value: number | null;
  uom: string | null;
}

/** Packaging sub-shape nested under `dimensions`. */
export interface MaterialPackaging {
  packagingUnit?: string | null;
  unitsPerPackage?: number | null;
  weightPerPackage?: number | null;
}

/**
 * Structured physical dimensions stored on `Material.dimensions` (JSONB). Every
 * field is optional so a material only carries the dimensions relevant to it.
 */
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

/**
 * Open-ended, category-specific "Specific data" stored on `Material.properties`
 * (JSONB). Keys vary per material category; values are scalar.
 */
export type MaterialProperties = Record<string, string | number | null>;

// ── Request DTOs ─────────────────────────────────────────────────────────────

export class MaterialListQueryDto extends BasePaginationQueryDto {
  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  search?: string;

  @ApiPropertyOptional()
  @IsUUID()
  @IsOptional()
  categoryId?: string;

  /**
   * One status, or a comma-separated list. A list is what the material pickers
   * need: a company can put both the shared public catalogue and its own PRIVATE
   * rows on a document, so they ask for `PUBLIC,PRIVATE`. Always AND-ed inside
   * the caller's ownership envelope, so PRIVATE can only ever match the caller's
   * own company.
   */
  @ApiPropertyOptional({
    enum: MaterialStatus,
    isArray: true,
    description: 'A status, or a comma-separated list (e.g. "PUBLIC,PRIVATE")',
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string'
      ? value
          .split(',')
          .map((v) => v.trim())
          .filter(Boolean)
      : value,
  )
  @IsEnum(MaterialStatus, { each: true })
  @IsOptional()
  status?: MaterialStatus | MaterialStatus[];

  // ── Facet filters (US 4.01) ─────────────────────────────────────────────
  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  manufacturer?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  uom?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  materialType?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  countryOfOrigin?: string;

  // ── Favourites filter (US 4.03) ──────────────────────────────────────────
  // When true, restrict the list to the current user's favourited materials.
  // Arrives as the query string "true"/"false"; coerce explicitly so that any
  // value other than the literal "true" (or a real boolean true) reads as false
  // (plain Boolean("false") would be truthy).
  // ── Units to fix (FOR-411) ───────────────────────────────────────────────
  // When true, only Master Catalogue items whose unit is not on the fixed unit
  // list: the ones the super admin still has to give a Base Unit.
  @ApiPropertyOptional({ description: 'Only Master Catalogue items whose unit is not on the list' })
  @Transform(({ value }: { value: unknown }) => value === true || value === 'true')
  @IsBoolean()
  @IsOptional()
  unitNotInList?: boolean;

  @ApiPropertyOptional({ description: "Only the current user's favourites" })
  @Transform(({ value }: { value: unknown }) => value === true || value === 'true')
  @IsBoolean()
  @IsOptional()
  favourite?: boolean;

  @ApiPropertyOptional({ enum: ['name', 'createdAt'] })
  @IsString()
  @IsOptional()
  sortBy?: string = 'name';

  // The catalogue reads as an alphabetical reference list, so it defaults to
  // ascending (A->Z) — overriding BasePaginationQueryDto's `desc` default, which
  // suits newest-first lists (RFQs/POs) but would sort the catalogue Z->A.
  @ApiPropertyOptional({ enum: ['asc', 'desc'], default: 'asc' })
  @IsString()
  @IsOptional()
  override sortDir?: 'asc' | 'desc' = 'asc';
}

export class CreateMaterialDto {
  @IsString()
  name!: string;

  // Optional: the catalogue create wizard always supplies it, but the BOM
  // "create private material" quick-add has no category field — those rows fall
  // back to the shared "Uncategorised" bucket server-side.
  @ApiPropertyOptional()
  @IsUUID()
  @IsOptional()
  categoryId?: string;

  @IsString()
  uom!: string;

  @IsString()
  @IsOptional()
  upc?: string;

  @IsString()
  @IsOptional()
  manufacturer?: string;

  @IsString()
  @IsOptional()
  description?: string;

  // ── Rich catalogue attributes (US 4.01 Phase 2) ──────────────────────────
  // Mirrors UpdateMaterialDto so the "Add new material item" wizard can submit
  // the full Core-identification + Additional-properties payload in one create.
  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  sku?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  brand?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  manufacturerPartNumber?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  subCategory?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  imageUrl?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  materialType?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  itemType?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  countryOfOrigin?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  manufacturerSeriesModel?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  gradeClass?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  standardNorm?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  colourFinish?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  size?: string;

  @ApiPropertyOptional({ description: 'Price per unit (numeric or numeric string)' })
  @IsNumber()
  @IsOptional()
  pricePerUnit?: number;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  currency?: string;

  @ApiPropertyOptional({ description: 'Accounting cost code; pre-fills line-item cost code.' })
  @IsString()
  @IsOptional()
  costCode?: string;

  @ApiPropertyOptional({ description: 'Tax classification code.' })
  @IsString()
  @IsOptional()
  taxCode?: string;

  @ApiPropertyOptional({ type: Object, description: 'Structured physical dimensions' })
  @IsObject()
  @IsOptional()
  dimensions?: MaterialDimensions;

  @ApiPropertyOptional({ type: Object, description: 'Open-ended category-specific data' })
  @IsObject()
  @IsOptional()
  properties?: MaterialProperties;
}

/**
 * Partial update of a material (US 4.01). Every field is optional — only the
 * supplied fields are applied; omitted fields are left untouched.
 */
export class UpdateMaterialDto {
  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  name?: string;

  @ApiPropertyOptional()
  @IsUUID()
  @IsOptional()
  categoryId?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  uom?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  upc?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  manufacturer?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  description?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  sku?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  brand?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  manufacturerPartNumber?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  subCategory?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  imageUrl?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  materialType?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  itemType?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  countryOfOrigin?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  manufacturerSeriesModel?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  gradeClass?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  standardNorm?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  colourFinish?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  size?: string;

  @ApiPropertyOptional({ description: 'Price per unit (numeric or numeric string)' })
  @IsNumber()
  @IsOptional()
  pricePerUnit?: number;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  currency?: string;

  @ApiPropertyOptional({ description: 'Accounting cost code; pre-fills line-item cost code.' })
  @IsString()
  @IsOptional()
  costCode?: string;

  @ApiPropertyOptional({ description: 'Tax classification code.' })
  @IsString()
  @IsOptional()
  taxCode?: string;

  @ApiPropertyOptional({ type: Object, description: 'Structured physical dimensions' })
  @IsObject()
  @IsOptional()
  dimensions?: MaterialDimensions;

  @ApiPropertyOptional({ type: Object, description: 'Open-ended category-specific data' })
  @IsObject()
  @IsOptional()
  properties?: MaterialProperties;

  @ApiPropertyOptional({
    description:
      'Optional note explaining WHY the edit is proposed. Only recorded when the ' +
      'edit of a PUBLIC catalogue material is captured as a change request (US 4.01 Phase 3).',
    maxLength: 500,
  })
  @IsString()
  @IsOptional()
  @MaxLength(500)
  changeReason?: string;
}

/** Reason payload for rejecting a pending material (US 4.01). */
export class RejectMaterialDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  reason?: string;
}

/**
 * Bulk-import materials from a confirmed CATALOGUE extraction (FOR-228). The
 * extraction's `editedResult` is parsed as a CatalogueExtractionResult and
 * upserted into the materials table (SKU-keyed).
 */
export class CatalogueImportRequestDto {
  @IsUUID()
  extractionId!: string;
}

// ── Duplicate detection (US 4.01 Phase 3) ─────────────────────────────────────

/**
 * One candidate row to check against the existing catalogue. Only the natural
 * identity fields are needed — name (always), plus the SKU / UPC codes when the
 * upload carries them.
 */
export class DuplicateCandidateDto {
  @IsString()
  name!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  sku?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  upc?: string | null;
}

/**
 * Bulk duplicate check for the upload/import wizard. Either submit the
 * candidate rows inline (kept in order so the response can refer back to each
 * by index), or pass `extractionId` to check every row of a stored extraction
 * result server-side — a 60k-row upload never round-trips the candidates.
 * Exactly one of the two must be provided.
 */
export class DetectMaterialDuplicatesDto {
  @ApiPropertyOptional({ type: [DuplicateCandidateDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => DuplicateCandidateDto)
  candidates?: DuplicateCandidateDto[];

  @ApiPropertyOptional({
    description: 'Check the items of this doc-extraction result instead of inline candidates.',
  })
  @IsOptional()
  @IsUUID()
  extractionId?: string;
}

// ── Material change requests (US 4.01 Phase 3) ────────────────────────────────

/** Resolve (reject) a pending material change request with an optional reason. */
export class ResolveMaterialChangeDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  reason?: string;
}

// ── Response interfaces ──────────────────────────────────────────────────────

export interface MaterialListItemDto {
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
  internalId: string | null;
  brand: string | null;
  manufacturerPartNumber: string | null;
  subCategory: string | null;
  imageUrl: string | null;
  materialType: string | null;
  countryOfOrigin: string | null;
  pricePerUnit: string | number | null;
  currency: string;
  costCode: string | null;
  taxCode: string | null;
  status: MaterialStatus;
  // Owning company for a company-private material (US 4.02); null ⇒ public/shared.
  companyId: string | null;
  // Whether the current user has favourited this material (US 4.03).
  isFavourite: boolean;
  createdAt: string;
  updatedAt: string;
}

/** Full material detail (US 4.01). */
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
  internalId: string | null;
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
  status: MaterialStatus;
  // Owning company for a company-private material (US 4.02); null ⇒ public/shared.
  companyId: string | null;
  // Whether the current user has favourited this material (US 4.03).
  isFavourite: boolean;
  createdAt: string;
  updatedAt: string;
  createdBy: {
    id: string;
    name: string;
  } | null;
}

export interface MaterialCategoryDto {
  id: string;
  name: string;
  /** Inactive categories stay on existing materials but aren't offered for new ones (FOR-362). */
  isActive: boolean;
  /** Materials currently filed under the category (any status / company). */
  materialCount: number;
}

/** POST /v1/materials/categories — Super Admin creates a global category (FOR-362). */
export class CreateMaterialCategoryDto {
  @IsString()
  @MaxLength(255)
  name!: string;
}

/** PATCH /v1/materials/categories/:id — rename and/or (de)activate (FOR-362). */
export class UpdateMaterialCategoryDto {
  @ApiPropertyOptional()
  @IsString()
  @MaxLength(255)
  @IsOptional()
  name?: string;

  @ApiPropertyOptional()
  @IsBoolean()
  @IsOptional()
  isActive?: boolean;
}

// ── Supplier Listings (FOR-410, ADR-0021) ─────────────────────────────────────

/**
 * One supplier's own record of a Catalogue Item: the supplier's product code,
 * the name they use for the product and the unit they sell it in.
 */
export interface SupplierListingDto {
  id: string;
  /**
   * The Catalogue Item (a Master Catalogue material) the listing belongs to.
   * Null while the listing is unmatched: loaded from a supplier's file or
   * website and not yet attached to an item.
   */
  materialId: string | null;
  supplier: { id: string; name: string };
  supplierCode: string;
  /** The supplier's own name for the product. */
  productName: string | null;
  /** What the supplier's file or website says about the product. */
  manufacturer: string | null;
  manufacturerPartNumber: string | null;
  barcode: string | null;
  imageUrl: string | null;
  /** A code from the fixed unit list (`units.ts`). */
  sellingUnit: string | null;
  /**
   * Pack Quantity: how many of the item's Base Unit one selling unit holds.
   * Null when it has not been recorded.
   */
  packQuantity: number | null;
  createdAt: string;
  updatedAt: string;
}

/** A listing found by supplier and supplier code, with the item it leads to. */
export interface SupplierListingMatchDto extends SupplierListingDto {
  /** Null while the listing is unmatched. */
  material: { id: string; internalId: string | null; name: string; uom: string } | null;
}

// ── Supplier Listing loads (FOR-413) ──────────────────────────────────────────

/** The listing fields a column of a supplier's file can be mapped to. */
export const SUPPLIER_LISTING_LOAD_FIELDS = [
  'supplierCode',
  'productName',
  'sellingUnit',
  'manufacturer',
  'manufacturerPartNumber',
  'barcode',
  'imageUrl',
] as const;
export type SupplierListingLoadField = (typeof SUPPLIER_LISTING_LOAD_FIELDS)[number];

/** Field → the header of the file column it is read from, or null for none. */
export type SupplierListingLoadMapping = Record<SupplierListingLoadField, string | null>;

/** Where a load's file came from. */
export const SUPPLIER_LISTING_LOAD_SOURCES = ['FILE', 'WEBSITE'] as const;
export type SupplierListingLoadSource = (typeof SUPPLIER_LISTING_LOAD_SOURCES)[number];

/** Why a row of the file was not loaded. */
export const SUPPLIER_LISTING_SKIP_REASONS = [
  'NO_CODE',
  'NO_NAME',
  'CODE_TOO_LONG',
  'DUPLICATE_CODE',
] as const;
export type SupplierListingSkipReason = (typeof SUPPLIER_LISTING_SKIP_REASONS)[number];

export interface SupplierListingSkippedRowDto {
  /** The row's number in the file, counting the header as row 1. */
  row: number;
  supplierCode: string | null;
  reason: SupplierListingSkipReason;
}

/** POST /v1/supplier-listing-loads/preview: what the file holds, before loading. */
export interface SupplierListingLoadPreviewDto {
  fileName: string;
  headers: string[];
  /** The first rows of data, in header order. */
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
  skippedRows: SupplierListingSkippedRowDto[];
  createdAt: string;
}

/** GET /v1/supplier-listing-loads: recent runs, and each supplier's listings. */
export interface SupplierListingLoadsOverviewDto {
  loads: SupplierListingLoadDto[];
  suppliers: Array<{
    supplier: { id: string; name: string };
    listings: number;
    /** Listings not yet attached to a Catalogue Item. */
    unmatched: number;
  }>;
}

/** POST /v1/materials/:id/supplier-listings (super admin). */
export class CreateSupplierListingDto {
  @IsUUID()
  supplierId!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  supplierCode!: string;

  @ApiPropertyOptional()
  @IsString()
  @MaxLength(255)
  @IsOptional()
  productName?: string;

  @ApiPropertyOptional()
  @IsString()
  @MaxLength(50)
  @IsOptional()
  sellingUnit?: string;

  /**
   * Pack Quantity: how many of the item's Base Unit one selling unit holds.
   * Null clears it (the conversion is then not known).
   */
  @ApiPropertyOptional({ nullable: true })
  @IsNumber({ maxDecimalPlaces: 4 })
  @IsPositive()
  @Max(999_999_999)
  @IsOptional()
  packQuantity?: number | null;
}

/**
 * PATCH /v1/materials/:id/supplier-listings/:listingId (super admin). The
 * supplier itself cannot be changed: remove the listing and add another.
 */
export class UpdateSupplierListingDto {
  @ApiPropertyOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  @IsOptional()
  supplierCode?: string;

  @ApiPropertyOptional()
  @IsString()
  @MaxLength(255)
  @IsOptional()
  productName?: string;

  @ApiPropertyOptional()
  @IsString()
  @MaxLength(50)
  @IsOptional()
  sellingUnit?: string;

  /**
   * Pack Quantity: how many of the item's Base Unit one selling unit holds.
   * Null clears it (the conversion is then not known).
   */
  @ApiPropertyOptional({ nullable: true })
  @IsNumber({ maxDecimalPlaces: 4 })
  @IsPositive()
  @Max(999_999_999)
  @IsOptional()
  packQuantity?: number | null;
}

/**
 * Distinct facet option lists for the catalogue filter dropdowns (US 4.04).
 * Each array holds the sorted, de-duplicated values present across the user's
 * visible catalogue, so the manufacturer / UoM / material-type / country filters
 * offer the full set of choices — not just those that happen to appear on the
 * first page of results.
 */
export interface MaterialFacetsDto {
  manufacturers: string[];
  uoms: string[];
  materialTypes: string[];
  countriesOfOrigin: string[];
  /**
   * Master Catalogue items whose unit is not on the fixed unit list (FOR-411).
   * Counted for the super admin, who fixes them; 0 for everyone else.
   */
  unitsToFix: number;
}

/** The material list a company catalogue upload landed in. */
export interface CatalogueImportListDto {
  id: string;
  name: string;
}

/** Summary returned by the catalogue bulk-import endpoint (FOR-228). */
export interface CatalogueImportSummaryDto {
  total: number;
  created: number;
  updated: number;
  skipped: number;
  categoriesCreated: number;
  /**
   * The material list the imported rows were collected into, named after the
   * uploaded file. Null for a Super-Admin import — those rows go straight into
   * the shared public catalogue, which is not list-scoped.
   */
  materialList: CatalogueImportListDto | null;
}

// ── Duplicate detection responses (US 4.01 Phase 3) ───────────────────────────

/** Which identity field(s) a candidate matched on. */
export type DuplicateMatchField = 'name' | 'sku' | 'upc';

/** An existing catalogue material that a candidate row collides with. */
export interface MaterialDuplicateMatchDto {
  id: string;
  name: string;
  /** Human-facing code shown in the wizard (SKU when present, else a short id). */
  code: string;
  status: MaterialStatus;
  matchedOn: DuplicateMatchField[];
}

/** Matches for a single candidate row, keyed back to its submitted index. */
export interface MaterialDuplicateResultDto {
  index: number;
  matches: MaterialDuplicateMatchDto[];
}

export interface DetectMaterialDuplicatesResponseDto {
  results: MaterialDuplicateResultDto[];
}

// ── Material change-request responses (US 4.01 Phase 3) ───────────────────────

/** A single field's before/after in a proposed material edit. */
export interface MaterialFieldChange {
  from: string | number | null;
  to: string | number | null;
}

/**
 * A proposed edit to a PUBLIC catalogue material awaiting Super-Admin review.
 * `changes` is the per-field before/after diff the Pending tab renders as an
 * edit-diff card.
 */
export interface MaterialChangeRequestDto {
  id: string;
  materialId: string;
  materialName: string;
  status: MaterialChangeRequestStatus;
  changes: Record<string, MaterialFieldChange>;
  reason: string | null;
  requestedBy: { id: string; name: string } | null;
  resolvedBy: { id: string; name: string } | null;
  resolvedAt: string | null;
  createdAt: string;
}

// ── Search suggestions (US 4.04 catalogue autocomplete) ───────────────────────

/** Query for the catalogue search autocomplete. */
export class MaterialSuggestionsQueryDto {
  @ApiPropertyOptional({ description: 'Search term: matches name / UPC / manufacturer.' })
  @IsOptional()
  @IsString()
  q?: string;

  /**
   * Legacy alias for `q`, accepted so older callers keep working. Whitelisted so
   * `forbidNonWhitelisted` validation doesn't 400 on it; `q` takes precedence.
   */
  @ApiPropertyOptional({ description: 'Deprecated alias for `q`.' })
  @IsOptional()
  @IsString()
  search?: string;

  @ApiPropertyOptional({
    description: 'Max rows per group (results / recentlyUsed / frequentlyUsed). Default 8.',
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  limit?: number;
}

/** A single autocomplete row. */
export interface MaterialSuggestionDto {
  id: string;
  name: string;
  categoryName: string | null;
  uom: string | null;
  description: string | null;
  imageUrl: string | null;
}

/**
 * Grouped autocomplete payload (US 4.04). `results` is the contains-match on the
 * search term; `frequentlyUsed` / `recentlyUsed` are the caller's own usage
 * signal (empty arrays when the user has no usage history yet).
 */
export interface MaterialSuggestionsResponseDto {
  results: MaterialSuggestionDto[];
  frequentlyUsed: MaterialSuggestionDto[];
  recentlyUsed: MaterialSuggestionDto[];
}
