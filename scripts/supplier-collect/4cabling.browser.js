/**
 * Collects 4Cabling's electrical range (FOR-413). Runs in the browser, not in
 * Node: the site refuses non-browser clients, and Ayo agreed on 2026-12-11 to
 * it being collected with a browser (see the FOR-412 findings).
 *
 * How to run:
 *   1. Open https://www.4cabling.com.au/electrical.html in Chrome and wait for
 *      the products to show.
 *   2. Paste this file into the DevTools console.
 *   3. When it finishes it downloads 4cabling.csv. Load that file on the
 *      "Load supplier listings" page as "Collected from the supplier's website".
 *
 * Limits: one request at a time, two seconds apart (the delay the site's
 * robots.txt asks for), and only the listing pages robots.txt allows (`?p=`).
 * It stops at the first page that fails; nothing is retried or worked around.
 */
(async () => {
  const DELAY_MS = 2000;
  const HEADERS = [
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
  const clean = (url) => (url || '').split('?')[0];
  const cell = (value) => {
    const s = String(value ?? '');
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };

  /** The products on one listing page. */
  const read = (doc) =>
    [...doc.querySelectorAll('.product-item')].flatMap((card) => {
      const link = card.querySelector('a.product-item-link') || card.querySelector('a[href]');
      const code = (card.textContent.match(/SKU:\s*([^\s]+)/) || [])[1] || '';
      const name = (link?.textContent || '').replace(/\s+/g, ' ').trim();
      if (!code || !name) return [];
      const image = card.querySelector('img');
      return [
        {
          code,
          name,
          // The site's own range: the product page gives the brand as 4Cabling
          // and the manufacturer part number as the SKU.
          manufacturer: /^4C\s*\|/.test(name) ? '4Cabling' : '',
          image: clean(image?.getAttribute('src') || image?.getAttribute('data-src')),
          url: clean(link?.href),
        },
      ];
    });

  const base = location.origin + location.pathname;
  const products = new Map();
  let page = 1;
  let stopped = '';
  for (;;) {
    let doc = document;
    if (page > 1) {
      await sleep(DELAY_MS);
      const res = await fetch(`${base}?p=${page}`, { credentials: 'same-origin' });
      if (!res.ok) {
        stopped = `page ${page} answered ${res.status}`;
        break;
      }
      doc = new DOMParser().parseFromString(await res.text(), 'text/html');
    }
    const before = products.size;
    for (const p of read(doc)) if (!products.has(p.code)) products.set(p.code, p);
    // A page past the end repeats the last page, so it adds nothing new.
    if (products.size === before) break;
    page++;
  }

  const rows = [...products.values()].map((p) =>
    [p.code, p.name, '', p.manufacturer, p.manufacturer ? p.code : '', '', p.image, p.url]
      .map(cell)
      .join(','),
  );
  const csv = [HEADERS.join(','), ...rows].join('\n') + '\n';
  window.__collected = { csv, count: rows.length, pages: page - 1, stopped };

  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  a.download = '4cabling.csv';
  if (!window.__noDownload) a.click();
  console.log(`4Cabling: ${rows.length} products from ${page - 1} pages. ${stopped}`);
})();
