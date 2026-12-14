import { Module } from '@nestjs/common';
import { MulterModule } from '@nestjs/platform-express';
import * as multer from 'multer';

import { AccessTokensModule } from '../access-tokens/access-tokens.module';
import { AuditModule } from '../audit/audit.module';
import { DocIntelligenceModule } from '../doc-intelligence/doc-intelligence.module';
import { ExportModule } from '../export/export.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { PriceBooksModule } from '../price-books/price-books.module';
import { StorageModule } from '../storage/storage.module';

import { QuoteResponseService } from './quote-response.service';
import { RfqAvailabilityService } from './rfq-availability.service';
import { RfqExportService } from './rfq-export.service';
import { RfqPriceBookService } from './rfq-price-book.service';
import { RfqVisibilityService } from './rfq-visibility.service';
import { RfqsController } from './rfqs.controller';
import { RfqsService } from './rfqs.service';

@Module({
  imports: [
    ExportModule,
    StorageModule,
    AuditModule,
    NotificationsModule,
    AccessTokensModule,
    DocIntelligenceModule,
    PriceBooksModule,
    MulterModule.register({ storage: multer.memoryStorage() }),
  ],
  controllers: [RfqsController],
  providers: [
    RfqsService,
    RfqExportService,
    QuoteResponseService,
    RfqAvailabilityService,
    RfqVisibilityService,
    RfqPriceBookService,
  ],
  exports: [RfqsService, QuoteResponseService, RfqAvailabilityService],
})
export class RfqsModule {}
