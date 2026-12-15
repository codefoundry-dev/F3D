import { SUGGESTED_ALTERNATIVES_LOOKUP_MAX_ITEMS } from '@forethread/shared-types';
import { ApiProperty } from '@nestjs/swagger';
import { ArrayMaxSize, IsArray, IsString, MaxLength } from 'class-validator';

/** The catalogue items to find Suggested Alternatives for (FOR-416). */
export class SuggestedAlternativesLookupDto {
  @ApiProperty({ type: [String] })
  @IsArray()
  @ArrayMaxSize(SUGGESTED_ALTERNATIVES_LOOKUP_MAX_ITEMS)
  @IsString({ each: true })
  @MaxLength(64, { each: true })
  materialIds!: string[];
}
