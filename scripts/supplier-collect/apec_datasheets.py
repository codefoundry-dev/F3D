#!/usr/bin/env python3
"""
Collects APEC Cables' products from the PDF datasheets on its website into a
CSV that the "Load supplier listings" page reads (FOR-413).

    pip install pypdf
    python scripts/supplier-collect/apec_datasheets.py apec.csv

The site has no product pages: each datasheet is one cable family, with a
table of one row per size and an APEC product code on each row. A product's
name is built from the family (the datasheet's title) and the row's size.

The tables differ between datasheets, so check the CSV by eye before loading
it. Datasheets the script read no rows from are listed at the end of the run:
in some the table is a picture, not text, and those products have to be added
by hand or from a file from APEC.

Limits, from the FOR-412 findings: one request at a time, a second apart, and
only the datasheets the public products page links to.
"""
import csv
import io
import re
import sys
import time
import urllib.parse
import urllib.request

from pypdf import PdfReader

BASE = "https://apeccables.com.au/"
PRODUCTS_PAGE = BASE + "products.html"
USER_AGENT = "Mozilla/5.0 (compatible; catalogue-collector/1.0)"
DELAY_SECONDS = 1.0

HEADERS = [
    "Supplier code", "Product name", "Selling unit", "Manufacturer",
    "Manufacturer part number", "Barcode", "Image URL", "Source URL",
]

# Datasheets that are reference tables, not products.
NOT_PRODUCTS = re.compile(r"recycling|general information|electrical data|^tables", re.I)

# An APEC product code: letters, three digits, then letters or digits (IVM105E,
# MVM105E035K1, VFM205E02W). A leading * marks a note in the datasheet.
CODE = re.compile(r"^\*?([A-Z]{2,5}\d{3}[A-Z0-9]*)$")
# A table row starts with the conductor size: "1.5", "*70.0", "* 2.5".
SIZE = re.compile(r"^\*?\s*(\d+(?:\.\d+)?)\b")
# A word after the size says which variant the row is: "1.5 - Earth".
VARIANT = re.compile(r"^\*?\s*\d+(?:\.\d+)?\s*-\s*([A-Za-z]+)")


def fetch(url):
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(request, timeout=40) as response:
        return response.read()


def datasheet_links():
    html = fetch(PRODUCTS_PAGE).decode("utf-8", "ignore")
    links = []
    for href in re.findall(r'href="(products/[^"]+\.pdf)"', html):
        href = href.replace("&amp;", "&")
        title = href.split("/", 1)[1][:-4]
        if href not in [l[0] for l in links] and not NOT_PRODUCTS.search(title):
            links.append((href, title))
    return links


def family_name(title):
    name = title.replace("_", "/")
    name = re.sub(r"\s+", " ", name).strip()
    return name


def read_rows(text):
    """(size, variant, code) for each product row of a datasheet."""
    rows = []
    waiting = None  # a size row whose code is on a following line
    for raw in text.splitlines():
        line = raw.strip()
        if not line:
            continue
        tokens = line.split()
        # Some datasheets print a code with a gap after its first letter: "M X016S04".
        if len(tokens) >= 2 and re.fullmatch(r"[A-Z]{1,2}", tokens[-2]):
            joined = tokens[-2] + tokens[-1]
            if CODE.match(joined):
                tokens[-2:] = [joined]
        codes = []
        while tokens and CODE.match(tokens[-1]):
            codes.insert(0, CODE.match(tokens.pop()).group(1))
        size = SIZE.match(line) if tokens else None
        if size and len(tokens) >= 3:
            variant = VARIANT.match(line)
            entry = (size.group(1), variant.group(1) if variant else "")
            if codes:
                rows.extend((entry[0], entry[1], code) for code in codes)
                waiting = None
            else:
                waiting = entry
        elif codes and not tokens and waiting:
            rows.extend((waiting[0], waiting[1], code) for code in codes)
        elif tokens:
            waiting = None
    return rows


def size_text(size):
    return (size[:-2] if size.endswith(".0") else size) + "mm²"


def main():
    out = sys.argv[1] if len(sys.argv) > 1 else "apec.csv"
    links = datasheet_links()
    print(f"apec: {len(links)} datasheets to read")

    seen = {}
    empty = []
    with open(out, "w", newline="", encoding="utf-8") as handle:
        writer = csv.writer(handle)
        writer.writerow(HEADERS)
        for href, title in links:
            time.sleep(DELAY_SECONDS)
            url = BASE + urllib.parse.quote(href)
            try:
                reader = PdfReader(io.BytesIO(fetch(url)))
                text = "\n".join(page.extract_text() or "" for page in reader.pages)
            except Exception as error:  # a datasheet that cannot be read is reported
                empty.append(f"{title} ({error})")
                continue
            rows = read_rows(text)
            if not rows:
                empty.append(title)
                continue
            family = family_name(title)
            for size, variant, code in rows:
                if code in seen:
                    continue
                name = f"{family} {size_text(size)}" + (f" {variant}" if variant else "")
                seen[code] = name
                writer.writerow([code, name, "", "APEC Cables", code, "", "", url])

    print(f"apec: {len(seen)} products. Wrote {out}")
    if empty:
        print("No product rows read from:")
        for title in empty:
            print(f"  {title}")


if __name__ == "__main__":
    main()
