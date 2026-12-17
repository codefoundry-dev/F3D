import { ErrorPage as ErrorScreen } from '@forethread/ui-components';
import { useEffect } from 'react';
import { useLocation, useRouteError } from 'react-router-dom';

import { useAuthStore } from '@/features/auth/state/auth.store';
import { reportErrorScreen } from '@/shared/errors/reportErrorScreen';

/** The router's error screen. Reports each error it is shown for. */
export function ErrorPage() {
  const error = useRouteError();
  const { pathname } = useLocation();

  useEffect(() => {
    void reportErrorScreen(error, pathname, useAuthStore.getState().currentUser?.id);
  }, [error, pathname]);

  return <ErrorScreen />;
}
