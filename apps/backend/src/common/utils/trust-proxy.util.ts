import { NestExpressApplication } from '@nestjs/platform-express';

/**
 * Makes `req.ip` the visitor's address instead of the Caddy proxy's (FOR-432).
 * Rate limits are counted per `req.ip`, so without this all visitors share one.
 *
 * Only private addresses are trusted as proxies: Caddy reaches the backend over
 * the Docker network. Caddy discards any X-Forwarded-For a visitor sends, so a
 * visitor cannot choose their own address. A CDN or load balancer put in front
 * of Caddy would need adding here and to Caddy's `trusted_proxies`.
 */
export function trustProxy(app: NestExpressApplication): void {
  app.set('trust proxy', ['loopback', 'linklocal', 'uniquelocal']);
}
