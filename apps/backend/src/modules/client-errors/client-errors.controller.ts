import { Body, Controller, Headers, HttpCode, HttpStatus, Logger, Post } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';

import { Public } from '../../common/decorators/public.decorator';

import { ReportClientErrorDto } from './client-errors.dto';

/**
 * Records each time the web app shows its error screen (FOR-431). Public because
 * guest-link pages can crash too, so every field is an unverified claim: it is
 * only ever logged.
 */
@ApiTags('client-errors')
@Controller('client-errors')
export class ClientErrorsController {
  private readonly logger = new Logger('ClientError');

  @Public()
  @Post()
  @HttpCode(HttpStatus.NO_CONTENT)
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @ApiOperation({ summary: 'Log an error screen shown in the web app' })
  @ApiResponse({ status: 204, description: 'Report logged' })
  report(@Body() dto: ReportClientErrorDto, @Headers('user-agent') userAgent?: string): void {
    // JSON keeps the report on one log line, so its text cannot forge other entries.
    this.logger.error(JSON.stringify({ ...dto, userAgent: userAgent?.slice(0, 300) }));
  }
}
