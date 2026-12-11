import { Module } from '@nestjs/common';

import { NotificationsModule } from '../notifications/notifications.module';

import { MaterialCategoriesService } from './material-categories.service';
import { MaterialStatusService } from './material-status.service';
import { MaterialsController } from './materials.controller';
import { MaterialsService } from './materials.service';
import { SupplierListingsService } from './supplier-listings.service';

@Module({
  imports: [NotificationsModule],
  controllers: [MaterialsController],
  providers: [
    MaterialsService,
    MaterialStatusService,
    MaterialCategoriesService,
    SupplierListingsService,
  ],
  exports: [MaterialsService, SupplierListingsService],
})
export class MaterialsModule {}
