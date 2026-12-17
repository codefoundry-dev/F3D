import { INestApplication, Logger, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';

import { IS_PUBLIC_KEY } from '../../common/decorators/public.decorator';

import { ClientErrorsController } from './client-errors.controller';
import { ClientErrorsModule } from './client-errors.module';

describe('ClientErrorsController', () => {
  let app: INestApplication;
  let logged: jest.SpyInstance;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [ClientErrorsModule] }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true }));
    await app.init();
  });

  beforeEach(() => {
    logged = jest.spyOn(Logger.prototype, 'error').mockImplementation();
  });

  afterEach(() => logged.mockRestore());
  afterAll(() => app.close());

  const post = (body: object) =>
    request(app.getHttpServer())
      .post('/client-errors')
      .set('User-Agent', 'TestBrowser/1.0')
      .send(body);

  it('is open to people who are not signed in', () => {
    const handler = Object.getOwnPropertyDescriptor(ClientErrorsController.prototype, 'report');
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, handler?.value as object)).toBe(true);
  });

  it('logs the report on a single line', async () => {
    const report = { page: '/rfqs/1', message: 'boom', stack: 'Error: boom\n    at RfqPage' };
    await post(report).expect(204);

    expect(logged).toHaveBeenCalledTimes(1);
    const line = (logged.mock.calls as string[][])[0][0];
    expect(line).not.toContain('\n');
    expect(JSON.parse(line)).toEqual({ ...report, userAgent: 'TestBrowser/1.0' });
  });

  it.each([
    ['an oversized stack', { page: '/', message: 'boom', stack: 'x'.repeat(8001) }],
    ['a missing message', { page: '/' }],
    ['unknown fields', { page: '/', message: 'boom', extra: 'x' }],
    ['a user id that is not an id', { page: '/', message: 'boom', userId: 'someone' }],
  ])('rejects %s without logging it', async (_name, body) => {
    await post(body).expect(400);
    expect(logged).not.toHaveBeenCalled();
  });
});
