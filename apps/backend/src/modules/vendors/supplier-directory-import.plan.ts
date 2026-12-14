/**
 * The supplier directory import's plan (FOR-419): what a file would create,
 * worked out from the file and from what already exists, without touching the
 * database. The review step shows this plan; confirming works it out again and
 * saves it.
 *
 * Rules:
 * - A row names one vendor, and may name one branch and one contact.
 * - A row with any error is left out whole. Its row number and reasons are
 *   reported, and the other rows are still imported.
 * - A vendor is recognised the way "add vendor" recognises one: by its company
 *   email, across the platform. Failing that, by its name among the company's
 *   own vendors. Only then is it new.
 * - Nothing that already exists is changed. An existing vendor only gains the
 *   branches and contacts it does not have yet.
 */
import {
  type VendorImportCountsDto,
  type VendorImportField,
  type VendorImportItemAction,
  type VendorImportMapping,
  type VendorImportReviewDto,
  type VendorImportRowError,
  type VendorImportSkippedRowDto,
  type VendorImportVendorAction,
  isValidEmail,
  VENDOR_IMPORT_FIELDS,
} from '@forethread/shared-types';

import type { ListingFileTable } from '../materials/supplier-listing-file';

/** The longest value each field's column can store. */
const MAX: Record<VendorImportField, number> = {
  vendorName: 255,
  vendorEmail: 255,
  vendorPhone: 50,
  vendorAddress: 2000,
  branchName: 255,
  branchCode: 50,
  branchAddress: 2000,
  branchRegion: 100,
  contactName: 255,
  contactEmail: 255,
  contactPhone: 50,
  contactPosition: 255,
};

export interface ImportBranchInput {
  name: string;
  code: string;
  address: string;
  region: string | null;
}

export interface ImportContactInput {
  name: string;
  email: string;
  phone: string | null;
  position: string | null;
}

/** One row of the file, read through the mapping. */
export interface ImportRow {
  fileRow: number;
  vendorName: string;
  vendorEmail: string | null;
  vendorPhone: string | null;
  vendorAddress: string | null;
  branch: ImportBranchInput | null;
  contact: ImportContactInput | null;
  /** Errors found in the row itself, before anything is looked up. */
  errors: VendorImportRowError[];
}

/** What already exists, as far as this file is concerned. */
export interface ImportState {
  /** Every vendor of the importing company, with the company's own branches. */
  ownVendors: Array<{
    assignmentId: string;
    vendorId: string;
    legalName: string;
    tradeName: string | null;
    contactEmail: string | null;
    contactPhone: string | null;
    branches: Array<{
      id: string;
      code: string;
      name: string;
      address: string;
      region: string | null;
    }>;
  }>;
  /** Vendors on the platform whose company email is in the file, oldest first. */
  platformVendors: Array<{
    id: string;
    legalName: string;
    contactEmail: string | null;
    contactPhone: string | null;
  }>;
  /** Users whose email is a contact email in the file. */
  users: Array<{
    id: string;
    email: string;
    name: string;
    phone: string | null;
    position: string | null;
    role: string;
    companyId: string | null;
  }>;
}

export interface PlannedBranch extends ImportBranchInput {
  action: VendorImportItemAction;
  branchId: string | null;
  rows: number[];
}

export interface PlannedContact extends ImportContactInput {
  action: VendorImportItemAction;
  userId: string | null;
  branchCodes: string[];
  rows: number[];
}

export interface PlannedVendor {
  action: VendorImportVendorAction;
  vendorId: string | null;
  assignmentId: string | null;
  name: string;
  email: string | null;
  phone: string | null;
  address: string | null;
  branches: PlannedBranch[];
  contacts: PlannedContact[];
  rows: number[];
}

export interface ImportPlan {
  vendors: PlannedVendor[];
  skippedRows: VendorImportSkippedRowDto[];
  rowsImported: number;
}

const nameKey = (name: string) => name.toLowerCase().replace(/\s+/g, ' ').trim();
const emailKey = (email: string) => email.trim().toLowerCase();
const codeKey = (code: string) => code.trim().toLowerCase();

/**
 * Read every row through the mapping and check it on its own. `columns` gives
 * each field's column index in the file, or -1 for none.
 */
export function readImportRows(
  table: ListingFileTable,
  columns: Record<VendorImportField, number>,
): ImportRow[] {
  return table.rows.map(({ fileRow, cells }) => {
    const errors = new Set<VendorImportRowError>();
    const cell = (field: VendorImportField) => {
      if (columns[field] === -1) return '';
      const value = (cells[columns[field]] ?? '').replace(/\s+/g, ' ').trim();
      if (value.length > MAX[field]) errors.add('VALUE_TOO_LONG');
      return value;
    };
    const value = Object.fromEntries(VENDOR_IMPORT_FIELDS.map((f) => [f, cell(f)])) as Record<
      VendorImportField,
      string
    >;
    const orNull = (text: string) => text || null;

    if (!value.vendorName) errors.add('NO_VENDOR_NAME');
    const vendorEmail = value.vendorEmail ? emailKey(value.vendorEmail) : null;
    if (vendorEmail && !isValidEmail(vendorEmail)) errors.add('VENDOR_EMAIL_INVALID');

    // A region on its own does not make a branch: a "State" column is often
    // filled in for suppliers that have no branch in the file.
    let branch: ImportBranchInput | null = null;
    if (value.branchName || value.branchCode || value.branchAddress) {
      if (value.branchName && value.branchCode && value.branchAddress) {
        branch = {
          name: value.branchName,
          code: value.branchCode,
          address: value.branchAddress,
          region: orNull(value.branchRegion),
        };
      } else {
        errors.add('BRANCH_INCOMPLETE');
      }
    }

    let contact: ImportContactInput | null = null;
    if (value.contactName || value.contactEmail) {
      const email = emailKey(value.contactEmail);
      if (!value.contactName || !email) {
        errors.add('CONTACT_INCOMPLETE');
      } else if (!isValidEmail(email)) {
        errors.add('CONTACT_EMAIL_INVALID');
      } else {
        contact = {
          name: value.contactName,
          email,
          phone: orNull(value.contactPhone),
          position: orNull(value.contactPosition),
        };
      }
    }

    return {
      fileRow,
      vendorName: value.vendorName,
      vendorEmail,
      vendorPhone: orNull(value.vendorPhone),
      vendorAddress: orNull(value.vendorAddress),
      branch,
      contact,
      errors: [...errors],
    };
  });
}

/** Work out what the rows would create, given what already exists. */
export function buildImportPlan(rows: ImportRow[], state: ImportState): ImportPlan {
  const ownById = new Map(state.ownVendors.map((v) => [v.vendorId, v]));
  const ownByName = new Map<string, Set<string>>();
  for (const own of state.ownVendors) {
    for (const name of [own.legalName, own.tradeName]) {
      if (!name) continue;
      const ids = ownByName.get(nameKey(name)) ?? new Set<string>();
      ids.add(own.vendorId);
      ownByName.set(nameKey(name), ids);
    }
  }

  // Two vendors can hold the same company email. One the company already has
  // wins; otherwise the oldest, which is the order the list arrives in.
  const platformByEmail = new Map<string, ImportState['platformVendors'][number]>();
  for (const vendor of state.platformVendors) {
    if (!vendor.contactEmail) continue;
    const email = emailKey(vendor.contactEmail);
    const held = platformByEmail.get(email);
    if (!held || (!ownById.has(held.id) && ownById.has(vendor.id))) {
      platformByEmail.set(email, vendor);
    }
  }
  const userByEmail = new Map(state.users.map((u) => [emailKey(u.email), u]));

  const vendors: PlannedVendor[] = [];
  const groupByVendorId = new Map<string, PlannedVendor>();
  const newByEmail = new Map<string, PlannedVendor>();
  const newByName = new Map<string, PlannedVendor>();
  /** New contact email → the vendor it is planned under. */
  const contactOwner = new Map<string, PlannedVendor>();
  const skippedRows: VendorImportSkippedRowDto[] = [];
  let rowsImported = 0;

  for (const row of rows) {
    const errors = [...row.errors];
    const skip = () =>
      skippedRows.push({
        row: row.fileRow,
        vendorName: row.vendorName.slice(0, 255) || null,
        reasons: errors,
      });
    if (errors.length > 0) {
      skip();
      continue;
    }

    // 1. Which vendor is this row about?
    let vendorId: string | null = null;
    const byEmail = row.vendorEmail ? platformByEmail.get(row.vendorEmail) : undefined;
    if (byEmail) {
      vendorId = byEmail.id;
    } else {
      const named = ownByName.get(nameKey(row.vendorName));
      if (named && named.size > 1) errors.push('VENDOR_NAME_AMBIGUOUS');
      else if (named) vendorId = [...named][0];
    }

    let group: PlannedVendor | undefined;
    let isNewGroup = false;
    if (vendorId) {
      group = groupByVendorId.get(vendorId);
      if (!group) {
        const own = ownById.get(vendorId);
        isNewGroup = true;
        group = {
          action: own ? 'EXISTING' : 'ADD',
          vendorId,
          assignmentId: own?.assignmentId ?? null,
          name: own?.legalName ?? byEmail?.legalName ?? row.vendorName,
          email: own?.contactEmail ?? byEmail?.contactEmail ?? null,
          phone: own?.contactPhone ?? byEmail?.contactPhone ?? null,
          address: null,
          branches: [],
          contacts: [],
          rows: [],
        };
      }
    } else if (errors.length === 0) {
      group =
        (row.vendorEmail ? newByEmail.get(row.vendorEmail) : undefined) ??
        newByName.get(nameKey(row.vendorName));
      if (!group) {
        isNewGroup = true;
        group = {
          action: 'CREATE',
          vendorId: null,
          assignmentId: null,
          name: row.vendorName,
          email: null,
          phone: null,
          address: null,
          branches: [],
          contacts: [],
          rows: [],
        };
      }
    }

    // 2. Can the row's contact be saved under that vendor?
    const existingUser = row.contact ? userByEmail.get(row.contact.email) : undefined;
    if (row.contact && group) {
      if (existingUser) {
        // An email belongs to one user. It can only be reused when that user
        // is already a rep of this same vendor.
        const isRepHere =
          existingUser.role === 'VENDOR' &&
          group.vendorId !== null &&
          existingUser.companyId === group.vendorId;
        if (!isRepHere) errors.push('CONTACT_EMAIL_IN_USE');
      } else {
        const owner = contactOwner.get(row.contact.email);
        if (owner && owner !== group) errors.push('CONTACT_EMAIL_ON_OTHER_VENDOR');
      }
    }

    if (errors.length > 0 || !group) {
      skip();
      continue;
    }

    // 3. The row is good: add it to the plan.
    if (isNewGroup) {
      vendors.push(group);
      if (group.vendorId) groupByVendorId.set(group.vendorId, group);
    }
    if (group.action === 'CREATE') {
      // A later row may carry the email or phone an earlier row left blank.
      group.email ??= row.vendorEmail;
      group.phone ??= row.vendorPhone;
      group.address ??= row.vendorAddress;
      if (row.vendorEmail && !newByEmail.has(row.vendorEmail)) {
        newByEmail.set(row.vendorEmail, group);
      }
      if (!newByName.has(nameKey(row.vendorName))) newByName.set(nameKey(row.vendorName), group);
    }
    group.rows.push(row.fileRow);
    rowsImported++;

    let branch: PlannedBranch | undefined;
    if (row.branch) {
      const wanted = codeKey(row.branch.code);
      branch = group.branches.find((b) => codeKey(b.code) === wanted);
      if (!branch) {
        const own = group.vendorId ? ownById.get(group.vendorId) : undefined;
        const existing = own?.branches.find((b) => codeKey(b.code) === wanted);
        branch = existing
          ? {
              action: 'EXISTING',
              branchId: existing.id,
              name: existing.name,
              code: existing.code,
              address: existing.address,
              region: existing.region,
              rows: [],
            }
          : { action: 'CREATE', branchId: null, ...row.branch, rows: [] };
        group.branches.push(branch);
      }
      branch.rows.push(row.fileRow);
    }

    if (row.contact) {
      const email = row.contact.email;
      let contact = group.contacts.find((c) => c.email === email);
      if (!contact) {
        contact = existingUser
          ? {
              action: 'EXISTING',
              userId: existingUser.id,
              name: existingUser.name,
              email,
              phone: existingUser.phone,
              position: existingUser.position === '' ? null : existingUser.position,
              branchCodes: [],
              rows: [],
            }
          : { action: 'CREATE', userId: null, ...row.contact, branchCodes: [], rows: [] };
        group.contacts.push(contact);
        if (!existingUser) contactOwner.set(email, group);
      }
      contact.rows.push(row.fileRow);
      if (branch && !contact.branchCodes.includes(branch.code)) {
        contact.branchCodes.push(branch.code);
      }
    }
  }

  return { vendors, skippedRows, rowsImported };
}

export function countPlan(plan: ImportPlan): VendorImportCountsDto {
  const branches = plan.vendors.flatMap((v) => v.branches);
  const contacts = plan.vendors.flatMap((v) => v.contacts);
  const count = <T extends { action: string }>(items: T[], action: string) =>
    items.filter((i) => i.action === action).length;
  return {
    vendorsCreated: count(plan.vendors, 'CREATE'),
    vendorsAdded: count(plan.vendors, 'ADD'),
    vendorsExisting: count(plan.vendors, 'EXISTING'),
    branchesCreated: count(branches, 'CREATE'),
    branchesExisting: count(branches, 'EXISTING'),
    contactsCreated: count(contacts, 'CREATE'),
    contactsExisting: count(contacts, 'EXISTING'),
    rowsImported: plan.rowsImported,
    rowsSkipped: plan.skippedRows.length,
  };
}

/** The plan as the review step and the result show it: no internal ids. */
export function toReviewDto(
  plan: ImportPlan,
  file: { fileName: string; rowCount: number },
  saved: boolean,
): VendorImportReviewDto {
  return {
    saved,
    fileName: file.fileName,
    rowCount: file.rowCount,
    counts: countPlan(plan),
    vendors: plan.vendors.map((v) => ({
      action: v.action,
      vendorId: v.vendorId,
      name: v.name,
      email: v.email,
      phone: v.phone,
      branches: v.branches.map((b) => ({
        action: b.action,
        name: b.name,
        code: b.code,
        address: b.address,
        region: b.region,
        rows: b.rows,
      })),
      contacts: v.contacts.map((c) => ({
        action: c.action,
        name: c.name,
        email: c.email,
        phone: c.phone,
        position: c.position,
        branchCodes: c.branchCodes,
        rows: c.rows,
      })),
      rows: v.rows,
    })),
    skippedRows: plan.skippedRows,
  };
}

/** The mapping arrives as a JSON string, because the request is multipart. */
export function parseImportMapping(raw: string): VendorImportMapping | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null;
  const given = parsed as Record<string, unknown>;
  const mapping = {} as VendorImportMapping;
  for (const field of VENDOR_IMPORT_FIELDS) {
    const header = given[field];
    if (header !== undefined && header !== null && typeof header !== 'string') return null;
    mapping[field] = typeof header === 'string' && header.trim() !== '' ? header.trim() : null;
  }
  return mapping;
}
