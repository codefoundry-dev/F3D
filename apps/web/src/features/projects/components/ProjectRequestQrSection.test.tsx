import type { ProjectDetail } from '@forethread/api-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useAuthStore } from '@/features/auth/state/auth.store';

import ProjectRequestQrSection from './ProjectRequestQrSection';

const api = vi.hoisted(() => ({
  getProjectRequestCode: vi.fn(),
  createProjectRequestCode: vi.fn(),
  reissueProjectRequestCode: vi.fn(),
  revokeProjectRequestCode: vi.fn(),
}));

vi.mock('@forethread/api-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@forethread/api-client')>()),
  ...api,
}));

const none = { url: null, issuedAt: null };
const codeA = { url: 'https://app.test/request/aaa', issuedAt: '2026-12-16T00:00:00.000Z' };
const codeB = { url: 'https://app.test/request/bbb', issuedAt: '2026-12-17T00:00:00.000Z' };

function renderSection({ permissions = ['project.update'], status = 'ONGOING' } = {}) {
  useAuthStore.getState().setAuth({
    id: 'u1',
    name: 'Ada',
    email: 'a@example.com',
    role: 'COMPANY_ADMIN',
    companyId: 'c1',
    permissions,
  });
  const project = { id: 'p1', name: 'Tower', code: 'PRJ-2026-001', status } as ProjectDetail;
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <ProjectRequestQrSection project={project} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/** The dialog's confirm button is the last one with the action's label. */
const confirmDialog = (name: RegExp) => {
  const buttons = screen.getAllByRole('button', { name });
  fireEvent.click(buttons[buttons.length - 1]);
};

describe('ProjectRequestQrSection', () => {
  beforeEach(() => {
    Object.values(api).forEach((fn) => fn.mockReset());
  });

  it('is hidden from people who cannot edit the project, and on archived projects', () => {
    renderSection({ permissions: [] }).unmount();
    renderSection({ status: 'ARCHIVED' });
    expect(screen.queryByTestId('project-request-qr')).not.toBeInTheDocument();
    expect(api.getProjectRequestCode).not.toHaveBeenCalled();
  });

  it('creates a code and shows its link', async () => {
    api.getProjectRequestCode.mockResolvedValue(none);
    api.createProjectRequestCode.mockResolvedValue(codeA);
    renderSection();
    fireEvent.click(await screen.findByTestId('request-qr-create'));
    expect(await screen.findByTestId('request-qr-link')).toHaveTextContent(codeA.url);
  });

  it('replaces the code only after confirmation', async () => {
    api.getProjectRequestCode.mockResolvedValue(codeA);
    api.reissueProjectRequestCode.mockResolvedValue(codeB);
    renderSection();
    fireEvent.click(await screen.findByTestId('request-qr-replace'));
    expect(api.reissueProjectRequestCode).not.toHaveBeenCalled();
    confirmDialog(/replace/i);
    await waitFor(() => expect(screen.getByTestId('request-qr-link')).toHaveTextContent(codeB.url));
  });

  it('turns the code off after confirmation', async () => {
    api.getProjectRequestCode.mockResolvedValue(codeA);
    api.revokeProjectRequestCode.mockResolvedValue(none);
    renderSection();
    fireEvent.click(await screen.findByTestId('request-qr-turn-off'));
    confirmDialog(/turn ?off/i);
    expect(await screen.findByTestId('request-qr-create')).toBeInTheDocument();
  });

  it('prints a sheet with the project on it, then removes the sheet', async () => {
    const print = vi.fn(() =>
      expect(screen.getByTestId('request-qr-sheet')).toHaveTextContent('PRJ-2026-001'),
    );
    vi.stubGlobal('print', print);
    api.getProjectRequestCode.mockResolvedValue(codeA);
    renderSection();
    fireEvent.click(await screen.findByTestId('request-qr-print'));
    expect(print).toHaveBeenCalledTimes(1);
    act(() => void window.dispatchEvent(new Event('afterprint')));
    expect(screen.queryByTestId('request-qr-sheet')).not.toBeInTheDocument();
    vi.unstubAllGlobals();
  });
});
