import { Module } from '@nestjs/common';

import { PrismaModule } from '../../prisma/prisma.module';

import { PriceBookPricesService } from './price-book-prices.service';
import { PriceBooksController } from './price-books.controller';
import { PriceBooksService } from './price-books.service';

@Module({
  imports: [PrismaModule],
  controllers: [PriceBooksController],
  providers: [PriceBooksService, PriceBookPricesService],
  exports: [PriceBooksService, PriceBookPricesService],
})
export class PriceBooksModule {}
