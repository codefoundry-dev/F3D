import {
  Body,
  Controller,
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

import { SupplierDirectoryImportService } from './supplier-directory-import.service';

/** A supplier list is a small file. */
const FILE_OPTIONS = { limits: { fileSize: 5 * 1024 * 1024 } };

/**
 * Supplier directory import (FOR-419). The file is sent three times: to read
 * its columns, to see what the import would do, and to do it. Nothing is kept
 * between the calls, and only the last one saves anything.
 */
@ApiTags('vendors')
@ApiBearerAuth()
@Controller('vendors/import')
export class SupplierDirectoryImportController {
  constructor(private readonly service: SupplierDirectoryImportService) {}

  @Post('preview')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(FileInterceptor('file', FILE_OPTIONS))
  @RequirePermissions('vendor.import')
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: "Read a supplier list's columns and suggest a mapping" })
  @ApiResponse({ status: 200, description: 'Headers, sample rows and a suggested mapping' })
  @ApiResponse({ status: 400, description: 'No file, or a file that cannot be read' })
  preview(@UploadedFile() file: Express.Multer.File, @CurrentUser() user: AuthenticatedUser) {
    return this.service.preview(file, user);
  }

  @Post('review')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(FileInterceptor('file', FILE_OPTIONS))
  @RequirePermissions('vendor.import')
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Show what importing the file would create. Saves nothing.' })
  @ApiResponse({ status: 200, description: 'The vendors, branches and contacts, and skipped rows' })
  @ApiResponse({ status: 400, description: 'Unreadable file or invalid mapping' })
  review(
    @UploadedFile() file: Express.Multer.File,
    @Body() body: { mapping?: string } | undefined,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.review(file, String(body?.mapping ?? ''), user);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @UseInterceptors(FileInterceptor('file', FILE_OPTIONS))
  @RequirePermissions('vendor.import')
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: "Import the file into the company's own vendors. Sends no emails." })
  @ApiResponse({ status: 201, description: 'What was created, and the skipped rows' })
  @ApiResponse({ status: 400, description: 'Unreadable file or invalid mapping' })
  @ApiResponse({ status: 409, description: 'The vendors changed while saving; nothing was saved' })
  run(
    @UploadedFile() file: Express.Multer.File,
    @Body() body: { mapping?: string } | undefined,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.run(file, String(body?.mapping ?? ''), user);
  }
}
