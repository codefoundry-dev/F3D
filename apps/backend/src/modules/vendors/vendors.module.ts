import { Module } from '@nestjs/common';

import { PrismaModule } from '../../prisma/prisma.module';
import { AuditModule } from '../audit/audit.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { StorageModule } from '../storage/storage.module';

import { VendorBranchesService } from './vendor-branches.service';
import { VendorInviteService } from './vendor-invite.service';
import { VendorUserInviteService } from './vendor-user-invite.service';
import { VendorsController } from './vendors.controller';
import { VendorsService } from './vendors.service';

@Module({
  imports: [PrismaModule, NotificationsModule, AuditModule, StorageModule],
  controllers: [VendorsController],
  providers: [VendorsService, VendorInviteService, VendorUserInviteService, VendorBranchesService],
  exports: [VendorsService, VendorInviteService, VendorUserInviteService, VendorBranchesService],
})
export class VendorsModule {}
