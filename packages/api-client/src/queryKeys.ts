/**
 * Centralized TanStack Query key factory.
 * Use these instead of inline string arrays to prevent typos and ensure
 * consistent cache invalidation across the app.
 */
export const queryKeys = {
  purchaseOrders: {
    all: () => ['purchase-orders'] as const,
    list: (params?: Record<string, unknown>) =>
      [...queryKeys.purchaseOrders.all(), 'list', params] as const,
    detail: (id: string) => [...queryKeys.purchaseOrders.all(), id] as const,
  },
  materialRequests: {
    all: () => ['material-requests'] as const,
    list: (params?: Record<string, unknown>) =>
      [...queryKeys.materialRequests.all(), 'list', params] as const,
    detail: (id: string) => [...queryKeys.materialRequests.all(), id] as const,
    audit: (id: string) => [...queryKeys.materialRequests.all(), id, 'audit'] as const,
  },
  deliveries: {
    all: () => ['delivery-reports'] as const,
    list: (params?: Record<string, unknown>) =>
      [...queryKeys.deliveries.all(), 'list', params] as const,
    expected: (params?: Record<string, unknown>) =>
      [...queryKeys.deliveries.all(), 'expected', params] as const,
    detail: (id: string) => [...queryKeys.deliveries.all(), id] as const,
  },
  rfqs: {
    all: () => ['rfqs'] as const,
    list: (params?: Record<string, unknown>) => [...queryKeys.rfqs.all(), 'list', params] as const,
    detail: (id: string) => [...queryKeys.rfqs.all(), id] as const,
    selectForPo: () => [...queryKeys.rfqs.all(), 'select-for-po'] as const,
    coverage: (vendorId?: string, materialName?: string) =>
      [...queryKeys.rfqs.all(), 'coverage', vendorId, materialName] as const,
  },
  bulkOrders: {
    all: () => ['bulk-orders'] as const,
    list: (params?: Record<string, unknown>) =>
      [...queryKeys.bulkOrders.all(), 'list', params] as const,
    detail: (id: string) => [...queryKeys.bulkOrders.all(), id] as const,
    selectForPo: () => [...queryKeys.bulkOrders.all(), 'select-for-po'] as const,
    coverage: (vendorId?: string) => [...queryKeys.bulkOrders.all(), 'coverage', vendorId] as const,
  },
  dashboard: {
    poCa: () => ['dashboard', 'po-ca'] as const,
    vendor: () => ['dashboard', 'vendor'] as const,
    finance: () => ['dashboard', 'finance'] as const,
    superAdmin: () => ['dashboard', 'super-admin'] as const,
    adminPanel: () => ['dashboard', 'admin-panel'] as const,
    warehouse: () => ['dashboard', 'warehouse'] as const,
  },
  projects: {
    all: () => ['projects'] as const,
    list: (params?: Record<string, unknown>) =>
      [...queryKeys.projects.all(), 'list', params] as const,
    detail: (id: string) => [...queryKeys.projects.all(), id] as const,
    requestCode: (id: string) => [...queryKeys.projects.detail(id), 'request-code'] as const,
  },
  users: {
    all: () => ['users'] as const,
    list: (params?: Record<string, unknown>) => [...queryKeys.users.all(), 'list', params] as const,
    detail: (id: string) => [...queryKeys.users.all(), id] as const,
    me: () => [...queryKeys.users.all(), 'me'] as const,
  },
  invoices: {
    all: () => ['invoices'] as const,
    list: (params?: Record<string, unknown>) =>
      [...queryKeys.invoices.all(), 'list', params] as const,
    detail: (id: string) => [...queryKeys.invoices.all(), id] as const,
  },
  companies: {
    all: () => ['companies'] as const,
    list: (params?: Record<string, unknown>) =>
      [...queryKeys.companies.all(), 'list', params] as const,
    detail: (id: string) => [...queryKeys.companies.all(), id] as const,
    vendors: (id: string) => [...queryKeys.companies.all(), id, 'vendors'] as const,
  },
  priceBooks: {
    all: () => ['price-books'] as const,
    list: () => [...queryKeys.priceBooks.all(), 'list'] as const,
    detail: (id: string) => [...queryKeys.priceBooks.all(), 'detail', id] as const,
    rows: (id: string, params?: object) =>
      [...queryKeys.priceBooks.all(), 'rows', id, params ?? {}] as const,
    linePrices: (input: object) => [...queryKeys.priceBooks.all(), 'line-prices', input] as const,
  },
  vendors: {
    all: () => ['vendors'] as const,
    list: (params?: Record<string, unknown>) =>
      [...queryKeys.vendors.all(), 'list', params] as const,
  },
  materials: {
    all: () => ['materials'] as const,
    list: (params?: Record<string, unknown>) =>
      [...queryKeys.materials.all(), 'list', params] as const,
    detail: (id: string) => [...queryKeys.materials.all(), 'detail', id] as const,
    supplierListings: (id: string) =>
      [...queryKeys.materials.all(), 'supplier-listings', id] as const,
    supplierListingLoads: () => [...queryKeys.materials.all(), 'supplier-listing-loads'] as const,
    supplierListingMatches: () =>
      [...queryKeys.materials.all(), 'supplier-listing-matches'] as const,
    supplierListingReviews: (params?: object) =>
      [...queryKeys.materials.all(), 'supplier-listing-reviews', params ?? {}] as const,
    catalogueItemMergePreview: (retiredId: string, survivingId: string) =>
      [...queryKeys.materials.all(), 'merge-preview', retiredId, survivingId] as const,
    facets: () => [...queryKeys.materials.all(), 'facets'] as const,
    suggestions: (query: string) => [...queryKeys.materials.all(), 'suggestions', query] as const,
    suggestedAlternatives: (materialIds: string[]) =>
      [...queryKeys.materials.all(), 'suggested-alternatives', materialIds] as const,
    changeRequests: (params?: Record<string, unknown>) =>
      [...queryKeys.materials.all(), 'change-requests', params] as const,
  },
  materialLists: {
    all: () => ['material-lists'] as const,
    list: (params?: Record<string, unknown>) =>
      [...queryKeys.materialLists.all(), 'list', params] as const,
    detail: (id: string) => [...queryKeys.materialLists.all(), 'detail', id] as const,
  },
  docExtractions: {
    all: () => ['doc-extractions'] as const,
    list: (params?: Record<string, unknown>) =>
      [...queryKeys.docExtractions.all(), 'list', params] as const,
    detail: (id: string) => [...queryKeys.docExtractions.all(), id] as const,
    summary: (id: string) => [...queryKeys.docExtractions.all(), id, 'summary'] as const,
    items: (id: string, params?: Record<string, unknown>) =>
      [...queryKeys.docExtractions.all(), id, 'items', params] as const,
  },
  boms: {
    all: () => ['boms'] as const,
    byProject: (projectId: string) => [...queryKeys.boms.all(), 'project', projectId] as const,
    detail: (id: string) => [...queryKeys.boms.all(), id] as const,
  },
  notifications: {
    all: () => ['notifications'] as const,
    list: (params?: Record<string, unknown>) =>
      [...queryKeys.notifications.all(), 'list', params] as const,
    unreadCount: () => [...queryKeys.notifications.all(), 'unread-count'] as const,
  },
} as const;
