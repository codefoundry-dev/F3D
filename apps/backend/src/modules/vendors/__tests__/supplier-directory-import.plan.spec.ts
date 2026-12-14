import { readListingFile } from '../../materials/supplier-listing-file';
import {
  buildMappingPrompt,
  maskCell,
  parseMappingResponse,
  suggestMappingFromHeaders,
} from '../supplier-directory-import.mapping';
import {
  type ImportState,
  buildImportPlan,
  countPlan,
  parseImportMapping,
  readImportRows,
} from '../supplier-directory-import.plan';

const HEADERS = [
  'Supplier',
  'Supplier Email',
  'Branch',
  'Branch Code',
  'Branch Address',
  'State',
  'Contact',
  'Contact Email',
  'Mobile',
  'Title',
];
/** Column index per field for {@link HEADERS}. */
const COLUMNS = {
  vendorName: 0,
  vendorEmail: 1,
  vendorPhone: -1,
  vendorAddress: -1,
  branchName: 2,
  branchCode: 3,
  branchAddress: 4,
  branchRegion: 5,
  contactName: 6,
  contactEmail: 7,
  contactPhone: 8,
  contactPosition: 9,
};

async function rowsOf(lines: string[]) {
  const table = await readListingFile(Buffer.from([HEADERS.join(','), ...lines].join('\n')));
  if (!table) throw new Error('unreadable test file');
  return readImportRows(table, COLUMNS);
}

const EMPTY: ImportState = { ownVendors: [], platformVendors: [], users: [] };

const rexelOwn = {
  assignmentId: 'a-rexel',
  vendorId: 'v-rexel',
  legalName: 'Rexel Australia',
  tradeName: 'Rexel',
  contactEmail: 'sales@rexel.test',
  contactPhone: null,
  branches: [{ id: 'b-bne', code: 'BNE', name: 'Brisbane', address: '1 Main St', region: 'QLD' }],
};

describe('supplier directory import: reading rows', () => {
  it('reads a vendor, its branch and its contact from one row', async () => {
    const [row] = await rowsOf([
      'CNW,Accounts@CNW.test,Brisbane,BNE,1 Main St,QLD,Dana Lee,Dana@CNW.test,0400 000 000,Rep',
    ]);
    expect(row).toEqual({
      fileRow: 2,
      vendorName: 'CNW',
      vendorEmail: 'accounts@cnw.test',
      vendorPhone: null,
      vendorAddress: null,
      branch: { name: 'Brisbane', code: 'BNE', address: '1 Main St', region: 'QLD' },
      contact: {
        name: 'Dana Lee',
        email: 'dana@cnw.test',
        phone: '0400 000 000',
        position: 'Rep',
      },
      errors: [],
    });
  });

  it('accepts a vendor with no branch and no contact', async () => {
    const [row] = await rowsOf(['CNW,,,,,,,,,']);
    expect(row.errors).toEqual([]);
    expect(row.branch).toBeNull();
    expect(row.contact).toBeNull();
  });

  it('does not treat a region on its own as a branch', async () => {
    const [row] = await rowsOf(['CNW,,,,,QLD,,,,']);
    expect(row.errors).toEqual([]);
    expect(row.branch).toBeNull();
  });

  it.each([
    [',a@b.test,,,,,,,,', 'NO_VENDOR_NAME'],
    ['CNW,not-an-email,,,,,,,,', 'VENDOR_EMAIL_INVALID'],
    ['CNW,,Brisbane,,1 Main St,,,,,', 'BRANCH_INCOMPLETE'],
    ['CNW,,,BNE,,,,,,', 'BRANCH_INCOMPLETE'],
    ['CNW,,,,,,Dana Lee,,,', 'CONTACT_INCOMPLETE'],
    ['CNW,,,,,,,dana@cnw.test,,', 'CONTACT_INCOMPLETE'],
    ['CNW,,,,,,Dana Lee,dana-at-cnw,,', 'CONTACT_EMAIL_INVALID'],
    [`CNW,,Brisbane,${'X'.repeat(51)},1 Main St,,,,,`, 'VALUE_TOO_LONG'],
  ])('reports %s as %s', async (line, reason) => {
    const [row] = await rowsOf([line]);
    expect(row.errors).toContain(reason);
  });
});

describe('supplier directory import: the plan', () => {
  it('creates one vendor for several rows, with each branch and contact once', async () => {
    const rows = await rowsOf([
      'CNW,accounts@cnw.test,Brisbane,BNE,1 Main St,QLD,Dana Lee,dana@cnw.test,,',
      'CNW,accounts@cnw.test,Brisbane,BNE,1 Main St,QLD,Sam Roy,sam@cnw.test,,',
      'CNW,,Sydney,SYD,2 High St,NSW,Dana Lee,dana@cnw.test,,',
    ]);
    const plan = buildImportPlan(rows, EMPTY);

    expect(plan.vendors).toHaveLength(1);
    const [cnw] = plan.vendors;
    expect(cnw).toMatchObject({
      action: 'CREATE',
      vendorId: null,
      name: 'CNW',
      email: 'accounts@cnw.test',
      rows: [2, 3, 4],
    });
    expect(cnw.branches.map((b) => [b.code, b.action, b.rows])).toEqual([
      ['BNE', 'CREATE', [2, 3]],
      ['SYD', 'CREATE', [4]],
    ]);
    expect(cnw.contacts.map((c) => [c.email, c.action, c.branchCodes])).toEqual([
      ['dana@cnw.test', 'CREATE', ['BNE', 'SYD']],
      ['sam@cnw.test', 'CREATE', ['BNE']],
    ]);
    expect(countPlan(plan)).toMatchObject({
      vendorsCreated: 1,
      branchesCreated: 2,
      contactsCreated: 2,
      rowsImported: 3,
      rowsSkipped: 0,
    });
  });

  it('takes the company email from a later row when the first row has none', async () => {
    const rows = await rowsOf(['CNW,,,,,,,,,', 'cnw,accounts@cnw.test,,,,,,,,']);
    const plan = buildImportPlan(rows, EMPTY);
    expect(plan.vendors).toHaveLength(1);
    expect(plan.vendors[0].email).toBe('accounts@cnw.test');
  });

  it('adds to a vendor the company already has, matched by company email', async () => {
    const rows = await rowsOf([
      'REXEL PTY LTD,Sales@Rexel.test,Sydney,SYD,2 High St,NSW,Sam Roy,sam@rexel.test,,',
    ]);
    const plan = buildImportPlan(rows, {
      ...EMPTY,
      ownVendors: [rexelOwn],
      platformVendors: [
        {
          id: 'v-rexel',
          legalName: 'Rexel Australia',
          contactEmail: 'sales@rexel.test',
          contactPhone: null,
        },
      ],
    });

    expect(plan.vendors).toHaveLength(1);
    expect(plan.vendors[0]).toMatchObject({
      action: 'EXISTING',
      vendorId: 'v-rexel',
      assignmentId: 'a-rexel',
      // The vendor's own record is shown, not the file's spelling of it.
      name: 'Rexel Australia',
    });
    expect(plan.vendors[0].branches).toEqual([
      expect.objectContaining({ action: 'CREATE', code: 'SYD', branchId: null }),
    ]);
    expect(countPlan(plan)).toMatchObject({ vendorsCreated: 0, vendorsExisting: 1 });
  });

  it('adds to a vendor the company already has, matched by name when the file has no email', async () => {
    const rows = await rowsOf(['  rexel  ,,Sydney,SYD,2 High St,NSW,,,,']);
    const plan = buildImportPlan(rows, { ...EMPTY, ownVendors: [rexelOwn] });
    expect(plan.vendors[0]).toMatchObject({ action: 'EXISTING', vendorId: 'v-rexel' });
  });

  it('leaves an existing branch as it is and assigns the new contact to it', async () => {
    const rows = await rowsOf([
      'Rexel,,Brisbane North,bne,99 Other Rd,QLD,Sam Roy,sam@rexel.test,,',
    ]);
    const plan = buildImportPlan(rows, { ...EMPTY, ownVendors: [rexelOwn] });
    const [rexel] = plan.vendors;
    expect(rexel.branches).toEqual([
      {
        action: 'EXISTING',
        branchId: 'b-bne',
        name: 'Brisbane',
        code: 'BNE',
        address: '1 Main St',
        region: 'QLD',
        rows: [2],
      },
    ]);
    expect(rexel.contacts[0]).toMatchObject({ action: 'CREATE', branchCodes: ['BNE'] });
    expect(countPlan(plan)).toMatchObject({ branchesCreated: 0, branchesExisting: 1 });
  });

  it('reuses a contact who is already a rep of the same vendor', async () => {
    const rows = await rowsOf(['Rexel,,Brisbane,BNE,1 Main St,,Sam R,sam@rexel.test,,']);
    const plan = buildImportPlan(rows, {
      ...EMPTY,
      ownVendors: [rexelOwn],
      users: [
        {
          id: 'u-sam',
          email: 'Sam@Rexel.test',
          name: 'Sam Roy',
          phone: null,
          position: '',
          role: 'VENDOR',
          companyId: 'v-rexel',
        },
      ],
    });
    expect(plan.vendors[0].contacts).toEqual([
      expect.objectContaining({
        action: 'EXISTING',
        userId: 'u-sam',
        name: 'Sam Roy',
        branchCodes: ['BNE'],
      }),
    ]);
  });

  it('adds a vendor that is on the platform but not yet one of the company’s', async () => {
    const rows = await rowsOf(['Wago,info@wago.test,,,,,,,,']);
    const plan = buildImportPlan(rows, {
      ...EMPTY,
      platformVendors: [
        {
          id: 'v-wago',
          legalName: 'WAGO Pty Ltd',
          contactEmail: 'info@wago.test',
          contactPhone: null,
        },
      ],
    });
    expect(plan.vendors[0]).toMatchObject({
      action: 'ADD',
      vendorId: 'v-wago',
      assignmentId: null,
      name: 'WAGO Pty Ltd',
    });
    expect(countPlan(plan)).toMatchObject({ vendorsAdded: 1, vendorsCreated: 0 });
  });

  it('prefers the vendor the company already has when two vendors share an email', async () => {
    const rows = await rowsOf(['Rexel,sales@rexel.test,,,,,,,,']);
    const plan = buildImportPlan(rows, {
      ...EMPTY,
      ownVendors: [rexelOwn],
      platformVendors: [
        {
          id: 'v-older',
          legalName: 'Rexel (old)',
          contactEmail: 'sales@rexel.test',
          contactPhone: null,
        },
        {
          id: 'v-rexel',
          legalName: 'Rexel Australia',
          contactEmail: 'sales@rexel.test',
          contactPhone: null,
        },
      ],
    });
    expect(plan.vendors[0].vendorId).toBe('v-rexel');
  });

  it('skips a row with an error and still imports the others', async () => {
    const rows = await rowsOf([
      'CNW,,,,,,Dana Lee,dana@cnw.test,,',
      ',,,,,,Nobody,nobody@x.test,,',
      'CNW,,Brisbane,,,,,,,',
      'Wago,,,,,,,,,',
    ]);
    const plan = buildImportPlan(rows, EMPTY);
    expect(plan.vendors.map((v) => [v.name, v.rows])).toEqual([
      ['CNW', [2]],
      ['Wago', [5]],
    ]);
    expect(plan.skippedRows).toEqual([
      { row: 3, vendorName: null, reasons: ['NO_VENDOR_NAME'] },
      { row: 4, vendorName: 'CNW', reasons: ['BRANCH_INCOMPLETE'] },
    ]);
    expect(plan.rowsImported).toBe(2);
  });

  it('does not create a vendor whose only row is skipped', async () => {
    const rows = await rowsOf(['CNW,,,,,,Dana Lee,taken@other.test,,']);
    const plan = buildImportPlan(rows, {
      ...EMPTY,
      users: [
        {
          id: 'u-1',
          email: 'taken@other.test',
          name: 'Someone',
          phone: null,
          position: '',
          role: 'COMPANY_ADMIN',
          companyId: 'c-other',
        },
      ],
    });
    expect(plan.vendors).toEqual([]);
    expect(plan.skippedRows).toEqual([
      { row: 2, vendorName: 'CNW', reasons: ['CONTACT_EMAIL_IN_USE'] },
    ]);
  });

  it('skips a contact whose email is a rep of a different vendor', async () => {
    const rows = await rowsOf(['Rexel,,,,,,Dana Lee,dana@cnw.test,,']);
    const plan = buildImportPlan(rows, {
      ...EMPTY,
      ownVendors: [rexelOwn],
      users: [
        {
          id: 'u-dana',
          email: 'dana@cnw.test',
          name: 'Dana Lee',
          phone: null,
          position: '',
          role: 'VENDOR',
          companyId: 'v-cnw',
        },
      ],
    });
    expect(plan.skippedRows[0].reasons).toEqual(['CONTACT_EMAIL_IN_USE']);
  });

  it('skips the second use of one contact email under another vendor in the file', async () => {
    const rows = await rowsOf([
      'CNW,,,,,,Dana Lee,dana@shared.test,,',
      'Wago,,,,,,Dana Lee,dana@shared.test,,',
    ]);
    const plan = buildImportPlan(rows, EMPTY);
    expect(plan.vendors.map((v) => v.name)).toEqual(['CNW']);
    expect(plan.skippedRows).toEqual([
      { row: 3, vendorName: 'Wago', reasons: ['CONTACT_EMAIL_ON_OTHER_VENDOR'] },
    ]);
  });

  it('skips a row when two of the company’s vendors have its name and it has no email', async () => {
    const rows = await rowsOf(['Rexel,,,,,,,,,']);
    const plan = buildImportPlan(rows, {
      ...EMPTY,
      ownVendors: [
        rexelOwn,
        { ...rexelOwn, assignmentId: 'a-2', vendorId: 'v-2', legalName: 'Rexel', tradeName: null },
      ],
    });
    expect(plan.skippedRows[0].reasons).toEqual(['VENDOR_NAME_AMBIGUOUS']);
  });
});

describe('supplier directory import: the mapping', () => {
  it('suggests a mapping from the header labels', () => {
    expect(suggestMappingFromHeaders(HEADERS)).toEqual({
      vendorName: 'Supplier',
      vendorEmail: 'Supplier Email',
      vendorPhone: null,
      vendorAddress: null,
      branchName: 'Branch',
      branchCode: 'Branch Code',
      branchAddress: 'Branch Address',
      branchRegion: 'State',
      contactName: 'Contact',
      contactEmail: 'Contact Email',
      contactPhone: 'Mobile',
      contactPosition: 'Title',
    });
  });

  it('gives a plain Email column to the contact when the file has a contact person', () => {
    const mapping = suggestMappingFromHeaders(['Company', 'Contact Name', 'Email', 'Address']);
    expect(mapping).toMatchObject({
      vendorName: 'Company',
      contactName: 'Contact Name',
      contactEmail: 'Email',
      vendorEmail: null,
      vendorAddress: 'Address',
      branchAddress: null,
    });
  });

  it('gives a plain Address column to the branch when the file has branches', () => {
    const mapping = suggestMappingFromHeaders(['Supplier', 'Branch', 'Branch Code', 'Address']);
    expect(mapping).toMatchObject({ branchAddress: 'Address', vendorAddress: null });
  });

  it('keeps the fields already decided and fills only the empty ones', () => {
    const start = { ...suggestMappingFromHeaders([]), vendorName: 'Contact' };
    const mapping = suggestMappingFromHeaders(['Supplier', 'Contact'], start);
    expect(mapping.vendorName).toBe('Contact');
    expect(mapping.contactName).toBeNull();
  });

  it('reads the model’s answer and drops what is not a column of the file', () => {
    const headers = ['Name', 'Mail', 'Mail'];
    expect(
      parseMappingResponse(
        {
          vendorName: 0,
          vendorEmail: 1,
          contactEmail: 2,
          branchName: 9,
          branchCode: -1,
          contactName: 0,
        },
        headers,
      ),
    ).toMatchObject({
      vendorName: 'Name',
      vendorEmail: 'Mail',
      // The second "Mail" cannot be told from the first by its header.
      contactEmail: null,
      branchName: null,
      branchCode: null,
      // Column 0 is already used.
      contactName: null,
    });
    expect(parseMappingResponse('nonsense', headers)).toBeNull();
    expect(parseMappingResponse([0, 1], headers)).toBeNull();
  });

  it('masks digits and mailbox names in the sample sent to the model', async () => {
    expect(maskCell('dana.lee@cnw.test')).toBe('x@cnw.test');
    expect(maskCell('0412 345 678')).toBe('9999 999 999');
    const table = await readListingFile(
      Buffer.from('Supplier,Email,Account\nCNW,dana.lee@cnw.test,062-000 12345678\n'),
    );
    const prompt = buildMappingPrompt(table ?? { headers: [], rows: [] });
    expect(prompt).not.toContain('dana.lee');
    expect(prompt).not.toContain('12345678');
    expect(prompt).toContain('"Account"');
  });

  it('reads the mapping sent with the request', () => {
    expect(
      parseImportMapping('{"vendorName":" Supplier ","vendorEmail":"","other":"x"}'),
    ).toMatchObject({ vendorName: 'Supplier', vendorEmail: null, branchCode: null });
    expect(parseImportMapping('not json')).toBeNull();
    expect(parseImportMapping('[]')).toBeNull();
    expect(parseImportMapping('{"vendorName":5}')).toBeNull();
  });
});
