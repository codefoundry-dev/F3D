import { getApiClient } from '../client';

import { CLIENT_ERRORS_PATHS } from './paths';

export interface ClientErrorReport {
  page: string;
  message: string;
  stack?: string;
  userId?: string;
}

export async function reportClientError(report: ClientErrorReport): Promise<void> {
  await getApiClient().post(CLIENT_ERRORS_PATHS.ROOT, report, { skipErrorHandler: true });
}
