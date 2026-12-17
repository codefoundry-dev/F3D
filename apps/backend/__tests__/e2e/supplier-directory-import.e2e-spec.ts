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

// The mapping suggestion must not depend on the network here: with no key the
// service uses the header labels.
process.env.GEMINI_API_KEY = '';

/**
 * FOR-419 / ADR-0022 / decision 23: a company imports its supplier list.
 * Nothing is saved before the confirm, a vendor the company already has only
 * gains what is new, contacts are contact-only reps, no email is sent, and the
 * branches belong to the importing company alone. Rexel is the vendor both
 * seeded contractors buy from.
 */
describe('Supplier directory import (e2e)', () => {
  let prisma: PrismaService;
  let emails: MockEmailService;

  let testCo: AuthTokens;
  let northside: AuthTokens;
  let procurement: AuthTokens;
  let testCoId: string;
  let rexelId: string;

  const tag = `e2e${Date.now()}`;
  const fileName = `suppliers-${tag}.csv`;
  const newVendorEmail = `accounts@${tag}.test`;
  const dana = `dana@${tag}.test`;
  const sam = `sam@${tag}.test`;
  const kim = `kim@${tag}.test`;
  const rexelCode = `IMP-${tag}`;

  const csv = [
    'Supplier,Supplier Email,Branch,Branch Code,Branch Address,State,Contact,Contact Email,Mobile',
    `Import Supplies ${tag},${newVendorEmail},Brisbane,BNE,"1 Main St, Brisbane",QLD,Dana Lee,${dana},0400 000 001`,
    `Import Supplies ${tag},${newVendorEmail},Sydney,SYD,"2 High St, Sydney",NSW,Sam Roy,${sam},`,
    `Import Supplies ${tag},,Sydney,SYD,"2 High St, Sydney",NSW,Dana Lee,${dana},`,
    // Rexel is already a vendor of TestCo: matched by its company email.
    `REXEL (as we call it),ORDERS@rexel.local,Rexel Import Branch,${rexelCode},"3 Low St, Perth",WA,Kim Poe,${kim},`,
    // Errors: no supplier name; a branch with no code.
    `,,,,,,Nobody,nobody@${tag}.test,`,
    `Import Supplies ${tag},,Perth,,"4 Far St, Perth",WA,,,`,
  ].join('\n');

  const mapping = JSON.stringify({
    vendorName: 'Supplier',
    vendorEmail: 'Supplier Email',
    branchName: 'Branch',
    branchCode: 'Branch Code',
    branchAddress: 'Branch Address',
    branchRegion: 'State',
    contactName: 'Contact',
    contactEmail: 'Contact Email',
    contactPhone: 'Mobile',
  });

  const post = (path: string, token: string) =>
    authRequest('post', `/v1/vendors/import${path}`, token).attach('file', Buffer.from(csv), {
      filename: fileName,
      contentType: 'text/csv',
    });

  const newVendor = () =>
    prisma.company.findFirst({
      where: { contactEmail: newVendorEmail },
      select: { id: true, legalName: true, type: true },
    });

  beforeAll(async () => {
    const ctx = await bootstrapTestApp();
    prisma = ctx.prisma;
    emails = ctx.emailService;

    testCo = await loginUser(SEED_USERS.companyAdmin.email, SEED_USERS.companyAdmin.password);
    northside = await loginUser(
      SEED_USERS.northsideAdmin.email,
      SEED_USERS.northsideAdmin.password,
    );
    procurement = await loginUser(
      SEED_USERS.procurementOfficer.email,
      SEED_USERS.procurementOfficer.password,
    );

    const admin = await prisma.user.findUniqueOrThrow({
      where: { email: SEED_USERS.companyAdmin.email },
      select: { companyId: true },
    });
    testCoId = admin.companyId as string;
    const rexel = await prisma.company.findFirstOrThrow({
      where: { contactEmail: 'orders@rexel.local', type: 'VENDOR' },
      select: { id: true },
    });
    rexelId = rexel.id;
  });

  afterAll(async () => {
    // Everything the import created, and nothing else.
    await prisma.vendorBranch.deleteMany({ where: { code: rexelCode } });
    await prisma.user.deleteMany({ where: { email: { in: [dana, sam, kim] } } });
    const created = await newVendor();
    if (created) await prisma.company.delete({ where: { id: created.id } });
    await prisma.auditLog.deleteMany({
      where: { action: 'VENDOR_DIRECTORY_IMPORTED', targetLabel: fileName },
    });
    await teardownTestApp();
  });

  it('reads the columns and suggests a mapping', async () => {
    const res = await post('/preview', testCo.accessToken).expect(200);
    expect(res.body.data).toMatchObject({ fileName, rowCount: 6, suggestedBy: 'HEADERS' });
    expect(res.body.data.suggestedMapping).toMatchObject({
      vendorName: 'Supplier',
      vendorEmail: 'Supplier Email',
      branchCode: 'Branch Code',
      contactEmail: 'Contact Email',
    });
  });

  it('only a company admin may import', async () => {
    await post('/preview', procurement.accessToken).expect(403);
    await post('', procurement.accessToken).field('mapping', mapping).expect(403);
    expect(await newVendor()).toBeNull();
  });

  it('the review shows what would be created and saves nothing', async () => {
    const res = await post('/review', testCo.accessToken).field('mapping', mapping).expect(200);

    expect(res.body.data.saved).toBe(false);
    expect(res.body.data.counts).toMatchObject({
      vendorsCreated: 1,
      vendorsAdded: 0,
      vendorsExisting: 1,
      branchesCreated: 3,
      contactsCreated: 3,
      rowsImported: 4,
      rowsSkipped: 2,
    });
    expect(res.body.data.skippedRows).toEqual([
      { row: 6, vendorName: null, reasons: ['NO_VENDOR_NAME'] },
      { row: 7, vendorName: `Import Supplies ${tag}`, reasons: ['BRANCH_INCOMPLETE'] },
    ]);

    expect(await newVendor()).toBeNull();
    expect(await prisma.user.count({ where: { email: { in: [dana, sam, kim] } } })).toBe(0);
    expect(await prisma.vendorBranch.count({ where: { code: rexelCode } })).toBe(0);
  });

  it('the import saves the valid rows and sends no email', async () => {
    const rexelsBefore = await prisma.company.count({
      where: { contactEmail: { equals: 'orders@rexel.local', mode: 'insensitive' } },
    });
    emails.clear();

    const res = await post('', testCo.accessToken).field('mapping', mapping).expect(201);
    expect(res.body.data.saved).toBe(true);
    expect(res.body.data.counts).toMatchObject({ vendorsCreated: 1, rowsSkipped: 2 });

    // No email and no invitation, to anyone.
    expect(emails.sentEmails).toEqual([]);

    // The new vendor, linked to the importing company only.
    const vendor = await newVendor();
    expect(vendor).toMatchObject({ legalName: `Import Supplies ${tag}`, type: 'VENDOR' });
    const links = await prisma.companyVendorAssignment.findMany({
      where: { vendorId: vendor?.id },
      select: {
        contractorId: true,
        branches: { select: { code: true }, orderBy: { code: 'asc' } },
      },
    });
    expect(links).toEqual([
      { contractorId: testCoId, branches: [{ code: 'BNE' }, { code: 'SYD' }] },
    ]);

    // Contacts are contact-only reps: INVITED with no invitation token.
    const reps = await prisma.user.findMany({
      where: { email: { in: [dana, sam, kim] } },
      orderBy: { email: 'asc' },
      select: {
        email: true,
        role: true,
        status: true,
        companyId: true,
        invitationToken: true,
        passwordHash: true,
        vendorBranchContacts: { select: { branch: { select: { code: true } } } },
      },
    });
    expect(reps.map((r) => [r.email, r.role, r.status, r.invitationToken, r.passwordHash])).toEqual(
      [
        [dana, 'VENDOR', 'INVITED', null, null],
        [kim, 'VENDOR', 'INVITED', null, null],
        [sam, 'VENDOR', 'INVITED', null, null],
      ],
    );
    expect(reps[0].companyId).toBe(vendor?.id);
    expect(reps[0].vendorBranchContacts.map((c) => c.branch.code).sort()).toEqual(['BNE', 'SYD']);
    expect(reps[1].companyId).toBe(rexelId);

    // Rexel gained a branch and a contact. No second Rexel was created.
    const rexelsAfter = await prisma.company.count({
      where: { contactEmail: { equals: 'orders@rexel.local', mode: 'insensitive' } },
    });
    expect(rexelsAfter).toBe(rexelsBefore);
    const rexel = await prisma.company.findUniqueOrThrow({ where: { id: rexelId } });
    expect(rexel.legalName).not.toContain('as we call it');
  });

  it('the other contractor sees neither the new vendor nor the new branch of the shared vendor', async () => {
    const vendor = await newVendor();

    const list = await authRequest('get', '/v1/vendors?limit=100', northside.accessToken).expect(
      200,
    );
    const items = list.body.data.items as Array<{
      companyId: string;
      representatives: Array<{ email: string }>;
    }>;
    expect(items.map((v) => v.companyId)).not.toContain(vendor?.id);
    // Known limit of the model, not of the import: a rep is a user of the
    // vendor company, which is one shared record (FOR-272). The contact added
    // to Rexel is therefore listed for every contractor that holds Rexel. The
    // branch it was assigned to is not.
    const rexelRow = items.find((v) => v.companyId === rexelId);
    expect(rexelRow?.representatives.map((rep) => rep.email)).toContain(kim);

    await authRequest('get', `/v1/vendors/${vendor?.id}/branches`, northside.accessToken).expect(
      403,
    );

    const rexelBranches = await authRequest(
      'get',
      `/v1/vendors/${rexelId}/branches`,
      northside.accessToken,
    ).expect(200);
    expect(JSON.stringify(rexelBranches.body)).not.toContain(rexelCode);

    const mine = await authRequest(
      'get',
      `/v1/vendors/${rexelId}/branches`,
      testCo.accessToken,
    ).expect(200);
    expect(JSON.stringify(mine.body)).toContain(rexelCode);
  });

  it('importing the same file again adds nothing', async () => {
    const res = await post('', testCo.accessToken).field('mapping', mapping).expect(201);
    expect(res.body.data.counts).toMatchObject({
      vendorsCreated: 0,
      vendorsAdded: 0,
      vendorsExisting: 2,
      branchesCreated: 0,
      branchesExisting: 3,
      contactsCreated: 0,
      contactsExisting: 3,
    });
    expect(await prisma.company.count({ where: { contactEmail: newVendorEmail } })).toBe(1);
    expect(await prisma.user.count({ where: { email: { in: [dana, sam, kim] } } })).toBe(3);
  });
});
