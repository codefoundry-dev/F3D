/**
 * Centralised error messages for the backend.
 *
 * All human-readable text lives in the i18n JSON file
 * (`packages/i18n/src/locales/en/errors.json`) so it can be translated.
 *
 * Usage:
 *   throw new NotFoundException(ERR.projects.notFound);
 *   throw new BadRequestException(ERR.storage.fileTooLarge('10MB'));
 */
import errors from '@forethread/i18n/locales/en/errors.json';

// Simple interpolation helper:  "Hello {{name}}" + { name: "World" } → "Hello World"
function t(template: string, params: Record<string, string | number>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (_, key: string) => String(params[key] ?? ''));
}

export const ERR = {
  // ── General ──────────────────────────────────────────────
  general: {
    accessDenied: errors.general.accessDenied,
    accessDeniedRoles: (roles: string) => t(errors.general.accessDeniedRoles, { roles }),
    accessDeniedPermissions: (permissions: string) =>
      t(errors.general.accessDeniedPermissions, { permissions }),
    notFound: errors.general.notFound,
    internalServerError: errors.general.internalServerError,
    badRequest: errors.general.badRequest,
  },

  // ── Auth ─────────────────────────────────────────────────
  auth: {
    invalidCredentials: errors.auth.invalidCredentials,
    accountNotActivated: errors.auth.accountNotActivated,
    invalidOtp: errors.auth.invalidOtp,
    otpNotFound: errors.auth.otpNotFound,
    otpExpired: errors.auth.otpExpired,
    accountLocked: errors.auth.accountLocked,
    sessionExpired: errors.auth.sessionExpired,
    invalidResetToken: errors.auth.invalidResetToken,
    invalidInvitationToken: errors.auth.invalidInvitationToken,
    invalidOrExpiredInvitationToken: errors.auth.invalidOrExpiredInvitationToken,
    refreshTokenMissing: errors.auth.refreshTokenMissing,
    invalidRefreshToken: errors.auth.invalidRefreshToken,
    accountNotActive: errors.auth.accountNotActive,
    authenticationRequired: errors.auth.authenticationRequired,
  },

  // ── Users ────────────────────────────────────────────────
  users: {
    notFound: errors.users.notFound,
    cannotCreateForOtherCompanies: errors.users.cannotCreateForOtherCompanies,
    cannotAssignRole: errors.users.cannotAssignRole,
    companyRequired: errors.users.companyRequired,
    emailAlreadyInUse: errors.users.emailAlreadyInUse,
    alreadyInactive: errors.users.alreadyInactive,
    notInactive: errors.users.notInactive,
    alreadyActivated: errors.users.alreadyActivated,
    onlyResetActiveUsers: errors.users.onlyResetActiveUsers,
    cannotCancelInvitation: errors.users.cannotCancelInvitation,
    noPasswordSet: errors.users.noPasswordSet,
    currentPasswordIncorrect: errors.users.currentPasswordIncorrect,
    cannotDeactivateSelf: errors.users.cannotDeactivateSelf,
    cannotDeactivateLastAdmin: errors.users.cannotDeactivateLastAdmin,
    cannotChangeLastAdminRole: errors.users.cannotChangeLastAdminRole,
  },

  // ── Companies ────────────────────────────────────────────
  companies: {
    notFound: (id: string) => t(errors.companies.notFound, { id }),
    notFoundGeneric: errors.companies.notFoundGeneric,
    contractorNotFound: errors.companies.contractorNotFound,
    notContractor: errors.companies.notContractor,
    invalidVendorIds: errors.companies.invalidVendorIds,
    vendorAssignmentNotFound: errors.companies.vendorAssignmentNotFound,
    contactEmailRequired: errors.companies.contactEmailRequired,
  },

  // ── Projects ─────────────────────────────────────────────
  projects: {
    notFound: errors.projects.notFound,
    notMember: errors.projects.notMember,
    requestCodeInactive: errors.projects.requestCodeInactive,
    endDateBeforeStart: errors.projects.endDateBeforeStart,
    duplicateName: errors.projects.duplicateName,
    cannotChangeAssignedUsers: errors.projects.cannotChangeAssignedUsers,
    cannotArchive: errors.projects.cannotArchive,
    invalidStatusTransition: (from: string, to: string) =>
      t(errors.projects.invalidStatusTransition, { from, to }),
    userNotMember: errors.projects.userNotMember,
    cannotRemoveLastMember: errors.projects.cannotRemoveLastMember,
    cannotRemoveLastAdmin: errors.projects.cannotRemoveLastAdmin,
    cannotRemoveCreator: errors.projects.cannotRemoveCreator,
    usersNotFoundOrInactive: (ids: string) => t(errors.projects.usersNotFoundOrInactive, { ids }),
    deliveryLocationRequired: errors.projects.deliveryLocationRequired,
    storageLocationRequired: errors.projects.storageLocationRequired,
    defaultDeliveryRequired: errors.projects.defaultDeliveryRequired,
    defaultStorageRequired: errors.projects.defaultStorageRequired,
    onlyOneDefaultDelivery: errors.projects.onlyOneDefaultDelivery,
    onlyOneDefaultStorage: errors.projects.onlyOneDefaultStorage,
    duplicateLocationName: (name: string) => t(errors.projects.duplicateLocationName, { name }),
  },

  // ── RFQs ─────────────────────────────────────────────────
  rfqs: {
    notFound: errors.rfqs.notFound,
    onlyClosedCanArchive: errors.rfqs.onlyClosedCanArchive,
    lineItemNotFound: errors.rfqs.lineItemNotFound,
    quoteNotFound: errors.rfqs.quoteNotFound,
    quoteLineItemNotFound: errors.rfqs.quoteLineItemNotFound,
    invalidQuoteAction: (action: string, status: string) =>
      t(errors.rfqs.invalidQuoteAction, { action, status }),
    projectNotFound: errors.rfqs.projectNotFound,
    invalidDeliveryLocation: errors.rfqs.invalidDeliveryLocation,
    invalidMaterialIds: errors.rfqs.invalidMaterialIds,
    invalidLineItem: errors.rfqs.invalidLineItem,
    invalidVendorIds: errors.rfqs.invalidVendorIds,
    invalidSalesReps: errors.rfqs.invalidSalesReps,
    holdForReleaseRequiresEarliestDelivery: errors.rfqs.holdForReleaseRequiresEarliestDelivery,
    cannotEditStatus: (status: string) => t(errors.rfqs.cannotEditStatus, { status }),
    cannotSendNotDraft: (status: string) => t(errors.rfqs.cannotSendNotDraft, { status }),
    mustHaveLineItems: errors.rfqs.mustHaveLineItems,
    mustHaveVendors: errors.rfqs.mustHaveVendors,
    mustHaveDeliveryLocation: errors.rfqs.mustHaveDeliveryLocation,
    invalidProjectIds: errors.rfqs.invalidProjectIds,
    lineItemProjectNotInRfq: errors.rfqs.lineItemProjectNotInRfq,
    swapOnlyDraft: errors.rfqs.swapOnlyDraft,
    coverageOnlyDraft: errors.rfqs.coverageOnlyDraft,
    coverageExceedsLineQuantity: errors.rfqs.coverageExceedsLineQuantity,
    awardSplitEmpty: errors.rfqs.awardSplitEmpty,
    awardNoPurchasableLines: errors.rfqs.awardNoPurchasableLines,
    awardSplitDuplicateLine: errors.rfqs.awardSplitDuplicateLine,
    awardSplitLineNotInRfq: errors.rfqs.awardSplitLineNotInRfq,
    awardSplitLineNotQuoted: errors.rfqs.awardSplitLineNotQuoted,
    awardSplitQuantityExceedsQuoted: errors.rfqs.awardSplitQuantityExceedsQuoted,
    awardSplitTotalExceedsRequested: (item: string) =>
      t(errors.rfqs.awardSplitTotalExceedsRequested, { item }),
  },

  // ── Purchase Orders ──────────────────────────────────────
  purchaseOrders: {
    notFound: errors.purchaseOrders.notFound,
    projectNotFound: errors.purchaseOrders.projectNotFound,
    vendorNotFound: errors.purchaseOrders.vendorNotFound,
    invalidDeliveryLocation: errors.purchaseOrders.invalidDeliveryLocation,
    invalidDeliveryRow: errors.purchaseOrders.invalidDeliveryRow,
    cannotApprove: (status: string) => t(errors.purchaseOrders.cannotApprove, { status }),
    cannotDecline: (status: string) => t(errors.purchaseOrders.cannotDecline, { status }),
    cannotEditNonDraft: errors.purchaseOrders.cannotEditNonDraft,
    cannotIssue: (status: string) => t(errors.purchaseOrders.cannotIssue, { status }),
    cannotIssueSplitParent: errors.purchaseOrders.cannotIssueSplitParent,
    holdForReleaseRequiresDeadline: errors.purchaseOrders.holdForReleaseRequiresDeadline,
    invalidQuoteLine: errors.purchaseOrders.invalidQuoteLine,
    cannotConfirm: (status: string) => t(errors.purchaseOrders.cannotConfirm, { status }),
    cannotAccept: (status: string) => t(errors.purchaseOrders.cannotAccept, { status }),
    cannotVendorDecline: (status: string) =>
      t(errors.purchaseOrders.cannotVendorDecline, { status }),
    onlyClosedCanArchive: errors.purchaseOrders.onlyClosedCanArchive,
    approvalThresholdExceeded: (amount: string, threshold: string, currency: string) =>
      t(errors.purchaseOrders.approvalThresholdExceeded, { amount, threshold, currency }),
    bulkOrderNotFound: errors.purchaseOrders.bulkOrderNotFound,
    bulkOrderLineNotFound: errors.purchaseOrders.bulkOrderLineNotFound,
    drawdownExceedsRemaining: (
      requested: number,
      line: string,
      remaining: number,
      bulkOrderNumber: string,
    ) =>
      t(errors.purchaseOrders.drawdownExceedsRemaining, {
        requested,
        line,
        remaining,
        bulkOrderNumber,
      }),
    lineNotFound: (lineItemId: string) => t(errors.purchaseOrders.lineNotFound, { lineItemId }),
    deliveredExceedsOrdered: (delivered: number, ordered: number) =>
      t(errors.purchaseOrders.deliveredExceedsOrdered, { delivered, ordered }),
  },

  // ── Bulk Orders ──────────────────────────────────────────
  bulkOrders: {
    notFound: errors.bulkOrders.notFound,
    lineItemNotFound: errors.bulkOrders.lineItemNotFound,
    cannotModifyClosed: errors.bulkOrders.cannotModifyClosed,
    insufficientQuantity: errors.bulkOrders.insufficientQuantity,
    changeRequestNotFound: errors.bulkOrders.changeRequestNotFound,
    changeRequestNotPending: errors.bulkOrders.changeRequestNotPending,
    cannotChangeOwnRequest: errors.bulkOrders.cannotChangeOwnRequest,
    alreadyCancelled: errors.bulkOrders.alreadyCancelled,
  },

  // ── Invoices ─────────────────────────────────────────────
  invoices: {
    notFound: errors.invoices.notFound,
    documentNotFound: errors.invoices.documentNotFound,
    cannotApprove: (status: string) => t(errors.invoices.cannotApprove, { status }),
    cannotReject: (status: string) => t(errors.invoices.cannotReject, { status }),
    noIdsProvided: errors.invoices.noIdsProvided,
    notReviewed: errors.invoices.notReviewed,
    approvalThresholdExceeded: (amount: string, threshold: string) =>
      t(errors.invoices.approvalThresholdExceeded, { amount, threshold }),
    cannotReview: (status: string) => t(errors.invoices.cannotReview, { status }),
    reviewPoNotFound: errors.invoices.reviewPoNotFound,
    reviewPoRequired: errors.invoices.reviewPoRequired,
    reviewPoNotBillable: errors.invoices.reviewPoNotBillable,
    approvePoRequired: errors.invoices.approvePoRequired,
    intakeNotAnInvoice: (kind: string | null) =>
      kind
        ? t(errors.invoices.intakeNotAnInvoiceKind, { kind })
        : errors.invoices.intakeNotAnInvoice,
    intakeNoPoNumber: errors.invoices.intakeNoPoNumber,
    intakePoNotFound: (numbers: string) => t(errors.invoices.intakePoNotFound, { numbers }),
    intakePoNotBillable: (numbers: string) => t(errors.invoices.intakePoNotBillable, { numbers }),
    intakeSeveralPos: (numbers: string) => t(errors.invoices.intakeSeveralPos, { numbers }),
    intakeUnreadable: errors.invoices.intakeUnreadable,
  },

  // ── Approver Pool + Nomination (ADR-0006 amendment) ──────
  approvals: {
    notNominator: errors.approvals.notNominator,
    notPending: errors.approvals.notPending,
    nomineeNotInPool: (name: string) => t(errors.approvals.nomineeNotInPool, { name }),
    nomineeUnknown: errors.approvals.nomineeUnknown,
    nominationNotFound: errors.approvals.nominationNotFound,
    alreadyNominated: errors.approvals.alreadyNominated,
  },

  // ── Storage / Files ──────────────────────────────────────
  storage: {
    noFileProvided: errors.storage.noFileProvided,
    fileTooLarge: (size: string) => t(errors.storage.fileTooLarge, { size }),
    fileTypeNotAllowed: errors.storage.fileTypeNotAllowed,
    documentTypeNotAllowed: errors.storage.documentTypeNotAllowed,
    onlyImagesAllowed: errors.storage.onlyImagesAllowed,
    onlyImagesAllowedFormats: errors.storage.onlyImagesAllowedFormats,
    fileNotFound: errors.storage.fileNotFound,
  },

  // ── Export ───────────────────────────────────────────────
  export: {
    invalidFormatCsvPdfXlsx: errors.export.invalidFormatCsvPdfXlsx,
    invalidFormatPdfCsv: errors.export.invalidFormatPdfCsv,
  },

  // ── Materials ──────────────────────────────────────────────
  materials: {
    notFound: errors.materials.notFound,
    duplicateName: errors.materials.duplicateName,
    companyCodeTaken: errors.materials.companyCodeTaken,
    companyCodeReserved: errors.materials.companyCodeReserved,
    referenced: (count: number) => t(errors.materials.referenced, { count }),
    invalidStatusTransition: (status: string) =>
      t(errors.materials.invalidStatusTransition, { status }),
    changeRequestNotFound: errors.materials.changeRequestNotFound,
    changeRequestNotPending: errors.materials.changeRequestNotPending,
    publicReadOnly: errors.materials.publicReadOnly,
    categoryNotFound: errors.materials.categoryNotFound,
    categoryNameRequired: errors.materials.categoryNameRequired,
    categoryDuplicateName: errors.materials.categoryDuplicateName,
    categoryInactive: errors.materials.categoryInactive,
    categoryProtected: errors.materials.categoryProtected,
    supplierListingNotFound: errors.materials.supplierListingNotFound,
    supplierListingSuperAdminOnly: errors.materials.supplierListingSuperAdminOnly,
    attributeMasterOnly: errors.materials.attributeMasterOnly,
    attributeNotOfType: errors.materials.attributeNotOfType,
    attributeNameRequired: errors.materials.attributeNameRequired,
    attributeSuperAdminOnly: errors.materials.attributeSuperAdminOnly,
    supplierListingMasterOnly: errors.materials.supplierListingMasterOnly,
    supplierNotFound: errors.materials.supplierNotFound,
    supplierCodeRequired: errors.materials.supplierCodeRequired,
    supplierListingExists: errors.materials.supplierListingExists,
    supplierCodeTaken: (item: string) => t(errors.materials.supplierCodeTaken, { item }),
    unitNotInList: (unit: string) => t(errors.materials.unitNotInList, { unit }),
    baseUnitHasPackQuantities: (count: number) =>
      t(errors.materials.baseUnitHasPackQuantities, { count }),
    packQuantityNeedsSellingUnit: errors.materials.packQuantityNeedsSellingUnit,
    packQuantityNeedsBaseUnit: errors.materials.packQuantityNeedsBaseUnit,
    supplierCodeUnmatched: errors.materials.supplierCodeUnmatched,
    listingFileRequired: errors.materials.listingFileRequired,
    listingFileUnreadable: errors.materials.listingFileUnreadable,
    listingFileEmpty: errors.materials.listingFileEmpty,
    listingMappingInvalid: errors.materials.listingMappingInvalid,
    listingMappingNeedsCode: errors.materials.listingMappingNeedsCode,
    listingMappingNeedsName: errors.materials.listingMappingNeedsName,
    listingMappingUnknownColumn: (column: string) =>
      t(errors.materials.listingMappingUnknownColumn, { column }),
    listingLoadSourceInvalid: errors.materials.listingLoadSourceInvalid,
    listingMatchRunning: errors.materials.listingMatchRunning,
    packQuantitySameUnit: errors.materials.packQuantitySameUnit,
    listingAlreadyAttached: errors.materials.listingAlreadyAttached,
    listingNotAttached: errors.materials.listingNotAttached,
    reviewItemNotFound: errors.materials.reviewItemNotFound,
    itemListsSupplier: (item: string) => t(errors.materials.itemListsSupplier, { item }),
    baseUnitNotInList: (unit: string) => t(errors.materials.baseUnitNotInList, { unit }),
    mergeBlocked: errors.materials.mergeBlocked,
    itemNameRequired: errors.materials.itemNameRequired,
  },

  // ── Material lists (US 5.05) ───────────────────────────────
  materialLists: {
    notFound: errors.materialLists.notFound,
    invalidMaterialIds: errors.materialLists.invalidMaterialIds,
  },

  // ── Material requests (Epic 6) ─────────────────────────────
  materialRequests: {
    notFound: errors.materialRequests.notFound,
    projectNotFound: errors.materialRequests.projectNotFound,
    invalidLineItem: errors.materialRequests.invalidLineItem,
    invalidLinePhoto: errors.materialRequests.invalidLinePhoto,
    invalidMaterialIds: errors.materialRequests.invalidMaterialIds,
    invalidDeliveryLocation: errors.materialRequests.invalidDeliveryLocation,
    cannotUpdateNonDraft: errors.materialRequests.cannotUpdateNonDraft,
    cannotCancel: (status: string) => t(errors.materialRequests.cannotCancel, { status }),
    cannotConvertNotApproved: errors.materialRequests.cannotConvertNotApproved,
    vendorRequired: errors.materialRequests.vendorRequired,
    nomineesRequireSubmit: errors.materialRequests.nomineesRequireSubmit,
    cannotReviewOwn: errors.materialRequests.cannotReviewOwn,
  },

  // ── Vendors ─────────────────────────────────────────────
  vendors: {
    alreadyAssigned: errors.vendors.alreadyAssigned,
    projectNotFound: errors.vendors.projectNotFound,
    oneOffOnOtherProject: errors.vendors.oneOffOnOtherProject,
    notOneOff: errors.vendors.notOneOff,
    oneOffWrongProject: errors.vendors.oneOffWrongProject,
    companyEmailInUse: errors.vendors.companyEmailInUse,
    userEmailInUse: errors.vendors.userEmailInUse,
    notFound: errors.vendors.notFound,
    accessDenied: errors.vendors.accessDenied,
    warehouseNotFound: errors.vendors.warehouseNotFound,
    representativeNotFound: errors.vendors.representativeNotFound,
    noPendingInvitation: errors.vendors.noPendingInvitation,
    cannotRemoveActiveRepresentative: errors.vendors.cannotRemoveActiveRepresentative,
    cannotRemoveDeactivatedRepresentative: errors.vendors.cannotRemoveDeactivatedRepresentative,
    representativeReferencedByRfqs: errors.vendors.representativeReferencedByRfqs,
    importNeedsContractor: errors.vendors.importNeedsContractor,
    importFileRequired: errors.vendors.importFileRequired,
    importFileUnreadable: errors.vendors.importFileUnreadable,
    importFileEmpty: errors.vendors.importFileEmpty,
    importTooManyRows: (max: number) => t(errors.vendors.importTooManyRows, { max }),
    importMappingInvalid: errors.vendors.importMappingInvalid,
    importMappingNeedsVendorName: errors.vendors.importMappingNeedsVendorName,
    importMappingUnknownColumn: (column: string) =>
      t(errors.vendors.importMappingUnknownColumn, { column }),
    importMappingColumnUsedTwice: (column: string) =>
      t(errors.vendors.importMappingColumnUsedTwice, { column }),
    importChanged: errors.vendors.importChanged,
    categoriesNeedContractor: errors.vendors.categoriesNeedContractor,
    branchesNeedContractor: errors.vendors.branchesNeedContractor,
    branchNotFound: errors.vendors.branchNotFound,
    branchCodeInUse: errors.vendors.branchCodeInUse,
    branchContactNotRepresentative: errors.vendors.branchContactNotRepresentative,
    branchNotOfVendor: errors.vendors.branchNotOfVendor,
    branchInUse: errors.vendors.branchInUse,
  },

  // ── Price Books (FOR-420) ──────────────────────────────
  priceBooks: {
    needsCompany: errors.priceBooks.needsCompany,
    notFound: errors.priceBooks.notFound,
    vendorNotAssigned: errors.priceBooks.vendorNotAssigned,
    branchRequired: errors.priceBooks.branchRequired,
    fileRequired: errors.priceBooks.fileRequired,
    fileUnreadable: errors.priceBooks.fileUnreadable,
    fileEmpty: errors.priceBooks.fileEmpty,
    mappingInvalid: errors.priceBooks.mappingInvalid,
    mappingNeedsCode: errors.priceBooks.mappingNeedsCode,
    mappingNeedsPrice: errors.priceBooks.mappingNeedsPrice,
    mappingUnknownColumn: (column: string) => t(errors.priceBooks.mappingUnknownColumn, { column }),
    lookupNotAllowed: errors.priceBooks.lookupNotAllowed,
  },

  // ── Messages ───────────────────────────────────────────
  messages: {
    threadNotFound: errors.messages.threadNotFound,
    notParticipant: errors.messages.notParticipant,
    noContextAccess: errors.messages.noContextAccess,
    documentClosed: errors.messages.documentClosed,
    emptyMessage: errors.messages.emptyMessage,
  },

  // ── Quotes ─────────────────────────────────────────────
  quotes: {
    rfqNotOpen: errors.quotes.rfqNotOpen,
    notInvited: errors.quotes.notInvited,
    alreadySubmitted: errors.quotes.alreadySubmitted,
    notFound: errors.quotes.notFound,
    notOwner: errors.quotes.notOwner,
    onlyVendor: errors.quotes.onlyVendor,
    vendorNoCompany: errors.quotes.vendorNoCompany,
  },

  // ── Views ────────────────────────────────────────────────
  views: {
    notFound: errors.views.notFound,
  },

  // ── Roles & permissions ──────────────────────────────────
  roles: {
    unknownRole: (role: string) => t(errors.roles.unknownRole, { role }),
    unknownPermission: (key: string) => t(errors.roles.unknownPermission, { key }),
    cannotModifySuperAdmin: errors.roles.cannotModifySuperAdmin,
    thresholdNotSupported: (key: string) => t(errors.roles.thresholdNotSupported, { key }),
    thresholdRequiresGrant: (key: string) => t(errors.roles.thresholdRequiresGrant, { key }),
    invalidThreshold: (key: string) => t(errors.roles.invalidThreshold, { key }),
    customRoleNotFound: errors.roles.customRoleNotFound,
    duplicateCustomRoleName: (name: string) => t(errors.roles.duplicateCustomRoleName, { name }),
    emptyCustomRoleName: errors.roles.emptyCustomRoleName,
    customRoleInUse: (name: string, count: number) =>
      t(errors.roles.customRoleInUse, { name, count }),
    customRoleSuperAdmin: errors.roles.customRoleSuperAdmin,
  },

  // ── Document extractions ─────────────────────────────────
  // ── Bills of materials (US 5.01) ─────────────────────────
  boms: {
    notFound: errors.boms.notFound,
    duplicateMatch: errors.boms.duplicateMatch,
  },

  docExtractions: {
    notFound: errors.docExtractions.notFound,
    notReadyForEdit: errors.docExtractions.notReadyForEdit,
    notReadyForConfirm: errors.docExtractions.notReadyForConfirm,
    alreadyConfirmed: errors.docExtractions.alreadyConfirmed,
    geminiNotConfigured: errors.docExtractions.geminiNotConfigured,
  },

  // ── Access tokens (tokenized vendor links — FOR-201) ─────
  accessTokens: {
    missing: errors.accessTokens.missing,
    malformed: errors.accessTokens.malformed,
    invalid: errors.accessTokens.invalid,
    expired: errors.accessTokens.expired,
    alreadyUsed: errors.accessTokens.alreadyUsed,
    revoked: errors.accessTokens.revoked,
    tooManyAttempts: errors.accessTokens.tooManyAttempts,
    wrongPurpose: errors.accessTokens.wrongPurpose,
  },
} as const;
