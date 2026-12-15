import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

import {
  ApprovalStatus,
  PickUpTimeExpectation,
  PoQuickFilter,
  PoPriority,
  PoSourceOfCreation,
  PoStatus,
  PoType,
} from '../enums';
import { DELIVERY_TIME_REGEX, PO_TERMS_MAX_LENGTH } from '../validation';

import { BasePaginationQueryDto, PaginationMetaDto } from './pagination.dto';

// ── Request DTOs ─────────────────────────────────────────────────────────────

export class PoListQueryDto extends BasePaginationQueryDto {
  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  search?: string;

  @ApiPropertyOptional({ enum: PoStatus })
  @IsEnum(PoStatus)
  @IsOptional()
  status?: PoStatus;

  @ApiPropertyOptional({ enum: PoQuickFilter })
  @IsEnum(PoQuickFilter)
  @IsOptional()
  quickFilter?: PoQuickFilter;

  // Query-string boolean: only the literal "true" (or a real true) is true.
  @ApiPropertyOptional({
    description: 'Only POs an invoice may bill against (sent to the vendor, not dead)',
  })
  @Transform(({ value }: { value: unknown }) => value === true || value === 'true')
  @IsBoolean()
  @IsOptional()
  billable?: boolean;

  @ApiPropertyOptional()
  @IsUUID()
  @IsOptional()
  projectId?: string;

  @ApiPropertyOptional({
    enum: ['id', 'projectName', 'status', 'createdDate', 'totalAmount'],
  })
  @IsString()
  @IsOptional()
  sortBy?: string = 'createdDate';

  @ApiPropertyOptional({ description: 'Comma-separated column keys to export' })
  @IsString()
  @IsOptional()
  columns?: string;
}

export class CreatePoLineItemDto {
  @IsUUID()
  @IsOptional()
  materialId?: string;

  /**
   * The bulk-order line this PO line draws from (US 5.09 drawdown-from-PO). Set
   * only when the parent PO is sourced from a bulk order; the create endpoint
   * uses it to validate against `qtyRemaining` and write the Drawdown row.
   */
  @IsUUID()
  @IsOptional()
  bulkOrderLineItemId?: string;

  /**
   * The approved quote line this PO line is bought from (FOR-391). When set, the
   * server prices the line at the vendor's quoted unit price — a from-RFQ price
   * can't be overwritten. Not persisted; it only pins the price.
   */
  @IsUUID()
  @IsOptional()
  quoteLineItemId?: string;

  @IsOptional()
  @IsString()
  materialCode?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsInt()
  @Min(1)
  quantityOrdered!: number;

  @IsString()
  unitOfMeasure!: string;

  @IsNumber()
  @Min(0)
  unitPrice!: number;

  @IsOptional()
  @IsString()
  costCode?: string;

  @ApiPropertyOptional({ description: 'UPC snapshot (defaults from the linked material)' })
  @IsOptional()
  @IsString()
  upc?: string;

  @ApiPropertyOptional({
    description: 'Manufacturer part number snapshot (defaults from the linked material)',
  })
  @IsOptional()
  @IsString()
  manufacturerPartNumber?: string;

  @ApiPropertyOptional({ description: 'Tax code (defaults from the linked material)' })
  @IsOptional()
  @IsString()
  taxCode?: string;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsDateString()
  @IsOptional()
  expectedDeliveryDate?: string;

  @ApiPropertyOptional({ description: 'Per-line wanted delivery time of day ("HH:MM", 24h)' })
  @Matches(DELIVERY_TIME_REGEX, { message: 'deliveryTime must be a 24-hour HH:MM time' })
  @IsOptional()
  deliveryTime?: string;

  @IsUUID()
  @IsOptional()
  deliveryLocationId?: string;

  @IsBoolean()
  @IsOptional()
  pickUp?: boolean;
}

export class CreatePoDeliveryDto {
  @IsUUID()
  @IsOptional()
  deliveryLocationId?: string;

  @IsDateString()
  @IsOptional()
  deliveryDate?: string;

  @IsString()
  @IsOptional()
  notes?: string;
}

export class CreatePurchaseOrderDto {
  @IsOptional()
  @IsString()
  documentName?: string;

  @IsUUID()
  projectId!: string;

  @IsOptional()
  @IsUUID()
  vendorId?: string;

  /**
   * The Vendor Branch the PO is addressed to (FOR-418): one of the company's
   * own branches of `vendorId`. Omitted on a PO raised from an RFQ, the branch
   * that vendor was asked at is used; `null` means no branch.
   */
  @IsOptional()
  @IsUUID()
  vendorBranchId?: string | null;

  /**
   * The source bulk order for a drawdown PO (US 5.09). When present together
   * with `sourceOfCreation === BULK_DRAWDOWN`, the create endpoint draws each
   * line item with a `bulkOrderLineItemId` down against the bulk order and
   * forces `poType = DRAWDOWN`.
   */
  @IsOptional()
  @IsUUID()
  bulkOrderId?: string;

  // Optional at create: a draft PO (e.g. created from an approved RFQ quote) is
  // intentionally incomplete. The buyer sets the delivery location + planned
  // date in the PO wizard before the PO is issued. Both columns are nullable.
  @IsUUID()
  @IsOptional()
  deliveryLocationId?: string;

  @IsDateString()
  @IsOptional()
  plannedDeliveryDate?: string;

  @IsEnum(PoType)
  @IsOptional()
  poType?: PoType;

  @IsEnum(PoSourceOfCreation)
  @IsOptional()
  sourceOfCreation?: PoSourceOfCreation;

  @IsEnum(PoPriority)
  @IsOptional()
  priority?: PoPriority;

  @IsBoolean()
  @IsOptional()
  holdForRelease?: boolean;

  @IsDateString()
  @IsOptional()
  deadlineStart?: string;

  @IsDateString()
  @IsOptional()
  deadlineEnd?: string;

  @IsBoolean()
  @IsOptional()
  pickUp?: boolean;

  @IsString()
  @IsOptional()
  pickUpLocation?: string;

  @IsEnum(PickUpTimeExpectation)
  @IsOptional()
  pickUpTimeExpectation?: PickUpTimeExpectation;

  @IsString()
  @IsOptional()
  pickUpPersonName?: string;

  @IsString()
  @IsOptional()
  pickUpPersonPhone?: string;

  @IsString()
  @IsOptional()
  currency?: string;

  @IsInt()
  @Min(0)
  @Max(365)
  @IsOptional()
  paymentTermsDays?: number;

  @ApiPropertyOptional({ description: 'Shipping cost, added to the PO total (FOR-424).' })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @IsOptional()
  shippingAmount?: number;

  @IsString()
  @IsOptional()
  costCode?: string;

  @IsUUID()
  @IsOptional()
  rfqId?: string;

  @IsString()
  @IsOptional()
  deliveryNotes?: string;

  @IsString()
  @IsOptional()
  message?: string;

  @ApiPropertyOptional({
    description:
      'General terms & conditions printed on this PO. Omitted on create → the company default (FOR-398).',
  })
  @IsString()
  @IsOptional()
  @MaxLength(PO_TERMS_MAX_LENGTH)
  termsAndConditions?: string | null;

  @IsString()
  @IsOptional()
  deliveryResponsibleName?: string;

  @IsString()
  @IsOptional()
  deliveryResponsibleEmail?: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreatePoLineItemDto)
  lineItems!: CreatePoLineItemDto[];

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreatePoDeliveryDto)
  @IsOptional()
  deliveries?: CreatePoDeliveryDto[];
}

export class UpdatePurchaseOrderDto {
  @IsOptional()
  @IsString()
  documentName?: string;

  @IsUUID()
  @IsOptional()
  vendorId?: string;

  /**
   * The Vendor Branch the PO is addressed to (FOR-418). `null` clears it.
   * Changing `vendorId` without sending this clears it too.
   */
  @IsUUID()
  @IsOptional()
  vendorBranchId?: string | null;

  @IsUUID()
  @IsOptional()
  deliveryLocationId?: string;

  @IsDateString()
  @IsOptional()
  plannedDeliveryDate?: string;

  @IsEnum(PoType)
  @IsOptional()
  poType?: PoType;

  @IsEnum(PoSourceOfCreation)
  @IsOptional()
  sourceOfCreation?: PoSourceOfCreation;

  @IsEnum(PoPriority)
  @IsOptional()
  priority?: PoPriority;

  @IsBoolean()
  @IsOptional()
  holdForRelease?: boolean;

  @IsDateString()
  @IsOptional()
  deadlineStart?: string;

  @IsDateString()
  @IsOptional()
  deadlineEnd?: string;

  @IsBoolean()
  @IsOptional()
  pickUp?: boolean;

  @IsString()
  @IsOptional()
  pickUpLocation?: string;

  @IsEnum(PickUpTimeExpectation)
  @IsOptional()
  pickUpTimeExpectation?: PickUpTimeExpectation;

  @IsString()
  @IsOptional()
  pickUpPersonName?: string;

  @IsString()
  @IsOptional()
  pickUpPersonPhone?: string;

  @IsString()
  @IsOptional()
  currency?: string;

  @IsInt()
  @Min(0)
  @Max(365)
  @IsOptional()
  paymentTermsDays?: number;

  @ApiPropertyOptional({
    description: 'Shipping cost, added to the PO total (FOR-424). `null` clears it.',
  })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @IsOptional()
  shippingAmount?: number | null;

  @IsString()
  @IsOptional()
  costCode?: string;

  @IsUUID()
  @IsOptional()
  rfqId?: string;

  @IsString()
  @IsOptional()
  deliveryNotes?: string;

  @IsString()
  @IsOptional()
  message?: string;

  @ApiPropertyOptional({
    description:
      'General terms & conditions printed on this PO. Omitted on create → the company default (FOR-398).',
  })
  @IsString()
  @IsOptional()
  @MaxLength(PO_TERMS_MAX_LENGTH)
  termsAndConditions?: string | null;

  @IsString()
  @IsOptional()
  deliveryResponsibleName?: string;

  @IsString()
  @IsOptional()
  deliveryResponsibleEmail?: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreatePoLineItemDto)
  @IsOptional()
  lineItems?: CreatePoLineItemDto[];

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreatePoDeliveryDto)
  @IsOptional()
  deliveries?: CreatePoDeliveryDto[];
}

// ── Response DTOs ────────────────────────────────────────────────────────────

export class PoListItemDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  poNumber!: string;

  @ApiProperty()
  projectName!: string;

  @ApiProperty()
  projectId!: string;

  @ApiProperty({ description: 'Human-readable project code (PRJ-YYYY-NNN)' })
  projectCode!: string;

  @ApiProperty({ enum: PoStatus })
  status!: PoStatus;

  @ApiProperty({ enum: PoType })
  poType!: PoType;

  @ApiPropertyOptional()
  revision!: number | null;

  @ApiProperty()
  holdForRelease!: boolean;

  @ApiProperty()
  reqQuantities!: number;

  @ApiProperty()
  pickUp!: boolean;

  @ApiPropertyOptional()
  deliveryLocationId!: string | null;

  @ApiPropertyOptional()
  pickUpLocation!: string | null;

  @ApiProperty()
  recVendors!: number;

  @ApiProperty()
  lineItems!: number;

  @ApiPropertyOptional()
  deadlineRange!: string | null;

  @ApiProperty()
  totalRequestedQty!: number;

  @ApiProperty()
  createdDate!: string;

  @ApiProperty()
  createdBy!: string;

  @ApiPropertyOptional({ enum: ApprovalStatus })
  approvalStatus!: ApprovalStatus | null;

  @ApiPropertyOptional()
  approvedBy!: string | null;

  @ApiPropertyOptional()
  lastModifiedBy!: string | null;

  @ApiPropertyOptional()
  contractorName!: string | null;

  @ApiPropertyOptional()
  vendorName!: string | null;

  @ApiPropertyOptional()
  totalAmount!: number | null;

  @ApiPropertyOptional({ enum: PoSourceOfCreation })
  sourceOfCreation!: PoSourceOfCreation | null;

  @ApiPropertyOptional({ enum: PoPriority })
  priority!: PoPriority | null;

  @ApiPropertyOptional()
  paymentTermsDays!: number | null;

  @ApiPropertyOptional()
  lineItemsDelivered!: number | null;

  @ApiPropertyOptional()
  quantityDelivered!: number | null;

  @ApiPropertyOptional()
  linkedRfqAvgPrice!: number | null;

  @ApiPropertyOptional()
  attachmentsCount!: number | null;

  @ApiPropertyOptional()
  hasMessages!: boolean | null;
}

export class ValidateItemLineDto {
  @IsString()
  @IsOptional()
  materialId?: string;

  @IsString()
  @IsOptional()
  materialName?: string;

  @IsInt()
  @Min(1)
  quantity!: number;
}

export class ValidatePoItemsDto {
  @IsUUID()
  projectId!: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ValidateItemLineDto)
  lineItems!: ValidateItemLineDto[];
}

export class PoLineItemResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  lineNumber!: number;

  @ApiProperty()
  materialId!: string;

  @ApiPropertyOptional()
  materialName!: string | null;

  @ApiPropertyOptional()
  materialCode!: string | null;

  /** Internal ID (`FT-000123`) of the Master Catalogue item; null for a free-text line or a private material. */
  @ApiPropertyOptional()
  internalId?: string | null;

  /** Company Code of a company's private material; null for a Master Catalogue item or a free-text line. */
  @ApiPropertyOptional()
  companyCode?: string | null;

  @ApiPropertyOptional()
  description!: string | null;

  @ApiProperty()
  quantityOrdered!: number;

  @ApiProperty()
  quantityDelivered!: number;

  @ApiProperty()
  unitOfMeasure!: string;

  @ApiProperty()
  unitPrice!: number;

  @ApiProperty()
  lineTotal!: number;

  @ApiPropertyOptional()
  costCode!: string | null;

  @ApiPropertyOptional()
  upc!: string | null;

  @ApiPropertyOptional()
  manufacturerPartNumber!: string | null;

  @ApiPropertyOptional()
  taxCode!: string | null;

  @ApiPropertyOptional()
  expectedDeliveryDate!: string | null;

  @ApiPropertyOptional()
  deliveryTime!: string | null;

  @ApiPropertyOptional({ description: 'Catalogue image of the linked material' })
  imageUrl?: string | null;

  @ApiPropertyOptional()
  deliveryLocationId!: string | null;

  @ApiPropertyOptional()
  notes!: string | null;

  @ApiPropertyOptional()
  pickUp!: boolean;
}

export class PoDocumentResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty()
  fileId!: string;

  @ApiProperty()
  uploadedBy!: string;

  @ApiProperty()
  uploadedAt!: string;
}

export class PoResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  projectName!: string;

  @ApiProperty()
  projectId!: string;

  @ApiProperty({ enum: PoStatus })
  status!: PoStatus;

  @ApiProperty({ enum: PoType })
  poType!: PoType;

  @ApiProperty()
  revision!: number;

  @ApiProperty()
  pickUp!: boolean;

  @ApiPropertyOptional()
  deliveryLocationId!: string | null;

  @ApiPropertyOptional()
  pickUpLocation!: string | null;

  @ApiPropertyOptional({ enum: PickUpTimeExpectation })
  pickUpTimeExpectation!: PickUpTimeExpectation | null;

  @ApiPropertyOptional()
  pickUpPersonName!: string | null;

  @ApiPropertyOptional()
  pickUpPersonPhone!: string | null;

  @ApiPropertyOptional({ description: 'Shipping cost, counted in totalAmount (FOR-424).' })
  shippingAmount!: number | null;

  @ApiPropertyOptional()
  totalAmount!: number | null;

  @ApiProperty()
  lineItemCount!: number;

  @ApiPropertyOptional()
  deadlineStart!: string | null;

  @ApiPropertyOptional()
  deadlineEnd!: string | null;

  @ApiPropertyOptional()
  paymentTermsDays!: number | null;

  @ApiPropertyOptional()
  message!: string | null;

  @ApiPropertyOptional()
  termsAndConditions!: string | null;

  @ApiPropertyOptional()
  deliveryResponsibleName!: string | null;

  @ApiPropertyOptional()
  deliveryResponsibleEmail!: string | null;

  @ApiPropertyOptional({ enum: ApprovalStatus })
  approvalStatus!: ApprovalStatus | null;

  @ApiPropertyOptional()
  approvedBy!: { id: string; name: string } | null;

  @ApiPropertyOptional({ enum: PoSourceOfCreation })
  sourceOfCreation!: PoSourceOfCreation | null;

  @ApiProperty()
  createdBy!: { id: string; name: string };

  @ApiProperty()
  vendor!: { id: string; name: string };

  @ApiProperty()
  createdAt!: string;

  @ApiProperty()
  updatedAt!: string;
}

export class PaginatedPosResponseDto {
  @ApiProperty({ type: [PoListItemDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PoListItemDto)
  items!: PoListItemDto[];

  @ApiProperty({ type: PaginationMetaDto })
  @ValidateNested()
  @Type(() => PaginationMetaDto)
  meta!: PaginationMetaDto;
}
