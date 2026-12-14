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
 * FOR-420: a Price Book is one company's prices from one vendor (and branch).
 * Rexel is one Company row that both seeded contractors buy from, so it is the
 * case that matters: TestCo's Rexel prices must be unreachable for Northside.
 */
describe('Price Books (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  let testCo: AuthTokens;
  let northside: AuthTokens;
  let rexelId: string;
  let branchId: string;
  let listingId: string;
  let item: { id: string; internalId: string | null; name: string };
  let bookId: string;

  const stamp = Date.now();
  const matchedCode = `E2E-PB-${stamp}-A`;
  const unmatchedCode = `E2E-PB-${stamp}-B`;
  const mapping = JSON.stringify({ supplierCode: 'Stock Code', price: 'Net Price', unit: 'UOM' });
  const csv = (rows: string[]) =>
    Buffer.from(['Stock Code,Description,Net Price,UOM', ...rows].join('\n'));

  const importAs = (tokens: AuthTokens, file: Buffer, branch = branchId) =>
    authRequest('post', '/v1/price-books/imports', tokens.accessToken)
      .field('vendorId', rexelId)
      .field('branchId', branch)
      .field('mapping', mapping)
      .attach('file', file, 'rexel-prices.csv');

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

    // A branch of TestCo's own, so the import is filed under it whatever other
    // branches the local data already holds.
    const testCoCompanyId = (
      await prisma.user.findUniqueOrThrow({
        where: { email: SEED_USERS.companyAdmin.email },
        select: { companyId: true },
      })
    ).companyId as string;
    const assignment = await prisma.companyVendorAssignment.findUniqueOrThrow({
      where: { vendorId_contractorId: { vendorId: rexelId, contractorId: testCoCompanyId } },
      select: { id: true },
    });
    branchId = (
      await prisma.vendorBranch.create({
        data: {
          assignmentId: assignment.id,
          name: 'Rexel E2E',
          code: `E2E-PB-${stamp}`,
          address: '1 Test St',
        },
      })
    ).id;

    // One code on a Supplier Listing attached to a Master Catalogue item.
    const material = await prisma.material.findFirstOrThrow({
      where: { companyId: null, supplierListings: { none: { supplierId: rexelId } } },
      select: { id: true, internalId: true, name: true },
    });
    item = material;
    listingId = (
      await prisma.supplierListing.create({
        data: { supplierId: rexelId, supplierCode: matchedCode, materialId: material.id },
      })
    ).id;
  });

  afterAll(async () => {
    // The branch takes its Price Book (rows and imports) with it.
    await prisma.vendorBranch.deleteMany({ where: { id: branchId } });
    await prisma.supplierListing.deleteMany({ where: { id: listingId } });
    await teardownTestApp();
    void app;
  });

  it('reads the file’s columns and suggests the mapping', async () => {
    const res = await authRequest('post', '/v1/price-books/file-preview', testCo.accessToken)
      .attach('file', csv([`${matchedCode},Cable,12.50,each`]), 'rexel-prices.csv')
      .expect(200);
    expect(res.body.data.suggestedMapping).toEqual({
      supplierCode: 'Stock Code',
      price: 'Net Price',
      unit: 'UOM',
    });
  });

  it('imports a price list: matched by code, unmatched held, bad rows skipped', async () => {
    const res = await importAs(
      testCo,
      csv([
        `${matchedCode},Cable,"$1,012.50",each`,
        `${unmatchedCode},Unknown thing,3.20,m`,
        `E2E-PB-${stamp}-C,No price,POA,each`,
      ]),
    ).expect(201);

    expect(res.body.data).toMatchObject({
      rowCount: 3,
      matched: 1,
      unmatched: 1,
      created: 2,
      skipped: 1,
    });
    bookId = res.body.data.priceBookId;

    // Nothing was added to the catalogue for the unmatched code.
    expect(
      await prisma.supplierListing.count({
        where: { supplierId: rexelId, supplierCode: unmatchedCode },
      }),
    ).toBe(0);
  });

  it('lists the book with its counts, and its rows with Internal ID, name, code, unit and price', async () => {
    const list = await authRequest('get', '/v1/price-books', testCo.accessToken).expect(200);
    const mine = (list.body.data as Array<{ id: string }>).find((b) => b.id === bookId);
    expect(mine).toMatchObject({
      vendor: { id: rexelId },
      branch: { id: branchId },
      rowCount: 2,
      matchedCount: 1,
      unmatchedCount: 1,
    });

    const matched = await authRequest(
      'get',
      `/v1/price-books/${bookId}/rows?view=MATCHED`,
      testCo.accessToken,
    ).expect(200);
    expect(matched.body.data.items).toEqual([
      expect.objectContaining({
        supplierCode: matchedCode,
        price: '1012.50',
        unit: 'ea',
        item: { id: item.id, internalId: item.internalId, name: item.name },
      }),
    ]);

    const unmatched = await authRequest(
      'get',
      `/v1/price-books/${bookId}/rows?view=UNMATCHED`,
      testCo.accessToken,
    ).expect(200);
    expect(unmatched.body.data.items).toEqual([
      expect.objectContaining({ supplierCode: unmatchedCode, price: '3.20', item: null }),
    ]);
    expect(unmatched.body.data.counts).toEqual({ ALL: 2, MATCHED: 1, UNMATCHED: 1 });
  });

  it('a second import changes what changed and keeps rows missing from the file', async () => {
    const res = await importAs(testCo, csv([`${matchedCode},Cable,1100,each`])).expect(201);
    expect(res.body.data).toMatchObject({ priceBookId: bookId, updated: 1, created: 0 });

    const rows = await authRequest(
      'get',
      `/v1/price-books/${bookId}/rows`,
      testCo.accessToken,
    ).expect(200);
    const byCode = Object.fromEntries(
      (rows.body.data.items as Array<{ supplierCode: string; price: string }>).map((r) => [
        r.supplierCode,
        r.price,
      ]),
    );
    expect(byCode).toEqual({ [matchedCode]: '1100.00', [unmatchedCode]: '3.20' });
  });

  it('another company buying from the same vendor cannot see or read it', async () => {
    const list = await authRequest('get', '/v1/price-books', northside.accessToken).expect(200);
    expect((list.body.data as Array<{ id: string }>).map((b) => b.id)).not.toContain(bookId);
    expect(JSON.stringify(list.body)).not.toContain(matchedCode);

    await authRequest('get', `/v1/price-books/${bookId}`, northside.accessToken).expect(404);
    const rows = await authRequest(
      'get',
      `/v1/price-books/${bookId}/rows`,
      northside.accessToken,
    ).expect(404);
    expect(JSON.stringify(rows.body)).not.toContain(matchedCode);
  });

  it('another company cannot import into the first company’s branch', async () => {
    await importAs(northside, csv([`${matchedCode},Cable,1,each`])).expect(404);
    const row = await prisma.priceBookRow.findFirstOrThrow({
      where: { priceBookId: bookId, supplierCode: matchedCode },
    });
    expect(row.price.toString()).toBe('1100');
  });
});
