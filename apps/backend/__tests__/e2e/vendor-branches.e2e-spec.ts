import type { INestApplication } from '@nestjs/common';

import type { PrismaService } from '../../src/prisma/prisma.service';

import {
  AuthTokens,
  authRequest,
  bootstrapTestApp,
  loginUser,
  SEED_USERS,
  teardownTestApp,
} from './test-helpers';

/**
 * FOR-417 / ADR-0022: a Vendor Branch belongs to one contractor's relationship
 * with a vendor. Rexel is one Company row that both seeded contractors buy
 * from, so it is the case that matters: TestCo's branches of Rexel, with their
 * payment details, must be unreachable for Northside.
 */
describe('Vendor Branches (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  let testCo: AuthTokens;
  let northside: AuthTokens;
  let rexelId: string;
  let base: string;
  const createdIds: string[] = [];

  const code = `E2E-${Date.now()}`;
  const body = {
    name: 'Rexel Brisbane',
    code,
    address: '1 Queen St, Brisbane QLD 4000',
    region: 'QLD',
    bankAccountName: 'Rexel Brisbane Trading',
    bankBsb: '064-000',
    bankAccountNumber: '12345678',
  };

  beforeAll(async () => {
    const ctx = await bootstrapTestApp();
    app = ctx.app;
    prisma = ctx.prisma;

    testCo = await loginUser(SEED_USERS.companyAdmin.email, SEED_USERS.companyAdmin.password);
    northside = await loginUser(
      SEED_USERS.northsideAdmin.email,
      SEED_USERS.northsideAdmin.password,
    );

    const rexel = await prisma.company.findFirstOrThrow({
      where: { contactEmail: 'orders@rexel.local', type: 'VENDOR' },
      select: { id: true },
    });
    rexelId = rexel.id;
    base = `/v1/vendors/${rexelId}/branches`;
  });

  afterAll(async () => {
    await prisma.vendorBranch.deleteMany({ where: { id: { in: createdIds } } });
    await teardownTestApp();
    void app;
  });

  it('a contractor adds a branch, with a rep, and reads it back', async () => {
    const rep = await prisma.user.findFirst({
      where: { companyId: rexelId, role: 'VENDOR' },
      select: { id: true },
    });

    const created = await authRequest('post', base, testCo.accessToken)
      .send({ ...body, contactIds: rep ? [rep.id] : [] })
      .expect(201);
    createdIds.push(created.body.data.id);

    expect(created.body.data).toMatchObject({ name: 'Rexel Brisbane', code, region: 'QLD' });
    expect(created.body.data.contacts).toHaveLength(rep ? 1 : 0);

    const list = await authRequest('get', base, testCo.accessToken).expect(200);
    const mine = (list.body.data as Array<{ id: string; bankAccountNumber: string }>).find(
      (b) => b.id === createdIds[0],
    );
    expect(mine?.bankAccountNumber).toBe('12345678');
  });

  it('the same code twice for one vendor is refused', async () => {
    await authRequest('post', base, testCo.accessToken).send(body).expect(409);
  });

  it('a branch needs a name, a code and an address', async () => {
    await authRequest('post', base, testCo.accessToken)
      .send({ name: '  ', code: 'X', address: 'Somewhere' })
      .expect(400);
  });

  it('another contractor buying from the same vendor sees none of it', async () => {
    const list = await authRequest('get', base, northside.accessToken).expect(200);
    const ids = (list.body.data as Array<{ id: string }>).map((b) => b.id);
    expect(ids).not.toContain(createdIds[0]);
    expect(JSON.stringify(list.body)).not.toContain(code);
  });

  it('another contractor cannot edit or remove it, and it is unchanged', async () => {
    const theirs = `${base}/${createdIds[0]}`;

    await authRequest('patch', theirs, northside.accessToken)
      .send({ ...body, bankAccountNumber: '99999999' })
      .expect(404);
    await authRequest('delete', theirs, northside.accessToken).expect(404);

    const row = await prisma.vendorBranch.findUnique({ where: { id: createdIds[0] } });
    expect(row?.bankAccountNumber).toBe('12345678');
  });

  it('the other contractor can use the same code for its own branch', async () => {
    const created = await authRequest('post', base, northside.accessToken)
      .send({ ...body, name: 'Northside view of Rexel Brisbane' })
      .expect(201);
    createdIds.push(created.body.data.id);

    const mine = await authRequest('get', base, testCo.accessToken).expect(200);
    expect((mine.body.data as Array<{ id: string }>).map((b) => b.id)).not.toContain(
      created.body.data.id,
    );
  });

  it('a contractor that does not hold the vendor is refused', async () => {
    const onlyTestCo = await prisma.company.findFirstOrThrow({
      where: { contactEmail: 'admin@testvendor.local', type: 'VENDOR' },
      select: { id: true },
    });
    await authRequest('get', `/v1/vendors/${onlyTestCo.id}/branches`, northside.accessToken).expect(
      403,
    );
  });

  it('the owner edits and then removes its branch', async () => {
    const mine = `${base}/${createdIds[0]}`;

    const updated = await authRequest('patch', mine, testCo.accessToken)
      .send({ ...body, name: 'Rexel Brisbane North', contactIds: [] })
      .expect(200);
    expect(updated.body.data.name).toBe('Rexel Brisbane North');
    expect(updated.body.data.contacts).toEqual([]);

    await authRequest('delete', mine, testCo.accessToken).expect(200);
    expect(await prisma.vendorBranch.findUnique({ where: { id: createdIds[0] } })).toBeNull();
  });
});
