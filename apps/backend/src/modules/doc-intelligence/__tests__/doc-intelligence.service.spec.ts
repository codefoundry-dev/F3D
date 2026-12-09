import { BadRequestException, NotFoundException } from '@nestjs/common';
import { DocExtractionStatus, DocExtractionType, UserRole } from '@prisma/client';

import { AuthenticatedUser } from '../../../common/decorators/current-user.decorator';
import { PrismaService } from '../../../prisma/prisma.service';
import { GeminiService } from '../../gemini/gemini.service';
import { GeminiError } from '../../gemini/gemini.types';
import { OcrService } from '../../ocr/ocr.service';
import { OcrError } from '../../ocr/ocr.types';
import { StorageService } from '../../storage/storage.service';
import { DocIntelligenceService } from '../doc-intelligence.service';

// ── Helpers ─────────────────────────────────────────────────────────────────

const baseUser: AuthenticatedUser = {
  id: 'user-1',
  email: 'pm@example.com',
  role: UserRole.PROCUREMENT_OFFICER,
  companyId: 'company-1',
};

const otherCompanyUser: AuthenticatedUser = {
  id: 'user-2',
  email: 'other@example.com',
  role: UserRole.PROCUREMENT_OFFICER,
  companyId: 'company-2',
};

function makeFile(overrides: Partial<Express.Multer.File> = {}): Express.Multer.File {
  return {
    fieldname: 'file',
    originalname: 'bom.pdf',
    encoding: '7bit',
    mimetype: 'application/pdf',
    buffer: Buffer.from('%PDF-fake'),
    size: 1024,
    destination: '',
    filename: '',
    path: '',
    stream: undefined as never,
    ...overrides,
  };
}

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** Build a real .xlsx buffer so the spreadsheet path exercises exceljs for real. */
async function buildBomXlsx(): Promise<Buffer> {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const ExcelJS = require('exceljs');
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('BOM');
  sheet.addRow(['Description', 'Qty', 'Unit']);
  sheet.addRow(['Cement 25kg bag', 50, 'bag']);
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

function makeQuery(
  overrides: Partial<{ page: number; limit: number }> = {},
): import('@forethread/shared-types').DocExtractionListQueryDto {
  const query = {
    page: overrides.page ?? 1,
    limit: overrides.limit ?? 20,
  } as import('@forethread/shared-types').DocExtractionListQueryDto;
  return query;
}

function makeService() {
  const prisma = {
    file: {
      create: jest.fn(),
      delete: jest.fn().mockResolvedValue(undefined),
    },
    docExtraction: {
      create: jest.fn(),
      findUnique: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
    // BOM extractions match against the PUBLIC catalogue; default to empty so
    // tests that don't care about matching aren't affected.
    material: {
      findMany: jest.fn().mockResolvedValue([]),
    },
    $transaction: jest.fn((arr: Promise<unknown>[]) => Promise.all(arr)),
  } as unknown as PrismaService & {
    file: { create: jest.Mock; delete: jest.Mock };
    docExtraction: {
      create: jest.Mock;
      findUnique: jest.Mock;
      findMany: jest.Mock;
      count: jest.Mock;
      update: jest.Mock;
      delete: jest.Mock;
    };
    material: { findMany: jest.Mock };
    $transaction: jest.Mock;
  };

  const storage = {
    upload: jest.fn().mockResolvedValue({ bucket: 'bucket', key: 'doc-extractions/file.pdf' }),
    delete: jest.fn().mockResolvedValue(undefined),
  } as unknown as StorageService & {
    upload: jest.Mock;
    delete: jest.Mock;
  };

  const gemini = {
    isConfigured: jest.fn().mockReturnValue(true),
    generate: jest.fn(),
  } as unknown as GeminiService & { isConfigured: jest.Mock; generate: jest.Mock };

  // OCR is off by default so every pre-FOR-259 path is unaffected; the
  // vendor-document tests flip isConfigured/extractText per case.
  const ocr = {
    isConfigured: jest.fn().mockReturnValue(false),
    supports: jest.fn(
      (mimeType: string) =>
        mimeType === 'application/pdf' || /^image\/(png|jpeg|webp)$/.test(mimeType),
    ),
    extractText: jest.fn(),
    confidenceThreshold: 0.7,
  } as unknown as OcrService & {
    isConfigured: jest.Mock;
    supports: jest.Mock;
    extractText: jest.Mock;
  };

  return {
    service: new DocIntelligenceService(prisma, storage, gemini, ocr),
    prisma,
    storage,
    gemini,
    ocr,
  };
}

// ── Tests ───────────────────────────────────────────────────────────────────

describe('DocIntelligenceService', () => {
  describe('createExtraction', () => {
    it('uploads to storage, persists File and DocExtraction, and triggers extraction', async () => {
      const { service, prisma, storage, gemini } = makeService();
      prisma.file.create.mockResolvedValue({ id: 'file-1' });
      prisma.docExtraction.create.mockResolvedValue({
        id: 'job-1',
        type: 'BOM',
        status: 'PENDING',
        file: { id: 'file-1' },
      });
      prisma.docExtraction.findUnique.mockResolvedValue({
        id: 'job-1',
        type: 'BOM',
        status: 'PENDING',
      });
      prisma.docExtraction.update.mockResolvedValue({});
      gemini.generate.mockResolvedValue({
        text: '{"title":"BOM","items":[]}',
        model: 'gemini-2.5-flash',
        usage: { promptTokenCount: 10, candidatesTokenCount: 5 },
      });

      const result = await service.createExtraction(
        { type: DocExtractionType.BOM, file: makeFile() },
        baseUser,
      );

      expect(storage.upload).toHaveBeenCalledWith(
        expect.stringMatching(/^doc-extractions\/.+\.pdf$/),
        expect.any(Buffer),
        'application/pdf',
      );
      expect(prisma.file.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          filename: 'bom.pdf',
          mimeType: 'application/pdf',
          uploadedById: 'user-1',
        }),
      });
      expect(prisma.docExtraction.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          type: DocExtractionType.BOM,
          status: DocExtractionStatus.PENDING,
          fileId: 'file-1',
          createdByUserId: 'user-1',
          companyId: 'company-1',
        }),
        include: { file: true },
      });
      expect(result).toMatchObject({ id: 'job-1' });
    });

    it('accepts .xlsx spreadsheet uploads', async () => {
      const { service, prisma, storage, gemini } = makeService();
      prisma.file.create.mockResolvedValue({ id: 'file-1' });
      prisma.docExtraction.create.mockResolvedValue({
        id: 'job-1',
        type: 'BOM',
        status: 'PENDING',
        file: { id: 'file-1' },
      });
      prisma.docExtraction.findUnique.mockResolvedValue({ id: 'job-1', type: 'BOM' });
      prisma.docExtraction.update.mockResolvedValue({});
      gemini.generate.mockResolvedValue({
        text: '{"title":"Sheet BOM","items":[]}',
        model: 'gemini-2.5-flash',
      });

      const file = makeFile({
        originalname: 'bom.xlsx',
        mimetype: XLSX_MIME,
        buffer: await buildBomXlsx(),
      });
      const result = await service.createExtraction(
        { type: DocExtractionType.BOM, file },
        baseUser,
      );

      expect(storage.upload).toHaveBeenCalledWith(
        expect.stringMatching(/^doc-extractions\/.+\.xlsx$/),
        expect.any(Buffer),
        XLSX_MIME,
      );
      expect(result).toMatchObject({ id: 'job-1' });
      // Real exceljs parse under heavy ts-jest worker contention can exceed the
      // 5s default; give it headroom so a slow worker doesn't flake CI.
    }, 15000);

    it('rejects unsupported MIME types', async () => {
      const { service } = makeService();
      const file = makeFile({ mimetype: 'text/plain' });
      await expect(
        service.createExtraction({ type: DocExtractionType.BOM, file }, baseUser),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects files larger than 10 MB', async () => {
      const { service } = makeService();
      const file = makeFile({ size: 11 * 1024 * 1024 });
      await expect(
        service.createExtraction({ type: DocExtractionType.BOM, file }, baseUser),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects when Gemini is not configured', async () => {
      const { service, gemini } = makeService();
      gemini.isConfigured.mockReturnValue(false);
      await expect(
        service.createExtraction({ type: DocExtractionType.BOM, file: makeFile() }, baseUser),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('listSheets', () => {
    it('returns the worksheet names for an .xlsx upload', async () => {
      const { service } = makeService();
      const file = makeFile({
        originalname: 'bom.xlsx',
        mimetype: XLSX_MIME,
        buffer: await buildBomXlsx(),
      });
      await expect(service.listSheets(file)).resolves.toEqual(['BOM']);
      // Real exceljs parse: allow headroom over the 5s default (see above).
    }, 15000);

    it('returns an empty array for a non-spreadsheet file (no sheets to pick)', async () => {
      const { service } = makeService();
      // The default file is a PDF; CSV/PDF/image uploads have no worksheets.
      await expect(service.listSheets(makeFile())).resolves.toEqual([]);
    });

    it('treats a .csv upload as non-spreadsheet and returns no sheets', async () => {
      const { service } = makeService();
      const file = makeFile({ originalname: 'bom.csv', mimetype: 'text/csv' });
      await expect(service.listSheets(file)).resolves.toEqual([]);
    });

    it('throws BadRequestException when no file is provided', async () => {
      const { service } = makeService();
      await expect(service.listSheets(undefined as never)).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });

    it('throws BadRequestException when the file exceeds 10 MB', async () => {
      const { service } = makeService();
      const file = makeFile({ size: 11 * 1024 * 1024 });
      await expect(service.listSheets(file)).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('createInvoiceExtraction', () => {
    const files = [
      { fileId: 'file-1', mimeType: 'image/jpeg', data: Buffer.from('page-1') },
      { fileId: 'file-2', mimeType: 'image/jpeg', data: Buffer.from('page-2') },
    ];

    it('creates an INVOICE job linked to the invoice and extracts every page', async () => {
      const { service, prisma } = makeService();
      prisma.docExtraction.create.mockResolvedValue({ id: 'job-1' });
      const run = jest.spyOn(service, 'runExtraction').mockResolvedValue(undefined);

      await service.createInvoiceExtraction({
        invoiceId: 'inv-1',
        companyId: 'comp-1',
        createdByUserId: null,
        files,
      });

      // Email intake has no acting user — createdByUserId persists as null.
      expect(prisma.docExtraction.create).toHaveBeenCalledWith({
        data: {
          type: DocExtractionType.INVOICE,
          status: DocExtractionStatus.PENDING,
          fileId: 'file-1',
          createdByUserId: null,
          companyId: 'comp-1',
          invoiceId: 'inv-1',
        },
      });
      // First file is the primary document; the rest ride along as extra pages.
      expect(run).toHaveBeenCalledWith('job-1', files[0].data, 'image/jpeg', undefined, undefined, [
        { mimeType: 'image/jpeg', data: files[1].data },
      ]);
    });

    it('creates no job when Gemini is not configured', async () => {
      const { service, prisma, gemini } = makeService();
      gemini.isConfigured.mockReturnValue(false);

      await service.createInvoiceExtraction({
        invoiceId: 'inv-1',
        companyId: 'comp-1',
        createdByUserId: 'user-1',
        files,
      });

      expect(prisma.docExtraction.create).not.toHaveBeenCalled();
    });

    it('creates no job when no file is Gemini-readable', async () => {
      const { service, prisma } = makeService();

      await service.createInvoiceExtraction({
        invoiceId: 'inv-1',
        companyId: 'comp-1',
        createdByUserId: 'user-1',
        files: [{ fileId: 'file-1', mimeType: 'application/zip', data: Buffer.from('zip') }],
      });

      expect(prisma.docExtraction.create).not.toHaveBeenCalled();
    });
  });

  describe('readInvoice (FOR-407)', () => {
    const files = [
      { mimeType: 'image/jpeg', data: Buffer.from('page-1') },
      { mimeType: 'image/jpeg', data: Buffer.from('page-2') },
    ];

    it('reads every page in one call and returns the normalized result', async () => {
      const { service, gemini } = makeService();
      gemini.generate.mockResolvedValue({
        text: JSON.stringify({
          isInvoice: false,
          documentKind: 'delivery docket',
          poReferences: ['PO-00042'],
          items: [],
        }),
        model: 'gemini-test',
        usage: { promptTokenCount: 11, candidatesTokenCount: 22 },
      });

      const reading = await service.readInvoice(files);

      expect(gemini.generate.mock.calls[0][0].documents).toHaveLength(2);
      expect(reading).toMatchObject({
        model: 'gemini-test',
        promptTokens: 11,
        completionTokens: 22,
        result: { isInvoice: false, documentKind: 'delivery docket', poReferences: ['PO-00042'] },
      });
    });

    it('treats a reader that does not say as an invoice', async () => {
      const { service, gemini } = makeService();
      gemini.generate.mockResolvedValue({ text: JSON.stringify({ items: [] }), model: 'm' });

      const reading = await service.readInvoice(files);

      expect(reading?.result.isInvoice).toBe(true);
    });

    it('returns null when Gemini is not configured', async () => {
      const { service, gemini } = makeService();
      gemini.isConfigured.mockReturnValue(false);

      expect(await service.readInvoice(files)).toBeNull();
      expect(gemini.generate).not.toHaveBeenCalled();
    });

    it('returns null when no file is Gemini-readable', async () => {
      const { service } = makeService();

      expect(
        await service.readInvoice([{ mimeType: 'application/zip', data: Buffer.from('zip') }]),
      ).toBeNull();
    });

    it('returns null instead of throwing when the read fails', async () => {
      const { service, gemini } = makeService();
      gemini.generate.mockRejectedValue(new Error('network down'));

      expect(await service.readInvoice(files)).toBeNull();
    });
  });

  describe('recordInvoiceExtraction (FOR-407)', () => {
    it('stores the reading as a completed INVOICE extraction', async () => {
      const { service, prisma } = makeService();
      prisma.docExtraction.create.mockResolvedValue({ id: 'job-1' });
      const result = { isInvoice: true, poReferences: ['PO-00042'], items: [] };

      await service.recordInvoiceExtraction({
        invoiceId: 'inv-1',
        companyId: 'comp-1',
        createdByUserId: 'user-1',
        fileId: 'file-1',
        reading: {
          raw: { poReferences: ['PO-00042'] },
          result: result as never,
          model: 'gemini-test',
          promptTokens: 11,
          completionTokens: 22,
        },
      });

      expect(prisma.docExtraction.create.mock.calls[0][0].data).toMatchObject({
        type: DocExtractionType.INVOICE,
        status: DocExtractionStatus.COMPLETED,
        fileId: 'file-1',
        invoiceId: 'inv-1',
        companyId: 'comp-1',
        createdByUserId: 'user-1',
        editedResult: result,
        model: 'gemini-test',
        promptTokens: 11,
        completionTokens: 22,
      });
    });
  });

  describe('vendor document extraction (FOR-259)', () => {
    const vendorInput = {
      companyId: 'comp-1',
      companyDocumentId: 'cd-1',
      createdByUserId: 'user-1',
      fileId: 'file-1',
      mimeType: 'application/pdf',
      data: Buffer.from('%PDF-doc'),
    };

    const VENDOR_RESULT_JSON =
      '{"documentType":"INSURANCE","title":"Certificate of Liability Insurance","issuer":"Acme Mutual","documentNumber":"POL-1","holderName":"BuildRight Ltd","issuedDate":"2026-01-15","expiryDate":"2027-01-15","summary":"General liability cover."}';

    const CONFIDENT_OCR_TEXT =
      'CERTIFICATE OF LIABILITY INSURANCE — Policy POL-1 — expires 2027-01-15';

    function primeVendorJob(prisma: ReturnType<typeof makeService>['prisma']): void {
      prisma.docExtraction.findUnique.mockResolvedValue({
        id: 'job-1',
        type: DocExtractionType.VENDOR_DOCUMENT,
        companyId: 'comp-1',
      });
    }

    it('creates a VENDOR_DOCUMENT job linked to the company document and fires the run', async () => {
      const { service, prisma } = makeService();
      prisma.docExtraction.create.mockResolvedValue({ id: 'job-1' });
      const run = jest.spyOn(service, 'runExtraction').mockResolvedValue(undefined);

      await service.createVendorDocumentExtraction(vendorInput);

      expect(prisma.docExtraction.create).toHaveBeenCalledWith({
        data: {
          type: DocExtractionType.VENDOR_DOCUMENT,
          status: DocExtractionStatus.PENDING,
          fileId: 'file-1',
          createdByUserId: 'user-1',
          companyId: 'comp-1',
          companyDocumentId: 'cd-1',
        },
      });
      expect(run).toHaveBeenCalledWith('job-1', vendorInput.data, 'application/pdf');
    });

    it('creates no job when Gemini is not configured', async () => {
      const { service, prisma, gemini } = makeService();
      gemini.isConfigured.mockReturnValue(false);

      await service.createVendorDocumentExtraction(vendorInput);

      expect(prisma.docExtraction.create).not.toHaveBeenCalled();
    });

    it('creates no job for file types with no extraction path (.docx)', async () => {
      const { service, prisma } = makeService();

      await service.createVendorDocumentExtraction({
        ...vendorInput,
        mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      });

      expect(prisma.docExtraction.create).not.toHaveBeenCalled();
    });

    it('sends the OCR text (not the file) to the LLM when OCR is confident', async () => {
      const { service, prisma, gemini, ocr } = makeService();
      ocr.isConfigured.mockReturnValue(true);
      ocr.extractText.mockResolvedValue({
        text: CONFIDENT_OCR_TEXT,
        confidence: 0.93,
        pageCount: 1,
      });
      primeVendorJob(prisma);
      gemini.generate.mockResolvedValue({ text: VENDOR_RESULT_JSON, model: 'gemini-2.5-flash' });

      await service.runExtraction('job-1', Buffer.from('pdf'), 'application/pdf');

      expect(ocr.extractText).toHaveBeenCalledWith(expect.any(Buffer), 'application/pdf');
      const generateArg = gemini.generate.mock.calls[0][0];
      expect(generateArg.documents).toBeUndefined();
      expect(generateArg.prompt).toContain('extracted with OCR');
      expect(generateArg.prompt).toContain(CONFIDENT_OCR_TEXT);

      const completed = prisma.docExtraction.update.mock.calls
        .map((c) => c[0])
        .find((u) => u.data.status === DocExtractionStatus.COMPLETED);
      expect(completed?.data.ocrUsed).toBe(true);
      expect(completed?.data.ocrConfidence).toBeCloseTo(0.93);
      expect(completed?.data.editedResult).toMatchObject({
        documentType: 'INSURANCE',
        expiryDate: '2027-01-15',
      });
    });

    it('falls back to the multimodal LLM when OCR confidence is low', async () => {
      const { service, prisma, gemini, ocr } = makeService();
      ocr.isConfigured.mockReturnValue(true);
      ocr.extractText.mockResolvedValue({
        text: CONFIDENT_OCR_TEXT,
        confidence: 0.4,
        pageCount: 1,
      });
      primeVendorJob(prisma);
      gemini.generate.mockResolvedValue({ text: VENDOR_RESULT_JSON, model: 'gemini-2.5-flash' });

      await service.runExtraction('job-1', Buffer.from('pdf'), 'application/pdf');

      const generateArg = gemini.generate.mock.calls[0][0];
      expect(generateArg.documents).toHaveLength(1);
      const completed = prisma.docExtraction.update.mock.calls
        .map((c) => c[0])
        .find((u) => u.data.status === DocExtractionStatus.COMPLETED);
      expect(completed?.data.ocrUsed).toBe(false);
      expect(completed?.data.ocrConfidence).toBeCloseTo(0.4);
    });

    it('falls back to the multimodal LLM when OCR returns no usable text', async () => {
      const { service, prisma, gemini, ocr } = makeService();
      ocr.isConfigured.mockReturnValue(true);
      ocr.extractText.mockResolvedValue({ text: '', confidence: 0.99, pageCount: 0 });
      primeVendorJob(prisma);
      gemini.generate.mockResolvedValue({ text: VENDOR_RESULT_JSON, model: 'gemini-2.5-flash' });

      await service.runExtraction('job-1', Buffer.from('pdf'), 'application/pdf');

      expect(gemini.generate.mock.calls[0][0].documents).toHaveLength(1);
      const completed = prisma.docExtraction.update.mock.calls
        .map((c) => c[0])
        .find((u) => u.data.status === DocExtractionStatus.COMPLETED);
      expect(completed?.data.ocrUsed).toBe(false);
    });

    it('falls back to the multimodal LLM when OCR throws (graceful failure)', async () => {
      const { service, prisma, gemini, ocr } = makeService();
      ocr.isConfigured.mockReturnValue(true);
      ocr.extractText.mockRejectedValue(new OcrError('TIMEOUT', 'OCR timed out'));
      primeVendorJob(prisma);
      gemini.generate.mockResolvedValue({ text: VENDOR_RESULT_JSON, model: 'gemini-2.5-flash' });

      await service.runExtraction('job-1', Buffer.from('pdf'), 'application/pdf');

      expect(gemini.generate.mock.calls[0][0].documents).toHaveLength(1);
      const completed = prisma.docExtraction.update.mock.calls
        .map((c) => c[0])
        .find((u) => u.data.status === DocExtractionStatus.COMPLETED);
      expect(completed?.data.status).toBe(DocExtractionStatus.COMPLETED);
      expect(completed?.data.ocrUsed).toBe(false);
      expect(completed?.data.ocrConfidence).toBeNull();
    });

    it('goes straight to the multimodal LLM when OCR is not configured', async () => {
      const { service, prisma, gemini, ocr } = makeService();
      primeVendorJob(prisma);
      gemini.generate.mockResolvedValue({ text: VENDOR_RESULT_JSON, model: 'gemini-2.5-flash' });

      await service.runExtraction('job-1', Buffer.from('pdf'), 'application/pdf');

      expect(ocr.extractText).not.toHaveBeenCalled();
      expect(gemini.generate.mock.calls[0][0].documents).toHaveLength(1);
    });

    it('does not attempt OCR for non-vendor-document types', async () => {
      const { service, prisma, gemini, ocr } = makeService();
      ocr.isConfigured.mockReturnValue(true);
      prisma.docExtraction.findUnique.mockResolvedValue({
        id: 'job-1',
        type: DocExtractionType.BOM,
      });
      gemini.generate.mockResolvedValue({ text: '{"items":[]}', model: 'gemini-2.5-flash' });

      await service.runExtraction('job-1', Buffer.from('pdf'), 'application/pdf');

      expect(ocr.extractText).not.toHaveBeenCalled();
    });
  });

  describe('runExtraction', () => {
    it('sends extra page documents (multi-image invoices) to Gemini in one call', async () => {
      const { service, prisma, gemini } = makeService();
      prisma.docExtraction.findUnique.mockResolvedValue({
        id: 'job-1',
        type: DocExtractionType.INVOICE,
      });
      gemini.generate.mockResolvedValue({
        text: '{"vendorName":"VendorCo","items":[]}',
        model: 'gemini-2.5-flash',
      });

      await service.runExtraction(
        'job-1',
        Buffer.from('page-1'),
        'image/jpeg',
        undefined,
        undefined,
        [{ mimeType: 'image/jpeg', data: Buffer.from('page-2') }],
      );

      const generateArg = gemini.generate.mock.calls[0][0];
      expect(generateArg.documents).toHaveLength(2);
      const completed = prisma.docExtraction.update.mock.calls
        .map((c) => c[0])
        .find((u) => u.data.status === DocExtractionStatus.COMPLETED);
      expect(completed?.data.editedResult).toMatchObject({ vendorName: 'VendorCo' });
    });

    it('updates job to COMPLETED with parsed JSON on success', async () => {
      const { service, prisma, gemini } = makeService();
      prisma.docExtraction.findUnique.mockResolvedValue({
        id: 'job-1',
        type: DocExtractionType.BOM,
      });
      // Catalogue has an exact match for the extracted "Cement" line.
      prisma.material.findMany.mockResolvedValue([{ id: 'm-cement', name: 'Cement' }]);
      gemini.generate.mockResolvedValue({
        text: '{"title":"Concrete BOM","items":[{"description":"Cement","quantity":"50","unit":"BAGS","targetPrice":"$12.50"}]}',
        model: 'gemini-2.5-flash',
        usage: { promptTokenCount: 12, candidatesTokenCount: 8 },
      });

      await service.runExtraction('job-1', Buffer.from('pdf'), 'application/pdf');

      const updates = prisma.docExtraction.update.mock.calls.map((c) => c[0]);
      expect(updates).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            where: { id: 'job-1' },
            data: expect.objectContaining({ status: DocExtractionStatus.PROCESSING }),
          }),
        ]),
      );
      const completed = updates.find((u) => u.data.status === DocExtractionStatus.COMPLETED);
      // rawResult keeps Gemini's raw payload; editedResult is normalized so the
      // BOM review UI gets numeric qty / canonical UoM / numeric targetPrice.
      expect(completed?.data.rawResult).toMatchObject({
        title: 'Concrete BOM',
        items: [{ description: 'Cement', quantity: '50' }],
      });
      // editedResult is normalized AND annotated with the catalogue match +
      // confidence score (exact name → auto-matched at confidence 1).
      expect(completed?.data.editedResult).toMatchObject({
        title: 'Concrete BOM',
        items: [
          {
            description: 'Cement',
            quantity: 50,
            unit: 'bag',
            targetPrice: 12.5,
            matchedMaterialId: 'm-cement',
            matchedMaterialName: 'Cement',
            matchConfidence: 1,
          },
        ],
      });
      expect(completed?.data).toMatchObject({
        model: 'gemini-2.5-flash',
        promptTokens: 12,
        completionTokens: 8,
      });
    });

    it('matches a catalogue material to one BOM line only', async () => {
      const { service, prisma, gemini } = makeService();
      prisma.docExtraction.findUnique.mockResolvedValue({
        id: 'job-1',
        type: DocExtractionType.BOM,
      });
      prisma.material.findMany.mockResolvedValue([{ id: 'm-cement', name: 'Cement Bag 50kg' }]);
      // The same item listed twice: both lines score 1 against the one material.
      gemini.generate.mockResolvedValue({
        text: '{"items":[{"description":"Cement Bag 50kg"},{"description":"cement bag 50KG"}]}',
        model: 'gemini-2.5-flash',
      });

      await service.runExtraction('job-1', Buffer.from('pdf'), 'application/pdf');

      const completed = prisma.docExtraction.update.mock.calls
        .map((c) => c[0])
        .find((u) => u.data.status === DocExtractionStatus.COMPLETED);
      const items = (completed?.data.editedResult as { items: Record<string, unknown>[] }).items;
      expect(items.map((i) => i.matchedMaterialId)).toEqual(['m-cement', null]);
    });

    describe('BOM catalogue matching with AI', () => {
      const CATALOGUE = [
        { id: 'm-bend-cover', name: 'SCL 12B BEND COVER 90D 150W 300R' },
        { id: 'm-ladder-4m', name: 'SCL 12B LADDER 150W HDG 4M' },
        { id: 'm-ladder-6m', name: 'SCL 12B LADDER 150W HDG 6M' },
      ];
      const EXTRACTED = JSON.stringify({
        items: [
          { description: 'Cover Peak 30D 4/70 90D Int.Rsr 150W 300R' },
          { description: 'Ladder 150W HDG 6 metre' },
        ],
      });

      const original = process.env.BOM_AI_MATCH_ENABLED;
      beforeEach(() => {
        process.env.BOM_AI_MATCH_ENABLED = 'true';
      });
      afterEach(() => {
        if (original === undefined) delete process.env.BOM_AI_MATCH_ENABLED;
        else process.env.BOM_AI_MATCH_ENABLED = original;
      });

      async function run(matchReply: { text: string; model: string } | Error) {
        const { service, prisma, gemini } = makeService();
        prisma.docExtraction.findUnique.mockResolvedValue({
          id: 'job-1',
          type: DocExtractionType.BOM,
          companyId: 'comp-1',
        });
        prisma.material.findMany.mockResolvedValue(CATALOGUE);
        gemini.generate
          .mockResolvedValueOnce({ text: EXTRACTED, model: 'gemini-2.5-flash' })
          .mockImplementationOnce(() =>
            matchReply instanceof Error ? Promise.reject(matchReply) : Promise.resolve(matchReply),
          );

        await service.runExtraction('job-1', Buffer.from('pdf'), 'application/pdf');

        const completed = prisma.docExtraction.update.mock.calls
          .map((c) => c[0])
          .find((u) => u.data.status === DocExtractionStatus.COMPLETED);
        const items = (completed?.data.editedResult as { items: Record<string, unknown>[] }).items;
        return { gemini, items };
      }

      it('asks Gemini to judge the shortlist and applies its verdicts', async () => {
        const { gemini, items } = await run({
          // Line 1: none is the same item. Line 2: the 6M ladder, which word
          // overlap ranks level with the 4M one.
          text: JSON.stringify({
            matches: [
              { line: 1, candidate: 0, confidence: 0 },
              { line: 2, candidate: 2, confidence: 0.94 },
            ],
          }),
          model: 'gemini-2.5-flash',
        });

        expect(gemini.generate).toHaveBeenCalledTimes(2);
        const matchCall = gemini.generate.mock.calls[1][0];
        expect(matchCall.documents).toBeUndefined();
        expect(matchCall.prompt).toContain('LINE 1: Cover Peak 30D 4/70 90D Int.Rsr 150W 300R');
        expect(matchCall.prompt).toContain('SCL 12B BEND COVER 90D 150W 300R');
        expect(matchCall.generationConfig).toMatchObject({
          temperature: 0,
          responseMimeType: 'application/json',
        });
        expect(matchCall.generationConfig.responseSchema).toBeDefined();

        // The look-alike is not offered at all.
        expect(items[0]).toMatchObject({ matchedMaterialId: null, matchCandidates: [] });
        expect(items[1]).toMatchObject({
          matchedMaterialId: 'm-ladder-6m',
          matchedMaterialName: 'SCL 12B LADDER 150W HDG 6M',
          matchConfidence: 0.94,
        });
      });

      it('is off unless BOM_AI_MATCH_ENABLED is true: word overlap decides, no model call', async () => {
        delete process.env.BOM_AI_MATCH_ENABLED;
        const { gemini, items } = await run({ text: '{"matches":[]}', model: 'gemini-2.5-flash' });
        // Only the extraction call.
        expect(gemini.generate).toHaveBeenCalledTimes(1);
        expect(items[0].matchedMaterialId).toBeNull();
        expect((items[0].matchCandidates as unknown[]).length).toBeGreaterThan(0);
      });

      it('falls back to the word-overlap match when the Gemini match call fails', async () => {
        const { items } = await run(new GeminiError('TIMEOUT', 'timed out'));
        // Word overlap: both lines stay unmatched with their look-alikes as
        // candidates, and the two ladders tie, so the 4M one leads by name.
        expect(items[0].matchedMaterialId).toBeNull();
        expect((items[0].matchCandidates as unknown[]).length).toBeGreaterThan(0);
        expect(items[1].matchedMaterialId).toBeNull();
        expect((items[1].matchCandidates as { materialId: string }[])[0].materialId).toBe(
          'm-ladder-4m',
        );
      });

      it('falls back for lines when Gemini returns an unreadable verdict', async () => {
        const { items } = await run({ text: 'not json', model: 'gemini-2.5-flash' });
        expect(items[1].matchedMaterialId).toBeNull();
        expect((items[1].matchCandidates as { materialId: string }[])[0].materialId).toBe(
          'm-ladder-4m',
        );
      });

      it('skips the model for a BOM whose lines all match word for word', async () => {
        const { service, prisma, gemini } = makeService();
        prisma.docExtraction.findUnique.mockResolvedValue({
          id: 'job-1',
          type: DocExtractionType.BOM,
        });
        prisma.material.findMany.mockResolvedValue(CATALOGUE);
        gemini.generate.mockResolvedValue({
          text: '{"items":[{"description":"scl 12b ladder 150w hdg 6m"}]}',
          model: 'gemini-2.5-flash',
        });
        await service.runExtraction('job-1', Buffer.from('pdf'), 'application/pdf');
        expect(gemini.generate).toHaveBeenCalledTimes(1);
      });
    });

    it('parses .xlsx uploads to text and sends them to Gemini without an inline document', async () => {
      const { service, prisma, gemini } = makeService();
      prisma.docExtraction.findUnique.mockResolvedValue({
        id: 'job-1',
        type: DocExtractionType.BOM,
      });
      gemini.generate.mockResolvedValue({
        text: '{"title":"Sheet BOM","items":[]}',
        model: 'gemini-2.5-flash',
      });

      await service.runExtraction('job-1', await buildBomXlsx(), XLSX_MIME);

      expect(gemini.generate).toHaveBeenCalledTimes(1);
      const call = gemini.generate.mock.calls[0][0];
      // Spreadsheets go in as prompt text, never as an inline Gemini document.
      expect(call.documents).toBeUndefined();
      expect(call.prompt).toContain('# Sheet: BOM');
      expect(call.prompt).toContain('Cement 25kg bag\t50\tbag');

      const completed = prisma.docExtraction.update.mock.calls
        .map((c) => c[0])
        .find((u) => u.data.status === DocExtractionStatus.COMPLETED);
      expect(completed?.data.rawResult).toMatchObject({ title: 'Sheet BOM' });
    });

    it('requests deterministic structured output (temperature 0 + responseSchema) for typed jobs', async () => {
      const { service, prisma, gemini } = makeService();
      prisma.docExtraction.findUnique.mockResolvedValue({
        id: 'job-1',
        type: DocExtractionType.BOM,
      });
      gemini.generate.mockResolvedValue({
        text: '{"title":null,"items":[]}',
        model: 'gemini-2.5-flash',
      });

      await service.runExtraction('job-1', Buffer.from('pdf'), 'application/pdf');

      const call = gemini.generate.mock.calls[0][0];
      expect(call.generationConfig).toMatchObject({
        temperature: 0,
        responseMimeType: 'application/json',
      });
      // Constrained decoding pins Gemini to the canonical BOM keys.
      expect(call.generationConfig.responseSchema).toMatchObject({
        type: 'object',
        required: ['items'],
      });
    });

    it('omits responseSchema for GENERIC jobs (free-form contract)', async () => {
      const { service, prisma, gemini } = makeService();
      prisma.docExtraction.findUnique.mockResolvedValue({
        id: 'job-1',
        type: DocExtractionType.GENERIC,
      });
      gemini.generate.mockResolvedValue({ text: '{}', model: 'gemini-2.5-flash' });

      await service.runExtraction('job-1', Buffer.from('pdf'), 'application/pdf');

      const call = gemini.generate.mock.calls[0][0];
      expect(call.generationConfig.responseSchema).toBeUndefined();
      expect(call.generationConfig).toMatchObject({
        temperature: 0,
        responseMimeType: 'application/json',
      });
    });

    it('normalizes INVOICE extractions into the canonical invoice shape', async () => {
      const { service, prisma, gemini } = makeService();
      prisma.docExtraction.findUnique.mockResolvedValue({
        id: 'job-1',
        type: DocExtractionType.INVOICE,
      });
      gemini.generate.mockResolvedValue({
        text: JSON.stringify({
          vendor: 'Acme Supplies',
          invoiceNo: 'INV-42',
          currency: 'usd',
          total: '$1,250.00',
          items: [
            { description: 'Cement', qty: '50', uom: 'BAGS', rate: '$12.50', amount: '625.00' },
            { description: '', rate: null }, // header/blank row → dropped
          ],
        }),
        model: 'gemini-2.5-flash',
      });

      await service.runExtraction('job-1', Buffer.from('pdf'), 'application/pdf');

      const completed = prisma.docExtraction.update.mock.calls
        .map((c) => c[0])
        .find((u) => u.data.status === DocExtractionStatus.COMPLETED);
      expect(completed?.data.editedResult).toMatchObject({
        vendorName: 'Acme Supplies',
        invoiceNumber: 'INV-42',
        currency: 'USD',
        totalAmount: 1250,
        items: [
          { description: 'Cement', quantity: 50, unit: 'bag', unitPrice: 12.5, lineTotal: 625 },
        ],
      });
      expect((completed?.data.editedResult as { items: unknown[] }).items).toHaveLength(1);
    });

    it('strips markdown code fences before parsing JSON', async () => {
      const { service, prisma, gemini } = makeService();
      prisma.docExtraction.findUnique.mockResolvedValue({
        id: 'job-1',
        type: DocExtractionType.GENERIC,
      });
      gemini.generate.mockResolvedValue({
        text: '```json\n{"title":"X","items":[]}\n```',
        model: 'gemini-2.5-flash',
      });

      await service.runExtraction('job-1', Buffer.from('pdf'), 'application/pdf');

      const completed = prisma.docExtraction.update.mock.calls
        .map((c) => c[0])
        .find((u) => u.data.status === DocExtractionStatus.COMPLETED);
      // GENERIC type → no normalization, raw passes straight through to edited.
      expect(completed?.data.rawResult).toEqual({ title: 'X', items: [] });
      expect(completed?.data.editedResult).toEqual({ title: 'X', items: [] });
    });

    it('marks job FAILED with MALFORMED_RESPONSE when Gemini returns non-JSON', async () => {
      const { service, prisma, gemini } = makeService();
      prisma.docExtraction.findUnique.mockResolvedValue({ id: 'job-1', type: 'BOM' });
      gemini.generate.mockResolvedValue({ text: 'sorry, no JSON', model: 'gemini-2.5-flash' });

      await service.runExtraction('job-1', Buffer.from('pdf'), 'application/pdf');

      const failed = prisma.docExtraction.update.mock.calls
        .map((c) => c[0])
        .find((u) => u.data.status === DocExtractionStatus.FAILED);
      expect(failed?.data).toMatchObject({
        status: DocExtractionStatus.FAILED,
        errorCode: 'MALFORMED_RESPONSE',
      });
    });

    it('records Gemini error codes verbatim when Gemini throws', async () => {
      const { service, prisma, gemini } = makeService();
      prisma.docExtraction.findUnique.mockResolvedValue({ id: 'job-1', type: 'BOM' });
      gemini.generate.mockRejectedValue(new GeminiError('TIMEOUT', 'too slow'));

      await service.runExtraction('job-1', Buffer.from('pdf'), 'application/pdf');

      const failed = prisma.docExtraction.update.mock.calls
        .map((c) => c[0])
        .find((u) => u.data.status === DocExtractionStatus.FAILED);
      expect(failed?.data).toMatchObject({
        status: DocExtractionStatus.FAILED,
        errorCode: 'TIMEOUT',
        errorMessage: 'too slow',
      });
    });

    it('returns silently when the job no longer exists', async () => {
      const { service, prisma } = makeService();
      prisma.docExtraction.findUnique.mockResolvedValue(null);
      await expect(
        service.runExtraction('missing', Buffer.from('pdf'), 'application/pdf'),
      ).resolves.toBeUndefined();
      expect(prisma.docExtraction.update).not.toHaveBeenCalled();
    });
  });

  describe('getExtraction (access control)', () => {
    it('returns the job when the caller is the creator', async () => {
      const { service, prisma } = makeService();
      prisma.docExtraction.findUnique.mockResolvedValue({
        id: 'job-1',
        createdByUserId: 'user-1',
        companyId: 'company-1',
        file: { id: 'file-1' },
      });
      await expect(service.getExtraction('job-1', baseUser)).resolves.toMatchObject({
        id: 'job-1',
      });
    });

    it('returns the job to another user in the same company', async () => {
      const { service, prisma } = makeService();
      prisma.docExtraction.findUnique.mockResolvedValue({
        id: 'job-1',
        createdByUserId: 'someone-else',
        companyId: 'company-1',
        file: { id: 'file-1' },
      });
      await expect(service.getExtraction('job-1', baseUser)).resolves.toMatchObject({
        id: 'job-1',
      });
    });

    it('throws 404 to users from a different company', async () => {
      const { service, prisma } = makeService();
      prisma.docExtraction.findUnique.mockResolvedValue({
        id: 'job-1',
        createdByUserId: 'user-1',
        companyId: 'company-1',
        file: { id: 'file-1' },
      });
      await expect(service.getExtraction('job-1', otherCompanyUser)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });

    it('throws 404 when the job does not exist', async () => {
      const { service, prisma } = makeService();
      prisma.docExtraction.findUnique.mockResolvedValue(null);
      await expect(service.getExtraction('missing', baseUser)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });
  });

  describe('updateExtraction', () => {
    it('saves edits while job is COMPLETED', async () => {
      const { service, prisma } = makeService();
      prisma.docExtraction.findUnique.mockResolvedValue({
        id: 'job-1',
        createdByUserId: 'user-1',
        companyId: 'company-1',
        status: DocExtractionStatus.COMPLETED,
        file: { id: 'file-1' },
      });
      prisma.docExtraction.update.mockResolvedValue({
        id: 'job-1',
        editedResult: { foo: 'bar' },
        file: { id: 'file-1' },
      });

      const result = await service.updateExtraction('job-1', { foo: 'bar' }, baseUser);
      expect(result).toMatchObject({ id: 'job-1' });
      const updateCall = prisma.docExtraction.update.mock.calls.find((c) => c[0].data.editedResult);
      expect(updateCall?.[0].data).toMatchObject({
        editedResult: { foo: 'bar' },
        lastEditedByUserId: 'user-1',
      });
      expect(updateCall?.[0].data.lastEditedAt).toBeInstanceOf(Date);
    });

    it('rejects edits when job is PROCESSING', async () => {
      const { service, prisma } = makeService();
      prisma.docExtraction.findUnique.mockResolvedValue({
        id: 'job-1',
        createdByUserId: 'user-1',
        companyId: 'company-1',
        status: DocExtractionStatus.PROCESSING,
        file: { id: 'file-1' },
      });
      await expect(
        service.updateExtraction('job-1', { foo: 'bar' }, baseUser),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('confirmExtraction', () => {
    it('transitions COMPLETED → CONFIRMED and persists final edits', async () => {
      const { service, prisma } = makeService();
      prisma.docExtraction.findUnique.mockResolvedValue({
        id: 'job-1',
        createdByUserId: 'user-1',
        companyId: 'company-1',
        status: DocExtractionStatus.COMPLETED,
        file: { id: 'file-1' },
      });
      prisma.docExtraction.update.mockResolvedValue({
        id: 'job-1',
        status: DocExtractionStatus.CONFIRMED,
        file: { id: 'file-1' },
      });

      await service.confirmExtraction('job-1', { title: 'final' }, baseUser);

      expect(prisma.docExtraction.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            status: DocExtractionStatus.CONFIRMED,
            editedResult: { title: 'final' },
            confirmedByUserId: 'user-1',
            lastEditedByUserId: 'user-1',
          }),
        }),
      );
      const confirmCall = prisma.docExtraction.update.mock.calls.find(
        (c) => c[0].data.status === DocExtractionStatus.CONFIRMED,
      );
      expect(confirmCall?.[0].data.confirmedAt).toBeInstanceOf(Date);
    });

    it('drops still-unmatched BOM lines when confirming (the proceed gate)', async () => {
      const { service, prisma } = makeService();
      prisma.docExtraction.findUnique.mockResolvedValue({
        id: 'job-1',
        type: DocExtractionType.BOM,
        createdByUserId: 'user-1',
        companyId: 'company-1',
        status: DocExtractionStatus.COMPLETED,
        file: { id: 'file-1' },
      });
      prisma.docExtraction.update.mockResolvedValue({
        id: 'job-1',
        status: DocExtractionStatus.CONFIRMED,
        file: { id: 'file-1' },
      });

      // Final review state: one auto-matched line, one matched by hand, one
      // the user left unmatched. Only the matched two should be persisted.
      const line = (id: string | null, confidence: number | null) => ({
        description: id ?? 'Mystery widget',
        quantity: 1,
        unit: 'ea',
        targetPrice: null,
        notes: null,
        matchedMaterialId: id,
        matchedMaterialName: id ? `Material ${id}` : null,
        matchConfidence: confidence,
        matchCandidates: [],
      });
      const edited = {
        title: 'Concrete BOM',
        projectName: null,
        currency: 'AUD',
        notes: null,
        items: [line('m-rebar', 1), line('m-cement', null), line(null, null)],
      };

      await service.confirmExtraction('job-1', edited, baseUser);

      const confirmCall = prisma.docExtraction.update.mock.calls.find(
        (c) => c[0].data.status === DocExtractionStatus.CONFIRMED,
      );
      const saved = confirmCall?.[0].data.editedResult as {
        items: Array<{ matchedMaterialId: string | null }>;
      };
      expect(saved.items.map((i) => i.matchedMaterialId)).toEqual(['m-rebar', 'm-cement']);
    });

    it('prunes unmatched lines from the stored BOM even when the user makes no edits', async () => {
      const { service, prisma } = makeService();
      prisma.docExtraction.findUnique.mockResolvedValue({
        id: 'job-1',
        type: DocExtractionType.BOM,
        createdByUserId: 'user-1',
        companyId: 'company-1',
        status: DocExtractionStatus.COMPLETED,
        editedResult: {
          title: 'BOM',
          projectName: null,
          currency: null,
          notes: null,
          items: [
            {
              description: 'Matched',
              quantity: 1,
              unit: 'ea',
              targetPrice: null,
              notes: null,
              matchedMaterialId: 'm-1',
              matchedMaterialName: 'M1',
              matchConfidence: 1,
              matchCandidates: [],
            },
            {
              description: 'Unmatched',
              quantity: 1,
              unit: 'ea',
              targetPrice: null,
              notes: null,
              matchedMaterialId: null,
              matchedMaterialName: null,
              matchConfidence: null,
              matchCandidates: [],
            },
          ],
        },
        file: { id: 'file-1' },
      });
      prisma.docExtraction.update.mockResolvedValue({
        id: 'job-1',
        status: DocExtractionStatus.CONFIRMED,
        file: { id: 'file-1' },
      });

      await service.confirmExtraction('job-1', undefined, baseUser);

      const confirmCall = prisma.docExtraction.update.mock.calls.find(
        (c) => c[0].data.status === DocExtractionStatus.CONFIRMED,
      );
      const data = confirmCall?.[0].data;
      const saved = data?.editedResult as { items: Array<{ matchedMaterialId: string | null }> };
      expect(saved.items.map((i) => i.matchedMaterialId)).toEqual(['m-1']);
      // No manual edit was submitted, so the system drop is not attributed to the user.
      expect(data?.lastEditedByUserId).toBeUndefined();
    });

    it('refuses to confirm when not in COMPLETED', async () => {
      const { service, prisma } = makeService();
      prisma.docExtraction.findUnique.mockResolvedValue({
        id: 'job-1',
        createdByUserId: 'user-1',
        companyId: 'company-1',
        status: DocExtractionStatus.PROCESSING,
        file: { id: 'file-1' },
      });
      await expect(service.confirmExtraction('job-1', undefined, baseUser)).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });

    it('refuses to re-confirm an already CONFIRMED job', async () => {
      const { service, prisma } = makeService();
      prisma.docExtraction.findUnique.mockResolvedValue({
        id: 'job-1',
        createdByUserId: 'user-1',
        companyId: 'company-1',
        status: DocExtractionStatus.CONFIRMED,
        file: { id: 'file-1' },
      });
      await expect(service.confirmExtraction('job-1', undefined, baseUser)).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });
  });

  describe('listExtractions', () => {
    it('scopes by createdByUserId for users with no company', async () => {
      const { service, prisma } = makeService();
      prisma.docExtraction.findMany.mockResolvedValue([]);
      prisma.docExtraction.count.mockResolvedValue(0);

      await service.listExtractions(makeQuery(), { ...baseUser, companyId: null });

      const where = prisma.docExtraction.findMany.mock.calls[0][0].where;
      expect(where).toEqual(expect.objectContaining({ createdByUserId: 'user-1' }));
    });

    it('returns OR(company, creator) scoping for users with a company', async () => {
      const { service, prisma } = makeService();
      prisma.docExtraction.findMany.mockResolvedValue([]);
      prisma.docExtraction.count.mockResolvedValue(0);

      await service.listExtractions(makeQuery(), baseUser);

      const where = prisma.docExtraction.findMany.mock.calls[0][0].where;
      expect(where.OR).toEqual([{ companyId: 'company-1' }, { createdByUserId: 'user-1' }]);
    });

    it('applies no scope for SUPER_ADMIN', async () => {
      const { service, prisma } = makeService();
      prisma.docExtraction.findMany.mockResolvedValue([]);
      prisma.docExtraction.count.mockResolvedValue(0);

      await service.listExtractions(makeQuery(), { ...baseUser, role: UserRole.SUPER_ADMIN });

      const where = prisma.docExtraction.findMany.mock.calls[0][0].where;
      expect(where.OR).toBeUndefined();
      expect(where.createdByUserId).toBeUndefined();
    });
  });

  describe('deleteExtraction', () => {
    it('removes the doc-extraction row, S3 object, and file row', async () => {
      const { service, prisma, storage } = makeService();
      prisma.docExtraction.findUnique.mockResolvedValue({
        id: 'job-1',
        createdByUserId: 'user-1',
        companyId: 'company-1',
        fileId: 'file-1',
        file: { id: 'file-1', key: 's3-key' },
      });

      await service.deleteExtraction('job-1', baseUser);

      expect(prisma.docExtraction.delete).toHaveBeenCalledWith({ where: { id: 'job-1' } });
      expect(storage.delete).toHaveBeenCalledWith('s3-key');
      expect(prisma.file.delete).toHaveBeenCalledWith({ where: { id: 'file-1' } });
    });
  });

  // ── Summary + windowed items (the large-result endpoints) ─────────────────

  /** The row shape getExtractionMeta selects — everything but the jsonb results. */
  function metaJob(overrides: Record<string, unknown> = {}) {
    return {
      id: 'job-1',
      type: DocExtractionType.CATALOGUE,
      status: DocExtractionStatus.COMPLETED,
      fileId: 'file-1',
      errorCode: null,
      errorMessage: null,
      model: null,
      promptTokens: null,
      completionTokens: null,
      createdByUserId: 'user-1',
      lastEditedByUserId: null,
      lastEditedAt: null,
      confirmedByUserId: null,
      companyId: 'company-1',
      rfqId: null,
      createdAt: new Date('2026-07-27T10:00:00Z'),
      updatedAt: new Date('2026-07-27T10:00:00Z'),
      completedAt: new Date('2026-07-27T10:00:15Z'),
      confirmedAt: null,
      file: { id: 'file-1', filename: 'catalogue.xlsx', mimeType: 'application/x', size: 9 },
      ...overrides,
    };
  }

  type RawCapable = { $queryRaw: jest.Mock; $executeRaw: jest.Mock; $transaction: jest.Mock };

  describe('getExtractionSummary', () => {
    it('returns counts computed in Postgres without selecting the result columns', async () => {
      const { service, prisma } = makeService();
      prisma.docExtraction.findUnique.mockResolvedValue(metaJob());
      (prisma as unknown as RawCapable).$queryRaw = jest
        .fn()
        .mockResolvedValue([{ item_count: 61735, source_name: 'Electrical Items', notes: null }]);

      const { job, summary } = await service.getExtractionSummary('job-1', baseUser);

      expect(job.id).toBe('job-1');
      expect(summary).toEqual({ itemCount: 61735, sourceName: 'Electrical Items', notes: null });
      // The meta load must use a select (sans results), never include-everything.
      const args = prisma.docExtraction.findUnique.mock.calls[0][0];
      expect(args.select).toBeDefined();
      expect(args.select.rawResult).toBeUndefined();
      expect(args.select.editedResult).toBeUndefined();
    });

    it('nulls the summary fields when the job has no result yet', async () => {
      const { service, prisma } = makeService();
      prisma.docExtraction.findUnique.mockResolvedValue(
        metaJob({ status: DocExtractionStatus.PROCESSING, completedAt: null }),
      );
      (prisma as unknown as RawCapable).$queryRaw = jest
        .fn()
        .mockResolvedValue([{ item_count: null, source_name: null, notes: null }]);

      const { summary } = await service.getExtractionSummary('job-1', baseUser);
      expect(summary).toEqual({ itemCount: null, sourceName: null, notes: null });
    });

    it('hides inaccessible jobs as not-found', async () => {
      const { service, prisma } = makeService();
      prisma.docExtraction.findUnique.mockResolvedValue(metaJob());

      await expect(service.getExtractionSummary('job-1', otherCompanyUser)).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('getExtractionItems', () => {
    it('serves a page window with absolute indexes', async () => {
      const { service, prisma } = makeService();
      prisma.docExtraction.findUnique.mockResolvedValue(metaJob());
      const raw = jest
        .fn()
        // 1st call: countResultItems; 2nd: the window rows.
        .mockResolvedValueOnce([{ total: 120 }])
        .mockResolvedValueOnce([
          { idx: 50, elem: { name: 'Item 50' } },
          { idx: 51, elem: { name: 'Item 51' } },
        ]);
      (prisma as unknown as RawCapable).$queryRaw = raw;

      const query = { page: 2, limit: 50 } as never;
      // BasePaginationQueryDto getters are class-bound; emulate them on the literal.
      Object.defineProperty(query, 'skip', { get: () => 50 });
      Object.defineProperty(query, 'take', { get: () => 50 });

      const res = await service.getExtractionItems('job-1', query, baseUser);

      expect(res.items).toEqual([{ name: 'Item 50' }, { name: 'Item 51' }]);
      expect(res.indexes).toEqual([50, 51]);
      expect(res.meta.total).toBe(120);
      expect(res.meta.page).toBe(2);
    });

    it('serves scattered rows by explicit indexes, deduped and bounds-filtered', async () => {
      const { service, prisma } = makeService();
      prisma.docExtraction.findUnique.mockResolvedValue(metaJob());
      const raw = jest
        .fn()
        .mockResolvedValueOnce([{ total: 10 }])
        .mockResolvedValueOnce([
          { idx: 3, elem: { name: 'C' } },
          { idx: 7, elem: { name: 'H' } },
        ]);
      (prisma as unknown as RawCapable).$queryRaw = raw;

      const res = await service.getExtractionItems(
        'job-1',
        // 99 is out of bounds and 3 repeats — both must be dropped before SQL.
        { indexes: [7, 3, 3, 99] } as never,
        baseUser,
      );

      expect(res.items).toEqual([{ name: 'C' }, { name: 'H' }]);
      expect(res.indexes).toEqual([3, 7]);
      expect(raw).toHaveBeenCalledTimes(2);
    });

    it('short-circuits when every requested index is out of bounds', async () => {
      const { service, prisma } = makeService();
      prisma.docExtraction.findUnique.mockResolvedValue(metaJob());
      const raw = jest.fn().mockResolvedValueOnce([{ total: 5 }]);
      (prisma as unknown as RawCapable).$queryRaw = raw;

      const res = await service.getExtractionItems('job-1', { indexes: [8, 9] } as never, baseUser);

      expect(res.items).toEqual([]);
      expect(res.indexes).toEqual([]);
      // Only the count query ran.
      expect(raw).toHaveBeenCalledTimes(1);
    });
  });

  describe('applyExtractionItemOps', () => {
    function makeOpsHarness(
      initialCount: number | null,
      status: DocExtractionStatus = DocExtractionStatus.COMPLETED,
    ) {
      const made = makeService();
      const { prisma } = made;
      prisma.docExtraction.findUnique.mockResolvedValue(metaJob({ status }));
      const tx = {
        $queryRaw: jest.fn().mockResolvedValue([{ total: initialCount }]),
        $executeRaw: jest.fn().mockResolvedValue(1),
        docExtraction: { update: jest.fn().mockResolvedValue({ id: 'job-1' }) },
      };
      (prisma as unknown as RawCapable).$transaction = jest
        .fn()
        .mockImplementation((cb: (t: unknown) => unknown) => cb(tx));
      return { ...made, tx };
    }

    it('applies ordered ops in one locked transaction and returns the new count', async () => {
      const { service, tx } = makeOpsHarness(100);

      const res = await service.applyExtractionItemOps(
        'job-1',
        [
          { op: 'update', index: 5, item: { name: 'Edited' } },
          { op: 'duplicate', index: 5 },
          { op: 'remove', index: 99 },
        ],
        baseUser,
      );

      expect(res).toEqual({ itemCount: 100 }); // +1 duplicate, -1 remove
      expect(tx.$executeRaw).toHaveBeenCalledTimes(3);
      // The edit is attributed once, after the ops.
      expect(tx.docExtraction.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'job-1' },
          data: expect.objectContaining({ lastEditedByUserId: 'user-1' }),
        }),
      );
    });

    it('tracks the shifting count across ops when validating bounds', async () => {
      const { service } = makeOpsHarness(2);

      // remove drops the count to 1, so index 1 is now out of bounds.
      await expect(
        service.applyExtractionItemOps(
          'job-1',
          [
            { op: 'remove', index: 0 },
            { op: 'update', index: 1, item: { name: 'X' } },
          ],
          baseUser,
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it("rejects an 'update' op without an item body", async () => {
      const { service } = makeOpsHarness(10);
      await expect(
        service.applyExtractionItemOps('job-1', [{ op: 'update', index: 0 }], baseUser),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects ops while the job is still processing', async () => {
      const { service } = makeOpsHarness(10, DocExtractionStatus.PROCESSING);
      await expect(
        service.applyExtractionItemOps('job-1', [{ op: 'remove', index: 0 }], baseUser),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects ops when the stored result has no items array', async () => {
      const { service } = makeOpsHarness(null);
      await expect(
        service.applyExtractionItemOps('job-1', [{ op: 'remove', index: 0 }], baseUser),
      ).rejects.toThrow(BadRequestException);
    });
  });
});
