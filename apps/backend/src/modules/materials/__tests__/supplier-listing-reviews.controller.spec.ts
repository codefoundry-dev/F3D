import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';

import { CatalogueItemMergesService } from '../catalogue-item-merges.service';
import {
  CatalogueItemMergesController,
  SupplierListingReviewsController,
} from '../supplier-listing-reviews.controller';
import { SupplierListingReviewsService } from '../supplier-listing-reviews.service';

const LISTING = '7b0e0a3c-5d1f-4b7e-9a51-0c1d2e3f4a5b';
const ITEM = '1f2e3d4c-5b6a-4978-8a9b-0c1d2e3f4a5b';
const OTHER = '9a8b7c6d-5e4f-4321-8fed-cba987654321';

describe('SupplierListingReviewsController and CatalogueItemMergesController', () => {
  let app: INestApplication;
  const reviews = {
    queue: jest.fn(),
    attach: jest.fn(),
    createItem: jest.fn(),
    reject: jest.fn(),
    setPack: jest.fn(),
  };
  const merges = { preview: jest.fn(), merge: jest.fn() };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [SupplierListingReviewsController, CatalogueItemMergesController],
      providers: [
        { provide: SupplierListingReviewsService, useValue: reviews },
        { provide: CatalogueItemMergesService, useValue: merges },
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    jest.clearAllMocks();
    Object.values({ ...reviews, ...merges }).forEach((fn) => fn.mockResolvedValue({ ok: true }));
  });

  it('GET reads the queue with its filters', async () => {
    await request(app.getHttpServer())
      .get(`/supplier-listing-reviews?view=NO_MATCH&supplierId=${OTHER}&search=tc25&page=2`)
      .expect(200);

    expect(reviews.queue.mock.calls[0][0]).toMatchObject({
      view: 'NO_MATCH',
      supplierId: OTHER,
      search: 'tc25',
      page: 2,
    });
  });

  it('GET refuses a list that does not exist', async () => {
    await request(app.getHttpServer()).get('/supplier-listing-reviews?view=EVERYTHING').expect(400);
  });

  it('POST attach confirms an item with its pack quantity', async () => {
    await request(app.getHttpServer())
      .post(`/supplier-listing-reviews/${LISTING}/attach`)
      .send({ materialId: ITEM, sellingUnit: 'drum', packQuantity: 100 })
      .expect(200);

    expect(reviews.attach.mock.calls[0].slice(0, 2)).toEqual([
      LISTING,
      { materialId: ITEM, sellingUnit: 'drum', packQuantity: 100 },
    ]);
  });

  it('POST attach needs an item, and a pack quantity above zero', async () => {
    await request(app.getHttpServer())
      .post(`/supplier-listing-reviews/${LISTING}/attach`)
      .send({})
      .expect(400);
    await request(app.getHttpServer())
      .post(`/supplier-listing-reviews/${LISTING}/attach`)
      .send({ materialId: ITEM, packQuantity: 0 })
      .expect(400);
    await request(app.getHttpServer())
      .post('/supplier-listing-reviews/not-an-id/attach')
      .send({ materialId: ITEM })
      .expect(400);
    expect(reviews.attach).not.toHaveBeenCalled();
  });

  it('POST new-item needs a name and a Base Unit', async () => {
    await request(app.getHttpServer())
      .post(`/supplier-listing-reviews/${LISTING}/new-item`)
      .send({ name: 'Building Wire' })
      .expect(400);
    await request(app.getHttpServer())
      .post(`/supplier-listing-reviews/${LISTING}/new-item`)
      .send({ name: 'Building Wire', uom: 'm' })
      .expect(201);

    expect(reviews.createItem.mock.calls[0].slice(0, 2)).toEqual([
      LISTING,
      { name: 'Building Wire', uom: 'm' },
    ]);
  });

  it('POST reject and POST pack reach the service', async () => {
    await request(app.getHttpServer())
      .post(`/supplier-listing-reviews/${LISTING}/reject`)
      .expect(200);
    await request(app.getHttpServer())
      .post(`/supplier-listing-reviews/${LISTING}/pack`)
      .send({ sellingUnit: 'drum', packQuantity: 100 })
      .expect(200);

    expect(reviews.reject.mock.calls[0][0]).toBe(LISTING);
    expect(reviews.setPack.mock.calls[0].slice(0, 2)).toEqual([
      LISTING,
      { sellingUnit: 'drum', packQuantity: 100 },
    ]);
  });

  it('GET merge preview and POST merge take the two items', async () => {
    await request(app.getHttpServer())
      .get(`/catalogue-item-merges/preview?retiredId=${ITEM}&survivingId=${OTHER}`)
      .expect(200);
    await request(app.getHttpServer())
      .post('/catalogue-item-merges')
      .send({ retiredId: ITEM, survivingId: OTHER })
      .expect(200);

    expect(merges.preview.mock.calls[0][0]).toEqual({ retiredId: ITEM, survivingId: OTHER });
    expect(merges.merge.mock.calls[0][0]).toEqual({ retiredId: ITEM, survivingId: OTHER });
  });

  it('POST merge needs both items', async () => {
    await request(app.getHttpServer())
      .post('/catalogue-item-merges')
      .send({ retiredId: ITEM })
      .expect(400);
    expect(merges.merge).not.toHaveBeenCalled();
  });
});
