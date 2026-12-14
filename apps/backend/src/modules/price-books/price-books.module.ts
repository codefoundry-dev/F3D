import { Module } from '@nestjs/common';

import { PrismaModule } from '../../prisma/prisma.module';

import { PriceBooksController } from './price-books.controller';
import { PriceBooksService } from './price-books.service';

@Module({
  imports: [PrismaModule],
  controllers: [PriceBooksController],
  providers: [PriceBooksService],
  exports: [PriceBooksService],
})
export class PriceBooksModule {}
