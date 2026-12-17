# Supplier websites: which ones can be collected from (FOR-412)

Checked on 2026-12-11 against the list of nine supplier websites Ayo sent. This is the Week 1
investigation from Decision 21 in [phase-3-decisions.md](phase-3-decisions.md). Terms are defined in
[CONTEXT.md](../../CONTEXT.md).

## Result

| Supplier             | Finding                                         | Collect from the website?        | File needed from Ayo?            |
| -------------------- | ----------------------------------------------- | -------------------------------- | -------------------------------- |
| Sparky Direct        | Open to collection                              | Yes                              | No                               |
| Uniquip              | Open to collection                              | Yes                              | No                               |
| WAGO                 | Open to collection                              | Yes                              | No                               |
| APEC Cables          | Open; product data is in PDF datasheets         | Yes, from the datasheets         | For prices and drum lengths only |
| City Electric Supply | Banned by the site's terms                      | No                               | Yes                              |
| Lawrence & Hanson    | Behind a trade login, and banned by terms       | No                               | Yes                              |
| Blackwoods           | Blocks non-browser clients, and banned by terms | No                               | Yes                              |
| Middy's              | Blocked, in a browser as well                   | No                               | Yes                              |
| 4Cabling             | Blocks non-browser clients; open in a browser   | Yes, with a browser (Ayo agreed) | No                               |

Five sites can be collected from: three are open websites, APEC Cables is open through its PDF
datasheets, and Ayo agreed on 2026-12-11 to 4Cabling being collected with a browser. Four need a
product file.

## How each site was checked

Each site was first requested with a plain HTTP client that named itself as a research client, not
as a browser. For each one we read `robots.txt`, the home page, the sitemap, one product page where
one was reachable, and the website terms of use where one was found.

The three sites that refused that client (Blackwoods, Middy's, 4Cabling) and Sparky Direct's terms
page were then opened in an ordinary Chrome browser, as a person would, to read the terms and see
what the pages hold. Nothing was done to get past a login, and no check was filled in by hand. Our
requests came from outside Australia.

Two limits on these findings:

- The terms pages were searched for clauses on copying and automated collection. This is not a legal
  review.
- A site that refuses a plain client but opens in a browser still counts as blocked under Decision
  21: collecting from it means running a browser to get past the site's check, which needs Ayo's
  written agreement.

## Open to collection

### Sparky Direct (sparkydirect.com.au)

- `robots.txt` allows product pages and publishes a sitemap of about 9,000 pages, most of them
  products.
- A product page carries structured product data. Fields seen: name, brand, SKU, model number,
  barcode (13 digits), pictures, category, weight and package size. Prices are published.
- No separate unit field was seen. The unit would have to be read from the name.
- Sparky Direct is an online retailer of many brands, so its pages give manufacturer part numbers
  and barcodes for brands such as Clipsal and NLS.
- The "Website Terms of Use" page is empty, in a browser as well: it shows the site header and
  footer and no terms. The only statement found is the footer line that all content is copyright. So
  there is no stated ban on automated collection.
- In the browser the site once showed an automatic visitor check before the page loaded. The plain
  client was not checked. A collector should go slowly and expect that check to appear.
- Update, 13 December: the collection stopped at 3,181 of about 7,350 products. After about 4,000
  page requests in one evening, at one every 1.5 seconds, the site began answering "429 Too Many
  Requests". It still did so the next day at one request every 4 seconds. We stopped there. The
  3,181 products are kept for loading. **To do: ask Ayo for a Sparky Direct product file for the
  rest.** A file would also give selling units, which the website does not.

### Uniquip (uniquip.net.au)

- `robots.txt` allows product pages. The sitemap lists 616 products.
- Fields seen: name, part code (SKU), picture, price before GST.
- Not available: barcode, a separate manufacturer (the range is Uniquip's own brand), a unit field.
- No website terms of use page was found on the site.

### WAGO (wago.com/au)

- `robots.txt` allows product pages and blocks only search, filters and account paths. The
  Australian product sitemap lists 28,505 products. Ayo's link pointed at one category (PLCs and
  controllers); the whole range is open in the same way.
- Fields seen: name, item number (WAGO's own part number), barcode (13 digits), brand, picture, long
  description.
- Not seen on the sample page: unit or pack size. Price was not checked.
- The website terms of use cover registered users and copyright. No clause on automated collection
  was found.

### APEC Cables (apeccables.com.au)

- A small static site with no `robots.txt` and no terms of use page.
- There are no product pages. The products page links to about 45 PDF datasheets, one per cable
  family. Three were read in full.
- Each datasheet is one page of readable text with a table of one row per cable size. Every row has
  an APEC product code, for example `IVM105` for 1.5 mm² single core building wire. That is roughly
  400 to 600 products across the site.
- Fields available: product code, conductor size, insulation and sheath thickness, diameter, mass
  per 100 m, and for the family the cable type, voltage rating, standard and colours.
- Not available: a product name per row (it has to be built from the family title and the size), a
  code for each colour on most rows, drum or coil lengths, barcodes, prices, and a picture per
  product.
- The tables differ between datasheets and some rows wrap onto two lines, so each layout needs its
  own reading rules and the result needs a check by eye.
- A file from APEC is still the only source for prices and drum lengths.

## Not open to collection

### City Electric Supply (cityelectricsupply.com.au)

- The pages load without a login, and `robots.txt` allows the category pages. Product pages show
  name, brand and part number. Price and stock need a sign-in.
- The website terms of use allow reading and temporary download "for the purpose of your own
  personal use of the site and for non-commercial purposes", and then say: "You may not otherwise
  copy, store, reproduce, transmit, publish, redistribute or exploit the contents of our site in any
  way."
- Building our catalogue from the site is storing its contents for a commercial purpose. Finding:
  banned by the site's terms.

### Lawrence & Hanson (lh.com.au)

- The public site is a marketing site. Its sitemap has 60 product category pages and no individual
  products. The catalogue itself is in eBranch, which needs a trade login.
- The website terms of use forbid obtaining material "through any means not intentionally made
  available or provided for through the Websites, via its normal functionality" and copying any part
  of the content without written permission.
- Finding: behind a trade login, and banned by the site's terms.

### Blackwoods (blackwoods.com.au)

- The plain client was refused on every request, including `robots.txt`, with "Access Denied" from
  the site's protection service. In a browser the site opens normally.
- `robots.txt` allows category and product pages and names a sitemap.
- Fields seen on a category page: name, Blackwoods number, manufacturer part number, brand and a
  UNSPSC class code. Price and availability need a login.
- The terms of use say "no material on this site may in any form or by any means be copied,
  reproduced, adapted, uploaded, posted, transmitted, stored in a retrieval system or distributed in
  any way without the prior written permission of the copyright owner", and that use of the material
  "on any other website or networked computer environment is prohibited."
- Finding: blocks non-browser clients, and banned by the site's terms.

### Middy's (middys.com.au)

- Every request, including `robots.txt`, was refused with "Request is not authorised." The same
  happened in a browser.
- Our requests came from outside Australia, so the site may be limited to Australian visitors. That
  was not confirmed. Someone in Australia should open the site once to check.
- Finding: blocked. The terms and the product pages could not be read.

### 4Cabling (4cabling.com.au)

- `robots.txt` is readable and allows crawling with a two-second delay. The pages and the sitemap
  refuse a plain client with a visitor check. In a browser the check passes by itself after a few
  seconds and the site opens.
- The electrical section lists 608 products. Fields seen: name, SKU, brand, manufacturer part
  number, picture and price. No barcode was seen. Most of the range is 4Cabling's own brand.
- No website terms of use page was found. The footer links to privacy, returns and warranty pages,
  and one terms document in PDF that was not read.
- Finding: blocks non-browser clients. Nothing found in writing forbids collection.
- **Ayo agreed on 2026-12-11** to this site being collected with a browser. The agreement was given
  to the team in conversation; the message below asks him to confirm it in writing, as Decision 21
  requires.

## What Ayo needs to do

Ask these four suppliers for a product file, with prices if they will give them: Lawrence & Hanson,
Blackwoods, City Electric Supply and Middy's.

Ask APEC Cables for a price list with drum lengths. We can build APEC's product list from its
datasheets, so this one does not hold anything up.

The file is most useful with these columns: the supplier's product code, product name, manufacturer,
manufacturer part number, barcode, selling unit, pack quantity, price, and a picture link if they
have one. CSV or Excel is fine.

Blackwoods and City Electric Supply open without a login, but their terms forbid copying or storing
the content. We do not recommend collecting either without the supplier's permission.

## Message to Ayo

> Hi Ayo,
>
> Thanks for the supplier list. We checked all nine websites.
>
> We can collect product data from five of them: Sparky Direct, Uniquip, WAGO, 4Cabling and APEC
> Cables. We are starting on those now.
>
> We cannot collect from the other four, so we need a product file from each:
>
> - Lawrence & Hanson: the catalogue is behind the eBranch trade login, and the site's terms forbid
>   copying.
> - City Electric Supply and Blackwoods: the sites' terms forbid copying or storing their content.
> - Middy's: the site refused every request we made, in a browser as well. We were outside
>   Australia, so it may only open there.
>
> Could you ask each of them for a product file, with trade prices if they will share them? CSV or
> Excel works. The columns we need are: their product code, product name, manufacturer, manufacturer
> part number, barcode, selling unit, pack quantity (for example 100 m per drum), price, and a
> picture link if they have one.
>
> For APEC Cables we can build the product list from the datasheets on their site, but those have no
> prices or drum lengths. If APEC will share a price list that shows drum lengths, that would fill
> the gap.
>
> The files take time on the suppliers' side, so the sooner the requests go out the better.
>
> One thing to confirm in writing: 4Cabling's site blocks automated access unless it comes from a
> browser. You agreed that we can collect it with a browser. A one-line reply to confirm is enough.

## What this means for FOR-413

- Start the website collection with Sparky Direct, Uniquip and WAGO, then 4Cabling with a browser at
  the two-second delay its `robots.txt` asks for. APEC Cables is a separate job: reading tables out
  of about 45 PDFs.
- Sparky Direct and WAGO give barcodes and manufacturer part numbers, which are the strongest keys
  for matching listings across suppliers (FOR-414).
- None of the five sources gives the selling unit or Pack Quantity as its own field. Both will have
  to be read from the product name or left empty.
- The file import has to be ready for the four suppliers above. Their files may arrive after the
  team's break (21 December to 3 January).
