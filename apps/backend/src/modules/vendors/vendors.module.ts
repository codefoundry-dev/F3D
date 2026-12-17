import { Module } from '@nestjs/common';

import { PrismaModule } from '../../prisma/prisma.module';
import { AuditModule } from '../audit/audit.module';
import { GeminiModule } from '../gemini/gemini.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { StorageModule } from '../storage/storage.module';

import { SupplierDirectoryImportController } from './supplier-directory-import.controller';
import { SupplierDirectoryImportService } from './supplier-directory-import.service';
import { VendorBranchesService } from './vendor-branches.service';
import { VendorInviteService } from './vendor-invite.service';
import { VendorUserInviteService } from './vendor-user-invite.service';
import { VendorsController } from './vendors.controller';
import { VendorsService } from './vendors.service';

@Module({
  imports: [PrismaModule, NotificationsModule, AuditModule, StorageModule, GeminiModule],
  // The import controller comes first: its literal "vendors/import" paths must
  // not be read as a vendor id by the "vendors/:id/..." routes.
  controllers: [SupplierDirectoryImportController, VendorsController],
  providers: [
    VendorsService,
    VendorInviteService,
    VendorUserInviteService,
    VendorBranchesService,
    SupplierDirectoryImportService,
  ],
  exports: [VendorsService, VendorInviteService, VendorUserInviteService, VendorBranchesService],
})
export class VendorsModule {}
