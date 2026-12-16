import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { ProjectStatus, UserRole } from '@prisma/client';

import { ProjectRequestCodeService } from '../project-request-code.service';

const prisma = { project: { findUnique: jest.fn(), updateMany: jest.fn() } };
const config = { get: () => 'https://app.test' };

const foreman = { id: 'f-1', email: 'f@t.com', role: UserRole.FOREMAN, companyId: 'c-1' };
const admin = { id: 'a-1', email: 'a@t.com', role: UserRole.COMPANY_ADMIN, companyId: 'c-1' };
const superAdmin = { id: 's-1', email: 's@t.com', role: UserRole.SUPER_ADMIN, companyId: null };

describe('ProjectRequestCodeService', () => {
  let service: ProjectRequestCodeService;

  beforeEach(() => {
    jest.resetAllMocks();
    service = new ProjectRequestCodeService(prisma as never, config as never);
  });

  describe('managing the code', () => {
    const issuedAt = new Date('2026-12-16T00:00:00Z');
    const live = { requestCode: 'abc', requestCodeIssuedAt: issuedAt };
    const none = { requestCode: null, requestCodeIssuedAt: null };

    it('returns the link, or nulls when there is none', async () => {
      prisma.project.findUnique.mockResolvedValueOnce(live).mockResolvedValueOnce(none);
      await expect(service.get('p-1')).resolves.toEqual({
        url: 'https://app.test/request/abc',
        issuedAt: issuedAt.toISOString(),
      });
      await expect(service.get('p-1')).resolves.toEqual({ url: null, issuedAt: null });
    });

    it('404s on an unknown project', async () => {
      prisma.project.findUnique.mockResolvedValue(null);
      await expect(service.get('nope')).rejects.toThrow(NotFoundException);
    });

    it('create only writes when the project has no code yet', async () => {
      prisma.project.findUnique.mockResolvedValue(live);
      await service.create('p-1');
      expect(prisma.project.updateMany).toHaveBeenCalledWith({
        where: { id: 'p-1', requestCode: null },
        data: {
          requestCode: expect.stringMatching(/^[\w-]{22}$/),
          requestCodeIssuedAt: expect.any(Date),
        },
      });
    });

    it('reissue overwrites with a different code each time', async () => {
      prisma.project.findUnique.mockResolvedValue(live);
      await service.reissue('p-1');
      await service.reissue('p-1');
      const [first, second] = prisma.project.updateMany.mock.calls.map(([arg]) => arg);
      expect(first.where).toEqual({ id: 'p-1' });
      expect(first.data.requestCode).not.toBe(second.data.requestCode);
    });

    it('revoke clears the code', async () => {
      prisma.project.findUnique.mockResolvedValue(none);
      await expect(service.revoke('p-1')).resolves.toEqual({ url: null, issuedAt: null });
      expect(prisma.project.updateMany).toHaveBeenCalledWith({
        where: { id: 'p-1' },
        data: none,
      });
    });
  });

  describe('resolve', () => {
    const project = (over = {}) => ({
      id: 'p-1',
      companyId: 'c-1',
      status: ProjectStatus.ONGOING,
      members: [],
      ...over,
    });

    it('gives a member the project', async () => {
      prisma.project.findUnique.mockResolvedValue(project({ members: [{ id: 'm-1' }] }));
      await expect(service.resolve('abc', foreman)).resolves.toEqual({ projectId: 'p-1' });
    });

    it('lets the company admin and super admin in without membership', async () => {
      prisma.project.findUnique.mockResolvedValue(project());
      await expect(service.resolve('abc', admin)).resolves.toEqual({ projectId: 'p-1' });
      await expect(service.resolve('abc', superAdmin)).resolves.toEqual({ projectId: 'p-1' });
    });

    it('refuses a non-member and an admin of another company', async () => {
      prisma.project.findUnique.mockResolvedValue(project());
      await expect(service.resolve('abc', foreman)).rejects.toThrow(ForbiddenException);
      await expect(service.resolve('abc', { ...admin, companyId: 'c-2' })).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('404s on a replaced code and on an archived project', async () => {
      prisma.project.findUnique
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(project({ status: ProjectStatus.ARCHIVED }));
      await expect(service.resolve('old', admin)).rejects.toThrow(NotFoundException);
      await expect(service.resolve('abc', admin)).rejects.toThrow(NotFoundException);
    });
  });
});
