import { StartSupplierListingMatchRunDto } from '@forethread/shared-types';
import { Body, Controller, Get, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';

import { AuthenticatedUser, CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../common/permissions';

import { SupplierListingMatchesService } from './supplier-listing-matches.service';

/**
 * Matching unmatched Supplier Listings to Catalogue Items (FOR-414). Super
 * admin only. A run is started here and finishes in the background; read the
 * overview again for its report.
 */
@ApiTags('Supplier Listing Matches')
@ApiBearerAuth()
@Controller('supplier-listing-matches')
export class SupplierListingMatchesController {
  constructor(private readonly service: SupplierListingMatchesService) {}

  @Get()
  @RequirePermissions('material.listSupplierListings')
  @ApiOperation({ summary: 'Recent match runs and the listings still waiting' })
  @ApiResponse({ status: 200, description: 'Recent runs, newest first, and what is unmatched' })
  async overview(@CurrentUser() user: AuthenticatedUser) {
    return this.service.overview(user);
  }

  @Post()
  @HttpCode(HttpStatus.ACCEPTED)
  @RequirePermissions('material.manageSupplierListings')
  @ApiOperation({ summary: 'Start a match run' })
  @ApiResponse({ status: 202, description: 'The run, still under way' })
  @ApiResponse({ status: 404, description: 'Supplier not found' })
  @ApiResponse({ status: 409, description: 'A run is already under way' })
  async start(
    @Body() dto: StartSupplierListingMatchRunDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.start(dto, user);
  }
}
