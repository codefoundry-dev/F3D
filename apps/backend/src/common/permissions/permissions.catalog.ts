import { UserRole } from '@prisma/client';

/**
 * Canonical permission catalog.
 *
 * Each key is a stable identifier used by @RequirePermissions on controllers
 * and persisted as the `Permission.key` column in the database. The catalog
 * is the source of truth — the PermissionsBootstrap upserts each entry on
 * startup and assigns the role defaults below to RolePermission rows.
 *
 * A Company Admin can override these defaults per-company in a later
 * release (FOR-195). The mapping below preserves the exact authorisation
 * behaviour the codebase had before this refactor.
 */
export const PERMISSIONS = {
  // ── Dashboards ──────────────────────────────────────────────────────────
  'dashboard.viewPoCa': 'View Procurement/Company-Admin dashboard',
  'dashboard.viewVendor': 'View Vendor dashboard',
  'dashboard.viewFinance': 'View Finance dashboard',
  'dashboard.viewSuperAdmin': 'View SuperAdmin dashboard',
  'dashboard.viewAdminPanel': 'View admin panel platform state',
  'dashboard.viewWarehouse': 'View Warehouse dashboard',

  // ── Projects ────────────────────────────────────────────────────────────
  'project.list': 'List projects accessible to the user',
  'project.create': 'Create projects',
  'project.update': 'Update project details',
  'project.manageMembers': 'Add or remove project members',

  // ── Companies ───────────────────────────────────────────────────────────
  'company.create': 'Create company records',
  'company.assignVendors': 'Assign vendors to a contractor',
  'company.removeVendorAssignment': 'Remove a vendor assignment',
  // Scoped by ownership in the controller: non-SUPER_ADMIN holders may only
  // manage documents on their OWN company.
  'company.readDocuments': 'List and export company documents',
  'company.uploadDocument': 'Upload a company document',
  'company.deleteDocument': 'Delete a company document',
  // Own company only (controller-scoped). The logo brands PO and invoice PDFs (FOR-389).
  'company.updateLogo': 'Upload the company logo shown on PO and invoice PDFs',

  // ── Invoices ────────────────────────────────────────────────────────────
  'invoice.list': 'List invoices',
  'invoice.read': 'Read a single invoice',
  'invoice.export': 'Export invoice list',
  'invoice.exportSingle': 'Export a single invoice',
  'invoice.approve': 'Approve a pending invoice',
  'invoice.reject': 'Reject an invoice',
  'invoice.bulkApprove': 'Bulk-approve invoices',
  'invoice.uploadDocument': 'Upload a document to an invoice',
  'invoice.deleteDocument': 'Delete an invoice document',
  'invoice.upload': 'Upload a new invoice / view the intake inbox address',
  'invoice.review': 'Confirm or correct the extracted fields of an intake invoice',

  // ── Materials ───────────────────────────────────────────────────────────
  'material.list': 'List materials',
  'material.listCategories': 'List material categories',
  // Categories are global (FOR-362): SUPER_ADMIN only, via ALL_KEYS_LIST.
  'material.manageCategories': 'Create, rename and deactivate material categories',
  'material.suggestions': 'Material autocomplete suggestions',
  'material.create': 'Create materials',
  'material.import': 'Bulk-import materials from a confirmed catalogue extraction',
  'material.read': 'Read a single material',
  'material.update': 'Update a material',
  'material.approve': 'Approve a pending material',
  'material.reject': 'Reject a pending material',
  'material.archive': 'Archive a published material',
  'material.restore': 'Restore an archived material',
  'material.delete': 'Delete a material',
  'material.detectDuplicates': 'Check candidate rows against the catalogue for duplicates',
  'material.listChangeRequests': 'List material change requests awaiting review',
  'material.approveChange': 'Approve a material change request',
  'material.rejectChange': 'Reject a material change request',
  'material.favourite': 'Add or remove a material from the current user favourites',
  // Supplier Listings belong to the Master Catalogue (FOR-410): SUPER_ADMIN
  // only, via ALL_KEYS_LIST. The service also checks the role, so a custom
  // role granted these keys still cannot use them.
  'material.listSupplierListings': 'List the supplier listings of a Master Catalogue item',
  'material.manageSupplierListings': 'Add, edit and remove supplier listings',
  // Checked attribute values (FOR-429) are SUPER_ADMIN only in the same way.
  'material.manageAttributes': 'Check and correct the attribute values of a Master Catalogue item',

  // ── Material lists (US 5.05 + 4.03) ─────────────────────────────────────
  'materialList.list': 'List saved material lists',
  'materialList.read': 'Read a material list with its items',
  'materialList.create': 'Create a material list',
  'materialList.update': 'Update a material list',
  'materialList.delete': 'Delete a material list',
  'materialList.manageItems': 'Add or remove items on a material list',

  // ── Bulk orders ─────────────────────────────────────────────────────────
  'bulkOrder.list': 'List bulk orders',
  'bulkOrder.create': 'Create bulk orders',
  'bulkOrder.read': 'Read a single bulk order',
  'bulkOrder.update': 'Update bulk orders',
  'bulkOrder.delete': 'Delete bulk orders',
  'bulkOrder.updateLineItem': 'Update a bulk-order line item',
  'bulkOrder.createDrawdown': 'Create a drawdown from a bulk order',
  'bulkOrder.proposeChange': 'Propose a change to a bulk order',
  'bulkOrder.listChangeRequests': 'List bulk-order change requests',
  'bulkOrder.approveChange': 'Approve a bulk-order change request',
  'bulkOrder.rejectChange': 'Reject a bulk-order change request',
  'bulkOrder.cancel': 'Cancel a bulk order',

  // ── Messages ────────────────────────────────────────────────────────────
  'message.createThread': 'Create a message thread',
  'message.listThreads': 'List message threads',
  'message.read': 'Read messages in a thread',
  'message.send': 'Send a message',

  // ── Vendors ─────────────────────────────────────────────────────────────
  'vendor.invite': 'Invite a vendor to the platform',
  'vendor.import': "Import your company's supplier list from a file",
  'vendor.list': 'List vendors',
  'vendor.readProfile': 'Read a vendor profile',
  'vendor.updateProfile': 'Update a vendor profile',
  'vendor.updateCategories': 'Set the vendor categories your company applies to a vendor',
  'vendor.branch.read': 'See the branches your company has recorded for a vendor',
  'vendor.branch.manage': "Add, edit and remove your company's branches of a vendor",
  'vendor.priceBook.manage':
    "Import a vendor's price list into your company's Price Books and see its prices",
  'vendor.warehouse.create': 'Add a vendor warehouse',
  'vendor.warehouse.update': 'Update a vendor warehouse',
  'vendor.warehouse.delete': 'Delete a vendor warehouse',
  'vendor.user.invite': 'Invite a user to a vendor company',
  'vendor.user.resendInvitation': 'Resend a vendor-user invitation',
  'vendor.user.cancelInvitation': 'Cancel a vendor-user invitation',
  'vendor.representatives.read': 'Read vendor representatives',
  'vendor.representatives.create': 'Add a vendor representative without an invitation',
  'vendor.representatives.delete': 'Remove a never-activated vendor representative',

  // ── RFQs ────────────────────────────────────────────────────────────────
  'rfq.list': 'List RFQs',
  'rfq.create': 'Create an RFQ',
  'rfq.export': 'Export RFQs',
  'rfq.read': 'Read an RFQ',
  'rfq.update': 'Update an RFQ',
  'rfq.send': 'Send an RFQ to vendors',
  'rfq.cancel': 'Cancel an RFQ',
  'rfq.copy': 'Duplicate an RFQ',
  'rfq.archive': 'Archive an RFQ',
  'rfq.approveQuote': 'Approve (award) a quote',
  'rfq.declineQuote': 'Decline a quote',
  'rfq.updateLineItem': 'Update an RFQ line item',
  'rfq.deleteLineItem': 'Delete an RFQ line item',
  'rfq.uploadDocument': 'Upload an RFQ document',
  'rfq.deleteDocument': 'Delete an RFQ document',
  'rfq.submitQuote': 'Submit a quote response',
  'rfq.updateQuote': 'Update a submitted quote',
  'rfq.readQuoteDetail': 'Read quote response detail',
  'rfq.checkAvailability': 'Check RFQ line items against active bulk orders (US 5.05)',
  'rfq.confirmCoverage': 'Confirm bulk-order coverage for a draft RFQ (US 5.05)',

  // ── Purchase orders ─────────────────────────────────────────────────────
  'po.list': 'List purchase orders',
  'po.create': 'Create a purchase order',
  'po.validateItems': 'Validate PO line items against bulk orders/RFQs',
  'po.update': 'Update a purchase order',
  'po.issue': 'Issue a draft purchase order',
  'po.confirm': 'Vendor confirms a PO',
  'po.accept': 'Vendor accepts a PO',
  'po.vendorDecline': 'Vendor declines a PO',
  'po.export': 'Export purchase orders',
  'po.exportSingle': 'Export a single purchase order',
  'po.uploadDocument': 'Upload a PO document',
  'po.deleteDocument': 'Delete a PO document',
  'po.copy': 'Duplicate a purchase order',
  'po.archive': 'Archive a purchase order',
  'po.read': 'Read a purchase order',
  'po.approve': 'Approve a purchase order',
  'po.decline': 'Decline a purchase order',
  'po.receive': 'Record a delivery/receipt against a purchase order',
  'po.proposeChange': 'Propose a PO change request',
  'po.listChangeRequests': 'List PO change requests',
  'po.approveChange': 'Approve a PO change request',
  'po.rejectChange': 'Reject a PO change request',

  // ── Material requests (Epic 6) ──────────────────────────────────────────
  'materialRequest.list': 'List material requests',
  'materialRequest.create': 'Create a material request',
  'materialRequest.read': 'Read a material request',
  'materialRequest.update': 'Update a draft material request',
  'materialRequest.submit': 'Submit a draft material request for approval',
  'materialRequest.cancel': 'Cancel a material request',
  'materialRequest.approve': 'Approve a submitted material request',
  'materialRequest.decline': 'Decline a submitted material request',
  'materialRequest.convert': 'Convert an approved material request into an RFQ or PO',

  // ── Inventory (Epic 7) ───────────────────────────────────────────────────
  'inventory.viewBalances': 'View on-hand stock balances',
  'inventory.viewMovements': 'View the inventory movement ledger',

  // ── Deliveries (Epic 6) ───────────────────────────────────────────────────
  'delivery.list': 'List delivery reports',
  'delivery.read': 'Read a single delivery report',
  'delivery.create': 'Create a delivery report',
  'delivery.approve': 'Approve a submitted delivery report',
  'delivery.reject': 'Reject a submitted delivery report',
  'delivery.uploadAttachment': 'Upload an attachment or damage photo to a delivery report',
  'delivery.deleteAttachment': 'Delete a delivery report attachment or damage photo',
  'delivery.generateLink': 'Generate a public QR delivery-submission link for a PO',

  // ── Roles & permissions (admin) ─────────────────────────────────────────
  'role.list': 'List roles and the permissions granted to each',
  'role.update': 'Grant or revoke permissions on a role',
  'role.create': 'Create custom roles',
  'role.delete': 'Delete a custom role',

  // ── Document intelligence ────────────────────────────────────────────────
  'docExtraction.create': 'Upload a document for AI extraction',
  'docExtraction.read': 'Read a document extraction job',
  'docExtraction.update': 'Edit a document extraction result',
  'docExtraction.confirm': 'Confirm an extracted document result',
  'docExtraction.delete': 'Delete a document extraction job',

  // ── Bill of materials (US 5.01) ──────────────────────────────────────────
  'bom.create': 'Create a project BOM from a reviewed extraction',
  'bom.read': 'Read project BOMs',
  'bom.update': 'Edit a project BOM line items in place',

  // ── Users ───────────────────────────────────────────────────────────────
  'user.list': 'List users',
  'user.create': 'Create and invite users',
  'user.update': 'Update users',
  'user.deactivate': 'Deactivate a user',
  'user.reactivate': 'Reactivate a user',
  'user.initiateResetPassword': 'Admin-initiate a user password reset',
  'user.resendInvitation': 'Resend a user invitation',
  'user.cancelInvitation': 'Cancel a pending user invitation',
} as const;

export type PermissionKey = keyof typeof PERMISSIONS;

export const ALL_PERMISSION_KEYS = Object.keys(PERMISSIONS) as PermissionKey[];

/**
 * Permissions that may carry an optional monetary threshold on the
 * RolePermission row (FOR-196). A null threshold means unlimited; a non-null
 * value caps the document total amount a holder can approve.
 *
 * Limited to PO and invoice approval in Release 1 per the ADR-0006 closed
 * list of approvable actions.
 */
export const THRESHOLD_AWARE_PERMISSIONS = ['po.approve', 'invoice.approve'] as const;

export type ThresholdAwarePermissionKey = (typeof THRESHOLD_AWARE_PERMISSIONS)[number];

export function isThresholdAware(key: string): key is ThresholdAwarePermissionKey {
  return (THRESHOLD_AWARE_PERMISSIONS as readonly string[]).includes(key);
}

const ALL_KEYS_LIST: PermissionKey[] = ALL_PERMISSION_KEYS;

/**
 * Default permission grants per role. Mirrors the @Roles() configuration the
 * codebase had immediately before this refactor — anyone migrating an existing
 * deployment ends up with identical authorisation behaviour after the
 * PermissionsBootstrap runs.
 *
 * SUPER_ADMIN gets every permission; the engine treats it as a regular role
 * with the full catalog rather than as a hard-coded bypass — that keeps the
 * model uniform and lets a Company Admin override later if desired.
 */
export const ROLE_DEFAULT_PERMISSIONS: Record<UserRole, PermissionKey[]> = {
  SUPER_ADMIN: [...ALL_KEYS_LIST],

  COMPANY_ADMIN: [
    'dashboard.viewPoCa',

    'project.list',
    'project.create',
    'project.update',
    'project.manageMembers',

    'company.create',
    'company.assignVendors',
    'company.readDocuments',
    'company.uploadDocument',
    'company.deleteDocument',
    'company.updateLogo',

    'invoice.list',
    'invoice.read',
    'invoice.export',
    'invoice.exportSingle',
    'invoice.approve',
    'invoice.reject',
    'invoice.bulkApprove',
    'invoice.uploadDocument',
    'invoice.deleteDocument',
    'invoice.upload',
    'invoice.review',

    'material.list',
    'material.listCategories',
    'material.suggestions',
    'material.create',
    'material.import',
    'material.detectDuplicates',
    'material.read',
    'material.update',
    // Scoped by ownership in the service: a company may archive / restore /
    // delete only its OWN materials. The shared public catalogue stays
    // read-only for contractors (spec FR-R1-D04) -> 403.
    'material.archive',
    'material.restore',
    'material.delete',
    'material.favourite',

    'materialList.list',
    'materialList.read',
    'materialList.create',
    'materialList.update',
    'materialList.delete',
    'materialList.manageItems',

    'bulkOrder.list',
    'bulkOrder.create',
    'bulkOrder.read',
    'bulkOrder.update',
    'bulkOrder.delete',
    'bulkOrder.updateLineItem',
    'bulkOrder.createDrawdown',
    'bulkOrder.proposeChange',
    'bulkOrder.listChangeRequests',
    'bulkOrder.approveChange',
    'bulkOrder.rejectChange',
    'bulkOrder.cancel',

    'message.createThread',
    'message.listThreads',
    'message.read',
    'message.send',

    'vendor.invite',
    'vendor.import',
    'vendor.list',
    'vendor.readProfile',
    'vendor.updateProfile',
    'vendor.updateCategories',
    'vendor.branch.read',
    'vendor.branch.manage',
    'vendor.priceBook.manage',
    'vendor.warehouse.create',
    'vendor.warehouse.update',
    'vendor.warehouse.delete',
    'vendor.representatives.read',
    'vendor.representatives.create',
    'vendor.representatives.delete',
    'vendor.user.invite',
    'vendor.user.resendInvitation',
    'vendor.user.cancelInvitation',

    'rfq.list',
    'rfq.create',
    'rfq.export',
    'rfq.read',
    'rfq.update',
    'rfq.send',
    'rfq.cancel',
    'rfq.copy',
    'rfq.archive',
    'rfq.approveQuote',
    'rfq.declineQuote',
    'rfq.updateLineItem',
    'rfq.deleteLineItem',
    'rfq.uploadDocument',
    'rfq.deleteDocument',
    'rfq.readQuoteDetail',
    'rfq.checkAvailability',
    'rfq.confirmCoverage',

    'po.list',
    'po.create',
    'po.validateItems',
    'po.update',
    'po.issue',
    'po.export',
    'po.exportSingle',
    'po.uploadDocument',
    'po.deleteDocument',
    'po.copy',
    'po.archive',
    'po.read',
    'po.approve',
    'po.decline',
    'po.receive',
    'po.proposeChange',
    'po.listChangeRequests',
    'po.approveChange',
    'po.rejectChange',

    'materialRequest.list',
    'materialRequest.create',
    'materialRequest.read',
    'materialRequest.update',
    'materialRequest.submit',
    'materialRequest.cancel',
    'materialRequest.approve',
    'materialRequest.decline',
    'materialRequest.convert',

    'inventory.viewBalances',
    'inventory.viewMovements',

    'delivery.list',
    'delivery.read',
    'delivery.create',
    'delivery.approve',
    'delivery.reject',
    'delivery.uploadAttachment',
    'delivery.deleteAttachment',
    'delivery.generateLink',

    'role.list',
    'role.update',
    'role.create',
    'role.delete',

    'user.list',
    'user.create',
    'user.update',
    'user.deactivate',
    'user.reactivate',
    'user.initiateResetPassword',
    'user.resendInvitation',
    'user.cancelInvitation',

    'docExtraction.create',
    'docExtraction.read',
    'docExtraction.update',
    'docExtraction.confirm',
    'docExtraction.delete',

    'bom.create',
    'bom.read',
    'bom.update',
  ],

  PROCUREMENT_OFFICER: [
    'dashboard.viewPoCa',

    'project.list',
    'project.create',
    'project.update',

    'company.create',
    'company.assignVendors',
    'company.readDocuments',
    'company.uploadDocument',
    'company.deleteDocument',
    'company.updateLogo',

    'invoice.list',
    'invoice.read',
    'invoice.export',
    'invoice.exportSingle',
    'invoice.approve',
    'invoice.reject',
    'invoice.bulkApprove',
    'invoice.uploadDocument',
    'invoice.deleteDocument',
    'invoice.upload',
    'invoice.review',

    'material.list',
    'material.listCategories',
    'material.suggestions',
    'material.create',
    'material.import',
    'material.detectDuplicates',
    'material.read',
    'material.update',
    // Scoped by ownership in the service: a company may archive / restore /
    // delete only its OWN materials. The shared public catalogue stays
    // read-only for contractors (spec FR-R1-D04) -> 403.
    'material.archive',
    'material.restore',
    'material.delete',
    'material.favourite',

    'materialList.list',
    'materialList.read',
    'materialList.create',
    'materialList.update',
    'materialList.delete',
    'materialList.manageItems',

    'bulkOrder.list',
    'bulkOrder.create',
    'bulkOrder.read',
    'bulkOrder.update',
    'bulkOrder.delete',
    'bulkOrder.updateLineItem',
    'bulkOrder.createDrawdown',
    'bulkOrder.proposeChange',
    'bulkOrder.listChangeRequests',
    'bulkOrder.approveChange',
    'bulkOrder.rejectChange',
    'bulkOrder.cancel',

    'message.createThread',
    'message.listThreads',
    'message.read',
    'message.send',

    'vendor.invite',
    'vendor.list',
    'vendor.readProfile',
    'vendor.updateProfile',
    'vendor.updateCategories',
    'vendor.branch.read',
    'vendor.branch.manage',
    'vendor.priceBook.manage',
    'vendor.warehouse.create',
    'vendor.warehouse.update',
    'vendor.warehouse.delete',
    'vendor.representatives.read',
    'vendor.representatives.create',
    'vendor.representatives.delete',
    'vendor.user.invite',
    'vendor.user.resendInvitation',
    'vendor.user.cancelInvitation',

    'rfq.list',
    'rfq.create',
    'rfq.export',
    'rfq.read',
    'rfq.update',
    'rfq.send',
    'rfq.cancel',
    'rfq.copy',
    'rfq.archive',
    'rfq.approveQuote',
    'rfq.declineQuote',
    'rfq.updateLineItem',
    'rfq.deleteLineItem',
    'rfq.uploadDocument',
    'rfq.deleteDocument',
    'rfq.readQuoteDetail',
    'rfq.checkAvailability',
    'rfq.confirmCoverage',

    'po.list',
    'po.create',
    'po.validateItems',
    'po.update',
    'po.issue',
    'po.export',
    'po.exportSingle',
    'po.uploadDocument',
    'po.deleteDocument',
    'po.copy',
    'po.archive',
    'po.read',
    'po.approve',
    'po.decline',
    'po.receive',
    'po.proposeChange',
    'po.listChangeRequests',
    'po.approveChange',
    'po.rejectChange',

    'materialRequest.list',
    'materialRequest.create',
    'materialRequest.read',
    'materialRequest.update',
    'materialRequest.submit',
    'materialRequest.cancel',
    'materialRequest.approve',
    'materialRequest.decline',
    'materialRequest.convert',

    'inventory.viewBalances',
    'inventory.viewMovements',

    'delivery.list',
    'delivery.read',
    'delivery.create',
    'delivery.approve',
    'delivery.reject',
    'delivery.uploadAttachment',
    'delivery.deleteAttachment',
    'delivery.generateLink',

    'user.update',

    'docExtraction.create',
    'docExtraction.read',
    'docExtraction.update',
    'docExtraction.confirm',
    'docExtraction.delete',

    'bom.create',
    'bom.read',
    'bom.update',
  ],

  FINANCIAL_OFFICER: [
    'dashboard.viewFinance',

    'project.list',

    'invoice.list',
    'invoice.read',
    'invoice.export',
    'invoice.exportSingle',
    'invoice.approve',
    'invoice.reject',
    'invoice.bulkApprove',
    'invoice.uploadDocument',
    'invoice.deleteDocument',
    'invoice.upload',
    'invoice.review',

    'material.list',
    'material.listCategories',
    'material.suggestions',
    'material.read',

    'materialList.list',
    'materialList.read',

    'bulkOrder.list',
    'bulkOrder.read',
    'bulkOrder.listChangeRequests',

    'po.list',
    'po.read',
    'po.export',
    'po.exportSingle',
    'po.listChangeRequests',

    'materialRequest.list',
    'materialRequest.read',

    'delivery.list',
    'delivery.read',

    'docExtraction.create',
    'docExtraction.read',
    'docExtraction.update',
    'docExtraction.confirm',
  ],

  WAREHOUSE_OFFICER: [
    'dashboard.viewWarehouse',

    'project.list',

    'material.list',
    'material.listCategories',
    'material.suggestions',
    'material.read',

    'materialList.list',
    'materialList.read',

    'po.list',
    'po.read',
    'po.receive',

    'materialRequest.list',
    'materialRequest.create',
    'materialRequest.read',
    'materialRequest.update',
    'materialRequest.submit',
    'materialRequest.cancel',

    'inventory.viewBalances',
    'inventory.viewMovements',

    'delivery.list',
    'delivery.read',
    'delivery.create',
    'delivery.uploadAttachment',
    'delivery.generateLink',
  ],

  FOREMAN: [
    'project.list',

    'material.list',
    'material.listCategories',
    'material.suggestions',
    'material.read',

    'materialList.list',
    'materialList.read',

    'message.createThread',
    'message.listThreads',
    'message.read',
    'message.send',

    'materialRequest.list',
    'materialRequest.create',
    'materialRequest.read',
    'materialRequest.update',
    'materialRequest.submit',
    'materialRequest.cancel',
  ],

  VENDOR: [
    'dashboard.viewVendor',

    'invoice.list',
    'invoice.read',
    'invoice.exportSingle',
    'invoice.uploadDocument',

    'material.list',
    'material.listCategories',
    'material.suggestions',
    'material.read',

    'materialList.list',
    'materialList.read',

    'bulkOrder.list',
    'bulkOrder.read',
    'bulkOrder.proposeChange',
    'bulkOrder.listChangeRequests',
    'bulkOrder.approveChange',
    'bulkOrder.rejectChange',
    'bulkOrder.cancel',

    'message.createThread',
    'message.listThreads',
    'message.read',
    'message.send',

    'vendor.readProfile',
    'vendor.updateProfile',
    // Deliberately NOT 'vendor.updateCategories': a Vendor Category is the
    // contractor's classification of this vendor, held on their assignment and
    // invisible to the vendor itself (ADR-0018). The vendor's own claim about
    // what it supplies is `Company.specialisations`, set via updateProfile.
    // Nor 'vendor.branch.*': a Vendor Branch is the contractor's own record of
    // this vendor (ADR-0022). A vendor does not manage "its" branches.
    // Nor 'vendor.priceBook.manage': a Price Book is the buyer's own prices
    // from this vendor (FOR-420) and is never shown to the vendor.
    'vendor.warehouse.create',
    'vendor.warehouse.update',
    'vendor.warehouse.delete',
    'vendor.user.invite',
    'vendor.user.resendInvitation',
    'vendor.user.cancelInvitation',
    'vendor.representatives.read',
    'vendor.representatives.create',
    'vendor.representatives.delete',

    'rfq.list',
    'rfq.export',
    'rfq.read',
    'rfq.submitQuote',
    'rfq.updateQuote',
    'rfq.readQuoteDetail',

    'po.list',
    'po.read',
    'po.confirm',
    'po.accept',
    'po.vendorDecline',
    'po.export',
    'po.exportSingle',
    'po.uploadDocument',
    'po.deleteDocument',
    'po.proposeChange',
    'po.listChangeRequests',
    'po.approveChange',
    'po.rejectChange',

    'user.list',
    'user.update',

    'docExtraction.create',
    'docExtraction.read',
    'docExtraction.update',
    'docExtraction.confirm',
  ],
};
