import { reportClientError } from '@forethread/api-client';
import { isRouteErrorResponse } from 'react-router-dom';

import { ROUTES } from '@/app/route-config';

// Upper bounds the backend accepts (ReportClientErrorDto).
const MAX_PAGE = 500;
const MAX_MESSAGE = 1000;
const MAX_STACK = 8000;

const SECRET_PARAMS = [':token', ':code'];

/** Routes whose address carries a secret: the segments before it, and its param name. */
const SECRET_ROUTES = Object.values(ROUTES).flatMap((route) => {
  const segments = route.split('/');
  const at = segments.findIndex((segment) => SECRET_PARAMS.includes(segment));
  return at === -1 ? [] : [{ before: segments.slice(0, at), param: segments[at] }];
});

/** Replaces the token or code in a guest link, which would let a log reader open it. */
function secretRemover(pathname: string): (text: string) => string {
  const segments = pathname.split('/');
  const route = SECRET_ROUTES.find(({ before }) =>
    // The router ignores case, so match the same way.
    before.every((segment, i) => segment === segments[i]?.toLowerCase()),
  );
  const secret = route && segments[route.before.length];
  if (!secret) return (text) => text;
  return (text) => text.split(secret).join(route.param);
}

function describeError(error: unknown): { message: string; stack?: string } {
  // React Router's own errors, e.g. 404 when no page has this address.
  if (isRouteErrorResponse(error)) {
    return { message: `${String(error.status)} ${error.statusText}` };
  }
  if (error instanceof Error) {
    return { message: `${error.name}: ${error.message}`, stack: error.stack };
  }
  return { message: String(error) };
}

/** Records that the error screen was shown (FOR-431). Never throws or rejects. */
export async function reportErrorScreen(
  error: unknown,
  pathname: string,
  userId?: string,
): Promise<void> {
  try {
    const clean = secretRemover(pathname);
    const { message, stack } = describeError(error);
    await reportClientError({
      page: clean(pathname).slice(0, MAX_PAGE),
      message: clean(message).slice(0, MAX_MESSAGE),
      stack: stack && clean(stack).slice(0, MAX_STACK),
      userId,
    });
  } catch {
    // The user is already looking at an error screen; a failed report adds nothing.
  }
}
