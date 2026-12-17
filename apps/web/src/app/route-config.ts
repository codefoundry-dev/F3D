/**
 * Unified route map for the single-frontend Forethread web app.
 *
 * URL conflicts between the original six per-role apps were resolved as
 * follows (documented in apps/web/MIGRATION.md):
 *   - /users (was /settings/users in company-admin / super-admin)
 *   - /me    (was /settings/profile in company-admin)
 *   - /company (was /settings/company in company-admin)
 *
 * Paths that render different pages for different roles (e.g. vendor vs.
 * company-admin view of /rfqs/:id) are still mounted at one canonical URL
 * here — the routes.tsx wires a `RoleSwitch` to choose the right page.
 */
export const ROUTES = {
  // ── Public / auth ──────────────────────────────────────────────────
  home: '/',
  login: '/login',
  verifyOtp: '/verify-otp',
  activate: '/activate',
  forgotPassword: '/forgot-password',
  resetPassword: '/reset-password',
  guestInvitation: '/invitation/:token',
  guestPurchaseOrder: '/po/:token',
  guestPurchaseOrderChangeRequest: '/po/:token/change-request',
  guestDelivery: '/delivery/:token',
  /** Start page of the installed delivery app (FOR-425); the manifest's start_url. */
  guestDeliveryHome: '/delivery',
  /** Where a project's material request QR code points (FOR-426); needs a sign-in. */
  materialRequestScan: '/request/:code',
  forbidden: '/forbidden',

  // ── RFQs ───────────────────────────────────────────────────────────
  rfqs: '/rfqs',
  rfqNew: '/rfqs/new',
  rfqFromBom: '/rfqs/from-bom',
  rfqDetail: '/rfqs/:id',
  rfqResponse: '/rfqs/:id/response',
  quoteResponseDetail: '/rfqs/:id/quotes/:quoteId',

  // ── Purchase orders ────────────────────────────────────────────────
  purchaseOrders: '/purchase-orders',
  purchaseOrderNew: '/purchase-orders/new',
  purchaseOrderDetail: '/purchase-orders/:id',
  purchaseOrderComms: '/purchase-orders/:id/comms',
  purchaseOrderChange: '/purchase-orders/:id/change',
  purchaseOrderChangeRequest: '/purchase-orders/:id/change-request',

  // ── Deliveries (Epic 6) ────────────────────────────────────────────
  deliveries: '/deliveries',
  deliveryNew: '/deliveries/new',
  deliveryDetail: '/deliveries/:id',

  // ── Material requests (Foreman mobile flow + US 2.08 officer review) ─
  materialRequests: '/material-requests',
  materialRequestJobs: '/material-requests/jobs',
  materialRequestJobOverview: '/material-requests/jobs/:projectId',
  materialRequestNew: '/material-requests/jobs/:projectId/new',
  materialRequestConfirmation: '/material-requests/confirmation/:id',
  materialRequestDetail: '/material-requests/:id',

  // ── Bulk orders ────────────────────────────────────────────────────
  bulkOrders: '/bulk-orders',
  bulkOrderNew: '/bulk-orders/new',
  bulkOrderDetail: '/bulk-orders/:id',
  bulkOrderDrawdown: '/bulk-orders/:id/drawdown',
  bulkOrderEdit: '/bulk-orders/:id/edit',
  bulkOrderChange: '/bulk-orders/:id/change',
  bulkOrderReviewChange: '/bulk-orders/:id/review-change',

  // ── Projects ───────────────────────────────────────────────────────
  projects: '/projects',
  projectsNew: '/projects/new',
  projectDetail: '/projects/:id',
  projectEdit: '/projects/:id/edit',
  projectBomCreate: '/projects/:id/bom/new',
  projectBomDetail: '/projects/:id/bom/:bomId',
  projectBomEdit: '/projects/:id/bom/:bomId/edit',

  // ── Invoices ───────────────────────────────────────────────────────
  invoices: '/invoices',
  invoiceDetail: '/invoices/:id',
  invoiceUpload: '/invoices/upload',

  // ── Vendors / materials ────────────────────────────────────────────
  vendors: '/vendors',
  vendorNew: '/vendors/new',
  vendorImport: '/vendors/import',
  vendorDetail: '/vendors/:id',
  vendorRepDetail: '/vendors/:id/representatives/:userId',
  materialCatalogue: '/material-catalogue',
  materialCatalogueNew: '/material-catalogue/new',
  materialCatalogueUpload: '/material-catalogue/upload',
  materialCatalogueSupplierListings: '/material-catalogue/supplier-listings',
  materialCatalogueMatchReview: '/material-catalogue/match-review',
  materialCatalogueListDetail: '/material-catalogue/lists/:id',
  materialCatalogueDetail: '/material-catalogue/:id',
  materialCatalogueEdit: '/material-catalogue/:id/edit',
  materialCatalogueEditAdditional: '/material-catalogue/:id/edit/additional',
  materialDetail: '/materials/:id',

  // ── Companies (super-admin) ────────────────────────────────────────
  companies: '/companies',
  companyDetail: '/companies/:id',
  adminPanel: '/admin-panel',

  // ── Users / self / settings ────────────────────────────────────────
  users: '/users',
  userDetail: '/users/:id',
  me: '/me',
  companyProfile: '/company',
  settings: '/settings',
  roles: '/settings/roles',
  roleEdit: '/settings/roles/:role',
  customRoleEdit: '/settings/roles/custom/:id',
  // Price Books (FOR-420): the company's prices from each vendor.
  priceBooks: '/settings/price-books',
  priceBookImport: '/settings/price-books/import',
  priceBookDetail: '/settings/price-books/:id',
} as const;

export type RouteKey = keyof typeof ROUTES;

/** Hash the vendor RFQ page scrolls to so a message deep-link lands on the chat. */
export const RFQ_MESSAGES_HASH = '#messages';
