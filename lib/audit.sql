-- Compare the approved batch to an independent ERP read, keyed by source ID.
-- Both JSON arrays are limited to the current company and batch.
WITH
  expected AS (SELECT value AS row, value ->> 'source' AS source FROM json_each(?1)),
  actual AS (SELECT value AS row, value ->> 'source' AS source FROM json_each(?2)),
  totals AS (SELECT source, count(*) AS n FROM actual GROUP BY source),
  ids AS (SELECT source FROM expected UNION SELECT source FROM actual)
SELECT ids.source,
  CASE
    WHEN expected.row IS NULL THEN 'Unexpected'
    WHEN totals.n IS NULL THEN 'Missing'
    WHEN totals.n > 1 THEN 'Duplicate'
    WHEN expected.row ->> 'vendor' IS NOT actual.row ->> 'vendor' THEN 'Vendor'
    WHEN expected.row ->> 'invoice' IS NOT actual.row ->> 'invoice' THEN 'Invoice number'
    WHEN expected.row ->> 'project' IS NOT actual.row ->> 'project' THEN 'Project'
    WHEN expected.row ->> 'po' IS NOT actual.row ->> 'po' THEN 'Purchase order'
    WHEN expected.row ->> 'code' IS NOT actual.row ->> 'code' THEN 'Cost code'
    WHEN expected.row ->> 'gl' IS NOT actual.row ->> 'gl' THEN 'Ledger account'
    WHEN expected.row ->> 'date' IS NOT actual.row ->> 'date' THEN 'Invoice date'
    WHEN expected.row ->> 'currency' IS NOT actual.row ->> 'currency' THEN 'Currency'
    WHEN expected.row ->> 'cents' IS NOT actual.row ->> 'cents' THEN 'Amount'
    ELSE 'Match'
  END AS result
FROM ids
LEFT JOIN expected USING (source)
LEFT JOIN totals USING (source)
LEFT JOIN actual ON actual.source = ids.source AND totals.n = 1
ORDER BY ids.source;
