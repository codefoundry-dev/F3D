# Client call: Ayo × JD, 19 Nov 2026: pre-launch scope

Checked against the code on `dev` on 2026-12-01. The goal was to define what ships before the
**February launch** and to change the go-to-market approach.

## Already done (or nearly)

| Meeting item                                                    | What exists in the code                                                                                                                                                                                 |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Invoice export to CSV                                           | `GET /invoices/export/:format` exports CSV, XLSX or PDF, one invoice or many, one row per invoice line, with the reviewer's cost code and GL account (FOR-295). It can already be imported into an ERP. |
| Audit trail (history, versioning)                               | PO activity history (FOR-353), invoice History tab (FOR-294), bulk-order Change and Drawdown history, Super Admin Action Log. The data exists. The ask is to make it easier to find.                    |
| Project financials (planned / committed / invoiced / remaining) | `ProjectFinancialsTab.tsx` shows all four cards on each project.                                                                                                                                        |
| Approval routing by role, with limits                           | Approval caps per role and custom role (FOR-286, FOR-252/253), Approver Pool and Nomination for POs and invoices (FOR-301..309), MR approver routing (FOR-347).                                         |
| Non-generic emails                                              | Branded emails with the sender's logo (FOR-288) and client-format RFQ/MR emails.                                                                                                                        |

## Exists but needs more work

| Item                                                   | Gap                                                                                                                                                                                                                                                                                                                                                              |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Invoice export workflow                                | The client wants Approved → **Ready for export** → imported into their ERP. Invoice statuses are only `PENDING / APPROVED / DISPUTED / PAID / REJECTED`. There is no ready-for-export or exported state and no `exportedAt`, so the same invoice can be exported twice. The CSV is not set up for a specific ERP yet; that waits on the client's sample layouts. |
| Approval scenarios                                     | Missing: an **if/then rule builder** ("$10k+ needs **N** approvals"), multi-step or parallel approval (today one approver from a pool signs off), routing to a **named person**, and **project-specific** rules. Backlog FOR-310..343 (no engine yet, FOR-314 is the foundation). FOR-328 (PO-change spend hole) is a live bug in that scope.                    |
| Dashboard financials                                   | Only on the project tab, not the main dashboard. Calculated in the browser because the backend's `usedBudget` is hardcoded to 0. "Invoiced" counts every invoice that isn't rejected, but the client said approved only. Planned budget is typed in only and can't be **derived from the BOM**. The Remaining formula (planned − committed) needs confirming.    |
| Audit trail visibility                                 | UX only: a clearer entry point, and possibly a company-wide audit view or export for accounting.                                                                                                                                                                                                                                                                 |
| Modularity (invoice reconciliation as its own product) | Partly true: invoices have their own backend module and their own `invoice-shared` package. A real standalone product needs its own auth and tenant entry point. Post-launch.                                                                                                                                                                                    |

## New, not started

| Item                                                                   | Notes                                                                                                                                                                                                                                       |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Supplier directory import                                              | Vendors can only be added one at a time (invite, one-off or promote). Reuse the catalogue upload wizard with duplicate detection, and Gemini doc-intelligence for the AI-assisted column mapping. **Blocked on the client's sample files.** |
| Equipment rental                                                       | Nothing exists apart from an "Equipment" vendor category label. Needs schema work (item type, rental vs purchase, rate unit per day/week, rental period) carried through RFQ, quote and PO lines. The largest new item.                     |
| Interactive landing-page demo                                          | Assigned to Jesse. The 26 Nov walkthrough clips could seed the script.                                                                                                                                                                      |
| Website redesign (outcome-led copy, case studies, blog, trust signals) | Owned by the client and a designer.                                                                                                                                                                                                         |
| AI error-fixing agent ("try again" pop-ups)                            | Owned by JD, outside this repo.                                                                                                                                                                                                             |

## Suggested launch priorities

1. Supplier import and equipment rental (new, and enterprise sign-up depends on them)
2. Approval rule builder (the biggest gap; the backlog exists)
3. Invoice "Ready for export" state and the financials fixes (small, contained)
4. Audit trail visibility (UX polish)

**Blocked on the client:** sample supplier directory files and the export layouts they want.
