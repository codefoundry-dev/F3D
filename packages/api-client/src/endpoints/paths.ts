// ── Auth ─────────────────────────────────────────────────────────────────────
export const AUTH_PATHS = {
  LOGIN: '/auth/login',
  VERIFY_OTP: '/auth/verify-otp',
  RESEND_OTP: '/auth/resend-otp',
  REFRESH: '/auth/refresh',
  LOGOUT: '/auth/logout',
  FORGOT_PASSWORD: '/auth/forgot-password',
  RESET_PASSWORD: '/auth/reset-password',
  ACTIVATE: '/auth/activate',
  VALIDATE_ACTIVATION_TOKEN: '/auth/validate-activation-token',
  REQUEST_NEW_INVITATION: '/auth/request-new-invitation',
} as const;

// ── Users ────────────────────────────────────────────────────────────────────
export const USERS_PATHS = {
  ROOT: '/users',
  ME: '/users/me',
  ME_AVATAR: '/users/me/avatar',
  ME_AVATAR_URL: '/users/me/avatar-url',
  ME_CHANGE_PASSWORD: '/users/me/change-password',
  byId: (id: string) => `/users/${id}`,
  deactivate: (id: string) => `/users/${id}/deactivate`,
  reactivate: (id: string) => `/users/${id}/reactivate`,
  resendInvitation: (id: string) => `/users/${id}/resend-invitation`,
  cancelInvitation: (id: string) => `/users/${id}/invitation`,
  initiateResetPassword: (id: string) => `/users/${id}/initiate-reset-password`,
} as const;

// ── Companies ────────────────────────────────────────────────────────────────
export const COMPANIES_PATHS = {
  ROOT: '/companies',
  byId: (id: string) => `/companies/${id}`,
  vendors: (id: string) => `/companies/${id}/vendors`,
  vendor: (id: string, vendorId: string) => `/companies/${id}/vendors/${vendorId}`,
  logo: (id: string) => `/companies/${id}/logo`,
  logoUrl: (id: string) => `/companies/${id}/logo-url`,
  documents: (id: string) => `/companies/${id}/documents`,
  document: (id: string, docId: string) => `/companies/${id}/documents/${docId}`,
  documentReview: (id: string, docId: string) => `/companies/${id}/documents/${docId}/review`,
  documentsExport: (id: string, format: string) => `/companies/${id}/documents/export/${format}`,
  profileExport: (id: string) => `/companies/${id}/profile/export`,
} as const;

// ── Audit Logs ──────────────────────────────────────────────────────────────
export const AUDIT_PATHS = {
  ROOT: '/audit-logs',
} as const;

// ── Roles & permissions ─────────────────────────────────────────────────────
export const ROLES_PATHS = {
  ROOT: '/roles',
  CATALOG: '/roles/permissions/catalog',
  CUSTOM: '/roles/custom',
  byRole: (role: string) => `/roles/${role}`,
  permissions: (role: string) => `/roles/${role}/permissions`,
  customById: (id: string) => `/roles/custom/${id}`,
} as const;

export const STORAGE_PATHS = {
  UPLOAD: '/storage/upload',
  fileUrl: (id: string) => `/storage/${id}/url`,
  byId: (id: string) => `/storage/${id}`,
} as const;

// ── Document Intelligence ───────────────────────────────────────────────────
export const DOC_EXTRACTIONS_PATHS = {
  ROOT: '/doc-extractions',
  SPREADSHEET_SHEETS: '/doc-extractions/spreadsheet-sheets',
  byId: (id: string) => `/doc-extractions/${id}`,
  confirm: (id: string) => `/doc-extractions/${id}/confirm`,
} as const;

// ── Projects ─────────────────────────────────────────────────────────────────
export const PROJECTS_PATHS = {
  ROOT: '/projects',
  byId: (id: string) => `/projects/${id}`,
  members: (id: string) => `/projects/${id}/members`,
  member: (id: string, userId: string) => `/projects/${id}/members/${userId}`,
  requestCode: (id: string) => `/projects/${id}/request-code`,
  reissueRequestCode: (id: string) => `/projects/${id}/request-code/reissue`,
  resolveRequestCode: (code: string) => `/projects/request-codes/${encodeURIComponent(code)}`,
} as const;

// ── BOMs (US 5.01) ──────────────────────────────────────────────────────────
export const BOMS_PATHS = {
  ROOT: '/boms',
  byId: (id: string) => `/boms/${id}`,
} as const;

// ── Material Lists ───────────────────────────────────────────────────────────
export const MATERIAL_LISTS_PATHS = {
  ROOT: '/material-lists',
  byId: (id: string) => `/material-lists/${id}`,
  items: (id: string) => `/material-lists/${id}/items`,
  item: (id: string, itemId: string) => `/material-lists/${id}/items/${itemId}`,
} as const;

// ── RFQs ─────────────────────────────────────────────────────────────────────
export const RFQS_PATHS = {
  ROOT: '/rfqs',
  DRAFT: '/rfqs/draft',
  byId: (id: string) => `/rfqs/${id}`,
  copy: (id: string) => `/rfqs/${id}/copy`,
  archive: (id: string) => `/rfqs/${id}/archive`,
  export: (format: 'csv' | 'xlsx' | 'pdf') => `/rfqs/export/${format}`,
  quotes: (rfqId: string) => `/rfqs/${rfqId}/quotes`,
  quote: (rfqId: string, quoteId: string) => `/rfqs/${rfqId}/quotes/${quoteId}`,
  quoteAudit: (rfqId: string) => `/rfqs/${rfqId}/quote-audit`,
  quoteComparison: (rfqId: string) => `/rfqs/${rfqId}/quote-comparison`,
  quoteLineItemStatus: (rfqId: string, quoteId: string) =>
    `/rfqs/${rfqId}/quotes/${quoteId}/line-items/status`,
  approveQuote: (rfqId: string, quoteId: string) => `/rfqs/${rfqId}/quotes/${quoteId}/approve`,
  awardQuote: (rfqId: string, quoteId: string) => `/rfqs/${rfqId}/quotes/${quoteId}/award`,
  awardSplit: (rfqId: string) => `/rfqs/${rfqId}/award-split`,
  declineQuote: (rfqId: string, quoteId: string) => `/rfqs/${rfqId}/quotes/${quoteId}/decline`,
  lineItem: (rfqId: string, lineItemId: string) => `/rfqs/${rfqId}/line-items/${lineItemId}`,
  send: (id: string) => `/rfqs/${id}/send`,
  checkBulk: (id: string) => `/rfqs/${id}/check-bulk`,
  confirmBulk: (id: string) => `/rfqs/${id}/confirm-bulk-suggestions`,
  CHECK_AVAILABILITY: '/rfqs/check-availability',
  APPROVED_RESPONSES: '/rfqs/approved-responses',
  CC_CANDIDATES: '/rfqs/cc-candidates',
  confirmCoverage: (id: string) => `/rfqs/${id}/confirm-coverage`,
  documents: (rfqId: string) => `/rfqs/${rfqId}/documents`,
  document: (rfqId: string, docId: string) => `/rfqs/${rfqId}/documents/${docId}`,
  guestRfq: (token: string) => `/rfqs/invitation/${token}`,
  guestQuote: (token: string) => `/rfqs/invitation/${token}/quote`,
  guestQuoteExtraction: (token: string) => `/rfqs/invitation/${token}/quote-extraction`,
  guestQuoteExtractionStatus: (id: string) => `/rfqs/invitation/quote-extraction/${id}`,
  emails: (rfqId: string) => `/rfqs/${rfqId}/emails`,
} as const;

// ── Purchase Orders ──────────────────────────────────────────────────────────
export const PURCHASE_ORDERS_PATHS = {
  ROOT: '/purchase-orders',
  PENDING_APPROVAL: '/purchase-orders/pending-approval',
  byId: (id: string) => `/purchase-orders/${id}`,
  audit: (id: string) => `/purchase-orders/${id}/audit`,
  approve: (id: string) => `/purchase-orders/${id}/approve`,
  decline: (id: string) => `/purchase-orders/${id}/decline`,
  receive: (id: string) => `/purchase-orders/${id}/receive`,
  copy: (id: string) => `/purchase-orders/${id}/copy`,
  archive: (id: string) => `/purchase-orders/${id}/archive`,
  issue: (id: string) => `/purchase-orders/${id}/issue`,
  export: (format: string) => `/purchase-orders/export/${format}`,
  confirm: (id: string) => `/purchase-orders/${id}/confirm`,
  accept: (id: string) => `/purchase-orders/${id}/accept`,
  vendorDecline: (id: string) => `/purchase-orders/${id}/vendor-decline`,
  validateItems: '/purchase-orders/validate-items',
  documents: (poId: string) => `/purchase-orders/${poId}/documents`,
  document: (poId: string, docId: string) => `/purchase-orders/${poId}/documents/${docId}`,
  exportSingle: (id: string, format: string) => `/purchase-orders/${id}/export/${format}`,
  // Tokenised vendor PO portal (FOR-246) — public, authorised by access token.
  portal: '/purchase-orders/portal',
  portalPdf: '/purchase-orders/portal/pdf',
  // Tokenised vendor PO response actions (FOR-247) — public, same token.
  portalAcknowledge: '/purchase-orders/portal/acknowledge',
  portalAccept: '/purchase-orders/portal/accept',
  portalDecline: '/purchase-orders/portal/decline',
  // Tokenised guest PO change-request propose/list — public, same token.
  portalChangeRequests: '/purchase-orders/portal/change-requests',
  changeRequests: (id: string) => `/purchase-orders/${id}/change-requests`,
  approveChange: (id: string, crId: string) =>
    `/purchase-orders/${id}/change-requests/${crId}/approve`,
  rejectChange: (id: string, crId: string) =>
    `/purchase-orders/${id}/change-requests/${crId}/reject`,
  emails: (poId: string) => `/purchase-orders/${poId}/emails`,
  // Approver Pool + Nomination (ADR-0006 amendment). The routes hang off each
  // document's own controller rather than a shared /approvals root, so they
  // stay RESTful; both delegate to the one ApprovalsService.
  approverPool: (id: string) => `/purchase-orders/${id}/approver-pool`,
  nominations: (id: string) => `/purchase-orders/${id}/nominations`,
  nomination: (id: string, userId: string) => `/purchase-orders/${id}/nominations/${userId}`,
} as const;

// ── Delivery Reports (Epic 6 — Delivery) ──────────────────────────────────────
export const DELIVERY_PATHS = {
  ROOT: '/delivery-reports',
  EXPECTED: '/delivery-reports/expected',
  byId: (id: string) => `/delivery-reports/${id}`,
  approve: (id: string) => `/delivery-reports/${id}/approve`,
  reject: (id: string) => `/delivery-reports/${id}/reject`,
  attachments: (id: string) => `/delivery-reports/${id}/attachments`,
  attachment: (id: string, attId: string) => `/delivery-reports/${id}/attachments/${attId}`,
  linePhotos: (id: string, lineId: string) => `/delivery-reports/${id}/lines/${lineId}/photos`,
  linePhoto: (id: string, lineId: string, photoId: string) =>
    `/delivery-reports/${id}/lines/${lineId}/photos/${photoId}`,
  // PO → delivery link (QR code, screenshot 09).
  poDeliveryLink: (poId: string) => `/purchase-orders/${poId}/delivery-link`,
} as const;

// ── Delivery Portal (Epic 6 — public QR flow, X-Access-Token) ──────────────────
export const DELIVERY_PORTAL_PATHS = {
  po: '/delivery-portal/po',
  identify: '/delivery-portal/identify',
  verify: '/delivery-portal/verify',
  submit: '/delivery-portal/submit',
  linePhotos: (lineId: string) => `/delivery-portal/lines/${lineId}/photos`,
  attachments: '/delivery-portal/attachments',
  finalize: '/delivery-portal/finalize',
} as const;

// ── Material Requests (Epic 6) ────────────────────────────────────────────────
export const MATERIAL_REQUESTS_PATHS = {
  ROOT: '/material-requests',
  byId: (id: string) => `/material-requests/${id}`,
  audit: (id: string) => `/material-requests/${id}/audit`,
  submit: (id: string) => `/material-requests/${id}/submit`,
  approve: (id: string) => `/material-requests/${id}/approve`,
  decline: (id: string) => `/material-requests/${id}/decline`,
  cancel: (id: string) => `/material-requests/${id}/cancel`,
  convertToRfq: (id: string) => `/material-requests/${id}/convert-to-rfq`,
  convertToPo: (id: string) => `/material-requests/${id}/convert-to-po`,
  // Approver Pool + Nomination (FOR-347) — same shapes as the PO/Invoice routes.
  approverPool: (id: string) => `/material-requests/${id}/approver-pool`,
  nominations: (id: string) => `/material-requests/${id}/nominations`,
  nomination: (id: string, userId: string) => `/material-requests/${id}/nominations/${userId}`,
  // Prospective Pool: the wizard creates-and-submits in one call, so it needs
  // the Pool before any MR exists. Company-scoped, no entity id.
  PROSPECTIVE_APPROVER_POOL: '/material-requests/approver-pool',
} as const;

// ── Bulk Orders ──────────────────────────────────────────────────────────────
export const BULK_ORDERS_PATHS = {
  ROOT: '/bulk-orders',
  byId: (id: string) => `/bulk-orders/${id}`,
  lineItem: (bulkOrderId: string, lineItemId: string) =>
    `/bulk-orders/${bulkOrderId}/line-items/${lineItemId}`,
  drawdowns: (bulkOrderId: string) => `/bulk-orders/${bulkOrderId}/drawdowns`,
  changeRequests: (id: string) => `/bulk-orders/${id}/change-requests`,
  approveChange: (id: string, crId: string) => `/bulk-orders/${id}/change-requests/${crId}/approve`,
  rejectChange: (id: string, crId: string) => `/bulk-orders/${id}/change-requests/${crId}/reject`,
  cancel: (id: string) => `/bulk-orders/${id}/cancel`,
} as const;

// ── Invoices ─────────────────────────────────────────────────────────────────
export const INVOICES_PATHS = {
  ROOT: '/invoices',
  byId: (id: string) => `/invoices/${id}`,
  UPLOAD: '/invoices/upload',
  INTAKE_ADDRESS: '/invoices/intake-address',
  approve: (id: string) => `/invoices/${id}/approve`,
  reject: (id: string) => `/invoices/${id}/reject`,
  review: (id: string) => `/invoices/${id}/review`,
  poMatch: (id: string) => `/invoices/${id}/po-match`,
  poInfo: (id: string) => `/invoices/${id}/po-info`,
  poExport: (id: string) => `/invoices/${id}/po-export`,
  audit: (id: string) => `/invoices/${id}/audit`,
  BULK_APPROVE: '/invoices/bulk-approve',
  export: (format: 'csv' | 'xlsx' | 'pdf') => `/invoices/export/${format}`,
  exportSingle: (id: string, format: 'csv' | 'xlsx' | 'pdf') => `/invoices/${id}/export/${format}`,
  documents: (invoiceId: string) => `/invoices/${invoiceId}/documents`,
  document: (invoiceId: string, docId: string) => `/invoices/${invoiceId}/documents/${docId}`,
  // Approver Pool + Nomination — same shapes as the PO routes above.
  approverPool: (id: string) => `/invoices/${id}/approver-pool`,
  nominations: (id: string) => `/invoices/${id}/nominations`,
  nomination: (id: string, userId: string) => `/invoices/${id}/nominations/${userId}`,
} as const;

// ── Client errors ───────────────────────────────────────────────────────────
export const CLIENT_ERRORS_PATHS = {
  ROOT: '/client-errors',
} as const;

// ── Views ───────────────────────────────────────────────────────────────────
export const VIEWS_PATHS = {
  ROOT: '/views',
  byId: (id: string) => `/views/${id}`,
} as const;

// ── Materials ────────────────────────────────────────────────────────────────
export const MATERIALS_PATHS = {
  ROOT: '/materials',
  CATEGORIES: '/materials/categories',
  categoryById: (id: string) => `/materials/categories/${id}`,
  FACETS: '/materials/facets',
  SUGGESTIONS: '/materials/suggestions',
  SUGGESTED_ALTERNATIVES: '/materials/suggested-alternatives',
  CATALOGUE_IMPORT: '/materials/catalogue-import',
  DETECT_DUPLICATES: '/materials/detect-duplicates',
  CHANGE_REQUESTS: '/materials/change-requests',
  changeRequestApprove: (id: string) => `/materials/change-requests/${id}/approve`,
  changeRequestReject: (id: string) => `/materials/change-requests/${id}/reject`,
  byId: (id: string) => `/materials/${id}`,
  approve: (id: string) => `/materials/${id}/approve`,
  reject: (id: string) => `/materials/${id}/reject`,
  archive: (id: string) => `/materials/${id}/archive`,
  restore: (id: string) => `/materials/${id}/restore`,
  favourite: (id: string) => `/materials/${id}/favourite`,
  attributes: (id: string) => `/materials/${id}/attributes`,
  supplierListings: (id: string) => `/materials/${id}/supplier-listings`,
  supplierListingById: (id: string, listingId: string) =>
    `/materials/${id}/supplier-listings/${listingId}`,
  SUPPLIER_LISTING_LOADS: '/supplier-listing-loads',
  SUPPLIER_LISTING_LOADS_PREVIEW: '/supplier-listing-loads/preview',
  SUPPLIER_LISTING_MATCHES: '/supplier-listing-matches',
  SUPPLIER_LISTING_REVIEWS: '/supplier-listing-reviews',
  SUPPLIER_LISTING_REVIEW_ATTACH: (id: string) => `/supplier-listing-reviews/${id}/attach`,
  SUPPLIER_LISTING_REVIEW_NEW_ITEM: (id: string) => `/supplier-listing-reviews/${id}/new-item`,
  SUPPLIER_LISTING_REVIEW_REJECT: (id: string) => `/supplier-listing-reviews/${id}/reject`,
  SUPPLIER_LISTING_REVIEW_PACK: (id: string) => `/supplier-listing-reviews/${id}/pack`,
  CATALOGUE_ITEM_MERGES: '/catalogue-item-merges',
  CATALOGUE_ITEM_MERGES_PREVIEW: '/catalogue-item-merges/preview',
} as const;

// ── Vendors ─────────────────────────────────────────────────────────────────
// Price Books (FOR-420): the caller's own company's books only.
export const PRICE_BOOKS_PATHS = {
  ROOT: '/price-books',
  FILE_PREVIEW: '/price-books/file-preview',
  IMPORT_PREVIEW: '/price-books/import-preview',
  IMPORTS: '/price-books/imports',
  LINE_PRICES: '/price-books/line-prices',
  byId: (id: string) => `/price-books/${id}`,
  rows: (id: string) => `/price-books/${id}/rows`,
  deleteRows: (id: string) => `/price-books/${id}/rows/delete`,
} as const;

export const VENDORS_PATHS = {
  ROOT: '/vendors',
  INVITE: '/vendors/invite',
  RESOLVE_SELECTION: '/vendors/selection/resolve',
  ONE_OFF: '/vendors/one-off',
  IMPORT: '/vendors/import',
  IMPORT_PREVIEW: '/vendors/import/preview',
  IMPORT_REVIEW: '/vendors/import/review',
  promote: (id: string) => `/vendors/${id}/promote`,
  categories: (id: string) => `/vendors/${id}/categories`,
  branches: (id: string) => `/vendors/${id}/branches`,
  branch: (id: string, branchId: string) => `/vendors/${id}/branches/${branchId}`,
  profile: (id: string) => `/vendors/${id}/profile`,
  logo: (id: string) => `/vendors/${id}/logo`,
  warehouses: (id: string) => `/vendors/${id}/warehouses`,
  warehouse: (id: string, whId: string) => `/vendors/${id}/warehouses/${whId}`,
  representatives: (id: string) => `/vendors/${id}/representatives`,
  representative: (id: string, userId: string) => `/vendors/${id}/representatives/${userId}`,
  inviteUser: (companyId: string) => `/vendors/${companyId}/users/invite`,
  resendUserInvitation: (companyId: string, userId: string) =>
    `/vendors/${companyId}/users/${userId}/resend-invitation`,
  cancelUserInvitation: (companyId: string, userId: string) =>
    `/vendors/${companyId}/users/${userId}/invitation`,
} as const;

// ── Messages ────────────────────────────────────────────────────────────────
export const MESSAGES_PATHS = {
  THREADS: '/messages/threads',
  threadMessages: (threadId: string) => `/messages/threads/${threadId}/messages`,
} as const;

// ── Notifications (in-app feed) ──────────────────────────────────────────────
export const NOTIFICATIONS_PATHS = {
  BASE: '/notifications',
  UNREAD_COUNT: '/notifications/unread-count',
  STREAM: '/notifications/stream',
  READ_ALL: '/notifications/read-all',
  markRead: (id: string) => `/notifications/${id}/read`,
} as const;

// ── Dashboard ────────────────────────────────────────────────────────────────
export const DASHBOARD_PATHS = {
  PO_CA: '/dashboard/po-ca',
  VENDOR: '/dashboard/vendor',
  FINANCE: '/dashboard/finance',
  SUPER_ADMIN: '/dashboard/super-admin',
  ADMIN_PANEL: '/dashboard/admin-panel',
  WAREHOUSE: '/dashboard/warehouse',
} as const;
