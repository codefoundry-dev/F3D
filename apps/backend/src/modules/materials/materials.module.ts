import { Module } from '@nestjs/common';
import { MulterModule } from '@nestjs/platform-express';
import * as multer from 'multer';

import { AuditModule } from '../audit/audit.module';
import { GeminiModule } from '../gemini/gemini.module';
import { NotificationsModule } from '../notifications/notifications.module';

import { CatalogueItemAlternativesService } from './catalogue-item-alternatives.service';
import { CatalogueItemMergesService } from './catalogue-item-merges.service';
import { MaterialAttributeValuesService } from './material-attribute-values.service';
import { MaterialCategoriesService } from './material-categories.service';
import { MaterialStatusService } from './material-status.service';
import { MaterialsController } from './materials.controller';
import { MaterialsService } from './materials.service';
import { SupplierListingLoadsController } from './supplier-listing-loads.controller';
import { SupplierListingLoadsService } from './supplier-listing-loads.service';
import { SupplierListingMatchesController } from './supplier-listing-matches.controller';
import { SupplierListingMatchesService } from './supplier-listing-matches.service';
import {
  CatalogueItemMergesController,
  SupplierListingReviewsController,
} from './supplier-listing-reviews.controller';
import { SupplierListingReviewsService } from './supplier-listing-reviews.service';
import { SupplierListingsService } from './supplier-listings.service';

@Module({
  imports: [
    NotificationsModule,
    GeminiModule,
    AuditModule,
    MulterModule.register({ storage: multer.memoryStorage() }),
  ],
  controllers: [
    MaterialsController,
    SupplierListingLoadsController,
    SupplierListingMatchesController,
    SupplierListingReviewsController,
    CatalogueItemMergesController,
  ],
  providers: [
    MaterialsService,
    MaterialStatusService,
    MaterialCategoriesService,
    SupplierListingsService,
    SupplierListingLoadsService,
    SupplierListingMatchesService,
    SupplierListingReviewsService,
    CatalogueItemMergesService,
    CatalogueItemAlternativesService,
    MaterialAttributeValuesService,
  ],
  exports: [MaterialsService, SupplierListingsService],
})
export class MaterialsModule {}
