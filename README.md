# SiteFlow Reconcile

**Would you resend a $2,500 invoice if the accounting system stopped replying?**

I built SiteFlow Reconcile so a construction accountant can check what the ERP saved before sending an invoice again.

**[Watch the demo](docs/media/SiteFlow-Text-Only.mp4?raw=true)** · 1 min 28 sec, silent with English captions

**[Read the case study](docs/SiteFlow-Case-Study.pdf)** · 12-page PDF, with public research on pages 3–5

[![A clerk checks INV-4100, finds an unposted match and resumes the batch without resending the invoice.](docs/media/recovery.gif)](docs/media/SiteFlow-Text-Only.mp4)

## What changed my design

A [construction controller](https://cafe.cfma.org/discussion/ap-automation-with-stampli-experience) described gaps in the checks for failed imports and duplicate bills. Then I found a detail in [Agave’s Procore to Foundation guide](https://sync-docs.agaveapi.com/docs/procore-and-foundation/ap-invoices) that changed how I approached retries. Exported invoices arrive **unposted**. A clerk looking only at posted bills could miss an invoice that already exists.

That’s why the review screen shows the approved invoice beside the accounting record before offering a next step.

## Why one batch needed 20 more sends and another needed 21

Each simulation stopped at invoice 80 of 100. The clerk had 79 confirmations.

| Interruption | What the clerk learned | Next action |
| --- | --- | --- |
| Lost reply | Invoice 80 was already saved and matched the purchase order. | Link it and send **20**. |
| Missing expense account | The ERP rejected invoice 80 before saving it. | Fix the mapping, verify the invoice is absent and send **21**. |
| ERP offline | The clerk couldn’t verify the last write. | Send **0** until the check succeeds. |

The [lost-reply event log](docs/recovery-trace.csv) shows the moment SiteFlow linked INV-4100 without resending it. The final SQL check found **100 matches, zero duplicates and a $0 difference**.

## What the total missed

A [Sage user](https://communityhub.sage.com/us/sage_construction_and_real_estate/f/sage-300-construction-and-real-estate/252061/details-by-cost-code) struggled to find miscoded bills. I recreated that problem with a batch that balanced at **$711,032.70** in both systems. Only 99 invoices matched. The purchase order specified cost code `03-30`, but the ERP held `03-10`.

[See the mismatched invoice](docs/images/wrong.jpg) · [Inspect the SQL](lib/audit.sql) · [Review the 14 tests and rollout plan](docs/QA.md)

## Run locally

Use **Node.js 24**. Both HTTP services and SQLite databases run locally with built-in modules.

```sh
npm start
```

Open [127.0.0.1:4317](http://127.0.0.1:4317/). A fresh workspace opens with **Lost confirmation**.

1. Select **Flagged → Check ERP** and compare INV-4100 with the unposted record.
2. Choose **Confirm & resume → View results**. Find the CSV under **Activity → Export CSV**.
3. Select **New batch → Wrong cost code** to try the balanced-total case.

Run `npm test` in a second terminal. The [tests](test/flow.test.js) use temporary databases. The [workflow](lib/flow.js) saves each attempt before sending, and the [ERP simulator](lib/erp.js) can drop a reply after saving an invoice.

## What I’d validate next

[Agave already groups errors and supports resync](https://sync-docs.agaveapi.com/docs/procore-basics/errors). I’d test whether the side-by-side comparison helps clerks choose the right first action faster, without increasing duplicate submissions.

This independent prototype uses synthetic invoices. It has no live ERP connection and cannot post invoices or move money. The research draws on public reports. I haven’t interviewed operators yet.
