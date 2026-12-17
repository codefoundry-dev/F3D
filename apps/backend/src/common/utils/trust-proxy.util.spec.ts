import { Controller, Get, Req } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { Request } from 'express';
import request from 'supertest';

import { trustProxy } from './trust-proxy.util';

@Controller()
class IpController {
  @Get('ip')
  ip(@Req() req: Request) {
    return { ip: req.ip };
  }
}

// The test client connects from loopback, standing in for Caddy.
describe('trustProxy', () => {
  let app: NestExpressApplication;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [ThrottlerModule.forRoot([{ ttl: 60_000, limit: 2 }])],
      controllers: [IpController],
      providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
    }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    trustProxy(app);
    await app.init();
  });

  afterEach(() => app.close());

  const get = (forwardedFor: string) =>
    request(app.getHttpServer()).get('/ip').set('X-Forwarded-For', forwardedFor);

  it('uses the address the proxy reports', async () => {
    await get('203.0.113.7').expect(200, { ip: '203.0.113.7' });
  });

  it('limits each visitor separately', async () => {
    await get('203.0.113.7').expect(200);
    await get('203.0.113.7').expect(200);
    await get('203.0.113.7').expect(429);
    await get('198.51.100.4').expect(200);
  });

  it('ignores addresses listed before the one the proxy saw', async () => {
    await get('1.1.1.1, 203.0.113.7').expect(200, { ip: '203.0.113.7' });
    await get('2.2.2.2, 203.0.113.7').expect(200);
    await get('3.3.3.3, 203.0.113.7').expect(429);
  });
});
