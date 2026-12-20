# Decision rules and verification

## Testable contract

The operator may continue only after a fresh ERP read supports the next action. Matching means one record per source ID and agreement on vendor, invoice number, project, purchase order, cost code, ledger account, date, currency and cents. The SQL returns the first field discrepancy per source. An unposted record counts as stored. Posting and payment are outside the simulation.

| Observed state | Required action | Expected result |
|---|---|---|
| Lost reply after commit | Inspect and link the existing match | 79 receipts + 1 linked + 20 sent. 100 create attempts. |
| ERP read returns HTTP 503 | Hold until access returns. Read again. | No sends during the hold. 100 create attempts after recovery. |
| Ledger mapping rejected with HTTP 422 | Restore the account, verify absence and send 21 | 101 attempts, including one rejection. 100 records. |
| Wrong code, correct total | Review the approved PO and correct the unposted entry | 99 matches become 100. One PATCH. No additional create attempt. |
| Clean import | Compare every invoice | 100 matches in 100 create attempts. |

## Observed evidence

The sample [activity CSV](recovery-trace.csv) is from the same execution as the walkthrough. The initial read found 80 matches and 20 unsent invoices. The second read verified the state immediately before resuming. The last check returned 100 unique matches with no missing, duplicate, unexpected or mismatched rows. Approved and stored totals both equalled $711,032.70. These are synthetic USD amounts.

The wrong-code run also balanced at $711,032.70 before correction. The $2,500 allocation on INV-4100 still differed from PO-7830. That is why a pass requires record-level comparison.

## Regression coverage

Run `npm test` with Node 24. The suite contains 14 tests against isolated stores, including two simultaneous resumes, stable replay IDs, changed-payload refusal, an invalid scenario, equal offsetting amounts, extra and duplicate records, CSV receipts and local asset loading.

Three review cases were added after the initial suite passed. A newer edit must survive a stale correction. Mixed issues must block an otherwise valid correction. Repeating resume after completion must recheck the ledger without sending more invoices. All three failed before the fixes and now pass.

One earlier failure came from a run identifier stored as text. A numeric SQLite binding produced a different representation from the lookup key. The stored batch ID now uses INTEGER affinity. The HTTP read-back test protects against a false empty result.

## Reproduce through the app API

Use the local URL shown by `npm start`. Send JSON for POST calls. Replace `{id}` with the returned batch ID. Each scenario creates isolated synthetic data.

| Request | Body | Inspect |
|---|---|---|
| POST /api/runs | `{"scenario":"lost"}` | `id`, `phase`, `rows[79].status`, `attempts` |
| POST /api/runs/{id}/check | `{}` | `audit.matched`, `rows[79].erp.state` |
| POST /api/runs/{id}/resume | `{}` | `audit.pass`, `attempts`, `history` |
| GET /api/runs/{id}/events.csv | | Timestamped events in UTC |
| GET /api/sql | | Actual comparison SQL |

Additional scenarios are `coding`, `outage`, `ledger` and `normal`. Their corresponding actions are `correct`, `restore`, `repair` or an automatic verification for a normal import.

## Pilot boundary

Verify connector read coverage, settling time, permissions, posting state and lookup identity before proposing any live writes. Start with a read-only comparison against the operator's current method. Measure correct first actions, time to a correct decision and unsafe retries. Stop on any unsafe resend or overwrite. No interviews or live customer tests have been run.

