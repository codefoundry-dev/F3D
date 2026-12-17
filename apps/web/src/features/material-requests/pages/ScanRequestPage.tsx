import { isApiError, resolveProjectRequestCode } from '@forethread/api-client';
import { useTranslation } from '@forethread/i18n';
import { Button, PageLoader, buttonVariants } from '@forethread/ui-components';
import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';

import { ROUTES } from '@/app/route-config';
import { useCheckAuth } from '@/features/auth/services/auth.service';
import { useAuthStore } from '@/features/auth/state/auth.store';
import { clearReturnPath, saveReturnPath } from '@/shared/auth/returnPath';

/**
 * Where a project's material request QR code lands (FOR-426). Sends the person to
 * sign in if needed (and gets them back here after), then opens the request
 * wizard for the code's project.
 */
export default function ScanRequestPage() {
  const { t } = useTranslation('materialRequests');
  const { code = '' } = useParams<{ code: string }>();
  useCheckAuth();
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const isAuthLoading = useAuthStore((s) => s.isAuthLoading);

  useEffect(() => {
    if (isAuthLoading) return;
    if (isAuthenticated) clearReturnPath();
    else saveReturnPath(ROUTES.materialRequestScan.replace(':code', encodeURIComponent(code)));
  }, [isAuthenticated, isAuthLoading, code]);

  const { data, error, isFetching, refetch } = useQuery({
    queryKey: ['project-request-code', code],
    queryFn: () => resolveProjectRequestCode(code, { skipErrorHandler: true }),
    enabled: isAuthenticated,
    // Always ask: the code may have been turned off since it was last scanned.
    gcTime: 0,
    retry: false,
  });

  if (!isAuthLoading && !isAuthenticated) return <Navigate to={ROUTES.login} replace />;
  if (data) {
    return (
      <Navigate to={ROUTES.materialRequestNew.replace(':projectId', data.projectId)} replace />
    );
  }
  if (isFetching || !error) return <PageLoader />;

  const reason = isApiError(error, 404)
    ? 'inactive'
    : isApiError(error, 403)
      ? 'noAccess'
      : 'failed';

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-background px-4 py-8">
      <div
        className="flex w-full max-w-md flex-col items-center gap-2 rounded-2xl border border-border bg-card p-6 text-center shadow-sm"
        data-testid={`mr-scan-${reason}`}
      >
        <h1 className="text-xl font-bold text-foreground">{t(`scan.${reason}Title`)}</h1>
        <p className="text-sm text-muted-foreground">{t(`scan.${reason}Hint`)}</p>
        <div className="mt-4 flex w-full flex-col gap-2">
          {reason === 'failed' && (
            <Button onClick={() => void refetch()}>{t('scan.tryAgain')}</Button>
          )}
          <Link to={ROUTES.home} className={buttonVariants({ variant: 'outline' })}>
            {t('scan.goHome')}
          </Link>
        </div>
      </div>
    </div>
  );
}
