import {
  BasePaginationQueryDto,
  PRICE_BOOK_DELETE_ROWS_MAX,
  PRICE_BOOK_LOOKUP_MAX_ITEMS,
  PRICE_BOOK_LOOKUP_MAX_TARGETS,
  PRICE_BOOK_ROW_VIEWS,
  type PriceBookLookupInput,
  type PriceBookLookupTarget,
  type PriceBookRowView,
} from '@forethread/shared-types';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  ValidateNested,
} from 'class-validator';

/** A vendor, and the branch where one was chosen, to price lines for (FOR-422). */
export class PriceBookLookupTargetDto implements PriceBookLookupTarget {
  @ApiProperty()
  @IsUUID()
  vendorId!: string;

  @ApiPropertyOptional({ nullable: true })
  @IsUUID()
  @IsOptional()
  branchId?: string | null;
}

/** The Price Book prices of some Catalogue Items, from one or more vendors. */
export class PriceBookLookupDto implements PriceBookLookupInput {
  @ApiProperty({ type: [PriceBookLookupTargetDto] })
  @IsArray()
  @ArrayMaxSize(PRICE_BOOK_LOOKUP_MAX_TARGETS)
  @ValidateNested({ each: true })
  @Type(() => PriceBookLookupTargetDto)
  targets!: PriceBookLookupTargetDto[];

  @ApiProperty({ type: [String] })
  @IsArray()
  @ArrayMaxSize(PRICE_BOOK_LOOKUP_MAX_ITEMS)
  @IsString({ each: true })
  @MaxLength(64, { each: true })
  materialIds!: string[];
}

/** Which rows of a Price Book to list, and a search over them. */
export class PriceBookRowsQueryDto extends BasePaginationQueryDto {
  @ApiPropertyOptional({ enum: PRICE_BOOK_ROW_VIEWS, default: 'ALL' })
  @IsIn(PRICE_BOOK_ROW_VIEWS)
  @IsOptional()
  view?: PriceBookRowView;

  /** Matches the supplier's code, the item's Internal ID or the item's name. */
  @ApiPropertyOptional()
  @IsString()
  @MaxLength(200)
  @IsOptional()
  search?: string;
}

/** The rows of one Price Book to delete by hand (FOR-421). */
export class PriceBookDeleteRowsDto {
  @ApiProperty({ type: [String], maxItems: PRICE_BOOK_DELETE_ROWS_MAX })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(PRICE_BOOK_DELETE_ROWS_MAX)
  @IsUUID(undefined, { each: true })
  rowIds!: string[];
}
