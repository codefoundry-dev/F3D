import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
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
  ValidateIf,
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

/**
 * One attribute of a material's type, and its value: the one a super admin
 * checked, or else what the item's name or description states. `level` says how much it matters when two items are compared: MUST
 * agree, COMPARE when both state it, INFO is for reading only.
 */
export interface MaterialAttributeDto {
  name: string;
  level: 'MUST' | 'COMPARE' | 'INFO';
  value: string | null;
  /** When a super admin checked the value; null when it is only read from the text. */
  checkedAt: string | null;
}

/** Check or correct one attribute value of a Master Catalogue item (FOR-429). */
export class CheckMaterialAttributeDto {
  /** The attribute's name, e.g. "Conductor size". */
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name!: string;

  /** The right value. Null or empty: checked, and the value is not known. */
  @ApiProperty({ type: String, nullable: true })
  @ValidateIf((dto: CheckMaterialAttributeDto) => dto.value !== null)
  @IsString()
  @MaxLength(255)
  value!: string | null;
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
  /** The attributes of its type (category > sub-category); empty when the type has none. */
  attributes: MaterialAttributeDto[];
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

// ── Supplier Listing matching (FOR-414) ───────────────────────────────────────

/** How a listing came to be attached to its Catalogue Item. */
export const SUPPLIER_LISTING_MATCH_METHODS = [
  'BARCODE',
  'MANUFACTURER_PART',
  'NEW_ITEM',
  'MANUAL',
] as const;
export type SupplierListingMatchMethod = (typeof SUPPLIER_LISTING_MATCH_METHODS)[number];

/**
 * Where an unmatched listing stands after a match run: held for a person with
 * candidate items, or checked with nothing found.
 */
export const SUPPLIER_LISTING_MATCH_STATUSES = ['REVIEW', 'NO_MATCH'] as const;
export type SupplierListingMatchStatus = (typeof SUPPLIER_LISTING_MATCH_STATUSES)[number];

/** Why an item is a candidate for a listing. */
export const SUPPLIER_LISTING_CANDIDATE_REASONS = [
  'BARCODE',
  'MANUFACTURER_PART',
  'BARCODE_OTHER_MANUFACTURER',
  'SUPPLIER_ALREADY_LISTED',
  'PART_NUMBER',
  'PART_IN_NAME',
  'SUPPLIER_CODE_IS_PART',
  'NAME',
  'AI',
] as const;
export type SupplierListingCandidateReason = (typeof SUPPLIER_LISTING_CANDIDATE_REASONS)[number];

/**
 * A Catalogue Item a match run found for an unmatched listing. `SAME` says it
 * may be the listing's own item. `ALTERNATIVE` says it is a very similar
 * product from a different manufacturer: a Suggested Alternative candidate,
 * never the same item.
 */
export interface SupplierListingCandidateDto {
  materialId: string;
  relation: 'SAME' | 'ALTERNATIVE';
  /** 0–1. */
  confidence: number;
  reason: SupplierListingCandidateReason;
}

// ── Suggested Alternatives (FOR-416) ─────────────────────────────────────────

/** Most items one Suggested Alternatives lookup may ask about. */
export const SUGGESTED_ALTERNATIVES_LOOKUP_MAX_ITEMS = 200;
/** Suggested Alternatives shown per item, at most. */
export const SUGGESTED_ALTERNATIVES_PER_ITEM = 5;

/**
 * A Master Catalogue item from another manufacturer that matching found very
 * similar to the item asked about. Nobody has checked the pair: it is a
 * similar item, never an interchangeable one.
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

/** One Master Catalogue item asked about, and its Suggested Alternatives (may be none). */
export interface SuggestedAlternativesForItemDto {
  materialId: string;
  internalId: string | null;
  alternatives: SuggestedAlternativeDto[];
}

/**
 * The answer to a lookup. Only Master Catalogue items are listed: a private
 * Company Catalogue material, or an id that is not a live item, is left out,
 * because it is never offered alternatives.
 */
export interface SuggestedAlternativesLookupResultDto {
  items: SuggestedAlternativesForItemDto[];
}

export const SUPPLIER_LISTING_MATCH_RUN_STATUSES = ['RUNNING', 'DONE', 'FAILED'] as const;
export type SupplierListingMatchRunStatus = (typeof SUPPLIER_LISTING_MATCH_RUN_STATUSES)[number];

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
  /** New items whose Base Unit was assumed to be "each" because the listing names no unit. */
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
  /** Listings the model judged, and listings it could not. */
  aiJudged: number;
  aiFailed: number;
  error: string | null;
  createdAt: string;
  finishedAt: string | null;
}

/** GET /v1/supplier-listing-matches: recent runs and what is waiting. */
export interface SupplierListingMatchRunsOverviewDto {
  runs: SupplierListingMatchRunDto[];
  /** False when no model is set up; a run then scores without one. */
  aiAvailable: boolean;
  /** Listings not attached to a Catalogue Item. */
  unmatched: number;
  /** Of those, the ones held for a person with candidate items. */
  heldForReview: number;
}

/** POST /v1/supplier-listing-matches (super admin). */
export class StartSupplierListingMatchRunDto {
  /** Limit the run to one supplier's listings. */
  @ApiPropertyOptional()
  @IsUUID()
  @IsOptional()
  supplierId?: string;

  /** Create a Catalogue Item for a listing that matches nothing. Default false. */
  @ApiPropertyOptional()
  @IsBoolean()
  @IsOptional()
  createItems?: boolean;

  /** Let the model judge the listings the scores cannot settle. Default true. */
  @ApiPropertyOptional()
  @IsBoolean()
  @IsOptional()
  useAi?: boolean;
}

// ── Match review queue and item merge (FOR-415) ──────────────────────────────

/**
 * The three lists of the review queue: listings held with candidate items,
 * unmatched listings a run found nothing for, and attached listings whose pack
 * quantity was read from the name and is not confirmed yet.
 */
export const SUPPLIER_LISTING_REVIEW_VIEWS = ['REVIEW', 'NO_MATCH', 'PACK'] as const;
export type SupplierListingReviewView = (typeof SUPPLIER_LISTING_REVIEW_VIEWS)[number];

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

/** A candidate item for a held listing, with why and how sure. */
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

/** GET /v1/supplier-listing-reviews. */
export interface SupplierListingReviewQueueDto {
  items: SupplierListingReviewDto[];
  meta: { page: number; limit: number; total: number; totalPages: number };
  /** How many listings each list holds, before the supplier filter and search. */
  counts: Record<SupplierListingReviewView, number>;
  /** Suppliers with a listing in any of the lists, for the filter. */
  suppliers: Array<{ id: string; name: string }>;
}

export class SupplierListingReviewQueryDto extends BasePaginationQueryDto {
  @ApiPropertyOptional({ enum: SUPPLIER_LISTING_REVIEW_VIEWS })
  @IsEnum(SUPPLIER_LISTING_REVIEW_VIEWS)
  @IsOptional()
  view?: SupplierListingReviewView;

  @ApiPropertyOptional()
  @IsUUID()
  @IsOptional()
  supplierId?: string;

  /** Matches the supplier's code, product name, part number or barcode. */
  @ApiPropertyOptional()
  @IsString()
  @MaxLength(200)
  @IsOptional()
  search?: string;
}

/** The selling unit and Pack Quantity a person confirms or corrects. */
export class ListingPackDto {
  /** A code from the unit list, or a spelling of one. */
  @ApiPropertyOptional({ nullable: true })
  @IsString()
  @MaxLength(50)
  @IsOptional()
  sellingUnit?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsNumber({ maxDecimalPlaces: 4 })
  @IsPositive()
  @Max(999_999_999)
  @IsOptional()
  packQuantity?: number | null;
}

/** POST /v1/supplier-listing-reviews/:id/attach: confirm a candidate or pick another item. */
export class AttachReviewedListingDto extends ListingPackDto {
  @IsUUID()
  materialId!: string;
}

/** POST /v1/supplier-listing-reviews/:id/new-item: make the listing a new Catalogue Item. */
export class CreateItemForListingDto extends ListingPackDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  name!: string;

  /** The item's Base Unit: a code from the unit list. */
  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  uom!: string;

  /** Defaults to "Uncategorised". */
  @ApiPropertyOptional()
  @IsUUID()
  @IsOptional()
  categoryId?: string;

  @ApiPropertyOptional({ nullable: true })
  @IsString()
  @MaxLength(255)
  @IsOptional()
  manufacturer?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsString()
  @MaxLength(255)
  @IsOptional()
  manufacturerPartNumber?: string | null;
}

/** What a review decision returns: the listing's item, when it now has one. */
export interface SupplierListingDecisionDto {
  listingId: string;
  item: CatalogueItemSummaryDto | null;
}

/** Why two items cannot be merged. */
export const CATALOGUE_ITEM_MERGE_BLOCKERS = [
  'SAME_ITEM',
  'NOT_MASTER_ITEM',
  'ALREADY_MERGED',
  'DIFFERENT_BASE_UNIT',
  'SUPPLIER_LISTED_ON_BOTH',
] as const;
export type CatalogueItemMergeBlocker = (typeof CATALOGUE_ITEM_MERGE_BLOCKERS)[number];

/**
 * What a merge moves from the retired item to the surviving one. Only lines
 * of documents still in draft move; issued documents keep the retired item
 * and its Internal ID.
 */
export interface CatalogueItemMergeCountsDto {
  listings: number;
  materialRequestLines: number;
  rfqLines: number;
  purchaseOrderLines: number;
  bomLines: number;
  materialListItems: number;
  favourites: number;
}

/** GET /v1/catalogue-item-merges/preview, and the result of POST. */
export interface CatalogueItemMergeDto {
  retired: CatalogueItemSummaryDto;
  surviving: CatalogueItemSummaryDto;
  counts: CatalogueItemMergeCountsDto;
  /** Empty when the merge can go ahead. */
  blockers: Array<{ code: CatalogueItemMergeBlocker; suppliers?: string[] }>;
}

export class CatalogueItemMergeQueryDto {
  /** The item that is retired. Its Internal ID then leads to the surviving item. */
  @IsUUID()
  retiredId!: string;

  /** The item that is kept. */
  @IsUUID()
  survivingId!: string;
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
  /** The Material Types in use in each category, by category id (FOR-434). */
  materialTypesByCategory: Record<string, string[]>;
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
