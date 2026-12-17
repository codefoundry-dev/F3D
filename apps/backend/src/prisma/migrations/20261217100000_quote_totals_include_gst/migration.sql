-- FOR-423: quotes were saved without the GST the vendor had entered, so the buyer's
-- "Total with Taxes" was too low. New quotes are saved with it; this brings the
-- quotes saved earlier onto the same basis, so old and new can be compared.
--
-- Data only. Touches just the lines whose saved total is exactly the amount after
-- discount and before GST, so a line that already includes GST is left alone and
-- running it again changes nothing.
WITH priced AS (
  SELECT
    li.id,
    li.quote_response_id,
    li.line_total AS old_total,
    COALESCE(li.tax, q.bulk_tax, 0) AS gst,
    li.quoted_quantity * li.unit_price
      - CASE li.discount_type
          WHEN 'PERCENT' THEN li.quoted_quantity * li.unit_price * COALESCE(li.discount, 0) / 100
          WHEN 'AMOUNT' THEN COALESCE(li.discount, 0)
          ELSE 0
        END AS net
  FROM quote_response_line_items li
  JOIN quote_responses q ON q.id = li.quote_response_id
  WHERE NOT li.tax_included
),
corrected AS (
  UPDATE quote_response_line_items li
  SET line_total = ROUND(p.net * (1 + p.gst / 100), 4)
  FROM priced p
  WHERE p.id = li.id
    AND p.gst > 0
    AND p.net <> 0
    AND ABS(p.old_total - p.net) < 0.0001
  RETURNING p.quote_response_id, li.line_total - p.old_total AS added
)
UPDATE quote_responses q
SET total_cost = q.total_cost + c.added
FROM (SELECT quote_response_id, SUM(added) AS added FROM corrected GROUP BY 1) c
WHERE c.quote_response_id = q.id;
