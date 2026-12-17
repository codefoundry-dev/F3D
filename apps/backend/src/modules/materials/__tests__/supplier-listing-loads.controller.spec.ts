import { INestApplication } from '@nestjs/common';
import { MulterModule } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import * as multer from 'multer';
import request from 'supertest';

import { SupplierListingLoadsController } from '../supplier-listing-loads.controller';
import { SupplierListingLoadsService } from '../supplier-listing-loads.service';

/**
 * Over real HTTP, so the multipart wiring is checked: the file reaches the
 * service as a buffer and the form fields reach it as strings.
 */
describe('SupplierListingLoadsController', () => {
  let app: INestApplication;
  const service = { overview: jest.fn(), preview: jest.fn(), run: jest.fn() };
  const csv = Buffer.from('Supplier code,Product name\nTC25,Coupling 25mm Grey\n');

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [MulterModule.register({ storage: multer.memoryStorage() })],
      controllers: [SupplierListingLoadsController],
      providers: [{ provide: SupplierListingLoadsService, useValue: service }],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => jest.clearAllMocks());

  it('GET returns the overview', async () => {
    service.overview.mockResolvedValue({ loads: [], suppliers: [] });

    const res = await request(app.getHttpServer()).get('/supplier-listing-loads').expect(200);

    expect(res.body).toEqual({ loads: [], suppliers: [] });
  });

  it('POST /preview hands the uploaded file to the service', async () => {
    service.preview.mockResolvedValue({ fileName: 'uniquip.csv' });

    await request(app.getHttpServer())
      .post('/supplier-listing-loads/preview')
      .attach('file', csv, 'uniquip.csv')
      .expect(200);

    const [file] = service.preview.mock.calls[0];
    expect(file.originalname).toBe('uniquip.csv');
    expect(file.buffer.equals(csv)).toBe(true);
  });

  it('POST hands the file, supplier, source and mapping to the service', async () => {
    service.run.mockResolvedValue({ id: 'load-1' });
    const mapping = JSON.stringify({ supplierCode: 'Supplier code', productName: 'Product name' });

    await request(app.getHttpServer())
      .post('/supplier-listing-loads')
      .field('supplierId', 'v-1')
      .field('source', 'WEBSITE')
      .field('mapping', mapping)
      .attach('file', csv, 'uniquip.csv')
      .expect(201);

    const [file, input] = service.run.mock.calls[0];
    expect(file.buffer.equals(csv)).toBe(true);
    expect(input).toEqual({ supplierId: 'v-1', source: 'WEBSITE', mapping });
  });

  it('POST with nothing sent passes empty values for the service to refuse', async () => {
    service.run.mockResolvedValue({});

    await request(app.getHttpServer()).post('/supplier-listing-loads').expect(201);

    const [file, input] = service.run.mock.calls[0];
    expect(file).toBeUndefined();
    expect(input).toEqual({ supplierId: '', source: '', mapping: '' });
  });
});
