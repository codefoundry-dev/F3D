import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';

import { SupplierListingMatchesController } from '../supplier-listing-matches.controller';
import { SupplierListingMatchesService } from '../supplier-listing-matches.service';

describe('SupplierListingMatchesController', () => {
  let app: INestApplication;
  const service = { overview: jest.fn(), start: jest.fn() };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [SupplierListingMatchesController],
      providers: [{ provide: SupplierListingMatchesService, useValue: service }],
    }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => jest.clearAllMocks());

  it('GET returns the overview', async () => {
    service.overview.mockResolvedValue({
      runs: [],
      aiAvailable: true,
      unmatched: 0,
      heldForReview: 0,
    });

    const res = await request(app.getHttpServer()).get('/supplier-listing-matches').expect(200);

    expect(res.body).toEqual({ runs: [], aiAvailable: true, unmatched: 0, heldForReview: 0 });
  });

  it('POST starts a run and answers 202 with the run', async () => {
    service.start.mockResolvedValue({ id: 'run-1', status: 'RUNNING' });

    const res = await request(app.getHttpServer())
      .post('/supplier-listing-matches')
      .send({ createItems: true, useAi: false })
      .expect(202);

    expect(res.body).toEqual({ id: 'run-1', status: 'RUNNING' });
    expect(service.start.mock.calls[0][0]).toEqual({ createItems: true, useAi: false });
  });

  it('POST refuses options of the wrong kind', async () => {
    await request(app.getHttpServer())
      .post('/supplier-listing-matches')
      .send({ supplierId: 'not-an-id', createItems: 'yes' })
      .expect(400);

    expect(service.start).not.toHaveBeenCalled();
  });
});
