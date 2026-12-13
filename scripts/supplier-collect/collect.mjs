#!/usr/bin/env node
/**
 * Collects a supplier's products from its public website into a CSV that the
 * "Load supplier listings" page reads (FOR-413).
 *
 *   node scripts/supplier-collect/collect.mjs --site uniquip --out uniquip.csv
 *   node scripts/supplier-collect/collect.mjs --site wago --section plcs-controllers --out wago.csv
 *
 * Options:
 *   --site    uniquip | sparkydirect | wago
 *   --out     the CSV to write. An existing file is continued, not restarted:
 *             pages already in it are not fetched again.
 *   --section only the products in this section of the site: the first part of
 *             the product page's address after the country, such as
 *             plcs-controllers on WAGO. Left out, the whole site is read.
 *   --limit   stop after this many product pages (for a trial run)
 *   --delay   milliseconds between requests (default: the site's own setting)
 *
 * Limits, from the FOR-412 findings
 * (docs/client-meetings/2026-12-11-supplier-website-collection-findings.md):
 *   - Only sites found open to collection are listed here.
 *   - One request at a time, with a pause between requests.
 *   - Only pages the site's robots.txt allows: the product pages named in its
 *     own sitemap.
 *   - A 403, or three failures in a row, stops the run. A block is never
 *     worked around.
 */
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';

const USER_AGENT = 'Mozilla/5.0 (compatible; catalogue-collector/1.0)';

const SITES = {
  uniquip: {
    sitemaps: ['https://www.uniquip.net.au/product-sitemap.xml'],
    isProduct: (url) => url.includes('/product/'),
    delayMs: 1000,
  },
  sparkydirect: {
    sitemaps: ['https://www.sparkydirect.com.au/sitemap_index.xml.gz'],
    isProduct: (url) => url.includes('/p/'),
    delayMs: 1500,
  },
  wago: {
    sitemaps: ['https://www.wago.com/au/sitemaps/Product-en_AU-AUD-au-wago.xml'],
    isProduct: (url) => url.includes('/p/'),
    manufacturer: 'WAGO',
    delayMs: 1000,
  },
};

export const HEADERS = [
  'Supplier code',
  'Product name',
  'Selling unit',
  'Manufacturer',
  'Manufacturer part number',
  'Barcode',
  'Image URL',
  'Source URL',
];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

class Blocked extends Error {}

async function fetchBuffer(url) {
  const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT }, redirect: 'follow' });
  if (res.status === 403 || res.status === 401) throw new Blocked(`${res.status} from ${url}`);
  if (!res.ok) throw new Error(`${res.status} from ${url}`);
  return Buffer.from(await res.arrayBuffer());
}

async function fetchText(url) {
  const buffer = await fetchBuffer(url);
  // A .gz sitemap is sometimes served already unpacked.
  const gzipped = buffer[0] === 0x1f && buffer[1] === 0x8b;
  return (gzipped ? gunzipSync(buffer) : buffer).toString('utf8');
}

const decodeXml = (s) =>
  s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"');

/** Every page URL under a sitemap, following sitemap indexes. */
async function sitemapUrls(url, delayMs) {
  const xml = await fetchText(url);
  const locs = [...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map((m) => decodeXml(m[1]));
  if (!/<sitemapindex/i.test(xml)) return locs;
  const urls = [];
  for (const child of locs) {
    await sleep(delayMs);
    urls.push(...(await sitemapUrls(child, delayMs)));
  }
  return urls;
}

const asArray = (v) => (Array.isArray(v) ? v : v === undefined || v === null ? [] : [v]);
const text = (v) => (typeof v === 'string' || typeof v === 'number' ? String(v).trim() : '');

/** Every object in the page's JSON-LD blocks, flattened out of any @graph. */
export function jsonLdNodes(html) {
  const nodes = [];
  for (const m of html.matchAll(
    /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi,
  )) {
    try {
      const walk = (value) => {
        for (const node of asArray(value)) {
          if (node && typeof node === 'object') {
            nodes.push(node);
            if (node['@graph']) walk(node['@graph']);
          }
        }
      };
      walk(JSON.parse(m[1]));
    } catch {
      // A block that is not valid JSON is not product data.
    }
  }
  return nodes;
}

/** The product on a page, read from its schema.org Product data, or null. */
export function readProduct(html, site = {}) {
  const nodes = jsonLdNodes(html);
  const byId = new Map(nodes.filter((n) => n['@id']).map((n) => [n['@id'], n]));
  // A value may be a reference to another node on the page: { "@id": "..." }.
  const resolve = (v) =>
    v && typeof v === 'object' && v['@id'] && Object.keys(v).length === 1
      ? (byId.get(v['@id']) ?? v)
      : v;

  const product = nodes.find((n) => asArray(n['@type']).includes('Product'));
  if (!product) return null;

  const brand = resolve(asArray(product.brand)[0]);
  const manufacturer = resolve(asArray(product.manufacturer)[0]);
  const image = resolve(asArray(product.image)[0]);

  return {
    supplierCode: text(product.sku),
    productName: text(product.name),
    sellingUnit: '',
    manufacturer:
      text(typeof brand === 'object' ? brand?.name : brand) ||
      text(typeof manufacturer === 'object' ? manufacturer?.name : manufacturer) ||
      site.manufacturer ||
      '',
    manufacturerPartNumber: text(product.mpn),
    // Some pages put a part number in the barcode field: keep digits only.
    barcode:
      [product.gtin13, product.gtin, product.gtin14, product.gtin12]
        .map(text)
        .find((v) => /^\d{8,14}$/.test(v)) ?? '',
    imageUrl: text(typeof image === 'object' ? (image?.url ?? image?.contentUrl) : image),
  };
}

export const csvCell = (value) => {
  const s = String(value ?? '');
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

function args() {
  const out = {};
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i += 2) out[argv[i].replace(/^--/, '')] = argv[i + 1];
  return out;
}

async function main() {
  const { site: siteName, out, limit, delay, section } = args();
  const site = SITES[siteName];
  if (!site || !out) {
    console.error(`Usage: collect.mjs --site ${Object.keys(SITES).join('|')} --out file.csv`);
    process.exit(2);
  }
  const delayMs = delay ? Number(delay) : site.delayMs;
  const max = limit ? Number(limit) : Infinity;

  // Continue an earlier run: its last column lists the pages already read.
  const done = new Set();
  if (existsSync(out)) {
    for (const line of readFileSync(out, 'utf8').split(/\r?\n/).slice(1)) {
      const url = line.slice(line.lastIndexOf(',') + 1).replace(/^"|"$/g, '');
      if (url) done.add(url);
    }
  } else {
    writeFileSync(out, HEADERS.join(',') + '\n');
  }

  const urls = [];
  for (const sitemap of site.sitemaps) urls.push(...(await sitemapUrls(sitemap, delayMs)));
  const inSection = (u) => !section || new URL(u).pathname.split('/')[2] === section;
  const wanted = [...new Set(urls.filter(site.isProduct))].filter(inSection);
  if (section && wanted.length === 0) {
    console.error(`${siteName}: no product pages in section "${section}"`);
    process.exit(1);
  }
  const pages = wanted.filter((u) => !done.has(u));
  console.log(`${siteName}: ${pages.length} product pages to read, ${done.size} already in ${out}`);

  let collected = 0;
  let noProduct = 0;
  let failed = 0;
  let failuresInARow = 0;
  for (const url of pages.slice(0, max)) {
    await sleep(delayMs);
    try {
      const product = readProduct((await fetchBuffer(url)).toString('utf8'), site);
      failuresInARow = 0;
      if (!product?.supplierCode || !product.productName) {
        noProduct++;
        continue;
      }
      const row = [
        product.supplierCode,
        product.productName,
        product.sellingUnit,
        product.manufacturer,
        product.manufacturerPartNumber,
        product.barcode,
        product.imageUrl,
        url,
      ];
      appendFileSync(out, row.map(csvCell).join(',') + '\n');
      collected++;
      if (collected % 50 === 0) console.log(`  ${collected} collected`);
    } catch (err) {
      if (err instanceof Blocked) {
        console.error(`Stopped: the site refused the request (${err.message}).`);
        break;
      }
      failed++;
      failuresInARow++;
      console.error(`  failed: ${err.message}`);
      if (failuresInARow >= 3) {
        console.error('Stopped: three requests in a row failed.');
        break;
      }
    }
  }
  console.log(
    `${siteName}: ${collected} collected, ${noProduct} pages with no product data, ${failed} failed. Wrote ${out}`,
  );
}

if (
  process.argv[1] &&
  import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop())
) {
  await main();
}
