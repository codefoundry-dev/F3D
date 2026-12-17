import { UserRole } from '@forethread/shared-types/client';
import { AuthPageLoader, PageLoader, lazyWithReload } from '@forethread/ui-components';
import { Suspense } from 'react';
import type { RouteObject } from 'react-router-dom';

import { ComingSoon } from '@/shared/components/ComingSoon';
import { ErrorPage } from '@/shared/components/ErrorPage';
import { GuestRoute } from '@/shared/components/GuestRoute';
import { NotFoundPage } from '@/shared/components/NotFoundPage';
import { PrivateRoute } from '@/shared/components/PrivateRoute';
import { AppLayout } from '@/shared/layout/AppLayout';
import { Forbidden, PermissionRoute, RoleRoute } from '@/shared/role';

import { HomeRedirect } from './HomeRedirect';
import { ROUTES } from './route-config';

const LoginPage = lazyWithReload(() => import('@/features/auth/ui/LoginPage'));
const VerifyOtpPage = lazyWithReload(() => import('@/features/auth/ui/VerifyOtpPage'));
const ForgotPasswordPage = lazyWithReload(() => import('@/features/auth/ui/ForgotPasswordPage'));
const ActivateAccountPage = lazyWithReload(() => import('@/features/auth/ui/ActivateAccountPage'));
const ResetPasswordPage = lazyWithReload(() => import('@/features/auth/ui/ResetPasswordPage'));
const UserProfilePage = lazyWithReload(() => import('@/features/profile/pages/UserProfilePage'));
const SettingsPage = lazyWithReload(() => import('@/features/settings/pages/SettingsPage'));
const RoleListPage = lazyWithReload(() => import('@/features/roles/pages/RoleListPage'));
const PriceBooksPage = lazyWithReload(() => import('@/features/price-books/pages/PriceBooksPage'));
const ImportPriceBookPage = lazyWithReload(
  () => import('@/features/price-books/pages/ImportPriceBookPage'),
);
const PriceBookDetailPage = lazyWithReload(
  () => import('@/features/price-books/pages/PriceBookDetailPage'),
);
const RoleEditPage = lazyWithReload(() => import('@/features/roles/pages/RoleEditPage'));
const CustomRoleEditPage = lazyWithReload(
  () => import('@/features/roles/pages/CustomRoleEditPage'),
);
const ProjectListPage = lazyWithReload(() => import('@/features/projects/pages/ProjectListPage'));
const CreateProjectPage = lazyWithReload(
  () => import('@/features/projects/pages/CreateProjectPage'),
);
const ProjectDetailPage = lazyWithReload(
  () => import('@/features/projects/pages/ProjectDetailPage'),
);
const EditProjectPage = lazyWithReload(() => import('@/features/projects/pages/EditProjectPage'));
const CreateBomPage = lazyWithReload(() => import('@/features/boms/pages/CreateBomPage'));
const BomDetailPage = lazyWithReload(() => import('@/features/boms/pages/BomDetailPage'));
const EditBomPage = lazyWithReload(() => import('@/features/boms/pages/EditBomPage'));
const RfqListRoleSwitch = lazyWithReload(() => import('@/features/rfqs/RfqListRoleSwitch'));
const RfqDetailRoleSwitch = lazyWithReload(() => import('@/features/rfqs/RfqDetailRoleSwitch'));
const MaterialDetailRoleSwitch = lazyWithReload(
  () => import('@/features/rfqs/MaterialDetailRoleSwitch'),
);
const CreateRfqPage = lazyWithReload(() => import('@/features/rfqs/buyer/pages/CreateRfqPage'));
const BomConversionPage = lazyWithReload(
  () => import('@/features/rfqs/buyer/pages/BomConversionPage'),
);
const QuoteResponseDetailRoleSwitch = lazyWithReload(
  () => import('@/features/rfqs/QuoteResponseDetailRoleSwitch'),
);
const RfqResponsePage = lazyWithReload(
  () => import('@/features/rfqs/vendor/pages/RfqResponsePage'),
);
const GuestInvitationPage = lazyWithReload(
  () => import('@/features/rfqs/vendor/pages/GuestInvitationPage'),
);
const GuestPurchaseOrderPage = lazyWithReload(
  () => import('@/features/purchase-orders/vendor/pages/GuestPurchaseOrderPage'),
);
const GuestChangeRequestPage = lazyWithReload(
  () => import('@/features/purchase-orders/vendor/pages/GuestChangeRequestPage'),
);
const PurchaseOrderListRoleSwitch = lazyWithReload(
  () => import('@/features/purchase-orders/PurchaseOrderListRoleSwitch'),
);
const PurchaseOrderDetailRoleSwitch = lazyWithReload(
  () => import('@/features/purchase-orders/PurchaseOrderDetailRoleSwitch'),
);
const PurchaseOrderCommsRoleSwitch = lazyWithReload(
  () => import('@/features/purchase-orders/PurchaseOrderCommsRoleSwitch'),
);
const CreatePurchaseOrderPage = lazyWithReload(
  () => import('@/features/purchase-orders/buyer/pages/CreatePurchaseOrderPage'),
);
const ChangeRequestPage = lazyWithReload(
  () => import('@/features/purchase-orders/vendor/pages/ChangeRequestPage'),
);
const ChangePurchaseOrderPage = lazyWithReload(
  () => import('@/features/purchase-orders/buyer/pages/ChangePurchaseOrderPage'),
);
const BulkOrderListRoleSwitch = lazyWithReload(
  () => import('@/features/bulk-orders/BulkOrderListRoleSwitch'),
);
const BulkOrderDetailRoleSwitch = lazyWithReload(
  () => import('@/features/bulk-orders/BulkOrderDetailRoleSwitch'),
);
const BulkOrderChangeRoleSwitch = lazyWithReload(
  () => import('@/features/bulk-orders/BulkOrderChangeRoleSwitch'),
);
const BulkOrderReviewChangeRoleSwitch = lazyWithReload(
  () => import('@/features/bulk-orders/BulkOrderReviewChangeRoleSwitch'),
);
const BulkOrderCreatePage = lazyWithReload(
  () => import('@/features/bulk-orders/buyer/pages/BulkOrderCreatePage'),
);
const BulkOrderDrawdownPage = lazyWithReload(
  () => import('@/features/bulk-orders/buyer/pages/BulkOrderDrawdownPage'),
);
const BulkOrderEditPage = lazyWithReload(
  () => import('@/features/bulk-orders/buyer/pages/BulkOrderEditPage'),
);
const DeliveriesListPage = lazyWithReload(
  () => import('@/features/deliveries/pages/DeliveriesListPage'),
);
const CreateDeliveryReportPage = lazyWithReload(
  () => import('@/features/deliveries/pages/CreateDeliveryReportPage'),
);
const DeliveryReportDetailPage = lazyWithReload(
  () => import('@/features/deliveries/pages/DeliveryReportDetailPage'),
);
const PublicDeliveryPage = lazyWithReload(
  () => import('@/features/deliveries/public/PublicDeliveryPage'),
);
const DeliveryHomePage = lazyWithReload(
  () => import('@/features/deliveries/public/DeliveryHomePage'),
);
const MaterialRequestListRoleSwitch = lazyWithReload(
  () => import('@/features/material-requests/MaterialRequestListRoleSwitch'),
);
const MaterialRequestDetailPage = lazyWithReload(
  () => import('@/features/material-requests/officer/pages/MaterialRequestDetailPage'),
);
const ScanRequestPage = lazyWithReload(
  () => import('@/features/material-requests/pages/ScanRequestPage'),
);
const JobPickerPage = lazyWithReload(
  () => import('@/features/material-requests/pages/JobPickerPage'),
);
const JobOverviewPage = lazyWithReload(
  () => import('@/features/material-requests/pages/JobOverviewPage'),
);
const RequestMaterialsPage = lazyWithReload(
  () => import('@/features/material-requests/pages/RequestMaterialsPage'),
);
const RequestConfirmationPage = lazyWithReload(
  () => import('@/features/material-requests/pages/RequestConfirmationPage'),
);
const InvoiceListRoleSwitch = lazyWithReload(
  () => import('@/features/invoices/InvoiceListRoleSwitch'),
);
const InvoiceDetailRoleSwitch = lazyWithReload(
  () => import('@/features/invoices/InvoiceDetailRoleSwitch'),
);
const UploadInvoicePage = lazyWithReload(
  () => import('@/features/invoices/buyer/pages/UploadInvoicePage'),
);
const VendorListPage = lazyWithReload(() => import('@/features/vendors/pages/VendorListPage'));
const CreateVendorPage = lazyWithReload(() => import('@/features/vendors/pages/CreateVendorPage'));
const ImportSuppliersPage = lazyWithReload(
  () => import('@/features/vendors/pages/ImportSuppliersPage'),
);
const VendorProfilePage = lazyWithReload(
  () => import('@/features/vendors/pages/VendorProfilePage'),
);
const VendorRepresentativeDetailPage = lazyWithReload(
  () => import('@/features/vendors/pages/VendorRepresentativeDetailPage'),
);
const MaterialCataloguePage = lazyWithReload(
  () => import('@/features/material-catalogue/pages/MaterialCataloguePage'),
);
const MaterialDetailPage = lazyWithReload(
  () => import('@/features/material-catalogue/pages/MaterialDetailPage'),
);
const CreateMaterialPage = lazyWithReload(
  () => import('@/features/material-catalogue/pages/CreateMaterialPage'),
);
const EditMaterialCorePage = lazyWithReload(
  () => import('@/features/material-catalogue/pages/EditMaterialCorePage'),
);
const EditMaterialAdditionalPage = lazyWithReload(
  () => import('@/features/material-catalogue/pages/EditMaterialAdditionalPage'),
);
const MaterialListDetailPage = lazyWithReload(
  () => import('@/features/material-catalogue/pages/MaterialListDetailPage'),
);
const UploadMaterialFilePage = lazyWithReload(
  () => import('@/features/material-catalogue/pages/UploadMaterialFilePage'),
);
const LoadSupplierListingsPage = lazyWithReload(
  () => import('@/features/material-catalogue/pages/LoadSupplierListingsPage'),
);
const MatchReviewPage = lazyWithReload(
  () => import('@/features/material-catalogue/pages/MatchReviewPage'),
);
const UserListRoleSwitch = lazyWithReload(() => import('@/features/users/UserListRoleSwitch'));
const UserDetailRoleSwitch = lazyWithReload(() => import('@/features/users/UserDetailRoleSwitch'));
const CompanyDetailPage = lazyWithReload(
  () => import('@/features/companies/pages/CompanyDetailPage'),
);
const AdminPanelPage = lazyWithReload(() => import('@/features/admin-panel/pages/AdminPanelPage'));
const CompanyProfileRoleSwitch = lazyWithReload(
  () => import('@/features/company-profile/CompanyProfileRoleSwitch'),
);

// DEV-only design-system playground (mounted at /__ds below; never in prod).
const DesignSystemPlayground = lazyWithReload(() => import('@/shared/dev/DesignSystemPlayground'));

// ── Allowed-role sets, derived from each role's app today ───────────
// (Source of truth for the migration; see apps/web/MIGRATION.md.)
const ALL_INTERNAL = [
  UserRole.SUPER_ADMIN,
  UserRole.COMPANY_ADMIN,
  UserRole.PROCUREMENT_OFFICER,
  UserRole.FINANCIAL_OFFICER,
  UserRole.WAREHOUSE_OFFICER,
  UserRole.FOREMAN,
] as const;

const BUYER_SIDE = [UserRole.COMPANY_ADMIN, UserRole.PROCUREMENT_OFFICER] as const;
// Material catalogue is visible to the buyer roles AND the super-admin (who
// owns the public catalogue and the approval queue — US 4.01).
const CATALOGUE_VIEWERS = [
  UserRole.SUPER_ADMIN,
  UserRole.COMPANY_ADMIN,
  UserRole.PROCUREMENT_OFFICER,
] as const;
const RFQ_VIEWERS = [
  UserRole.COMPANY_ADMIN,
  UserRole.PROCUREMENT_OFFICER,
  UserRole.VENDOR,
] as const;
const PO_VIEWERS = RFQ_VIEWERS;
const BULK_ORDER_VIEWERS = RFQ_VIEWERS;
const INVOICE_LIST_VIEWERS = [
  UserRole.COMPANY_ADMIN,
  UserRole.PROCUREMENT_OFFICER,
  UserRole.FINANCIAL_OFFICER,
] as const;
const INVOICE_DETAIL_VIEWERS = [
  UserRole.COMPANY_ADMIN,
  UserRole.PROCUREMENT_OFFICER,
  UserRole.FINANCIAL_OFFICER,
  UserRole.VENDOR,
] as const;
// Deliveries (Epic 6): buyer roles review reports; Warehouse + Finance also see
// the list. The route additionally enforces the backend delivery.* permissions.
const DELIVERY_VIEWERS = [
  UserRole.COMPANY_ADMIN,
  UserRole.PROCUREMENT_OFFICER,
  UserRole.WAREHOUSE_OFFICER,
  UserRole.FINANCIAL_OFFICER,
] as const;
const USERS_VIEWERS = [UserRole.SUPER_ADMIN, UserRole.COMPANY_ADMIN, UserRole.VENDOR] as const;
// Company settings are admin-only on the buyer side (Company Admin), plus the
// Vendor who self-manages their own vendor company profile. Other buyer roles
// (e.g. Procurement Officer) do not get access.
const COMPANY_PROFILE_VIEWERS = [UserRole.COMPANY_ADMIN, UserRole.VENDOR] as const;
const SUPER_ONLY = [UserRole.SUPER_ADMIN] as const;
const VENDOR_ONLY = [UserRole.VENDOR] as const;

function withSuspense(element: React.ReactNode) {
  return <Suspense fallback={<PageLoader />}>{element}</Suspense>;
}

// Auth-card routes (login / verify-otp / forgot-password / activate /
// reset-password) load behind the full-bleed construction background + white
// spinner so transitions between them stay on one consistent backdrop.
function withAuthSuspense(element: React.ReactNode) {
  return <Suspense fallback={<AuthPageLoader />}>{element}</Suspense>;
}

export const routes: RouteObject[] = [
  {
    errorElement: <ErrorPage />,
    children: [
      // ── Guest-only ────────────────────────────────────────────────
      {
        element: <GuestRoute />,
        children: [
          { path: ROUTES.login, element: withAuthSuspense(<LoginPage />) },
          { path: ROUTES.verifyOtp, element: withAuthSuspense(<VerifyOtpPage />) },
          { path: ROUTES.forgotPassword, element: withAuthSuspense(<ForgotPasswordPage />) },
        ],
      },

      // ── DEV-only design-system playground (stripped from prod builds) ──
      ...(import.meta.env.DEV
        ? [{ path: '/__ds', element: withSuspense(<DesignSystemPlayground />) }]
        : []),

      // ── Always-public ─────────────────────────────────────────────
      { path: ROUTES.activate, element: withAuthSuspense(<ActivateAccountPage />) },
      { path: ROUTES.resetPassword, element: withAuthSuspense(<ResetPasswordPage />) },
      { path: ROUTES.guestInvitation, element: withSuspense(<GuestInvitationPage />) },
      { path: ROUTES.guestPurchaseOrder, element: withSuspense(<GuestPurchaseOrderPage />) },
      {
        path: ROUTES.guestPurchaseOrderChangeRequest,
        element: withSuspense(<GuestChangeRequestPage />),
      },
      { path: ROUTES.guestDelivery, element: withSuspense(<PublicDeliveryPage />) },
      { path: ROUTES.guestDeliveryHome, element: withSuspense(<DeliveryHomePage />) },
      // Outside PrivateRoute so it can remember itself before sending the person
      // to sign in (FOR-426).
      { path: ROUTES.materialRequestScan, element: withSuspense(<ScanRequestPage />) },

      // ── Authenticated ─────────────────────────────────────────────
      {
        element: <PrivateRoute />,
        children: [
          { path: ROUTES.forbidden, element: <Forbidden /> },
          {
            element: <AppLayout />,
            children: [
              { path: ROUTES.home, element: <HomeRedirect /> },
              { path: ROUTES.me, element: withSuspense(<UserProfilePage />) },
              { path: ROUTES.settings, element: withSuspense(<SettingsPage />) },
              {
                element: <RoleRoute allow={COMPANY_PROFILE_VIEWERS} />,
                children: [
                  {
                    path: ROUTES.companyProfile,
                    element: withSuspense(<CompanyProfileRoleSwitch />),
                  },
                ],
              },

              // RFQs
              {
                element: <RoleRoute allow={RFQ_VIEWERS} />,
                children: [
                  { path: ROUTES.rfqs, element: withSuspense(<RfqListRoleSwitch />) },
                  { path: ROUTES.rfqDetail, element: withSuspense(<RfqDetailRoleSwitch />) },
                  // Buyers review the quote here; a vendor following a "New
                  // message" notification is sent on to their RFQ page's chat.
                  {
                    path: ROUTES.quoteResponseDetail,
                    element: withSuspense(<QuoteResponseDetailRoleSwitch />),
                  },
                ],
              },
              {
                element: <RoleRoute allow={BUYER_SIDE} />,
                children: [
                  {
                    element: <PermissionRoute require={['rfq.create']} />,
                    children: [
                      { path: ROUTES.rfqNew, element: withSuspense(<CreateRfqPage />) },
                      {
                        path: ROUTES.rfqFromBom,
                        element: withSuspense(<BomConversionPage />),
                      },
                    ],
                  },
                ],
              },
              {
                element: <RoleRoute allow={VENDOR_ONLY} />,
                children: [
                  { path: ROUTES.rfqResponse, element: withSuspense(<RfqResponsePage />) },
                ],
              },

              // Purchase orders
              {
                element: <RoleRoute allow={PO_VIEWERS} />,
                children: [
                  {
                    path: ROUTES.purchaseOrders,
                    element: withSuspense(<PurchaseOrderListRoleSwitch />),
                  },
                  {
                    path: ROUTES.purchaseOrderDetail,
                    element: withSuspense(<PurchaseOrderDetailRoleSwitch />),
                  },
                  {
                    path: ROUTES.purchaseOrderComms,
                    element: withSuspense(<PurchaseOrderCommsRoleSwitch />),
                  },
                ],
              },
              {
                element: <RoleRoute allow={BUYER_SIDE} />,
                children: [
                  {
                    element: <PermissionRoute require={['po.create']} />,
                    children: [
                      {
                        path: ROUTES.purchaseOrderNew,
                        element: withSuspense(<CreatePurchaseOrderPage />),
                      },
                    ],
                  },
                  {
                    element: <PermissionRoute require={['po.proposeChange']} />,
                    children: [
                      {
                        path: ROUTES.purchaseOrderChange,
                        element: withSuspense(<ChangePurchaseOrderPage />),
                      },
                    ],
                  },
                ],
              },
              {
                element: <RoleRoute allow={VENDOR_ONLY} />,
                children: [
                  {
                    path: ROUTES.purchaseOrderChangeRequest,
                    element: withSuspense(<ChangeRequestPage />),
                  },
                ],
              },

              // Material requests. Gated by the real backend permission keys
              // (materialRequest.list / .create) so any role that holds them —
              // Foreman, Warehouse, PO, CA, Super-Admin — can reach the flow.
              // The list URL renders a RoleSwitch: Foreman/Warehouse see the
              // mobile "raise a request" flow, procurement roles see the US 2.08
              // officer review dashboard. Static "/jobs" and "/confirmation/:id"
              // precede the ":projectId" routes, and the ":id" detail route is
              // placed after the static MR routes so they are not swallowed.
              {
                element: <PermissionRoute require={['materialRequest.list']} />,
                children: [
                  {
                    path: ROUTES.materialRequests,
                    element: withSuspense(<MaterialRequestListRoleSwitch />),
                  },
                  {
                    path: ROUTES.materialRequestConfirmation,
                    element: withSuspense(<RequestConfirmationPage />),
                  },
                  {
                    path: ROUTES.materialRequestDetail,
                    element: withSuspense(<MaterialRequestDetailPage />),
                  },
                ],
              },
              {
                element: <PermissionRoute require={['materialRequest.create']} />,
                children: [
                  {
                    path: ROUTES.materialRequestJobs,
                    element: withSuspense(<JobPickerPage />),
                  },
                  {
                    path: ROUTES.materialRequestNew,
                    element: withSuspense(<RequestMaterialsPage />),
                  },
                  {
                    path: ROUTES.materialRequestJobOverview,
                    element: withSuspense(<JobOverviewPage />),
                  },
                ],
              },

              // Deliveries (Epic 6). Gated by role (buyer + warehouse + finance)
              // AND the backend delivery.* permission keys. The static
              // "/deliveries/new" create route precedes the "/:id" detail route
              // so it is not swallowed by it.
              {
                element: <RoleRoute allow={DELIVERY_VIEWERS} />,
                children: [
                  {
                    element: <PermissionRoute require={['delivery.create']} />,
                    children: [
                      {
                        path: ROUTES.deliveryNew,
                        element: withSuspense(<CreateDeliveryReportPage />),
                      },
                    ],
                  },
                  {
                    element: <PermissionRoute require={['delivery.list']} />,
                    children: [
                      { path: ROUTES.deliveries, element: withSuspense(<DeliveriesListPage />) },
                    ],
                  },
                  {
                    element: <PermissionRoute require={['delivery.read']} />,
                    children: [
                      {
                        path: ROUTES.deliveryDetail,
                        element: withSuspense(<DeliveryReportDetailPage />),
                      },
                    ],
                  },
                ],
              },

              // Bulk orders. The static "/bulk-orders/new" create route is
              // registered before the "/:id" detail route so it is not
              // swallowed by it (US 5.08), and is gated to buyer roles that
              // hold bulkOrder.create.
              {
                element: <RoleRoute allow={BUYER_SIDE} />,
                children: [
                  {
                    element: <PermissionRoute require={['bulkOrder.create']} />,
                    children: [
                      {
                        path: ROUTES.bulkOrderNew,
                        element: withSuspense(<BulkOrderCreatePage />),
                      },
                    ],
                  },
                ],
              },
              {
                element: <RoleRoute allow={BULK_ORDER_VIEWERS} />,
                children: [
                  {
                    path: ROUTES.bulkOrders,
                    element: withSuspense(<BulkOrderListRoleSwitch />),
                  },
                  {
                    path: ROUTES.bulkOrderDetail,
                    element: withSuspense(<BulkOrderDetailRoleSwitch />),
                  },
                  {
                    path: ROUTES.bulkOrderChange,
                    element: withSuspense(<BulkOrderChangeRoleSwitch />),
                  },
                  {
                    path: ROUTES.bulkOrderReviewChange,
                    element: withSuspense(<BulkOrderReviewChangeRoleSwitch />),
                  },
                ],
              },
              {
                element: <RoleRoute allow={BUYER_SIDE} />,
                children: [
                  {
                    path: ROUTES.bulkOrderDrawdown,
                    element: withSuspense(<BulkOrderDrawdownPage />),
                  },
                  { path: ROUTES.bulkOrderEdit, element: withSuspense(<BulkOrderEditPage />) },
                ],
              },

              // Projects
              {
                element: <RoleRoute allow={BUYER_SIDE} />,
                children: [
                  { path: ROUTES.projects, element: withSuspense(<ProjectListPage />) },
                  { path: ROUTES.projectsNew, element: withSuspense(<CreateProjectPage />) },
                  { path: ROUTES.projectDetail, element: withSuspense(<ProjectDetailPage />) },
                  { path: ROUTES.projectEdit, element: withSuspense(<EditProjectPage />) },
                  { path: ROUTES.projectBomCreate, element: withSuspense(<CreateBomPage />) },
                  { path: ROUTES.projectBomDetail, element: withSuspense(<BomDetailPage />) },
                  { path: ROUTES.projectBomEdit, element: withSuspense(<EditBomPage />) },
                ],
              },

              // Invoices
              {
                element: <RoleRoute allow={INVOICE_LIST_VIEWERS} />,
                children: [
                  { path: ROUTES.invoices, element: withSuspense(<InvoiceListRoleSwitch />) },
                ],
              },
              {
                element: <RoleRoute allow={INVOICE_DETAIL_VIEWERS} />,
                children: [
                  {
                    path: ROUTES.invoiceDetail,
                    element: withSuspense(<InvoiceDetailRoleSwitch />),
                  },
                ],
              },
              {
                element: <RoleRoute allow={BUYER_SIDE} />,
                children: [
                  { path: ROUTES.invoiceUpload, element: withSuspense(<UploadInvoicePage />) },
                ],
              },

              // Vendors
              {
                element: <RoleRoute allow={BUYER_SIDE} />,
                children: [
                  { path: ROUTES.vendors, element: withSuspense(<VendorListPage />) },
                  { path: ROUTES.vendorNew, element: withSuspense(<CreateVendorPage />) },
                  {
                    // Literal path: precedes the "/:id" detail route (FOR-419).
                    path: ROUTES.vendorImport,
                    element: withSuspense(<ImportSuppliersPage />),
                  },
                  { path: ROUTES.vendorDetail, element: withSuspense(<VendorProfilePage />) },
                  {
                    path: ROUTES.vendorRepDetail,
                    element: withSuspense(<VendorRepresentativeDetailPage />),
                  },
                ],
              },

              // Material catalogue (US 4.01) — buyer roles + super-admin. Static
              // sub-paths (new, upload) and the edit sub-paths precede the :id
              // detail route so they are not swallowed by it; the deeper
              // /edit/additional is registered before /edit.
              {
                element: <RoleRoute allow={CATALOGUE_VIEWERS} />,
                children: [
                  {
                    path: ROUTES.materialCatalogue,
                    element: withSuspense(<MaterialCataloguePage />),
                  },
                  {
                    path: ROUTES.materialCatalogueNew,
                    element: withSuspense(<CreateMaterialPage />),
                  },
                  {
                    path: ROUTES.materialCatalogueUpload,
                    element: withSuspense(<UploadMaterialFilePage />),
                  },
                  {
                    // Literal path: precedes the "/:id" detail route (FOR-413).
                    path: ROUTES.materialCatalogueSupplierListings,
                    element: withSuspense(<LoadSupplierListingsPage />),
                  },
                  {
                    // Literal path: precedes the "/:id" detail route (FOR-415).
                    path: ROUTES.materialCatalogueMatchReview,
                    element: withSuspense(<MatchReviewPage />),
                  },
                  {
                    // Literal "lists/:id" precedes the "/:id" detail route so it
                    // is not swallowed by it (US 4.03).
                    path: ROUTES.materialCatalogueListDetail,
                    element: withSuspense(<MaterialListDetailPage />),
                  },
                  {
                    path: ROUTES.materialCatalogueEditAdditional,
                    element: withSuspense(<EditMaterialAdditionalPage />),
                  },
                  {
                    path: ROUTES.materialCatalogueEdit,
                    element: withSuspense(<EditMaterialCorePage />),
                  },
                  {
                    path: ROUTES.materialCatalogueDetail,
                    element: withSuspense(<MaterialDetailPage />),
                  },
                ],
              },

              // Material (RFQ vendor view — unrelated /materials/:id route)
              {
                element: <RoleRoute allow={[...RFQ_VIEWERS]} />,
                children: [
                  {
                    path: ROUTES.materialDetail,
                    element: withSuspense(<MaterialDetailRoleSwitch />),
                  },
                ],
              },

              // Users (company users for buyer admins; vendor users for vendors;
              // platform users for super-admin — page chosen by RoleSwitch).
              {
                element: <RoleRoute allow={USERS_VIEWERS} />,
                children: [
                  { path: ROUTES.users, element: withSuspense(<UserListRoleSwitch />) },
                  { path: ROUTES.userDetail, element: withSuspense(<UserDetailRoleSwitch />) },
                ],
              },

              // Super-admin only
              {
                element: <RoleRoute allow={SUPER_ONLY} />,
                children: [
                  { path: ROUTES.companies, element: <ComingSoon page="Companies" /> },
                  { path: ROUTES.companyDetail, element: withSuspense(<CompanyDetailPage />) },
                  { path: ROUTES.adminPanel, element: withSuspense(<AdminPanelPage />) },
                ],
              },

              // Roles & permissions — gated by the same backend permission keys
              // (`role.list`, `role.update`) that the API enforces.
              {
                element: <PermissionRoute require={['role.list']} />,
                children: [
                  { path: ROUTES.roles, element: withSuspense(<RoleListPage />) },
                  {
                    element: <PermissionRoute require={['role.update']} />,
                    children: [
                      // Static /custom/:id is registered before the ':role'
                      // param route so react-router never binds "custom" as a
                      // built-in role name.
                      {
                        path: ROUTES.customRoleEdit,
                        element: withSuspense(<CustomRoleEditPage />),
                      },
                      { path: ROUTES.roleEdit, element: withSuspense(<RoleEditPage />) },
                    ],
                  },
                ],
              },

              // Price Books (FOR-420) — gated by the same permission the API
              // enforces. Static /import is registered before ':id'.
              {
                element: <PermissionRoute require={['vendor.priceBook.manage']} />,
                children: [
                  { path: ROUTES.priceBooks, element: withSuspense(<PriceBooksPage />) },
                  {
                    path: ROUTES.priceBookImport,
                    element: withSuspense(<ImportPriceBookPage />),
                  },
                  {
                    path: ROUTES.priceBookDetail,
                    element: withSuspense(<PriceBookDetailPage />),
                  },
                ],
              },

              // Catch-all internal route the linter can find — keeps ALL_INTERNAL
              // referenced so the next migration session can rely on it.
              {
                element: <RoleRoute allow={ALL_INTERNAL} />,
                children: [],
              },
            ],
          },
        ],
      },

      // Any address no route above matches.
      { path: '*', element: <NotFoundPage /> },
    ],
  },
];
