import { i18n } from '@forethread/i18n';

function readName(value: unknown): string | null {
  const name = (value as { name?: unknown } | null | undefined)?.name;
  return typeof name === 'string' && name.trim() ? name : null;
}

/**
 * Display text for a `NOMINATED_APPROVER_CHANGED` history entry (FOR-427): who
 * was asked before and who is asked now. Shared by the PO, invoice and material
 * request timelines; returns null for any other action.
 */
export function describeNominationChange(entry: {
  action: string;
  metadata: Record<string, unknown> | null;
}): { label: string; detail: string | null } | null {
  if (entry.action !== 'NOMINATED_APPROVER_CHANGED') return null;

  const t = i18n.getFixedT(null, 'approvals');
  const from = readName(entry.metadata?.from);
  const to = readName(entry.metadata?.to);

  let detail: string | null = null;
  if (from && to) detail = t('history.fromTo', { from, to });
  else if (to) detail = t('history.added', { name: to });
  else if (from) detail = t('history.withdrawn', { name: from });

  return { label: t('history.changed'), detail };
}
