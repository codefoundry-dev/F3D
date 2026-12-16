import * as apiClient from '@forethread/api-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { SupplierListingMatchSection } from './SupplierListingMatchSection';

vi.mock('@forethread/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof apiClient>();
  return { ...actual, getSupplierListingMatches: vi.fn(), startSupplierListingMatch: vi.fn() };
});

const mocked = (fn: unknown) => fn as ReturnType<typeof vi.fn>;
const mockedOverview = mocked(apiClient.getSupplierListingMatches);
const mockedStart = mocked(apiClient.startSupplierListingMatch);

const RUN: apiClient.SupplierListingMatchRunDto = {
  id: 'run-1',
  status: 'DONE',
  supplier: null,
  createItems: true,
  useAi: true,
  considered: 1631,
  attachedByBarcode: 4,
  attachedByPart: 2,
  newItems: 129,
  newItemsUnitAssumed: 129,
  attachedToNewItems: 129,
  heldForReview: 633,
  noMatch: 863,
  withAlternatives: 14,
  alternativePairs: 0,
  packSuggestions: 132,
  aiJudged: 360,
  aiFailed: 12,
  error: null,
  createdAt: '2026-12-13T10:00:00.000Z',
  finishedAt: '2026-12-13T10:01:00.000Z',
};

const overview = (
  over: Partial<apiClient.SupplierListingMatchRunsOverviewDto> = {},
): apiClient.SupplierListingMatchRunsOverviewDto => ({
  runs: [],
  aiAvailable: true,
  unmatched: 1625,
  heldForReview: 633,
  ...over,
});

function renderSection(onFinished?: () => void) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <SupplierListingMatchSection onFinished={onFinished} />
    </QueryClientProvider>,
  );
}

describe('SupplierListingMatchSection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockedOverview.mockResolvedValue(overview());
    mockedStart.mockResolvedValue({ ...RUN, status: 'RUNNING' });
  });

  it('says how many listings are waiting and how many are held for review', async () => {
    renderSection();

    const waiting = await screen.findByTestId('listing-match-waiting');
    expect(waiting.textContent).toContain('1625 listings are not attached to an item.');
    expect(waiting.textContent).toContain('633 of them are held for review.');
  });

  it('starts a run with new items off and AI on unless changed', async () => {
    renderSection();

    fireEvent.click(await screen.findByTestId('listing-match-start'));

    await waitFor(() => expect(mockedStart).toHaveBeenCalled());
    expect(mockedStart.mock.calls[0][0]).toEqual({ createItems: false, useAi: true });
  });

  it('sends the choices that were ticked', async () => {
    renderSection();

    fireEvent.click(await screen.findByTestId('listing-match-create-items'));
    fireEvent.click(screen.getByTestId('listing-match-use-ai'));
    fireEvent.click(screen.getByTestId('listing-match-start'));

    await waitFor(() => expect(mockedStart).toHaveBeenCalled());
    expect(mockedStart.mock.calls[0][0]).toEqual({ createItems: true, useAi: false });
  });

  it('runs without AI, and says why, when none is set up', async () => {
    mockedOverview.mockResolvedValue(overview({ aiAvailable: false }));
    renderSection();

    const useAi = await screen.findByTestId<HTMLInputElement>('listing-match-use-ai');
    expect(useAi.disabled).toBe(true);
    expect(useAi.checked).toBe(false);
    expect(screen.getByText(/AI is not set up on this server/)).toBeTruthy();

    fireEvent.click(screen.getByTestId('listing-match-start'));
    await waitFor(() => expect(mockedStart).toHaveBeenCalled());
    expect(mockedStart.mock.calls[0][0]).toEqual({ createItems: false, useAi: false });
  });

  it("shows the last run's report", async () => {
    mockedOverview.mockResolvedValue(overview({ runs: [RUN] }));
    renderSection();

    await screen.findByTestId('listing-match-report');
    expect(screen.getByTestId('listing-match-report-considered').textContent).toBe('1,631');
    expect(screen.getByTestId('listing-match-report-attached').textContent).toBe('6');
    expect(screen.getByTestId('listing-match-report-newItems').textContent).toBe('129');
    expect(screen.getByTestId('listing-match-report-heldForReview').textContent).toBe('633');
    const notes = screen.getByTestId('listing-match-notes').textContent ?? '';
    expect(notes).toContain('4 by barcode, 2 by manufacturer and part number.');
    expect(notes).toContain('129 new items were given the unit "each"');
    expect(notes).toContain('AI could not score 12 listings');
  });

  it('shows a run under way, stops a second one, and tells the page when it ends', async () => {
    mockedOverview.mockResolvedValueOnce(overview({ runs: [{ ...RUN, status: 'RUNNING' }] }));
    mockedOverview.mockResolvedValue(overview({ runs: [RUN] }));
    const onFinished = vi.fn();
    renderSection(onFinished);

    await screen.findByTestId('listing-match-running');
    expect(screen.getByTestId<HTMLButtonElement>('listing-match-start').disabled).toBe(true);
    expect(screen.queryByTestId('listing-match-report')).toBeNull();

    // The section reads again by itself until the run is done.
    await screen.findByTestId('listing-match-report', undefined, { timeout: 6000 });
    expect(onFinished).toHaveBeenCalledTimes(1);
  }, 10_000);

  it('says why a run stopped', async () => {
    mockedOverview.mockResolvedValue(
      overview({ runs: [{ ...RUN, status: 'FAILED', error: 'INTERRUPTED' }] }),
    );
    renderSection();

    const failed = await screen.findByTestId('listing-match-failed');
    expect(failed.textContent).toContain('the server restarted');
  });

  it('shows the error when a run cannot be started', async () => {
    mockedStart.mockRejectedValue({
      response: { data: { message: 'A match run is already under way. Wait for it to finish.' } },
    });
    renderSection();

    fireEvent.click(await screen.findByTestId('listing-match-start'));

    const error = await screen.findByTestId('listing-match-error');
    expect(error.textContent).toBeTruthy();
  });

  it('has nothing to start when every listing is attached', async () => {
    mockedOverview.mockResolvedValue(overview({ unmatched: 0, heldForReview: 0 }));
    renderSection();

    expect((await screen.findByTestId('listing-match-waiting')).textContent).toBe(
      'Every listing is attached to an item.',
    );
    expect(screen.getByTestId<HTMLButtonElement>('listing-match-start').disabled).toBe(true);
  });
});
