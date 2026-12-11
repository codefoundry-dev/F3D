import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';

import { AuthenticatedUser, CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../common/permissions';

import { SupplierListingLoadsService } from './supplier-listing-loads.service';

/**
 * Loading a supplier's products into Supplier Listings (FOR-413). Super admin
 * only. The file is sent twice: once to see its columns, once to load it with
 * the chosen mapping. Nothing is kept between the two calls.
 */
@ApiTags('Supplier Listing Loads')
@ApiBearerAuth()
@Controller('supplier-listing-loads')
export class SupplierListingLoadsController {
  constructor(private readonly service: SupplierListingLoadsService) {}

  @Get()
  @RequirePermissions('material.listSupplierListings')
  @ApiOperation({ summary: "Recent load runs and each supplier's listing counts" })
  @ApiResponse({ status: 200, description: 'Recent runs, newest first, and listing counts' })
  async overview(@CurrentUser() user: AuthenticatedUser) {
    return this.service.overview(user);
  }

  @Post('preview')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(FileInterceptor('file'))
  @RequirePermissions('material.manageSupplierListings')
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: "Read a supplier file's columns and suggest a mapping" })
  @ApiResponse({ status: 200, description: 'Headers, sample rows and a suggested mapping' })
  @ApiResponse({ status: 400, description: 'No file, or a file that cannot be read' })
  async preview(@UploadedFile() file: Express.Multer.File, @CurrentUser() user: AuthenticatedUser) {
    return this.service.preview(file, user);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @UseInterceptors(FileInterceptor('file'))
  @RequirePermissions('material.manageSupplierListings')
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: "Load a supplier's file into Supplier Listings" })
  @ApiResponse({ status: 201, description: 'The run and its report' })
  @ApiResponse({ status: 400, description: 'Unreadable file or invalid mapping' })
  @ApiResponse({ status: 404, description: 'Supplier not found' })
  async run(
    @UploadedFile() file: Express.Multer.File,
    @Body() body: { supplierId?: string; source?: string; mapping?: string } | undefined,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.run(
      file,
      {
        supplierId: String(body?.supplierId ?? ''),
        source: String(body?.source ?? ''),
        mapping: String(body?.mapping ?? ''),
      },
      user,
    );
  }
}
