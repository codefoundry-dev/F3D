import { Module } from '@nestjs/common';
import { MulterModule } from '@nestjs/platform-express';
import * as multer from 'multer';

import { NotificationsModule } from '../notifications/notifications.module';

import { MaterialCategoriesService } from './material-categories.service';
import { MaterialStatusService } from './material-status.service';
import { MaterialsController } from './materials.controller';
import { MaterialsService } from './materials.service';
import { SupplierListingLoadsController } from './supplier-listing-loads.controller';
import { SupplierListingLoadsService } from './supplier-listing-loads.service';
import { SupplierListingsService } from './supplier-listings.service';

@Module({
  imports: [NotificationsModule, MulterModule.register({ storage: multer.memoryStorage() })],
  controllers: [MaterialsController, SupplierListingLoadsController],
  providers: [
    MaterialsService,
    MaterialStatusService,
    MaterialCategoriesService,
    SupplierListingsService,
    SupplierListingLoadsService,
  ],
  exports: [MaterialsService, SupplierListingsService],
})
export class MaterialsModule {}
