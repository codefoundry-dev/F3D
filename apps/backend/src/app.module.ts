import { randomUUID } from 'crypto';

import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerModule, ThrottlerGuard } from '@nestjs/throttler';
import { ClsModule } from 'nestjs-cls';

import { GlobalExceptionFilter } from './common/filters/global-exception.filter';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard';
import { LoggingInterceptor } from './common/interceptors/logging.interceptor';
import { TransformInterceptor } from './common/interceptors/transform.interceptor';
import { WinstonLoggerModule } from './common/logger/winston.logger';
import { PermissionsGuard, PermissionsModule } from './common/permissions';
import { AccessTokenGuard } from './modules/access-tokens/access-token.guard';
import { AccessTokensModule } from './modules/access-tokens/access-tokens.module';
import { AuditModule } from './modules/audit/audit.module';
import { AuthModule } from './modules/auth/auth.module';
import { BomsModule } from './modules/boms/boms.module';
import { BulkOrdersModule } from './modules/bulk-orders/bulk-orders.module';
import { ClientErrorsModule } from './modules/client-errors/client-errors.module';
import { CompaniesModule } from './modules/companies/companies.module';
import { DashboardModule } from './modules/dashboard/dashboard.module';
import { DeliveriesModule } from './modules/deliveries/deliveries.module';
import { DocIntelligenceModule } from './modules/doc-intelligence/doc-intelligence.module';
import { EmailLogModule } from './modules/email-log/email-log.module';
import { GeminiModule } from './modules/gemini/gemini.module';
import { GoogleModule } from './modules/google/google.module';
import { HealthModule } from './modules/health/health.module';
import { InventoryModule } from './modules/inventory/inventory.module';
import { InvoicesModule } from './modules/invoices/invoices.module';
import { MaterialListsModule } from './modules/material-lists/material-lists.module';
import { MaterialRequestsModule } from './modules/material-requests/material-requests.module';
import { MaterialsModule } from './modules/materials/materials.module';
import { MessagesModule } from './modules/messages/messages.module';
import { NotificationFeedModule } from './modules/notification-feed/notification-feed.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { PriceBooksModule } from './modules/price-books/price-books.module';
import { ProcurementRemindersModule } from './modules/procurement-reminders/procurement-reminders.module';
import { ProjectsModule } from './modules/projects/projects.module';
import { PurchaseOrdersModule } from './modules/purchase-orders/purchase-orders.module';
import { RfqsModule } from './modules/rfqs/rfqs.module';
import { RolesModule } from './modules/roles/roles.module';
import { StorageModule } from './modules/storage/storage.module';
import { UsersModule } from './modules/users/users.module';
import { VendorsModule } from './modules/vendors/vendors.module';
import { ViewsModule } from './modules/views/views.module';
import { PrismaModule } from './prisma/prisma.module';

@Module({
  imports: [
    // ── Configuration (global) ──────────────────────────────────────────────
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['.env', '.env.local'],
      cache: true,
    }),

    // ── Correlation IDs (nestjs-cls) ────────────────────────────────────────
    ClsModule.forRoot({
      global: true,
      middleware: {
        mount: true,
        generateId: true,
        idGenerator: (req: { headers: Record<string, string | undefined> }) =>
          req.headers['x-request-id'] ?? randomUUID(),
      },
    }),

    // ── Rate limiting ───────────────────────────────────────────────────────
    ThrottlerModule.forRoot([
      {
        name: 'default',
        ttl: 60_000, // 1 minute
        limit: 100,
      },
    ]),

    // ── Scheduled jobs (payment due / overdue reminders) ────────────────────
    ScheduleModule.forRoot(),

    // ── Database ────────────────────────────────────────────────────────────
    PrismaModule,

    // ── Permissions (global guard + bootstrap) ─────────────────────────────
    PermissionsModule,

    // ── Logger ─────────────────────────────────────────────────────────────
    WinstonLoggerModule,

    // ── Domain modules ──────────────────────────────────────────────────────
    NotificationsModule,
    NotificationFeedModule,
    EmailLogModule,
    AuditModule,
    AccessTokensModule,
    AuthModule,
    UsersModule,
    CompaniesModule,
    GoogleModule,
    GeminiModule,
    DocIntelligenceModule,
    ProjectsModule,
    BomsModule,
    RfqsModule,
    PurchaseOrdersModule,
    MaterialRequestsModule,
    RolesModule,
    BulkOrdersModule,
    InvoicesModule,
    ProcurementRemindersModule,
    InventoryModule,
    DeliveriesModule,
    MaterialsModule,
    PriceBooksModule,
    MaterialListsModule,
    DashboardModule,
    StorageModule,
    VendorsModule,
    MessagesModule,
    ViewsModule,
    ClientErrorsModule,
    HealthModule,
  ],
  providers: [
    // ── Global exception filter ─────────────────────────────────────────────
    {
      provide: APP_FILTER,
      useClass: GlobalExceptionFilter,
    },

    // ── Global interceptors (order matters: logging first, then transform) ──
    {
      provide: APP_INTERCEPTOR,
      useClass: LoggingInterceptor,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: TransformInterceptor,
    },

    // ── Global guards (throttler → jwt → access-token → permissions) ────────
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
    {
      provide: APP_GUARD,
      useClass: JwtAuthGuard,
    },
    {
      provide: APP_GUARD,
      useClass: AccessTokenGuard,
    },
    {
      provide: APP_GUARD,
      useClass: PermissionsGuard,
    },
  ],
})
export class AppModule {}
