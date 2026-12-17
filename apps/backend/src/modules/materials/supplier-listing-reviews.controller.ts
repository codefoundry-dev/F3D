import {
  AttachReviewedListingDto,
  CatalogueItemMergeQueryDto,
  CreateItemForListingDto,
  ListingPackDto,
  SupplierListingReviewQueryDto,
} from '@forethread/shared-types';
import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';

import { AuthenticatedUser, CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../common/permissions';

import { CatalogueItemMergesService } from './catalogue-item-merges.service';
import { SupplierListingReviewsService } from './supplier-listing-reviews.service';

/**
 * The match review queue (FOR-415). Super admin only. The listings a match run
 * held, and the decisions a person makes on them.
 */
@ApiTags('Supplier Listing Reviews')
@ApiBearerAuth()
@Controller('supplier-listing-reviews')
export class SupplierListingReviewsController {
  constructor(private readonly service: SupplierListingReviewsService) {}

  @Get()
  @RequirePermissions('material.listSupplierListings')
  @ApiOperation({ summary: 'Listings waiting for a person, with their candidate items' })
  async queue(
    @Query() query: SupplierListingReviewQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.queue(query, user);
  }

  @Post(':id/attach')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('material.manageSupplierListings')
  @ApiOperation({ summary: 'Confirm a candidate, or attach the listing to another item' })
  @ApiResponse({ status: 404, description: 'Listing or item not found' })
  @ApiResponse({ status: 409, description: 'Already attached, or the item lists this supplier' })
  async attach(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AttachReviewedListingDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.attach(id, dto, user);
  }

  @Post(':id/new-item')
  @RequirePermissions('material.manageSupplierListings')
  @ApiOperation({ summary: 'Make the listing a new Catalogue Item' })
  @ApiResponse({ status: 409, description: 'The listing is already attached' })
  async createItem(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateItemForListingDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.createItem(id, dto, user);
  }

  @Post(':id/reject')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('material.manageSupplierListings')
  @ApiOperation({ summary: 'None of the candidates is this listing’s item' })
  @ApiResponse({ status: 409, description: 'The listing is already attached' })
  async reject(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.service.reject(id, user);
  }

  @Post(':id/pack')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('material.manageSupplierListings')
  @ApiOperation({ summary: 'Confirm, correct or dismiss a suggested pack quantity' })
  @ApiResponse({ status: 409, description: 'The listing is not attached to an item' })
  async setPack(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ListingPackDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.setPack(id, dto, user);
  }
}

/** Merging two Catalogue Items into one (FOR-415). Super admin only. */
@ApiTags('Catalogue Item Merges')
@ApiBearerAuth()
@Controller('catalogue-item-merges')
export class CatalogueItemMergesController {
  constructor(private readonly service: CatalogueItemMergesService) {}

  @Get('preview')
  @RequirePermissions('material.update')
  @ApiOperation({ summary: 'What a merge would move, and anything that stops it' })
  async preview(
    @Query() query: CatalogueItemMergeQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.preview(query, user);
  }

  @Post()
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('material.update')
  @ApiOperation({ summary: 'Merge one Catalogue Item into another' })
  @ApiResponse({ status: 409, description: 'The two items cannot be merged' })
  async merge(@Body() dto: CatalogueItemMergeQueryDto, @CurrentUser() user: AuthenticatedUser) {
    return this.service.merge(dto, user);
  }
}
