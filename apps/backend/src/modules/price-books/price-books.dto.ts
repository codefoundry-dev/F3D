import {
  BasePaginationQueryDto,
  PRICE_BOOK_ROW_VIEWS,
  type PriceBookRowView,
} from '@forethread/shared-types';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';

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
