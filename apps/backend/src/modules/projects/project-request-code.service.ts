import { randomBytes } from 'crypto';

import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ProjectStatus, UserRole } from '@prisma/client';

import { ERR } from '../../common/constants/error-messages.const';
import { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { PrismaService } from '../../prisma/prisma.service';

/** 128 bits, base64url — 22 characters, which keeps the printed QR coarse. */
const CODE_BYTES = 16;

export interface ProjectRequestCodeView {
  url: string | null;
  issuedAt: string | null;
}

/**
 * The QR code a project puts up on site to raise material requests (FOR-426).
 *
 * The code is not a credential: it names the project, and whoever scans it signs
 * in and must be allowed to see that project. That is why it lives in plain text
 * on the project rather than as an AccessToken — those are stored hashed and
 * expire, so the same QR could not be shown or printed a second time.
 */
@Injectable()
export class ProjectRequestCodeService {
  private readonly webAppUrl: string;

  constructor(
    private readonly prisma: PrismaService,
    config: ConfigService,
  ) {
    this.webAppUrl = config.get<string>('WEB_APP_URL', 'http://localhost:5179');
  }

  async get(projectId: string): Promise<ProjectRequestCodeView> {
    const project = await this.prisma.project.findUnique({
      where: { id: projectId },
      select: { requestCode: true, requestCodeIssuedAt: true },
    });
    if (!project) throw new NotFoundException(ERR.projects.notFound);

    return {
      url: project.requestCode ? `${this.webAppUrl}/request/${project.requestCode}` : null,
      issuedAt: project.requestCodeIssuedAt?.toISOString() ?? null,
    };
  }

  /** Leaves an existing code alone, so a stale page cannot kill a printed one. */
  async create(projectId: string): Promise<ProjectRequestCodeView> {
    await this.prisma.project.updateMany({
      where: { id: projectId, requestCode: null },
      data: this.newCode(),
    });
    return this.get(projectId);
  }

  async reissue(projectId: string): Promise<ProjectRequestCodeView> {
    await this.prisma.project.updateMany({ where: { id: projectId }, data: this.newCode() });
    return this.get(projectId);
  }

  async revoke(projectId: string): Promise<ProjectRequestCodeView> {
    await this.prisma.project.updateMany({
      where: { id: projectId },
      data: { requestCode: null, requestCodeIssuedAt: null },
    });
    return this.get(projectId);
  }

  /** The project behind a scanned code. Same access rule as ProjectAccessGuard. */
  async resolve(code: string, user: AuthenticatedUser): Promise<{ projectId: string }> {
    const project = await this.prisma.project.findUnique({
      where: { requestCode: code },
      select: {
        id: true,
        companyId: true,
        status: true,
        members: { where: { userId: user.id }, select: { id: true } },
      },
    });
    if (!project || project.status === ProjectStatus.ARCHIVED) {
      throw new NotFoundException(ERR.projects.requestCodeInactive);
    }

    const allowed =
      user.role === UserRole.SUPER_ADMIN ||
      (user.role === UserRole.COMPANY_ADMIN && user.companyId === project.companyId) ||
      project.members.length > 0;
    if (!allowed) throw new ForbiddenException(ERR.projects.notMember);

    return { projectId: project.id };
  }

  private newCode() {
    return {
      requestCode: randomBytes(CODE_BYTES).toString('base64url'),
      requestCodeIssuedAt: new Date(),
    };
  }
}
