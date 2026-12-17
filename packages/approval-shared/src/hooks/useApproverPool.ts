import {
  addApprovalNominations,
  changeApprovalNomination,
  getApproverPool,
  getProspectiveApproverPool,
  queryKeys,
  withdrawApprovalNomination,
  type ApprovalEntityType,
  type ApproverPoolView,
} from '@forethread/api-client';
import { useMutation, useQuery, useQueryClient, type UseQueryOptions } from '@tanstack/react-query';

/**
 * Query key for a document's Approver Pool. Entity-typed so a PO and an invoice
 * that happened to share an id can never collide in the cache.
 */
export function approverPoolQueryKey(
  entityType: ApprovalEntityType,
  entityId: string,
  amount?: number | null,
) {
  // The preview amount is part of the key: the Pool is a function of the total,
  // so a preview for an unsaved figure must not overwrite the saved document's
  // cached Pool (or be served in its place).
  return amount === undefined || amount === null
    ? (['approver-pool', entityType, entityId] as const)
    : (['approver-pool', entityType, entityId, { amount }] as const);
}

/**
 * A document's Approver Pool, its nominees, and who resolved it.
 *
 * The Pool is recomputed server-side on every call rather than snapshotted, so
 * this is deliberately a normal query with no long cache life: a member whose
 * cap was lowered must drop out of the panel, not linger because the client
 * cached them.
 */
export function useApproverPool(
  entityType: ApprovalEntityType,
  entityId: string | undefined,
  options?: {
    enabled?: boolean;
    /** Preview the Pool for an as-yet-unsaved total (the invoice review case). */
    amount?: number | null;
    /**
     * Fetch the *prospective* Pool — the one a new document of this type would
     * be routed to (FOR-347). For when no document exists yet: the MR wizard
     * creates-and-submits in one call, so the requester picks approvers before
     * there is an entity id. `entityId` is ignored. Material requests only —
     * the MR Pool is amount-free, so it is the same for every document.
     */
    prospective?: boolean;
  },
) {
  const prospective = options?.prospective ?? false;
  return useQuery({
    queryKey: prospective
      ? (['approver-pool', entityType, 'prospective'] as const)
      : approverPoolQueryKey(entityType, entityId ?? '', options?.amount),
    queryFn: () =>
      prospective
        ? getProspectiveApproverPool(entityType as 'MATERIAL_REQUEST')
        : getApproverPool(entityType, entityId as string, { amount: options?.amount }),
    enabled: (prospective || Boolean(entityId)) && (options?.enabled ?? true),
  } as UseQueryOptions<ApproverPoolView>);
}

/** Where each document's history lives in the cache — it records nomination changes. */
const HISTORY_QUERY_KEY: Record<ApprovalEntityType, (entityId: string) => readonly unknown[]> = {
  PURCHASE_ORDER: (id) => ['purchase-orders', id, 'action-log'],
  INVOICE: (id) => ['invoices', id, 'audit'],
  MATERIAL_REQUEST: (id) => queryKeys.materialRequests.audit(id),
};

/** Refresh everything a nomination change can be visible in. */
function useInvalidateAfterNomination(entityType: ApprovalEntityType, entityId: string) {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: approverPoolQueryKey(entityType, entityId) });
    // The nominee's notification bell gains a row; nothing about the document's
    // own status changes, because a Nomination confers no authority.
    void queryClient.invalidateQueries({ queryKey: ['notifications'] });
    void queryClient.invalidateQueries({ queryKey: HISTORY_QUERY_KEY[entityType](entityId) });
  };
}

/**
 * Nominate further Pool members on a document already awaiting approval
 * (FOR-308). Append-only: re-nominating an existing nominee is a server-side
 * no-op, so this can be called without first diffing against the current list.
 */
export function useAddNominations(entityType: ApprovalEntityType, entityId: string) {
  const invalidate = useInvalidateAfterNomination(entityType, entityId);
  return useMutation({
    mutationFn: (userIds: string[]) => addApprovalNominations(entityType, entityId, { userIds }),
    onSuccess: invalidate,
  });
}

/** Ask a different Pool member instead of a current nominee (FOR-427). */
export function useChangeNomination(entityType: ApprovalEntityType, entityId: string) {
  const invalidate = useInvalidateAfterNomination(entityType, entityId);
  return useMutation({
    mutationFn: ({ fromUserId, toUserId }: { fromUserId: string; toUserId: string }) =>
      changeApprovalNomination(entityType, entityId, fromUserId, { userId: toUserId }),
    onSuccess: invalidate,
  });
}

/**
 * Withdraw a nomination. Authority is untouched — the withdrawn
 * user keeps their place in the Pool and the document stays in their queue.
 */
export function useWithdrawNomination(entityType: ApprovalEntityType, entityId: string) {
  const invalidate = useInvalidateAfterNomination(entityType, entityId);
  return useMutation({
    mutationFn: (userId: string) => withdrawApprovalNomination(entityType, entityId, userId),
    onSuccess: invalidate,
  });
}
