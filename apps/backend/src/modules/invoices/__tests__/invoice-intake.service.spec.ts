import {
  BadRequestException,
  ForbiddenException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PoStatus, Prisma, UserRole } from '@prisma/client';

import { AuthenticatedUser } from '../../../common/decorators/current-user.decorator';
import { PrismaService } from '../../../prisma/prisma.service';
import { DocIntelligenceService } from '../../doc-intelligence/doc-intelligence.service';
import { StorageService } from '../../storage/storage.service';
import { InvoiceIntakeService } from '../invoice-intake.service';
import { ParsedInboundEmail } from '../resend-inbound.types';

const mockPrisma = {
  invoice: {
    create: jest.fn(),
    findFirst: jest.fn(),
  },
  purchaseOrder: {
    findFirst: jest.fn(),
    findMany: jest.fn(),
  },
  company: {
    findUnique: jest.fn(),
    findUniqueOrThrow: jest.fn(),
    update: jest.fn(),
  },
};

const mockStorage = {
  upload: jest.fn(),
};

const mockDocIntelligence = {
  createInvoiceExtraction: jest.fn(),
  readInvoice: jest.fn(),
  recordInvoiceExtraction: jest.fn(),
};

/** What the reader returns for a document; defaults to an invoice citing PO-00042. */
const reading = (result: Record<string, unknown> = {}) => ({
  raw: {},
  result: {
    isInvoice: true,
    documentKind: 'tax invoice',
    poReferences: ['PO-00042'],
    items: [],
    ...result,
  },
  model: 'gemini-test',
  promptTokens: 10,
  completionTokens: 20,
});

const companyPo = (overrides: Record<string, unknown> = {}) => ({
  id: 'po-42',
  poNumber: 'PO-00042',
  status: PoStatus.SENT,
  vendorId: 'vendor-1',
  projectId: 'project-1',
  ...overrides,
});

/** The refusal carried by a 422 from the Intake Check. */
const refusalOf = async (attempt: Promise<unknown>) => {
  const error = await attempt.then(
    () => {
      throw new Error('expected the upload to be refused');
    },
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(UnprocessableEntityException);
  const body = (error as UnprocessableEntityException).getResponse() as {
    message: string;
    error: Record<string, unknown>;
  };
  return { message: body.message, ...body.error } as Record<string, unknown> & { message: string };
};

const buildConfig = (overrides: Record<string, string> = {}): ConfigService => {
  const values: Record<string, string> = {
    INVOICE_INBOUND_DOMAIN: 'in.test.com',
    RESEND_API_KEY: 're_test_key',
    ...overrides,
  };
  return {
    get: jest.fn((key: string, defaultValue?: unknown) => values[key] ?? defaultValue),
  } as unknown as ConfigService;
};

const buildService = (overrides: Record<string, string> = {}) =>
  new InvoiceIntakeService(
    mockPrisma as unknown as PrismaService,
    mockStorage as unknown as StorageService,
    mockDocIntelligence as unknown as DocIntelligenceService,
    buildConfig(overrides),
  );

const mockUser: AuthenticatedUser = {
  id: 'user-1',
  email: 'ca@test.com',
  role: UserRole.COMPANY_ADMIN,
  companyId: 'comp-1',
} as AuthenticatedUser;

const pdfFile = (overrides: Partial<Express.Multer.File> = {}): Express.Multer.File =>
  ({
    originalname: 'invoice.pdf',
    mimetype: 'application/pdf',
    size: 1024,
    buffer: Buffer.from('pdf-bytes'),
    ...overrides,
  }) as Express.Multer.File;

const inboundEmail = (overrides: Partial<ParsedInboundEmail> = {}): ParsedInboundEmail => ({
  emailId: 'recv-1',
  from: 'accounts@vendor.com',
  to: ['invoices-abc123@in.test.com'],
  subject: 'Invoice 42',
  ...overrides,
});

const attachment = (overrides: Record<string, unknown> = {}) => ({
  id: 'att-1',
  filename: 'invoice.pdf',
  size: 2048,
  content_type: 'application/pdf',
  content_disposition: 'attachment',
  download_url: 'https://files.resend.com/att-1',
  ...overrides,
});

/** Route fetch calls: the attachments listing vs. attachment downloads. */
const mockFetchRoutes = (attachments: unknown[], downloadOk = true) => {
  (global.fetch as jest.Mock).mockImplementation((url: string) => {
    if (String(url).includes('/attachments')) {
      return Promise.resolve({ ok: true, json: () => Promise.resolve({ data: attachments }) });
    }
    return Promise.resolve({
      ok: downloadOk,
      status: downloadOk ? 200 : 500,
      arrayBuffer: () => Promise.resolve(Buffer.from('file-bytes').buffer),
    });
  });
};

describe('InvoiceIntakeService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    global.fetch = jest.fn();
    mockStorage.upload.mockResolvedValue({ bucket: 'test-bucket', key: 'some/key' });
    mockDocIntelligence.createInvoiceExtraction.mockResolvedValue(undefined);
    mockDocIntelligence.readInvoice.mockResolvedValue(reading());
    mockDocIntelligence.recordInvoiceExtraction.mockResolvedValue(undefined);
    mockPrisma.purchaseOrder.findMany.mockResolvedValue([companyPo()]);
  });

  // ── uploadInvoice ──────────────────────────────────────────────────────────

  describe('uploadInvoice', () => {
    const createdInvoice = {
      id: 'inv-1',
      status: 'PENDING',
      source: 'MANUAL',
      createdAt: new Date('2026-07-28T10:00:00Z'),
      documents: [{ id: 'doc-1', file: { id: 'file-1', filename: 'invoice.pdf' } }],
    };

    it('rejects when no file is provided', async () => {
      await expect(
        buildService().uploadInvoice(undefined as never, mockUser),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects oversized files', async () => {
      const file = pdfFile({ size: 11 * 1024 * 1024 });
      await expect(buildService().uploadInvoice(file, mockUser)).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });

    it('rejects unsupported file types', async () => {
      const file = pdfFile({ mimetype: 'application/zip', originalname: 'invoice.zip' });
      await expect(buildService().uploadInvoice(file, mockUser)).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });

    it('rejects users without a company', async () => {
      const user = { ...mockUser, companyId: null } as unknown as AuthenticatedUser;
      await expect(buildService().uploadInvoice(pdfFile(), user)).rejects.toBeInstanceOf(
        ForbiddenException,
      );
    });

    it('stores the file and creates a Pending MANUAL invoice linked to the PO it names', async () => {
      mockPrisma.invoice.create.mockResolvedValue(createdInvoice);

      const result = await buildService().uploadInvoice(pdfFile(), mockUser);

      expect(mockStorage.upload).toHaveBeenCalledWith(
        expect.stringMatching(/^invoice-documents\/.+\.pdf$/),
        expect.any(Buffer),
        'application/pdf',
      );

      const createArg = mockPrisma.invoice.create.mock.calls[0][0];
      // The Related PO supplies the invoice's vendor and project (ADR-0020).
      expect(createArg.data).toMatchObject({
        companyId: 'comp-1',
        createdByUserId: 'user-1',
        source: 'MANUAL',
        relatedPoId: 'po-42',
        vendorId: 'vendor-1',
        projectId: 'project-1',
      });
      expect(createArg.data.documents.create.file.create).toMatchObject({
        bucket: 'test-bucket',
        filename: 'invoice.pdf',
        mimeType: 'application/pdf',
        uploadedById: 'user-1',
      });

      expect(result).toEqual({
        id: 'inv-1',
        status: 'PENDING',
        source: 'MANUAL',
        relatedPoId: 'po-42',
        createdAt: '2026-07-28T10:00:00.000Z',
        documents: [{ id: 'doc-1', name: 'invoice.pdf', fileId: 'file-1' }],
      });
    });

    it("matches a loosely written PO number and looks only at the company's POs", async () => {
      mockPrisma.invoice.create.mockResolvedValue(createdInvoice);
      mockDocIntelligence.readInvoice.mockResolvedValue(reading({ poReferences: ['P/O 42'] }));

      await buildService().uploadInvoice(pdfFile(), mockUser);

      expect(mockPrisma.purchaseOrder.findMany.mock.calls[0][0].where).toEqual({
        companyId: 'comp-1',
      });
      expect(mockPrisma.invoice.create.mock.calls[0][0].data.relatedPoId).toBe('po-42');
    });

    it('keeps what the check read as the extraction, without a second read', async () => {
      mockPrisma.invoice.create.mockResolvedValue(createdInvoice);
      const read = reading();
      mockDocIntelligence.readInvoice.mockResolvedValue(read);

      await buildService().uploadInvoice(pdfFile(), mockUser);

      expect(mockDocIntelligence.recordInvoiceExtraction).toHaveBeenCalledWith({
        invoiceId: 'inv-1',
        companyId: 'comp-1',
        createdByUserId: 'user-1',
        fileId: 'file-1',
        reading: read,
      });
      expect(mockDocIntelligence.createInvoiceExtraction).not.toHaveBeenCalled();
    });

    it('still succeeds when recording the extraction fails', async () => {
      mockPrisma.invoice.create.mockResolvedValue(createdInvoice);
      mockDocIntelligence.recordInvoiceExtraction.mockRejectedValue(new Error('db down'));

      const result = await buildService().uploadInvoice(pdfFile(), mockUser);

      expect(result.id).toBe('inv-1');
    });

    // ── Intake Check (FOR-407) ───────────────────────────────────────────────

    const expectNothingStored = () => {
      expect(mockStorage.upload).not.toHaveBeenCalled();
      expect(mockPrisma.invoice.create).not.toHaveBeenCalled();
    };

    it('refuses a document that is not an invoice and stores nothing', async () => {
      mockDocIntelligence.readInvoice.mockResolvedValue(
        reading({ isInvoice: false, documentKind: 'delivery docket', poReferences: ['PO-00042'] }),
      );

      const refusal = await refusalOf(buildService().uploadInvoice(pdfFile(), mockUser));

      expect(refusal).toMatchObject({
        code: 'NOT_AN_INVOICE',
        canPickPo: false,
        documentKind: 'delivery docket',
      });
      expect(refusal.message).toContain('delivery docket');
      expectNothingStored();
    });

    it('refuses a non-invoice even when a PO was picked by hand', async () => {
      mockDocIntelligence.readInvoice.mockResolvedValue(reading({ isInvoice: false }));
      mockPrisma.purchaseOrder.findFirst.mockResolvedValue(companyPo());

      const refusal = await refusalOf(buildService().uploadInvoice(pdfFile(), mockUser, 'po-42'));

      expect(refusal.code).toBe('NOT_AN_INVOICE');
      expectNothingStored();
    });

    it('refuses an invoice with no PO number', async () => {
      mockDocIntelligence.readInvoice.mockResolvedValue(reading({ poReferences: [] }));

      const refusal = await refusalOf(buildService().uploadInvoice(pdfFile(), mockUser));

      expect(refusal).toMatchObject({ code: 'NO_PO_NUMBER', canPickPo: true, poNumbersRead: [] });
      expectNothingStored();
    });

    it('refuses an unknown PO number and reports the number that was read', async () => {
      mockDocIntelligence.readInvoice.mockResolvedValue(reading({ poReferences: ['PO-00099'] }));

      const refusal = await refusalOf(buildService().uploadInvoice(pdfFile(), mockUser));

      expect(refusal).toMatchObject({
        code: 'PO_NOT_FOUND',
        canPickPo: true,
        poNumbersRead: ['PO-00099'],
      });
      expect(refusal.message).toContain('PO-00099');
      expectNothingStored();
    });

    it.each([PoStatus.CANCELLED, PoStatus.DRAFT, PoStatus.DECLINED])(
      'refuses a PO number that names a %s purchase order',
      async (status) => {
        mockPrisma.purchaseOrder.findMany.mockResolvedValue([companyPo({ status })]);

        const refusal = await refusalOf(buildService().uploadInvoice(pdfFile(), mockUser));

        expect(refusal).toMatchObject({
          code: 'PO_NOT_BILLABLE',
          canPickPo: true,
          poNumbersRead: ['PO-00042'],
        });
        expectNothingStored();
      },
    );

    it('refuses the vendorless parent of a split award', async () => {
      mockPrisma.purchaseOrder.findMany.mockResolvedValue([companyPo({ vendorId: null })]);

      const refusal = await refusalOf(buildService().uploadInvoice(pdfFile(), mockUser));

      expect(refusal.code).toBe('PO_NOT_BILLABLE');
    });

    it('refuses an invoice that names several Billable POs', async () => {
      mockDocIntelligence.readInvoice.mockResolvedValue(
        reading({ poReferences: ['PO-00042', 'PO-00043'] }),
      );
      mockPrisma.purchaseOrder.findMany.mockResolvedValue([
        companyPo(),
        companyPo({ id: 'po-43', poNumber: 'PO-00043' }),
      ]);

      const refusal = await refusalOf(buildService().uploadInvoice(pdfFile(), mockUser));

      expect(refusal).toMatchObject({ code: 'SEVERAL_POS', canPickPo: true });
      expectNothingStored();
    });

    it('links the one Billable PO when the other PO named is cancelled', async () => {
      mockPrisma.invoice.create.mockResolvedValue(createdInvoice);
      mockDocIntelligence.readInvoice.mockResolvedValue(
        reading({ poReferences: ['PO-00042', 'PO-00043'] }),
      );
      mockPrisma.purchaseOrder.findMany.mockResolvedValue([
        companyPo({ status: PoStatus.CANCELLED }),
        companyPo({ id: 'po-43', poNumber: 'PO-00043' }),
      ]);

      await buildService().uploadInvoice(pdfFile(), mockUser);

      expect(mockPrisma.invoice.create.mock.calls[0][0].data.relatedPoId).toBe('po-43');
    });

    it('refuses a document that could not be read, leaving the manual pick open', async () => {
      mockDocIntelligence.readInvoice.mockResolvedValue(null);

      const refusal = await refusalOf(buildService().uploadInvoice(pdfFile(), mockUser));

      expect(refusal).toMatchObject({ code: 'UNREADABLE', canPickPo: true });
      expectNothingStored();
    });

    // ── Manual PO pick ───────────────────────────────────────────────────────

    it('accepts a misread PO number once the uploader picks a Billable PO by hand', async () => {
      mockPrisma.invoice.create.mockResolvedValue(createdInvoice);
      // "PO-00O42" read with a letter O: matches nothing on its own.
      mockDocIntelligence.readInvoice.mockResolvedValue(reading({ poReferences: ['PO-00O42'] }));
      const service = buildService();

      const refusal = await refusalOf(service.uploadInvoice(pdfFile(), mockUser));
      expect(refusal).toMatchObject({ code: 'PO_NOT_FOUND', poNumbersRead: ['PO-00O42'] });

      mockPrisma.purchaseOrder.findFirst.mockResolvedValue(companyPo());
      const result = await service.uploadInvoice(pdfFile(), mockUser, 'po-42');

      expect(mockPrisma.purchaseOrder.findFirst.mock.calls[0][0].where).toEqual({
        id: 'po-42',
        companyId: 'comp-1',
      });
      expect(mockPrisma.invoice.create.mock.calls[0][0].data).toMatchObject({
        relatedPoId: 'po-42',
        vendorId: 'vendor-1',
        projectId: 'project-1',
      });
      expect(result.relatedPoId).toBe('po-42');
    });

    it("rejects a hand-picked PO that is not the company's", async () => {
      mockPrisma.purchaseOrder.findFirst.mockResolvedValue(null);

      await expect(
        buildService().uploadInvoice(pdfFile(), mockUser, 'po-other'),
      ).rejects.toBeInstanceOf(BadRequestException);
      expectNothingStored();
    });

    it('rejects a hand-picked PO that is not billable', async () => {
      mockPrisma.purchaseOrder.findFirst.mockResolvedValue(
        companyPo({ status: PoStatus.CANCELLED }),
      );

      await expect(
        buildService().uploadInvoice(pdfFile(), mockUser, 'po-42'),
      ).rejects.toBeInstanceOf(BadRequestException);
      expectNothingStored();
    });

    it('reads an unread document in the background once a PO is picked by hand', async () => {
      mockPrisma.invoice.create.mockResolvedValue(createdInvoice);
      mockDocIntelligence.readInvoice.mockResolvedValue(null);
      mockPrisma.purchaseOrder.findFirst.mockResolvedValue(companyPo());

      await buildService().uploadInvoice(pdfFile(), mockUser, 'po-42');

      expect(mockDocIntelligence.recordInvoiceExtraction).not.toHaveBeenCalled();
      expect(mockDocIntelligence.createInvoiceExtraction).toHaveBeenCalledWith({
        invoiceId: 'inv-1',
        companyId: 'comp-1',
        createdByUserId: 'user-1',
        files: [{ fileId: 'file-1', mimeType: 'application/pdf', data: expect.any(Buffer) }],
      });
    });

    it('still succeeds when starting the background read fails', async () => {
      mockPrisma.invoice.create.mockResolvedValue(createdInvoice);
      mockDocIntelligence.readInvoice.mockResolvedValue(null);
      mockPrisma.purchaseOrder.findFirst.mockResolvedValue(companyPo());
      mockDocIntelligence.createInvoiceExtraction.mockRejectedValue(new Error('gemini down'));

      const result = await buildService().uploadInvoice(pdfFile(), mockUser, 'po-42');

      expect(result.id).toBe('inv-1');
    });
  });

  // ── getIntakeAddress ───────────────────────────────────────────────────────

  describe('getIntakeAddress', () => {
    it('rejects users without a company', async () => {
      const user = { ...mockUser, companyId: null } as unknown as AuthenticatedUser;
      await expect(buildService().getIntakeAddress(user)).rejects.toBeInstanceOf(
        ForbiddenException,
      );
    });

    it('returns email: null when inbound email is not configured', async () => {
      const result = await buildService({ INVOICE_INBOUND_DOMAIN: '' }).getIntakeAddress(mockUser);
      expect(result).toEqual({ email: null });
      expect(mockPrisma.company.findUniqueOrThrow).not.toHaveBeenCalled();
    });

    it('returns the existing inbox key without regenerating it', async () => {
      mockPrisma.company.findUniqueOrThrow.mockResolvedValue({ invoiceInboxKey: 'abc123' });

      const result = await buildService().getIntakeAddress(mockUser);

      expect(result).toEqual({ email: 'invoices-abc123@in.test.com' });
      expect(mockPrisma.company.update).not.toHaveBeenCalled();
    });

    it('generates and persists a key on first view', async () => {
      mockPrisma.company.findUniqueOrThrow.mockResolvedValue({ invoiceInboxKey: null });
      mockPrisma.company.update.mockResolvedValue({});

      const result = await buildService().getIntakeAddress(mockUser);

      const persisted = mockPrisma.company.update.mock.calls[0][0];
      expect(persisted.where).toEqual({ id: 'comp-1' });
      const key = persisted.data.invoiceInboxKey;
      expect(key).toMatch(/^[0-9a-f]{16}$/);
      expect(result).toEqual({ email: `invoices-${key}@in.test.com` });
    });

    it('retries key generation on a unique-constraint collision', async () => {
      mockPrisma.company.findUniqueOrThrow.mockResolvedValue({ invoiceInboxKey: null });
      const clash = new Prisma.PrismaClientKnownRequestError('unique', {
        code: 'P2002',
        clientVersion: 'test',
      });
      mockPrisma.company.update.mockRejectedValueOnce(clash).mockResolvedValue({});

      const result = await buildService().getIntakeAddress(mockUser);

      expect(mockPrisma.company.update).toHaveBeenCalledTimes(2);
      expect(result.email).toMatch(/^invoices-[0-9a-f]{16}@in\.test\.com$/);
    });
  });

  // ── processInboundEmail ────────────────────────────────────────────────────

  describe('processInboundEmail', () => {
    beforeEach(() => {
      mockPrisma.company.findUnique.mockResolvedValue({ id: 'comp-1' });
      mockPrisma.invoice.findFirst.mockResolvedValue(null);
      mockPrisma.invoice.create.mockResolvedValue({ id: 'inv-new' });
    });

    it('ignores emails whose recipients match no company inbox', async () => {
      mockPrisma.company.findUnique.mockResolvedValue(null);

      const result = await buildService().processInboundEmail(inboundEmail());

      expect(result).toEqual({
        handled: false,
        reason: 'no-matching-company',
        invoicesCreated: 0,
      });
      expect(global.fetch).not.toHaveBeenCalled();
    });

    it('ignores recipients on foreign domains or without the invoices- prefix', async () => {
      const result = await buildService().processInboundEmail(
        inboundEmail({ to: ['invoices-abc@elsewhere.com', 'billing-abc@in.test.com'] }),
      );

      expect(result.reason).toBe('no-matching-company');
      expect(mockPrisma.company.findUnique).not.toHaveBeenCalled();
    });

    it('acks duplicate webhook deliveries without creating anything', async () => {
      mockPrisma.invoice.findFirst.mockResolvedValue({ id: 'inv-existing' });

      const result = await buildService().processInboundEmail(inboundEmail());

      expect(result).toEqual({ handled: true, reason: 'duplicate-delivery', invoicesCreated: 0 });
      expect(mockPrisma.invoice.create).not.toHaveBeenCalled();
      expect(global.fetch).not.toHaveBeenCalled();
    });

    it('acks emails with no usable attachments (inline, wrong type, oversized)', async () => {
      mockFetchRoutes([
        attachment({ content_disposition: 'inline', content_type: 'image/png' }),
        attachment({ content_type: 'application/zip', filename: 'archive.zip' }),
        attachment({ size: 11 * 1024 * 1024 }),
      ]);

      const result = await buildService().processInboundEmail(inboundEmail());

      expect(result).toEqual({
        handled: true,
        reason: 'no-usable-attachments',
        invoicesCreated: 0,
      });
      expect(mockPrisma.invoice.create).not.toHaveBeenCalled();
    });

    it('creates one EMAIL invoice per PDF attachment', async () => {
      mockFetchRoutes([
        attachment({ id: 'att-1', filename: 'inv-a.pdf' }),
        attachment({ id: 'att-2', filename: 'inv-b.pdf' }),
      ]);

      const result = await buildService().processInboundEmail(inboundEmail());

      expect(result).toEqual({ handled: true, invoicesCreated: 2 });
      expect(mockPrisma.invoice.create).toHaveBeenCalledTimes(2);
      const firstCreate = mockPrisma.invoice.create.mock.calls[0][0];
      expect(firstCreate.data).toMatchObject({
        companyId: 'comp-1',
        source: 'EMAIL',
        senderEmail: 'accounts@vendor.com',
        intakeEmailId: 'recv-1',
      });
      // Email-intake files have no uploading user.
      expect(firstCreate.data.documents.create[0].file.create.filename).toBe('inv-a.pdf');
      expect(firstCreate.data.documents.create[0].file.create).not.toHaveProperty('uploadedById');
    });

    it('groups image attachments into a single invoice alongside per-PDF invoices', async () => {
      mockFetchRoutes([
        attachment({ id: 'att-1', filename: 'inv-a.pdf' }),
        attachment({ id: 'att-2', filename: 'page-1.jpg', content_type: 'image/jpeg' }),
        attachment({ id: 'att-3', filename: 'page-2.jpg', content_type: 'image/jpeg' }),
      ]);

      const result = await buildService().processInboundEmail(inboundEmail());

      expect(result).toEqual({ handled: true, invoicesCreated: 2 });
      const imageCreate = mockPrisma.invoice.create.mock.calls[1][0];
      expect(imageCreate.data.documents.create).toHaveLength(2);
    });

    it('kicks off an unattributed extraction per created invoice (FOR-291)', async () => {
      mockFetchRoutes([
        attachment({ id: 'att-1', filename: 'inv-a.pdf' }),
        attachment({ id: 'att-2', filename: 'page-1.jpg', content_type: 'image/jpeg' }),
        attachment({ id: 'att-3', filename: 'page-2.jpg', content_type: 'image/jpeg' }),
      ]);

      await buildService().processInboundEmail(inboundEmail());

      expect(mockDocIntelligence.createInvoiceExtraction).toHaveBeenCalledTimes(2);
      // Email intake has no acting user; the image-group invoice sends every
      // page to the same extraction.
      const calls = mockDocIntelligence.createInvoiceExtraction.mock.calls.map((c) => c[0]);
      expect(calls[0]).toMatchObject({ createdByUserId: null, companyId: 'comp-1' });
      expect(calls[0].files).toHaveLength(1);
      expect(calls[1].files).toHaveLength(2);
      expect(calls[1].files.map((f: { mimeType: string }) => f.mimeType)).toEqual([
        'image/jpeg',
        'image/jpeg',
      ]);
    });

    it('throws when every attachment group fails, so the provider retries', async () => {
      mockFetchRoutes([attachment()], false);

      await expect(buildService().processInboundEmail(inboundEmail())).rejects.toThrow(
        /download failed/,
      );
      expect(mockPrisma.invoice.create).not.toHaveBeenCalled();
    });

    it('keeps partial successes and acks when at least one invoice was created', async () => {
      mockFetchRoutes([
        attachment({ id: 'att-1', filename: 'inv-a.pdf' }),
        attachment({ id: 'att-2', filename: 'inv-b.pdf' }),
      ]);
      mockPrisma.invoice.create
        .mockResolvedValueOnce({ id: 'inv-ok' })
        .mockRejectedValueOnce(new Error('db down'));

      const result = await buildService().processInboundEmail(inboundEmail());

      expect(result).toEqual({ handled: true, invoicesCreated: 1 });
    });

    it('throws when the attachments API errors', async () => {
      (global.fetch as jest.Mock).mockResolvedValue({ ok: false, status: 500 });

      await expect(buildService().processInboundEmail(inboundEmail())).rejects.toThrow(
        /attachments API returned 500/,
      );
    });

    it('throws when RESEND_API_KEY is missing', async () => {
      await expect(
        buildService({ RESEND_API_KEY: '' }).processInboundEmail(inboundEmail()),
      ).rejects.toThrow(/RESEND_API_KEY/);
    });
  });
});
