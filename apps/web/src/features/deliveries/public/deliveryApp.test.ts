import { ApiRequestError } from '@forethread/api-client';
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  DELIVERY_MANIFEST_URL,
  DELIVERY_SCOPE,
  DELIVERY_SW_URL,
  forgetDeliveryPo,
  isConnectionError,
  readRecentDeliveryPos,
  rememberDeliveryPo,
  useDeliveryAppShell,
  useOnlineStatus,
} from './deliveryApp';

function setOnline(value: boolean) {
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => value });
}

beforeEach(() => {
  localStorage.clear();
  setOnline(true);
});

afterEach(() => {
  setOnline(true);
});

describe('useDeliveryAppShell', () => {
  it('adds the manifest and home-screen tags, registers the worker, and cleans up', () => {
    const register = vi.fn().mockResolvedValue({});
    Object.defineProperty(window.navigator, 'serviceWorker', {
      configurable: true,
      value: { register },
    });

    const { unmount } = renderHook(() => useDeliveryAppShell());

    expect(document.head.querySelector('link[rel="manifest"]')).toHaveAttribute(
      'href',
      DELIVERY_MANIFEST_URL,
    );
    expect(
      document.head.querySelector('meta[name="apple-mobile-web-app-capable"]'),
    ).toHaveAttribute('content', 'yes');
    expect(register).toHaveBeenCalledWith(DELIVERY_SW_URL, { scope: DELIVERY_SCOPE });

    unmount();
    expect(document.head.querySelector('[data-delivery-app]')).toBeNull();
    // @ts-expect-error test cleanup of the stub
    delete window.navigator.serviceWorker;
  });
});

describe('useOnlineStatus', () => {
  it('follows the online and offline events', () => {
    const { result } = renderHook(() => useOnlineStatus());
    expect(result.current).toBe(true);
    act(() => {
      window.dispatchEvent(new Event('offline'));
    });
    expect(result.current).toBe(false);
    act(() => {
      window.dispatchEvent(new Event('online'));
    });
    expect(result.current).toBe(true);
  });
});

describe('isConnectionError', () => {
  it('is true for a request that got no answer', () => {
    expect(
      isConnectionError(new ApiRequestError({ message: 'Network error', statusCode: 0 })),
    ).toBe(true);
  });

  it('is false for a server refusal or a cancelled request', () => {
    expect(isConnectionError(new ApiRequestError({ message: 'Forbidden', statusCode: 403 }))).toBe(
      false,
    );
    expect(
      isConnectionError(new ApiRequestError({ message: 'Request cancelled', statusCode: 0 })),
    ).toBe(false);
    expect(isConnectionError(new Error('boom'))).toBe(false);
  });

  it('is true for any failure while the phone is offline', () => {
    setOnline(false);
    expect(isConnectionError(new Error('boom'))).toBe(true);
  });
});

describe('recent delivery POs', () => {
  it('keeps the newest five, newest first, without duplicates', () => {
    for (let i = 1; i <= 6; i++) rememberDeliveryPo(`tok-${i}`, `PO-${i}`, 1000 + i);
    rememberDeliveryPo('tok-3', 'PO-3', 2000);

    const recent = readRecentDeliveryPos(3000);
    expect(recent.map((r) => r.token)).toEqual(['tok-3', 'tok-6', 'tok-5', 'tok-4', 'tok-2']);
  });

  it('drops entries older than 30 days', () => {
    rememberDeliveryPo('old', 'PO-OLD', 0);
    expect(readRecentDeliveryPos(31 * 24 * 60 * 60 * 1000)).toEqual([]);
  });

  it('forgets a link', () => {
    rememberDeliveryPo('a', 'PO-A');
    rememberDeliveryPo('b', 'PO-B');
    forgetDeliveryPo('a');
    expect(readRecentDeliveryPos().map((r) => r.token)).toEqual(['b']);
  });

  it('ignores a corrupt store', () => {
    localStorage.setItem('forethread.delivery.recent', '{not json');
    expect(readRecentDeliveryPos()).toEqual([]);
  });
});
