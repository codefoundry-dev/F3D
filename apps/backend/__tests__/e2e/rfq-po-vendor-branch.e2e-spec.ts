import type { INestApplication } from '@nestjs/common';
import { UserRole, UserStatus } from '@prisma/client';
import request from 'supertest';

import type { PrismaService } from '../../src/prisma/prisma.service';

import {
  AuthTokens,
  authRequest,
  bootstrapTestApp,
  loginUser,
  MockEmailService,
  SEED_USERS,
  teardownTestApp,
} from './test-helpers';

/**
 * FOR-418: an RFQ and a PO can be addressed to one of the buying company's own
 * branches of a vendor. The branch follows the document: the vendor's
 * invitation names it, a PO raised from the RFQ keeps it, and a branch that a
 * document points at can no longer be removed.
 */
describe('RFQ and PO vendor branch (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let emailService: MockEmailService;
  let admin: AuthTokens;

  const stamp = Date.now();
  const vendorEmail = `branch-vendor-${stamp}@for418.local`;
  let vendorId: string;
  let vendorUserId: string;
  let branchId: string;
  let rexelBranchId: string;
  let rexelId: string;
  let projectId: string;
  let deliveryLocationId: string;
  let materialId: string;
  let rfqId: string;
  const poIds: string[] = [];

  const branchBody = (code: string) => ({
    name: 'Brisbane',
    code,
    address: '1 Queen St, Brisbane QLD 4000',
    bankAccountName: 'Brisbane Trading',
    bankBsb: '064-000',
    bankAccountNumber: '12345678',
  });

  const poBody = (extra: Record<string, unknown> = {}) => ({
    projectId,
    vendorId,
    deliveryLocationId,
    lineItems: [
      {
        materialId,
        description: 'Branch test line',
        quantityOrdered: 2,
        unitOfMeasure: 'pcs',
        unitPrice: 10,
      },
    ],
    ...extra,
  });

  beforeAll(async () => {
    const ctx = await bootstrapTestApp();
    app = ctx.app;
    prisma = ctx.prisma;
    emailService = ctx.emailService;
    admin = await loginUser(SEED_USERS.companyAdmin.email, SEED_USERS.companyAdmin.password);

    const project = await prisma.project.findFirstOrThrow({
      where: {
        company: { abn: 'TEST-CONTRACTOR-001' },
        locations: { some: { type: 'DELIVERY' } },
      },
      select: {
        id: true,
        locations: { where: { type: 'DELIVERY' }, select: { id: true }, take: 1 },
      },
    });
    projectId = project.id;
    deliveryLocationId = project.locations[0].id;
    materialId = (await prisma.material.findFirstOrThrow({ select: { id: true } })).id;

    // A vendor of TestCo's with one invited rep, so the RFQ goes out as a
    // tokenised invitation the test can read back.
    const vendor = await authRequest('post', '/v1/companies', admin.accessToken)
      .send({ type: 'VENDOR', legalName: `Branch Vendor ${stamp}`, contactEmail: vendorEmail })
      .expect(201);
    vendorId = vendor.body.data.id;
    vendorUserId = (
      await prisma.user.create({
        data: {
          email: vendorEmail,
          name: 'Branch Rep',
          role: UserRole.VENDOR,
          status: UserStatus.INVITED,
          companyId: vendorId,
        },
        select: { id: true },
      })
    ).id;

    const branch = await authRequest('post', `/v1/vendors/${vendorId}/branches`, admin.accessToken)
      .send({ ...branchBody(`BNE-${stamp}`), contactIds: [vendorUserId] })
      .expect(201);
    branchId = branch.body.data.id;

    // A branch of a different vendor (Rexel), to prove a branch cannot be
    // borrowed across vendors.
    rexelId = (
      await prisma.company.findFirstOrThrow({
        where: { contactEmail: 'orders@rexel.local', type: 'VENDOR' },
        select: { id: true },
      })
    ).id;
    const rexelBranch = await authRequest(
      'post',
      `/v1/vendors/${rexelId}/branches`,
      admin.accessToken,
    )
      .send(branchBody(`RX-${stamp}`))
      .expect(201);
    rexelBranchId = rexelBranch.body.data.id;
  });

  afterAll(async () => {
    for (const id of poIds) {
      await prisma.purchaseOrder.delete({ where: { id } }).catch(() => undefined);
    }
    if (rfqId) {
      await prisma.accessToken.deleteMany({ where: { subjectId: rfqId } });
      await prisma.rfqVendor.deleteMany({ where: { rfqId } });
      await prisma.rfqLineItem.deleteMany({ where: { rfqId } });
      await prisma.rfq.delete({ where: { id: rfqId } }).catch(() => undefined);
    }
    await prisma.vendorBranch.deleteMany({ where: { id: { in: [branchId, rexelBranchId] } } });
    await prisma.user.delete({ where: { id: vendorUserId } }).catch(() => undefined);
    await prisma.companyVendorAssignment.deleteMany({ where: { vendorId } });
    await prisma.company.delete({ where: { id: vendorId } }).catch(() => undefined);
    await teardownTestApp();
    void app;
  });

  const rfqBody = (vendorBranches: { vendorId: string; branchId: string }[]) => ({
    projectId,
    deliveryLocationId,
    deadlineEnd: '2027-12-01',
    vendorIds: [vendorId],
    vendorBranches,
    lineItems: [{ materialId, quantity: 3, uom: 'pcs', costCode: 'CC-418' }],
  });

  it('refuses a branch that belongs to a different vendor', async () => {
    await authRequest('post', '/v1/rfqs', admin.accessToken)
      .send(rfqBody([{ vendorId, branchId: rexelBranchId }]))
      .expect(400);
  });

  it('an RFQ addresses a vendor at the chosen branch', async () => {
    const created = await authRequest('post', '/v1/rfqs', admin.accessToken)
      .send(rfqBody([{ vendorId, branchId }]))
      .expect(201);
    rfqId = created.body.data.id;

    const detail = await authRequest('get', `/v1/rfqs/${rfqId}`, admin.accessToken).expect(200);
    expect(detail.body.data.vendors[0].branch).toMatchObject({
      id: branchId,
      name: 'Brisbane',
      code: `BNE-${stamp}`,
    });
  });

  it('editing the RFQ vendors without naming branches keeps the branch', async () => {
    await authRequest('patch', `/v1/rfqs/${rfqId}`, admin.accessToken)
      .send({ vendorIds: [vendorId] })
      .expect(200);

    const detail = await authRequest('get', `/v1/rfqs/${rfqId}`, admin.accessToken).expect(200);
    expect(detail.body.data.vendors[0].branch?.id).toBe(branchId);
  });

  it("the vendor's invitation names the branch, and nothing about its payment details", async () => {
    emailService.clear();
    await authRequest('post', `/v1/rfqs/${rfqId}/send`, admin.accessToken).send({}).expect(200);

    let token: string | undefined;
    for (let attempt = 0; attempt < 40 && !token; attempt++) {
      token = emailService.sentEmails
        .find((sent) => sent.to === vendorEmail && sent.url?.includes('/invitation/'))
        ?.url?.split('/invitation/')[1];
      if (!token) await new Promise((r) => setTimeout(r, 100));
    }
    expect(token).toBeTruthy();

    const guest = await request(app.getHttpServer())
      .get(`/v1/rfqs/invitation/${token}`)
      .expect(200);
    expect(guest.body.data.vendorBranch).toEqual({ name: 'Brisbane', code: `BNE-${stamp}` });
    expect(JSON.stringify(guest.body)).not.toContain('12345678');
  });

  it('a PO is addressed to a branch of its vendor', async () => {
    const created = await authRequest('post', '/v1/purchase-orders', admin.accessToken)
      .send(poBody({ vendorBranchId: branchId }))
      .expect(201);
    poIds.push(created.body.data.id);

    expect(created.body.data.vendorBranch).toMatchObject({ id: branchId, code: `BNE-${stamp}` });
  });

  it("refuses another vendor's branch on a PO", async () => {
    await authRequest('post', '/v1/purchase-orders', admin.accessToken)
      .send(poBody({ vendorBranchId: rexelBranchId }))
      .expect(400);
  });

  it('a PO raised from the RFQ keeps the branch the vendor was asked at', async () => {
    const created = await authRequest('post', '/v1/purchase-orders', admin.accessToken)
      .send(poBody({ rfqId }))
      .expect(201);
    poIds.push(created.body.data.id);

    expect(created.body.data.vendorBranch?.id).toBe(branchId);
  });

  it('a PO with no branch is as before, and a branch can be cleared', async () => {
    const created = await authRequest('post', '/v1/purchase-orders', admin.accessToken)
      .send(poBody())
      .expect(201);
    poIds.push(created.body.data.id);
    expect(created.body.data.vendorBranch).toBeNull();

    const cleared = await authRequest('patch', `/v1/purchase-orders/${poIds[0]}`, admin.accessToken)
      .send({ vendorBranchId: null })
      .expect(200);
    expect(cleared.body.data.vendorBranch).toBeNull();
  });

  it('a branch that an RFQ or PO points at cannot be removed', async () => {
    await authRequest(
      'delete',
      `/v1/vendors/${vendorId}/branches/${branchId}`,
      admin.accessToken,
    ).expect(409);
    // One nothing points at still can.
    await authRequest(
      'delete',
      `/v1/vendors/${rexelId}/branches/${rexelBranchId}`,
      admin.accessToken,
    ).expect(200);
  });
});
