/* eslint-disable @typescript-eslint/no-require-imports */

const mockSendMail = jest.fn();
const mockCreateTransport = jest.fn().mockReturnValue({ sendMail: mockSendMail });

jest.mock('nodemailer', () => ({
  createTransport: mockCreateTransport,
}));

jest.mock('fs', () => ({
  existsSync: jest.fn().mockReturnValue(false),
  readFileSync: jest.fn().mockReturnValue('<html>{{content}}</html>'),
  readdirSync: jest.fn().mockReturnValue([]),
}));

jest.mock('handlebars', () => {
  const compile = jest.fn().mockReturnValue(jest.fn().mockReturnValue('<html>rendered</html>'));
  return {
    compile,
    registerPartial: jest.fn(),
  };
});

jest.mock(
  '@forethread/i18n/locales/en/emails.json',
  () => ({
    invitation: {
      subject: 'Welcome to Forethread — Activate Your Account',
      greeting: 'Hi {{name}},',
    },
    otp: {
      subject: 'Your Forethread Login Code',
      plainText:
        'Your one-time login code is: {{otp}}\n\nThis code expires in {{expiresMinutes}} minutes.',
    },
    passwordReset: { subject: 'Forethread — Password Reset Request', greeting: 'Hi {{name}},' },
    deactivation: {
      subject: 'Forethread — Your Account Has Been Deactivated',
      greeting: 'Hi {{name}},',
    },
    reactivation: {
      subject: 'Forethread — Your Account Has Been Reactivated',
      greeting: 'Hi {{name}},',
    },
    vendorInvitation: {
      subject: "Forethread — You've Been Invited to Join as a Vendor",
      greeting: 'Hi {{name}},',
    },
    vendorCompanyInvitation: {
      subject: 'Forethread — Your Company Has Been Invited',
      greeting: 'Hello,',
    },
    rfqReceived: {
      subject: 'Request for Quotation – {{projectName}} | {{rfqNumber}}',
      greeting: 'Hi {{recipientFirstName}},',
      body: '{{senderFirstName}} from {{contractorCompanyName}} has invited {{supplierCompanyName}} to submit a quotation for the following project.',
      projectLabel: 'Project',
      referenceLabel: 'RFQ Reference',
      requestedByLabel: 'Requested by',
      deadlineLabel: 'Submission deadline',
    },
    poIssued: {
      subject: 'Forethread — Purchase Order Issued: {{poNumber}}',
      greeting: 'Hello,',
    },
    changeRequestProposed: {
      subject: 'Forethread — Change Request Proposed for {{bulkId}}',
      greeting: 'Hello,',
    },
    changeRequestApproved: {
      subject: 'Forethread — Change Request Approved for {{bulkId}}',
      greeting: 'Hello,',
    },
    changeRequestRejected: {
      subject: 'Forethread — Change Request Rejected for {{bulkId}}',
      greeting: 'Hello,',
    },
    bulkOrderCancelled: {
      subject: 'Forethread — Bulk Order {{bulkId}} Cancelled',
      greeting: 'Hello,',
    },
    quoteUpdated: {
      subject: 'Forethread — Quote Updated for {{rfqNumber}}',
      greeting: 'Hello,',
    },
    quoteSubmitted: {
      subject: 'Forethread — New Quote for RFQ {{rfqNumber}}',
      greeting: 'Hello,',
    },
    poDeclinedByVendor: {
      subject: 'Forethread — Purchase Order Declined ({{poNumber}})',
      greeting: 'Hello,',
    },
    poPendingApproval: {
      subject: 'Forethread — Purchase Order Needs Your Approval ({{poNumber}})',
      greeting: 'Hello,',
    },
    deliveryCode: {
      subject: 'Forethread — Your Delivery Confirmation Code ({{poNumber}})',
      greeting: 'Hello,',
      plainText: 'Your delivery confirmation code for {{poNumber}} is: {{code}}',
    },
    invitationExpiredNotification: {
      subject: 'Forethread — Invitation Link Expired for {{invitedUserName}}',
      greeting: 'Hi {{name}},',
      body: '{{invitedUserName}} ({{invitedUserEmail}}) attempted to use their invitation link, which is no longer valid.',
    },
    accountActivated: {
      subject: 'Forethread — Your account is active',
      greeting: 'Hi {{name}},',
    },
    poChangeProposed: {
      subject: 'Forethread — Change Request for Purchase Order {{poNumber}}',
      greeting: 'Hello,',
    },
    poChangeApproved: {
      subject: 'Forethread — Change Request Approved (Purchase Order {{poNumber}})',
      greeting: 'Hello,',
    },
    poChangeRejected: {
      subject: 'Forethread — Change Request Rejected (Purchase Order {{poNumber}})',
      greeting: 'Hello,',
    },
    poInternalChange: {
      subject: 'Forethread — Purchase Order {{poNumber}} Updated',
      greeting: 'Hello,',
    },
    invoiceRejected: {
      subject: 'Forethread — Invoice Rejected ({{invoiceReference}})',
      greeting: 'Hello,',
    },
    paymentDueReminder: {
      subject: 'Forethread — Payment Due in {{daysUntilDue}} Days ({{invoiceReference}})',
      greeting: 'Hello,',
    },
    paymentOverdueReminder: {
      subject: 'Forethread — Payment Overdue ({{invoiceReference}})',
      greeting: 'Hello,',
    },
    poDeliveryOverdueReminder: {
      subject: 'Forethread — Purchase Order {{poNumber}} Is Late',
      greeting: 'Hi,',
    },
    materialRequestPendingApproval: {
      subject: 'New Material Request – {{projectName}} | {{mrNumber}}',
      greeting: 'Hi {{recipientFirstName}},',
      body: '{{requesterFirstName}} has submitted a new material request for {{projectName}}, requiring your review.',
      referenceLabel: 'Reference',
      projectLabel: 'Project',
      requestedByLabel: 'Requested by',
      requiredByLabel: 'Required by',
      priorityLabel: 'Priority',
    },
    materialRequestApprovalUnroutable: {
      subject: 'Forethread — No One Can Approve Material Request {{mrNumber}}',
      greeting: 'Hi,',
    },
    approvalNoLongerNeeded: {
      subject: 'Forethread — Your Approval Is No Longer Needed for {{documentLabel}}',
      greeting: 'Hi,',
    },
    footer: { privacyPolicy: 'Privacy policy', and: 'and', termsOfService: 'Terms of service' },
  }),
  { virtual: true },
);

import { ConfigService } from '@nestjs/config';

import type { EmailLogService } from '../email-log/email-log.service';

import { EmailService } from './email.service';
import type { ResendService } from './resend.service';

describe('EmailService', () => {
  let service: EmailService;
  let configService: jest.Mocked<ConfigService>;
  let resendService: { isConfigured: jest.Mock; send: jest.Mock };
  let emailLogService: { recordOutbound: jest.Mock; recordFailed: jest.Mock };

  beforeEach(() => {
    jest.clearAllMocks();
    mockSendMail.mockResolvedValue({ messageId: 'test-id' });

    emailLogService = {
      recordOutbound: jest.fn().mockResolvedValue({ id: 'log-id' }),
      recordFailed: jest.fn().mockResolvedValue({ id: 'log-failed-id' }),
    };

    configService = {
      get: jest.fn((key: string, defaultValue?: unknown) => {
        const config: Record<string, unknown> = {
          SMTP_FROM: 'test@forethread.local',
          SMTP_HOST: 'localhost',
          SMTP_PORT: 1025,
          SMTP_USER: undefined,
          SMTP_PASS: undefined,
        };
        return config[key] ?? defaultValue;
      }),
    } as unknown as jest.Mocked<ConfigService>;

    resendService = {
      isConfigured: jest.fn().mockReturnValue(false),
      send: jest.fn().mockResolvedValue({ status: 'queued', id: 'resend-id' }),
    };

    service = new EmailService(
      configService,
      resendService as unknown as ResendService,
      emailLogService as unknown as EmailLogService,
    );
    service.onModuleInit();
  });

  describe('constructor', () => {
    it('should create a nodemailer transport', () => {
      expect(mockCreateTransport).toHaveBeenCalledWith(
        expect.objectContaining({
          host: 'localhost',
          port: 1025,
          secure: false,
        }),
      );
    });

    it('should include auth when SMTP_USER is set', () => {
      const authConfig = {
        get: jest.fn((key: string, defaultValue?: unknown) => {
          const config: Record<string, unknown> = {
            SMTP_FROM: 'test@forethread.local',
            SMTP_HOST: 'smtp.example.com',
            SMTP_PORT: 587,
            SMTP_USER: 'user@example.com',
            SMTP_PASS: 'password123',
          };
          return config[key] ?? defaultValue;
        }),
      } as unknown as jest.Mocked<ConfigService>;

      new EmailService(
        authConfig,
        resendService as unknown as ResendService,
        emailLogService as unknown as EmailLogService,
      );

      expect(mockCreateTransport).toHaveBeenCalledWith(
        expect.objectContaining({
          auth: { user: 'user@example.com', pass: 'password123' },
        }),
      );
    });
  });

  describe('onModuleInit', () => {
    it('should register partials when partials directory exists', () => {
      const fs = require('fs');
      fs.existsSync.mockReturnValue(true);
      fs.readdirSync.mockReturnValue(['header.html', 'footer.html']);

      const svc = new EmailService(
        configService,
        resendService as unknown as ResendService,
        emailLogService as unknown as EmailLogService,
      );
      svc.onModuleInit();

      const Handlebars = require('handlebars');
      expect(Handlebars.registerPartial).toHaveBeenCalledTimes(2);
    });

    it('should throw when template is not found in renderEmail', () => {
      const svc = new EmailService(
        configService,
        resendService as unknown as ResendService,
        emailLogService as unknown as EmailLogService,
      );
      svc.onModuleInit();

      // Access private renderEmail via sending with invalid template
      // The templates Map should have the known templates, test missing one via mock
      const templatesMap = (svc as any).templates as Map<string, unknown>;
      templatesMap.clear(); // clear all templates

      expect(() => {
        (svc as any).renderEmail('nonexistent', {});
      }).toThrow('Email template "nonexistent" not found');
    });
  });

  describe('sendOtpEmail', () => {
    it('should send OTP email with correct arguments', async () => {
      const expiresAt = new Date(Date.now() + 10 * 60000);

      await service.sendOtpEmail('user@test.com', '123456', expiresAt);

      expect(mockSendMail).toHaveBeenCalledWith(
        expect.objectContaining({
          from: 'test@forethread.local',
          to: 'user@test.com',
          subject: 'Your Forethread Login Code',
        }),
      );
    });

    it('should not throw when sendMail fails', async () => {
      mockSendMail.mockRejectedValue(new Error('SMTP error'));

      await expect(
        service.sendOtpEmail('user@test.com', '123456', new Date(Date.now() + 600000)),
      ).resolves.toBeUndefined();
    });
  });

  describe('sendInvitationEmail', () => {
    it('should send invitation email with correct arguments', async () => {
      await service.sendInvitationEmail('user@test.com', 'https://activate.test', 'John');

      expect(mockSendMail).toHaveBeenCalledWith(
        expect.objectContaining({
          from: 'test@forethread.local',
          to: 'user@test.com',
          subject: 'Welcome to Forethread — Activate Your Account',
        }),
      );
    });

    it('should not throw when sendMail fails', async () => {
      mockSendMail.mockRejectedValue(new Error('SMTP error'));

      await expect(
        service.sendInvitationEmail('user@test.com', 'https://activate.test', 'John'),
      ).resolves.toBeUndefined();
    });
  });

  describe('sendPasswordResetEmail', () => {
    it('should send password reset email', async () => {
      await service.sendPasswordResetEmail('user@test.com', 'https://reset.test', 'John');

      expect(mockSendMail).toHaveBeenCalledWith(
        expect.objectContaining({
          from: 'test@forethread.local',
          to: 'user@test.com',
          subject: 'Forethread — Password Reset Request',
        }),
      );
    });

    it('should not throw when sendMail fails', async () => {
      mockSendMail.mockRejectedValue(new Error('SMTP error'));

      await expect(
        service.sendPasswordResetEmail('user@test.com', 'https://reset.test', 'John'),
      ).resolves.toBeUndefined();
    });
  });

  describe('sendDeactivationEmail', () => {
    it('should send deactivation email', async () => {
      await service.sendDeactivationEmail('user@test.com', 'John');

      expect(mockSendMail).toHaveBeenCalledWith(
        expect.objectContaining({
          from: 'test@forethread.local',
          to: 'user@test.com',
          subject: 'Forethread — Your Account Has Been Deactivated',
        }),
      );
    });

    it('should not throw when sendMail fails', async () => {
      mockSendMail.mockRejectedValue(new Error('SMTP error'));

      await expect(service.sendDeactivationEmail('user@test.com', 'John')).resolves.toBeUndefined();
    });
  });

  describe('sendReactivationEmail', () => {
    it('should send reactivation email', async () => {
      await service.sendReactivationEmail('user@test.com', 'John');

      expect(mockSendMail).toHaveBeenCalledWith(
        expect.objectContaining({
          from: 'test@forethread.local',
          to: 'user@test.com',
          subject: 'Forethread — Your Account Has Been Reactivated',
        }),
      );
    });

    it('should not throw when sendMail fails', async () => {
      mockSendMail.mockRejectedValue(new Error('SMTP error'));

      await expect(service.sendReactivationEmail('user@test.com', 'John')).resolves.toBeUndefined();
    });
  });

  describe('sendVendorInvitationEmail', () => {
    it('should send vendor invitation email', async () => {
      await service.sendVendorInvitationEmail(
        'vendor@test.com',
        'https://activate.test/vendor',
        'Vendor User',
      );

      expect(mockSendMail).toHaveBeenCalledWith(
        expect.objectContaining({
          from: 'test@forethread.local',
          to: 'vendor@test.com',
          subject: "Forethread — You've Been Invited to Join as a Vendor",
        }),
      );
    });

    it('should not throw when sendMail fails', async () => {
      mockSendMail.mockRejectedValue(new Error('SMTP error'));

      await expect(
        service.sendVendorInvitationEmail(
          'vendor@test.com',
          'https://activate.test/vendor',
          'Vendor User',
        ),
      ).resolves.toBeUndefined();
    });
  });

  describe('sendVendorCompanyInvitationEmail', () => {
    it('should send vendor company invitation email', async () => {
      await service.sendVendorCompanyInvitationEmail('company@vendor.com');

      expect(mockSendMail).toHaveBeenCalledWith(
        expect.objectContaining({
          from: 'test@forethread.local',
          to: 'company@vendor.com',
          subject: 'Forethread — Your Company Has Been Invited',
        }),
      );
    });

    it('should not throw when sendMail fails', async () => {
      mockSendMail.mockRejectedValue(new Error('SMTP error'));

      await expect(
        service.sendVendorCompanyInvitationEmail('company@vendor.com'),
      ).resolves.toBeUndefined();
    });
  });

  describe('sendInvitationExpiredNotification', () => {
    it('should send invitation expired notification', async () => {
      await service.sendInvitationExpiredNotification(
        'admin@test.com',
        'Admin User',
        'Invited User',
        'invited@test.com',
      );

      expect(mockSendMail).toHaveBeenCalledWith(
        expect.objectContaining({
          from: 'test@forethread.local',
          to: 'admin@test.com',
          subject: 'Forethread — Invitation Link Expired for Invited User',
        }),
      );
    });

    it('should not throw when sendMail fails', async () => {
      mockSendMail.mockRejectedValue(new Error('SMTP error'));

      await expect(
        service.sendInvitationExpiredNotification(
          'admin@test.com',
          'Admin User',
          'Invited User',
          'invited@test.com',
        ),
      ).resolves.toBeUndefined();
    });
  });

  describe('sendRfqReceivedEmail', () => {
    it('should send RFQ received email', async () => {
      await service.sendRfqReceivedEmail('vendor@test.com', 'RFQ-001', 'https://reply.test');

      expect(mockSendMail).toHaveBeenCalledWith(
        expect.objectContaining({
          from: 'test@forethread.local',
          to: 'vendor@test.com',
        }),
      );
    });

    it('names the branch the RFQ is addressed to (FOR-418)', async () => {
      const templateFn = require('handlebars').compile();

      await service.sendRfqReceivedEmail('vendor@test.com', 'RFQ-001', 'https://reply.test', {
        details: { branch: { name: 'Rexel Brisbane', code: 'BNE' } },
      });

      expect(templateFn).toHaveBeenCalledWith(
        expect.objectContaining({
          details: expect.arrayContaining([
            expect.objectContaining({ value: 'Rexel Brisbane (BNE)' }),
          ]),
        }),
      );
    });

    it('has no branch row when the RFQ goes to the vendor as a whole', async () => {
      const templateFn = require('handlebars').compile();
      templateFn.mockClear();

      await service.sendRfqReceivedEmail('vendor@test.com', 'RFQ-001', 'https://reply.test', {
        details: { projectName: 'Harbour View' },
      });

      const withDetails = templateFn.mock.calls
        .map((c: [{ details?: { value: string }[] }]) => c[0]?.details)
        .find(Boolean);
      expect(withDetails).toBeDefined();
      expect(withDetails).toHaveLength(4);
    });

    it('passes the issuing company brand to the email layout when provided (FOR-267)', async () => {
      const layoutFn = require('handlebars').compile();

      await service.sendRfqReceivedEmail('vendor@test.com', 'RFQ-001', 'https://reply.test', {
        brand: { name: 'Acme Builders', logoUrl: 'https://cdn.test/acme.png' },
      });

      expect(layoutFn).toHaveBeenCalledWith(
        expect.objectContaining({
          brand: { name: 'Acme Builders', logoUrl: 'https://cdn.test/acme.png' },
        }),
      );
    });

    it('omits the brand from the layout when none is provided', async () => {
      const layoutFn = require('handlebars').compile();

      await service.sendRfqReceivedEmail('vendor@test.com', 'RFQ-001', 'https://reply.test');

      expect(layoutFn).not.toHaveBeenCalledWith(
        expect.objectContaining({ brand: expect.anything() }),
      );
    });

    it('should not throw when sendMail fails', async () => {
      mockSendMail.mockRejectedValue(new Error('SMTP error'));

      await expect(
        service.sendRfqReceivedEmail('vendor@test.com', 'RFQ-001', 'https://reply.test'),
      ).resolves.toBeUndefined();
    });

    it('names the rep, sender, both companies, project and deadline (client format)', async () => {
      const templateFn = require('handlebars').compile();

      await service.sendRfqReceivedEmail('vendor@test.com', 'RFQ-001', 'https://reply.test', {
        brand: { name: 'Acme Builders' },
        details: {
          recipientName: 'Sarah Lee',
          senderName: 'James Carter',
          supplierCompanyName: 'Steelco',
          projectName: 'Harbour View',
          deadline: new Date('2026-11-20T00:00:00.000Z'),
        },
      });

      expect(mockSendMail).toHaveBeenCalledWith(
        expect.objectContaining({ subject: 'Request for Quotation – Harbour View | RFQ-001' }),
      );
      expect(templateFn).toHaveBeenCalledWith(
        expect.objectContaining({
          t: expect.objectContaining({
            greeting: 'Hi Sarah,',
            body: 'James from Acme Builders has invited Steelco to submit a quotation for the following project.',
          }),
          details: [
            { label: 'Project', value: 'Harbour View' },
            { label: 'RFQ Reference', value: 'RFQ-001' },
            { label: 'Requested by', value: 'James Carter, Acme Builders' },
            // A calendar date stored as UTC midnight must not slip a day.
            { label: 'Submission deadline', value: 'November 20, 2026' },
          ],
        }),
      );
    });

    it('degrades gracefully when names and project are unknown', async () => {
      const templateFn = require('handlebars').compile();

      await service.sendRfqReceivedEmail('vendor@test.com', 'RFQ-001', 'https://reply.test');

      expect(mockSendMail).toHaveBeenCalledWith(
        expect.objectContaining({ subject: 'Request for Quotation | RFQ-001' }),
      );
      expect(templateFn).toHaveBeenCalledWith(
        expect.objectContaining({
          t: expect.objectContaining({
            greeting: 'Hi there,',
            body: 'A contractor has invited your company to submit a quotation for the following project.',
          }),
        }),
      );
    });
  });

  describe('sendPoIssuedEmail', () => {
    it('should send PO issued email without attachment', async () => {
      await service.sendPoIssuedEmail('vendor@test.com', 'PO-001', 'https://view.test');

      expect(mockSendMail).toHaveBeenCalledWith(
        expect.objectContaining({
          from: 'test@forethread.local',
          to: 'vendor@test.com',
          attachments: [],
        }),
      );
    });

    it('names the branch the PO is addressed to (FOR-418)', async () => {
      const templateFn = require('handlebars').compile();

      await service.sendPoIssuedEmail(
        'vendor@test.com',
        'PO-001',
        'https://view.test',
        undefined,
        undefined,
        undefined,
        { name: 'Rexel Brisbane', code: 'BNE' },
      );

      expect(templateFn).toHaveBeenCalledWith(
        expect.objectContaining({ branchName: 'Rexel Brisbane (BNE)' }),
      );
    });

    it('passes the issuing company brand to the email layout when provided (FOR-267)', async () => {
      const layoutFn = require('handlebars').compile();

      await service.sendPoIssuedEmail(
        'vendor@test.com',
        'PO-001',
        'https://view.test',
        undefined,
        undefined,
        { name: 'Acme Builders', logoUrl: 'https://cdn.test/acme.png' },
      );

      expect(layoutFn).toHaveBeenCalledWith(
        expect.objectContaining({
          brand: { name: 'Acme Builders', logoUrl: 'https://cdn.test/acme.png' },
        }),
      );
    });

    it('should send PO issued email with PDF attachment', async () => {
      const pdfBuffer = Buffer.from('fake-pdf');
      await service.sendPoIssuedEmail('vendor@test.com', 'PO-001', 'https://view.test', pdfBuffer);

      expect(mockSendMail).toHaveBeenCalledWith(
        expect.objectContaining({
          attachments: [{ filename: 'PO-PO-001.pdf', content: pdfBuffer }],
        }),
      );
    });

    it('should not throw when sendMail fails', async () => {
      mockSendMail.mockRejectedValue(new Error('SMTP error'));

      await expect(
        service.sendPoIssuedEmail('vendor@test.com', 'PO-001', 'https://view.test'),
      ).resolves.toBeUndefined();
    });
  });

  describe('sendChangeRequestProposedEmail', () => {
    it('should send change request proposed email', async () => {
      await service.sendChangeRequestProposedEmail(
        'user@test.com',
        'BULK-001',
        'John Doe',
        'https://view.test',
      );

      expect(mockSendMail).toHaveBeenCalledWith(
        expect.objectContaining({
          from: 'test@forethread.local',
          to: 'user@test.com',
        }),
      );
    });

    it('should not throw when sendMail fails', async () => {
      mockSendMail.mockRejectedValue(new Error('SMTP error'));

      await expect(
        service.sendChangeRequestProposedEmail(
          'user@test.com',
          'BULK-001',
          'John Doe',
          'https://view.test',
        ),
      ).resolves.toBeUndefined();
    });
  });

  describe('sendChangeRequestApprovedEmail', () => {
    it('should send change request approved email', async () => {
      await service.sendChangeRequestApprovedEmail(
        'user@test.com',
        'BULK-001',
        'https://view.test',
      );

      expect(mockSendMail).toHaveBeenCalledWith(
        expect.objectContaining({
          from: 'test@forethread.local',
          to: 'user@test.com',
        }),
      );
    });

    it('should not throw when sendMail fails', async () => {
      mockSendMail.mockRejectedValue(new Error('SMTP error'));

      await expect(
        service.sendChangeRequestApprovedEmail('user@test.com', 'BULK-001', 'https://view.test'),
      ).resolves.toBeUndefined();
    });
  });

  describe('sendChangeRequestRejectedEmail', () => {
    it('should send change request rejected email', async () => {
      await service.sendChangeRequestRejectedEmail(
        'user@test.com',
        'BULK-001',
        'https://view.test',
      );

      expect(mockSendMail).toHaveBeenCalledWith(
        expect.objectContaining({
          from: 'test@forethread.local',
          to: 'user@test.com',
        }),
      );
    });

    it('should not throw when sendMail fails', async () => {
      mockSendMail.mockRejectedValue(new Error('SMTP error'));

      await expect(
        service.sendChangeRequestRejectedEmail('user@test.com', 'BULK-001', 'https://view.test'),
      ).resolves.toBeUndefined();
    });
  });

  describe('sendBulkOrderCancelledEmail', () => {
    it('should send bulk order cancelled email', async () => {
      await service.sendBulkOrderCancelledEmail('user@test.com', 'BULK-001', 'Admin User');

      expect(mockSendMail).toHaveBeenCalledWith(
        expect.objectContaining({
          from: 'test@forethread.local',
          to: 'user@test.com',
        }),
      );
    });

    it('should not throw when sendMail fails', async () => {
      mockSendMail.mockRejectedValue(new Error('SMTP error'));

      await expect(
        service.sendBulkOrderCancelledEmail('user@test.com', 'BULK-001', 'Admin User'),
      ).resolves.toBeUndefined();
    });
  });

  describe('sendQuoteUpdatedEmail', () => {
    it('should send quote updated email', async () => {
      await service.sendQuoteUpdatedEmail(
        'user@test.com',
        'RFQ-001',
        'VendorCo',
        'https://view.test',
      );

      expect(mockSendMail).toHaveBeenCalledWith(
        expect.objectContaining({
          from: 'test@forethread.local',
          to: 'user@test.com',
        }),
      );
    });

    it('should not throw when sendMail fails', async () => {
      mockSendMail.mockRejectedValue(new Error('SMTP error'));

      await expect(
        service.sendQuoteUpdatedEmail('user@test.com', 'RFQ-001', 'VendorCo', 'https://view.test'),
      ).resolves.toBeUndefined();
    });
  });

  // ── FOR-347: material request approval routing emails ──────────────────────
  describe('sendMaterialRequestPendingApprovalEmail', () => {
    it('should send the pending-approval email', async () => {
      await service.sendMaterialRequestPendingApprovalEmail(
        'user@test.com',
        'MR-00001',
        'Downtown Reno',
        'https://view.test',
      );

      expect(mockSendMail).toHaveBeenCalledWith(
        expect.objectContaining({
          from: 'test@forethread.local',
          to: 'user@test.com',
        }),
      );
    });

    it('should not throw when sendMail fails', async () => {
      mockSendMail.mockRejectedValue(new Error('SMTP error'));

      await expect(
        service.sendMaterialRequestPendingApprovalEmail(
          'user@test.com',
          'MR-00001',
          'Downtown Reno',
          'https://view.test',
        ),
      ).resolves.toBeUndefined();
    });

    it('greets the approver and lists the request details (client format)', async () => {
      const templateFn = require('handlebars').compile();

      await service.sendMaterialRequestPendingApprovalEmail(
        'user@test.com',
        'MR-00001',
        'Downtown Reno',
        'https://view.test',
        undefined,
        undefined,
        {
          recipientName: 'Priya Shah',
          requesterName: 'Tom Nguyen',
          requiredBy: new Date('2026-11-18T00:00:00.000Z'),
          priority: 'URGENT',
        },
      );

      expect(mockSendMail).toHaveBeenCalledWith(
        expect.objectContaining({ subject: 'New Material Request – Downtown Reno | MR-00001' }),
      );
      expect(templateFn).toHaveBeenCalledWith(
        expect.objectContaining({
          t: expect.objectContaining({
            greeting: 'Hi Priya,',
            body: 'Tom has submitted a new material request for Downtown Reno, requiring your review.',
          }),
          details: [
            { label: 'Reference', value: 'MR-00001' },
            { label: 'Project', value: 'Downtown Reno' },
            { label: 'Requested by', value: 'Tom Nguyen' },
            { label: 'Required by', value: 'November 18, 2026' },
            { label: 'Priority', value: 'Urgent' },
          ],
        }),
      );
    });

    it('shows a dash when the request has no required-by date', async () => {
      const templateFn = require('handlebars').compile();

      await service.sendMaterialRequestPendingApprovalEmail(
        'user@test.com',
        'MR-00001',
        'Downtown Reno',
        'https://view.test',
      );

      expect(templateFn).toHaveBeenCalledWith(
        expect.objectContaining({
          t: expect.objectContaining({ greeting: 'Hi there,' }),
          details: expect.arrayContaining([{ label: 'Required by', value: '—' }]),
        }),
      );
    });
  });

  describe('sendMaterialRequestApprovalUnroutableEmail', () => {
    it('should send the unroutable fallback email', async () => {
      await service.sendMaterialRequestApprovalUnroutableEmail(
        'admin@test.com',
        'MR-00001',
        'Downtown Reno',
        'https://view.test',
      );

      expect(mockSendMail).toHaveBeenCalledWith(
        expect.objectContaining({
          from: 'test@forethread.local',
          to: 'admin@test.com',
        }),
      );
    });

    it('should not throw when sendMail fails', async () => {
      mockSendMail.mockRejectedValue(new Error('SMTP error'));

      await expect(
        service.sendMaterialRequestApprovalUnroutableEmail(
          'admin@test.com',
          'MR-00001',
          'Downtown Reno',
          'https://view.test',
        ),
      ).resolves.toBeUndefined();
    });
  });

  describe('sendApprovalNoLongerNeededEmail (FOR-427)', () => {
    it('names the document the recipient need not act on', async () => {
      await service.sendApprovalNoLongerNeededEmail(
        'ama@test.com',
        'purchase order PO-00012',
        'https://view.test',
        { companyId: 'comp-1' },
      );
      expect(mockSendMail).toHaveBeenCalledWith(
        expect.objectContaining({
          to: 'ama@test.com',
          subject: 'Forethread — Your Approval Is No Longer Needed for purchase order PO-00012',
        }),
      );
    });

    it('should not throw when sendMail fails', async () => {
      mockSendMail.mockRejectedValue(new Error('SMTP error'));
      await expect(
        service.sendApprovalNoLongerNeededEmail('a@test.com', 'invoice INV-1', 'https://view.test'),
      ).resolves.toBeUndefined();
    });
  });

  // ── FOR-288: issuing-company branding on transactional emails ──────────────
  // Every transactional email now carries the issuing company's logo + name. The
  // layout template (mocked here) is the same shared Handlebars fn for every
  // template, so asserting it was invoked with `brand` proves the brand was
  // threaded from the send method into renderEmail's 4th arg.
  describe('brand forwarding (FOR-288)', () => {
    const brand = { name: 'Acme Builders', logoUrl: 'https://cdn.test/acme.png' };

    const brandedCalls: Array<[string, () => Promise<void>]> = [
      [
        'sendPoPendingApprovalEmail',
        () =>
          service.sendPoPendingApprovalEmail(
            'to@test.com',
            'PO-1',
            '100 AUD',
            'https://view.test',
            undefined,
            brand,
          ),
      ],
      [
        'sendPoDeclinedByVendorEmail',
        () =>
          service.sendPoDeclinedByVendorEmail(
            'to@test.com',
            'PO-1',
            'VendorCo',
            'https://view.test',
            'out of stock',
            undefined,
            brand,
          ),
      ],
      [
        'sendChangeRequestProposedEmail',
        () =>
          service.sendChangeRequestProposedEmail(
            'to@test.com',
            'BULK-1',
            'John Doe',
            'https://view.test',
            brand,
          ),
      ],
      [
        'sendChangeRequestApprovedEmail',
        () =>
          service.sendChangeRequestApprovedEmail(
            'to@test.com',
            'BULK-1',
            'https://view.test',
            brand,
          ),
      ],
      [
        'sendChangeRequestRejectedEmail',
        () =>
          service.sendChangeRequestRejectedEmail(
            'to@test.com',
            'BULK-1',
            'https://view.test',
            brand,
          ),
      ],
      [
        'sendBulkOrderCancelledEmail',
        () => service.sendBulkOrderCancelledEmail('to@test.com', 'BULK-1', 'Admin User', brand),
      ],
      [
        'sendQuoteUpdatedEmail',
        () =>
          service.sendQuoteUpdatedEmail(
            'to@test.com',
            'RFQ-1',
            'VendorCo',
            'https://view.test',
            brand,
          ),
      ],
      [
        'sendQuoteSubmittedEmail',
        () =>
          service.sendQuoteSubmittedEmail(
            'to@test.com',
            'RFQ-1',
            'VendorCo',
            'https://view.test',
            brand,
          ),
      ],
      [
        'sendDeliveryCodeEmail',
        () =>
          service.sendDeliveryCodeEmail(
            'to@test.com',
            '123456',
            new Date(Date.now() + 600000),
            'PO-1',
            brand,
          ),
      ],
    ];

    it.each(brandedCalls)(
      '%s forwards the issuing-company brand (logo + name) to the email layout',
      async (_name, invoke) => {
        const layoutFn = require('handlebars').compile();

        await invoke();

        expect(layoutFn).toHaveBeenCalledWith(expect.objectContaining({ brand }));
      },
    );

    it.each(brandedCalls)(
      '%s sends from "{company} via Forethread" on the configured address (FOR-383)',
      async (_name, invoke) => {
        await invoke();

        expect(mockSendMail).toHaveBeenCalledWith(
          expect.objectContaining({
            from: expect.stringMatching(/^"Acme Builders via Forethread" <[^<>"]+@[^<>"]+>$/),
          }),
        );
      },
    );

    it('passes the company as the Resend sender display name on branded emails (FOR-383)', async () => {
      resendService.isConfigured.mockReturnValue(true);

      await service.sendPoIssuedEmail(
        'vendor@test.com',
        'PO-001',
        'https://view.test',
        undefined,
        undefined,
        { name: 'Acme Builders' },
      );

      const payload = resendService.send.mock.calls[0][0] as Record<string, unknown>;
      expect(payload).toMatchObject({ fromName: 'Acme Builders' });
      expect(payload).not.toHaveProperty('from');
    });

    it('keeps the plain configured sender when an email is sent without a brand', async () => {
      await service.sendChangeRequestApprovedEmail('to@test.com', 'BULK-1', 'https://view.test');

      const { from } = mockSendMail.mock.calls[0][0] as { from: string };
      expect(from).not.toContain('via Forethread');
    });

    it('omits the brand from the layout when a transactional email is sent without one', async () => {
      const layoutFn = require('handlebars').compile();

      await service.sendChangeRequestApprovedEmail('to@test.com', 'BULK-1', 'https://view.test');

      expect(layoutFn).not.toHaveBeenCalledWith(
        expect.objectContaining({ brand: expect.anything() }),
      );
    });
  });

  // ── Notification-matrix additions ──────────────────────────────────────────
  // Each of these is a new row of the agreed matrix. The template rendering is
  // mocked out, so what matters here is that the send happens, the log linkage
  // is attached only when supplied, and a transport failure never escapes.

  describe('sendAccountActivatedEmail', () => {
    it('sends the activation confirmation', async () => {
      await service.sendAccountActivatedEmail('user@test.com', 'Ada', 'https://app.test/login');

      expect(mockSendMail).toHaveBeenCalledWith(expect.objectContaining({ to: 'user@test.com' }));
    });

    it('does not throw when sendMail fails', async () => {
      mockSendMail.mockRejectedValue(new Error('SMTP error'));

      await expect(
        service.sendAccountActivatedEmail('user@test.com', 'Ada', 'https://app.test/login'),
      ).resolves.toBeUndefined();
    });
  });

  describe('PO change-request emails', () => {
    it('sends the proposed email and records it against the PO when a log is given', async () => {
      await service.sendPoChangeProposedEmail(
        'vendor@test.com',
        'PO-0001',
        'Ada',
        'https://view.test',
        {
          comment: 'Need a later delivery date',
          log: { companyId: 'comp-1', purchaseOrderId: 'po-1' },
        },
      );

      expect(mockSendMail).toHaveBeenCalledWith(expect.objectContaining({ to: 'vendor@test.com' }));
      expect(emailLogService.recordOutbound).toHaveBeenCalledWith(
        expect.objectContaining({
          template: 'po-change-proposed',
          toEmail: 'vendor@test.com',
          purchaseOrderId: 'po-1',
        }),
      );
    });

    it('sends the proposed email without a log when none is given', async () => {
      await service.sendPoChangeProposedEmail(
        'vendor@test.com',
        'PO-0001',
        'Ada',
        'https://view.test',
      );

      expect(mockSendMail).toHaveBeenCalled();
      expect(emailLogService.recordOutbound).not.toHaveBeenCalled();
    });

    it('sends the approved email', async () => {
      await service.sendPoChangeApprovedEmail('vendor@test.com', 'PO-0001', 'https://view.test', {
        comment: 'Agreed',
        log: { companyId: 'comp-1', purchaseOrderId: 'po-1' },
      });

      expect(emailLogService.recordOutbound).toHaveBeenCalledWith(
        expect.objectContaining({ template: 'po-change-approved' }),
      );
    });

    it('sends the rejected email', async () => {
      await service.sendPoChangeRejectedEmail('vendor@test.com', 'PO-0001', 'https://view.test', {
        comment: 'Price is out of budget',
      });

      expect(mockSendMail).toHaveBeenCalled();
    });

    it('sends the internal-change email', async () => {
      await service.sendPoInternalChangeEmail(
        'vendor@test.com',
        'PO-0001',
        'Ada',
        'https://view.test',
        { log: { companyId: 'comp-1', purchaseOrderId: 'po-1' } },
      );

      expect(emailLogService.recordOutbound).toHaveBeenCalledWith(
        expect.objectContaining({ template: 'po-internal-change' }),
      );
    });

    it('does not throw when any of them fails to send', async () => {
      mockSendMail.mockRejectedValue(new Error('SMTP error'));

      await expect(
        service.sendPoChangeProposedEmail('v@test.com', 'PO-1', 'Ada', 'https://v.test'),
      ).resolves.toBeUndefined();
      await expect(
        service.sendPoChangeApprovedEmail('v@test.com', 'PO-1', 'https://v.test'),
      ).resolves.toBeUndefined();
      await expect(
        service.sendPoChangeRejectedEmail('v@test.com', 'PO-1', 'https://v.test'),
      ).resolves.toBeUndefined();
      await expect(
        service.sendPoInternalChangeEmail('v@test.com', 'PO-1', 'Ada', 'https://v.test'),
      ).resolves.toBeUndefined();
    });
  });

  describe('sendInvoiceRejectedEmail', () => {
    it('sends the rejection with the discrepancy comment', async () => {
      await service.sendInvoiceRejectedEmail(
        'vendor@test.com',
        { invoiceReference: 'INV-ABCD1234', companyName: 'BuilderCo', projectName: 'Alpha' },
        'https://view.test',
        { comment: 'Quantities do not match' },
      );

      expect(mockSendMail).toHaveBeenCalledWith(expect.objectContaining({ to: 'vendor@test.com' }));
    });

    it('does not throw when sendMail fails', async () => {
      mockSendMail.mockRejectedValue(new Error('SMTP error'));

      await expect(
        service.sendInvoiceRejectedEmail(
          'vendor@test.com',
          { invoiceReference: 'INV-ABCD1234', companyName: 'BuilderCo', projectName: 'Alpha' },
          'https://view.test',
        ),
      ).resolves.toBeUndefined();
    });
  });

  describe('payment reminder emails', () => {
    const dueParams = {
      invoiceReference: 'INV-ABCD1234',
      vendorName: 'VendorCo',
      amount: '$1,500.00',
      dueDate: 'June 1, 2026',
      daysUntilDue: 3,
    };

    it('sends the due reminder', async () => {
      await service.sendPaymentDueReminderEmail('fo@test.com', dueParams, 'https://view.test');

      expect(mockSendMail).toHaveBeenCalledWith(expect.objectContaining({ to: 'fo@test.com' }));
    });

    it('sends the overdue reminder', async () => {
      const { daysUntilDue: _unused, ...overdueParams } = dueParams;
      await service.sendPaymentOverdueReminderEmail(
        'fo@test.com',
        overdueParams,
        'https://view.test',
      );

      expect(mockSendMail).toHaveBeenCalledWith(expect.objectContaining({ to: 'fo@test.com' }));
    });

    it('does not throw when sendMail fails', async () => {
      mockSendMail.mockRejectedValue(new Error('SMTP error'));
      const { daysUntilDue: _unused, ...overdueParams } = dueParams;

      await expect(
        service.sendPaymentDueReminderEmail('fo@test.com', dueParams, 'https://view.test'),
      ).resolves.toBeUndefined();
      await expect(
        service.sendPaymentOverdueReminderEmail('fo@test.com', overdueParams, 'https://view.test'),
      ).resolves.toBeUndefined();
    });
  });

  describe('sendOverdueReminderEmail (FOR-394)', () => {
    it('renders the section copy with the params', async () => {
      await service.sendOverdueReminderEmail(
        'buyer@test.com',
        'poDeliveryOverdueReminder',
        { poNumber: 'PO-00042' },
        'https://view.test',
      );

      expect(mockSendMail).toHaveBeenCalledWith(
        expect.objectContaining({
          to: 'buyer@test.com',
          subject: 'Forethread — Purchase Order PO-00042 Is Late',
        }),
      );
    });

    it('does not throw when sendMail fails', async () => {
      mockSendMail.mockRejectedValue(new Error('SMTP error'));
      await expect(
        service.sendOverdueReminderEmail(
          'buyer@test.com',
          'poDeliveryOverdueReminder',
          { poNumber: 'PO-1' },
          'https://view.test',
        ),
      ).resolves.toBeUndefined();
    });
  });

  describe('transport selection (Resend preferred over SMTP)', () => {
    it('routes through Resend and skips SMTP when Resend is configured', async () => {
      resendService.isConfigured.mockReturnValue(true);

      await service.sendInvitationEmail('user@test.com', 'https://activate.test', 'John');

      expect(resendService.send).toHaveBeenCalledWith(
        expect.objectContaining({
          to: 'user@test.com',
          subject: 'Welcome to Forethread — Activate Your Account',
        }),
      );
      expect(mockSendMail).not.toHaveBeenCalled();
    });

    it('does not pass an SMTP from address to Resend (Resend uses RESEND_FROM)', async () => {
      resendService.isConfigured.mockReturnValue(true);

      await service.sendInvitationEmail('user@test.com', 'https://activate.test', 'John');

      const payload = resendService.send.mock.calls[0][0] as Record<string, unknown>;
      expect(payload).not.toHaveProperty('from');
    });

    it('forwards the PDF attachment to Resend on PO issued emails', async () => {
      resendService.isConfigured.mockReturnValue(true);
      const pdfBuffer = Buffer.from('fake-pdf');

      await service.sendPoIssuedEmail('vendor@test.com', 'PO-001', 'https://view.test', pdfBuffer);

      expect(resendService.send).toHaveBeenCalledWith(
        expect.objectContaining({
          attachments: [{ filename: 'PO-PO-001.pdf', content: pdfBuffer }],
        }),
      );
      expect(mockSendMail).not.toHaveBeenCalled();
    });

    it('falls back to SMTP when Resend is not configured', async () => {
      resendService.isConfigured.mockReturnValue(false);

      await service.sendInvitationEmail('user@test.com', 'https://activate.test', 'John');

      expect(mockSendMail).toHaveBeenCalledWith(
        expect.objectContaining({ from: 'test@forethread.local', to: 'user@test.com' }),
      );
      expect(resendService.send).not.toHaveBeenCalled();
    });

    it('does not throw when Resend returns an error result', async () => {
      resendService.isConfigured.mockReturnValue(true);
      resendService.send.mockResolvedValue({
        status: 'error',
        code: 'RATE_LIMITED',
        message: 'Too many requests',
      });

      await expect(
        service.sendInvitationEmail('user@test.com', 'https://activate.test', 'John'),
      ).resolves.toBeUndefined();
    });
  });

  describe('failed-send logging (FOR-213)', () => {
    it('records a FAILED row with the reason when Resend errors on a tracked email', async () => {
      resendService.isConfigured.mockReturnValue(true);
      resendService.send.mockResolvedValue({
        status: 'error',
        code: 'RATE_LIMITED',
        message: 'Too many requests',
      });

      await service.sendRfqReceivedEmail('vendor@test.com', 'RFQ-001', 'https://reply.test', {
        log: { companyId: 'comp-1', rfqId: 'rfq-1', sentByUserId: 'po-1' },
      });

      expect(emailLogService.recordFailed).toHaveBeenCalledWith(
        expect.objectContaining({
          companyId: 'comp-1',
          rfqId: 'rfq-1',
          toEmail: 'vendor@test.com',
          provider: 'RESEND',
          reason: expect.stringContaining('RATE_LIMITED'),
        }),
      );
      expect(emailLogService.recordOutbound).not.toHaveBeenCalled();
    });

    it('does not log anything when an untracked email (no log context) fails on Resend', async () => {
      resendService.isConfigured.mockReturnValue(true);
      resendService.send.mockResolvedValue({
        status: 'error',
        code: 'RATE_LIMITED',
        message: 'Too many requests',
      });

      await service.sendInvitationEmail('user@test.com', 'https://activate.test', 'John');

      expect(emailLogService.recordFailed).not.toHaveBeenCalled();
      expect(emailLogService.recordOutbound).not.toHaveBeenCalled();
    });

    it('records a FAILED row when the SMTP transport throws on a tracked email', async () => {
      resendService.isConfigured.mockReturnValue(false);
      mockSendMail.mockRejectedValue(new Error('SMTP down'));

      await expect(
        service.sendRfqReceivedEmail('vendor@test.com', 'RFQ-001', 'https://reply.test', {
          log: { companyId: 'comp-1', rfqId: 'rfq-1' },
        }),
      ).resolves.toBeUndefined();

      expect(emailLogService.recordFailed).toHaveBeenCalledWith(
        expect.objectContaining({
          provider: 'SMTP',
          toEmail: 'vendor@test.com',
          reason: 'SMTP down',
        }),
      );
      expect(emailLogService.recordOutbound).not.toHaveBeenCalled();
    });

    it('still records SENT (not FAILED) when a tracked email succeeds via Resend', async () => {
      resendService.isConfigured.mockReturnValue(true);
      resendService.send.mockResolvedValue({ status: 'queued', id: 'resend-ok' });

      await service.sendRfqReceivedEmail('vendor@test.com', 'RFQ-001', 'https://reply.test', {
        log: { companyId: 'comp-1', rfqId: 'rfq-1' },
      });

      expect(emailLogService.recordOutbound).toHaveBeenCalledWith(
        expect.objectContaining({ provider: 'RESEND', providerMessageId: 'resend-ok' }),
      );
      expect(emailLogService.recordFailed).not.toHaveBeenCalled();
    });
  });
});
