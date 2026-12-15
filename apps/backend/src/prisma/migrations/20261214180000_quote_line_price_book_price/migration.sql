-- FOR-423: the Price Book price a quote line started from, per the RFQ line unit.
ALTER TABLE "quote_response_line_items" ADD COLUMN "price_book_price" DECIMAL(18,4);
