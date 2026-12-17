import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';

export class ReportClientErrorDto {
  @ApiProperty({ description: 'Page path, with link tokens and codes removed' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  page!: string;

  @ApiProperty({ description: 'What went wrong' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  message!: string;

  @ApiPropertyOptional({ description: 'Stack trace' })
  @IsOptional()
  @IsString()
  @MaxLength(8000)
  stack?: string;

  @ApiPropertyOptional({ description: 'Signed-in user, as claimed by the browser' })
  @IsOptional()
  @IsUUID()
  userId?: string;
}
