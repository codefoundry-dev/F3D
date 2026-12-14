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
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';

import { AuthenticatedUser, CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../common/permissions';

import { PriceBookPricesService } from './price-book-prices.service';
import { PriceBookLookupDto, PriceBookRowsQueryDto } from './price-books.dto';
import { PriceBooksService } from './price-books.service';

/**
 * Price Books (FOR-420): a company's prices from one vendor, and one branch
 * where the vendor has them, imported from the supplier's CSV price list.
 * Every route reads and writes the caller's own company's books only.
 *
 * The file is sent twice: once to see its columns, once to import it with the
 * chosen mapping. Nothing is kept between the two calls.
 */
@ApiTags('Price Books')
@ApiBearerAuth()
@Controller('price-books')
export class PriceBooksController {
  constructor(
    private readonly service: PriceBooksService,
    private readonly prices: PriceBookPricesService,
  ) {}

  @Get()
  @RequirePermissions('vendor.priceBook.manage')
  @ApiOperation({ summary: "The caller's company's Price Books, with row counts" })
  @ApiResponse({ status: 200, description: 'Price Books by vendor and branch' })
  async list(@CurrentUser() user: AuthenticatedUser) {
    return this.service.list(user);
  }

  @Post('file-preview')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(FileInterceptor('file'))
  @RequirePermissions('vendor.priceBook.manage')
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: "Read a price list's columns and suggest a mapping" })
  @ApiResponse({ status: 200, description: 'Headers, sample rows and a suggested mapping' })
  @ApiResponse({ status: 400, description: 'No file, or a file that is not a readable CSV' })
  previewFile(@UploadedFile() file: Express.Multer.File, @CurrentUser() user: AuthenticatedUser) {
    return this.service.previewFile(file, user);
  }

  @Post('imports')
  @HttpCode(HttpStatus.CREATED)
  @UseInterceptors(FileInterceptor('file'))
  @RequirePermissions('vendor.priceBook.manage')
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: "Import a vendor's price list into the company's Price Book" })
  @ApiResponse({ status: 201, description: 'The import and its report' })
  @ApiResponse({ status: 400, description: 'Unreadable file, invalid mapping, vendor or branch' })
  @ApiResponse({ status: 404, description: 'Branch not found' })
  async importFile(
    @UploadedFile() file: Express.Multer.File,
    @Body() body: { vendorId?: string; branchId?: string; mapping?: string } | undefined,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.importFile(
      file,
      {
        vendorId: String(body?.vendorId ?? ''),
        branchId: String(body?.branchId ?? ''),
        mapping: String(body?.mapping ?? ''),
      },
      user,
    );
  }

  /**
   * Prices for RFQ and PO lines (FOR-422). Open to anyone who can raise a PO
   * or an RFQ, which the service checks: a route permission would need both.
   */
  @Post('line-prices')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Price-book prices of catalogue items, per vendor and branch' })
  @ApiResponse({ status: 200, description: 'Per vendor: each item priced, or why it is not' })
  @ApiResponse({ status: 403, description: 'Cannot raise POs or RFQs' })
  async linePrices(@Body() body: PriceBookLookupDto, @CurrentUser() user: AuthenticatedUser) {
    return this.prices.lookup(body, user);
  }

  @Get(':id')
  @RequirePermissions('vendor.priceBook.manage')
  @ApiOperation({ summary: 'One Price Book, with its counts and last import' })
  @ApiResponse({ status: 200, description: 'The Price Book' })
  @ApiResponse({ status: 404, description: "Not found, or another company's" })
  async get(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.service.get(id, user);
  }

  @Get(':id/rows')
  @RequirePermissions('vendor.priceBook.manage')
  @ApiOperation({ summary: "A page of a Price Book's rows: all, matched or unmatched" })
  @ApiResponse({ status: 200, description: 'Rows, page meta and counts' })
  @ApiResponse({ status: 404, description: "Not found, or another company's" })
  async rows(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: PriceBookRowsQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.rows(id, query, user);
  }
}
