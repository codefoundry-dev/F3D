/**
 * Where to go after signing in, for a page that had to send someone to the
 * sign-in screen first. Every sign-in ends on `/`, where HomeRedirect reads this.
 *
 * Kept in sessionStorage (like the OTP session) because signing in spans several
 * pages, and a phone may reload the tab while its owner fetches the emailed code.
 * The destination page clears it on arrival.
 */
const KEY = 'forethread-web-return-path';

export function saveReturnPath(path: string): void {
  sessionStorage.setItem(KEY, path);
}

export function readReturnPath(): string | null {
  return sessionStorage.getItem(KEY);
}

export function clearReturnPath(): void {
  sessionStorage.removeItem(KEY);
}
