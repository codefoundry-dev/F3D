import {
  BasePaginationQueryDto,
  PRICE_BOOK_DELETE_ROWS_MAX,
  PRICE_BOOK_ROW_VIEWS,
  type PriceBookRowView,
} from '@forethread/shared-types';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';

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
