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
 * FOR-422: the prices a PO or RFQ line is filled with come from the buyer's
 * own Price Book for the vendor and branch they picked. Rexel is one vendor
 * both seeded contractors buy from: Northside must get nothing out of
 * TestCo's book, even when it names TestCo's branch.
 */
describe('Price-book prices for RFQ and PO lines (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  let testCo: AuthTokens;
  let procurement: AuthTokens;
  let northside: AuthTokens;
  let rexelId: string;
  let branchId: string;
  let cable: { id: string };
  let lamp: { id: string };
  const listingIds: string[] = [];
  const materialIds: string[] = [];

  const stamp = Date.now();
  const lookup = (tokens: AuthTokens, body: object) =>
    authRequest('post', '/v1/price-books/line-prices', tokens.accessToken).send(body);

  beforeAll(async () => {
    const ctx = await bootstrapTestApp();
    app = ctx.app;
    prisma = ctx.prisma;

    testCo = await loginUser(SEED_USERS.companyAdmin.email, SEED_USERS.companyAdmin.password);
    procurement = await loginUser(
      SEED_USERS.procurementOfficer.email,
      SEED_USERS.procurementOfficer.password,
    );
    northside = await loginUser(
      SEED_USERS.northsideAdmin.email,
      SEED_USERS.northsideAdmin.password,
    );

    rexelId = (
      await prisma.company.findFirstOrThrow({
        where: { contactEmail: 'orders@rexel.local', type: 'VENDOR' },
        select: { id: true },
      })
    ).id;
    const admin = await prisma.user.findUniqueOrThrow({
      where: { email: SEED_USERS.companyAdmin.email },
      select: { id: true, companyId: true },
    });
    const assignment = await prisma.companyVendorAssignment.findUniqueOrThrow({
      where: { vendorId_contractorId: { vendorId: rexelId, contractorId: admin.companyId! } },
      select: { id: true },
    });
    branchId = (
      await prisma.vendorBranch.create({
        data: {
          assignmentId: assignment.id,
          name: 'Rexel Prices E2E',
          code: `E2E-LP-${stamp}`,
          address: '1 Test St',
        },
      })
    ).id;

    // Two Master Catalogue items of our own: cable counted in metres and sold
    // by the 100 m drum, a lamp counted and sold each.
    const categoryId = (await prisma.materialCategory.findFirstOrThrow({ select: { id: true } }))
      .id;
    const master = (name: string, uom: string) =>
      prisma.material.create({
        data: {
          name: `${name} ${stamp}`,
          uom,
          categoryId,
          status: 'PUBLIC',
          companyId: null,
          createdById: admin.id,
        },
        select: { id: true },
      });
    cable = await master('E2E cable', 'm');
    lamp = await master('E2E lamp', 'ea');
    materialIds.push(cable.id, lamp.id);

    for (const [material, code, sellingUnit, packQuantity] of [
      [cable, `E2E-LP-${stamp}-CBL`, 'drum', '100'],
      [lamp, `E2E-LP-${stamp}-LMP`, 'ea', null],
    ] as const) {
      listingIds.push(
        (
          await prisma.supplierListing.create({
            data: {
              supplierId: rexelId,
              supplierCode: code,
              materialId: material.id,
              sellingUnit,
              packQuantity,
            },
          })
        ).id,
      );
    }

    const csv = Buffer.from(
      ['Stock Code,Net Price', `E2E-LP-${stamp}-CBL,180.00`, `E2E-LP-${stamp}-LMP,12.40`].join(
        '\n',
      ),
    );
    await authRequest('post', '/v1/price-books/imports', testCo.accessToken)
      .field('vendorId', rexelId)
      .field('branchId', branchId)
      .field('mapping', JSON.stringify({ supplierCode: 'Stock Code', price: 'Net Price' }))
      .attach('file', csv, 'rexel.csv')
      .expect(201);
  });

  afterAll(async () => {
    await prisma.vendorBranch.deleteMany({ where: { id: branchId } });
    await prisma.supplierListing.deleteMany({ where: { id: { in: listingIds } } });
    await prisma.material.deleteMany({ where: { id: { in: materialIds } } });
    await teardownTestApp();
    void app;
  });

  it("prices each line from the branch's book, with the drum's size", async () => {
    const res = await lookup(procurement, {
      targets: [{ vendorId: rexelId, branchId }],
      materialIds: [cable.id, lamp.id],
    }).expect(200);

    expect(res.body.data.targets).toEqual([
      {
        vendorId: rexelId,
        branchId,
        priceBookId: expect.any(String),
        items: [
          {
            materialId: cable.id,
            status: 'PRICED',
            price: '180.00',
            sellingUnit: 'drum',
            baseUnit: 'm',
            packQuantity: '100',
            supplierCode: `E2E-LP-${stamp}-CBL`,
          },
          expect.objectContaining({
            materialId: lamp.id,
            status: 'PRICED',
            price: '12.40',
            sellingUnit: 'ea',
            packQuantity: '1',
          }),
        ],
      },
    ]);
  });

  it('says there is no book for the vendor without the branch', async () => {
    const res = await lookup(testCo, {
      targets: [{ vendorId: rexelId }],
      materialIds: [cable.id],
    }).expect(200);
    expect(res.body.data.targets[0]).toMatchObject({
      priceBookId: null,
      items: [{ materialId: cable.id, status: 'NO_PRICE_BOOK', price: null }],
    });
  });

  it("gives another company nothing from the first company's book, even naming its branch", async () => {
    const res = await lookup(northside, {
      targets: [{ vendorId: rexelId, branchId }],
      materialIds: [cable.id, lamp.id],
    }).expect(200);
    expect(res.body.data.targets[0].priceBookId).toBeNull();
    expect(res.body.data.targets[0].items.map((i: { status: string }) => i.status)).toEqual([
      'NO_PRICE_BOOK',
      'NO_PRICE_BOOK',
    ]);
    expect(JSON.stringify(res.body)).not.toContain('180');
  });

  it('rejects a malformed request', async () => {
    await lookup(testCo, { targets: [{ vendorId: 'not-a-uuid' }], materialIds: [] }).expect(400);
  });
});
