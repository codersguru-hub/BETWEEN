# BETWEEN exchange rules

> Everyone was holding what someone else needed. Nobody could let go first.

Three travelers can trade sold-out tickets even when no two can swap. The [demo](README.md) uses synthetic tickets and writes the results to three separate SQLite inventories.

## One journey, three origins

Start on carrier A's ticket page as Ahmed. A coordinates settlement and keeps the durable exchange decision. Each carrier has its own origin, agent manifest, browser network, ticket store and service. The local launcher runs three HTTP listeners in one process. The hosted demo uses three distinct HTTPS origins.

All three trips have the same origin, destination, service date and fare. Each seat has one owner. Times are local.

| Carrier | Current owner | Trip | Owner's condition for a replacement | Only qualifying trip |
|---|---|---|---|---|
| A · Shuttle | Ahmed | 20:00–22:00 | Arrive by 18:30 | B · Rail |
| B · Rail | Sara | 16:00–18:00 | Depart at or after 17:00 and arrive by 20:30 | C · Coach |
| C · Coach | Youssef | 18:00–20:00 | Depart at or after 19:00 | A · Shuttle |

Each carrier stores its own rider's conditional offer. Sara and Youssef have already authorized one matching exchange in each synthetic trip. Ahmed reviews his exact replacement before confirming. The carriers exchange opaque rider references, trip terms, offer IDs and versions. The fixed service day is a demo fixture. Enforcing real offer expiry and departure cutoffs is a requirement before any real-world use.

For each rider, draw an edge to each other eligible ticket. Check the conditions from live records. No reciprocal edge exists in any pair. The only cycle is A → B → C → A. After settlement A serves Youssef, B serves Ahmed and C serves Sara. All three departures remain sold out.

## Consent and discovery in one tab

1. A is the entry page. With A and B connected, the page shows **No swap with two carriers.** C remains unbound until the rider supplies a link.
2. The rider pastes C’s agent network URL or chooses **Use demo link**. A uses an open discovery policy and the runtime’s `third_carrier` link slot. C is absent from A's published network and initial bindings. A declined or unreachable link leaves the tickets unchanged. Forget the saved C binding on reset.
3. A requests read-only offers from B and C in separate browser turns. The named `sly_data` fields carry the demo reference downstream and a signed offer back upstream. Verify each response and save it by issuer before starting the next turn. Deterministic code checks the exact offer IDs, versions and constraints. The guided mode scripts tool selection. The optional live assistant can extract an arrival deadline.
4. Show one local review dialog on A with Ahmed's current ticket, replacement, fare, participants and conditional release. Register `confirm_exchange` as a local irreversible action. Cancel makes no change. Keep partner-contact permissions separate from this one ticket confirmation.
5. A's service coordinates the approved plan. Each carrier evaluates and fulfills its own mandate. Partner bridges expose only reads. The three issuers publish keys and use pinned keys to verify signed offers, votes, decisions and receipts. The demo launcher provisions trust in advance. An open discovery policy alone never grants authority over tickets.

The browser sends one confirmed proposal to A. The server coordinates votes and retries even if the rider closes the tab.

## One decision for three inventories

Use application-level two-phase commit. A assigns a stable exchange ID before showing the review and keeps it available after approval across reloads. Bind approval to that ID and exact plan. A persists its reservation, plan, offer versions and a 15-second voting deadline before requesting votes. Reject a different plan under the same ID.

| Phase | Required behavior |
|---|---|
| Prepare | B and C check ownership, route, date, time, fare, consent, versions and the voting deadline. In one local transaction reserve the ticket exclusively and stage its new assignment before voting yes. Keep the original record. A yes vote binds that carrier to the final decision. |
| Decide | Commit only with A's own reservation and both remote yes votes for the same plan before the deadline. Record the decision and update A's ticket atomically. A refusal, failed vote request or timeout causes abort. |
| Apply | Each carrier reads the decision and atomically applies its prepared assignment or releases its hold. Deduplicate by exchange ID. A prepared carrier must never release on a local timeout alone. |
| Recover | If the outcome is unknown, display **Checking all three tickets.** Read status using the original ID. Close an unreceived ID before reporting a non-start. Never resubmit an uncertain write from the browser. After restart the coordinator resolves pending exchanges and retries the original decision. |

On abort, all original tickets remain assigned. On commit, all three replacement rights are backed by durable reservations. Until resolved, block conflicting use of a reserved seat. A disconnected carrier may have to wait to verify a ticket. This design assumes durable storage, a trusted coordinator and eventual reconnection. It cannot promise instant boarding during a permanent outage.

## Verification

The interface keeps the original tickets visible until A’s decision, both partner receipts and fresh inventory reads agree. A successful exchange rotates the three assignments together. All departures stay **SOLD OUT**. Reloading each carrier’s record must show the new owner and the same exchange number.

| Test | Acceptance condition |
|---|---|
| Remove any one carrier | No cycle, no write. |
| Change Ahmed's deadline from 17:59 to 18:00 | Only the second deadline permits the cycle. |
| Cancel before confirming or change an offer version before preparation | No stale approval can move a ticket. |
| C refuses the proposal | Abort releases A and B's reservations. All three originals survive. |
| Disconnect before a vote or after a durable commit | A missing vote at deadline aborts. A lost commit response recovers the same exchange. No early success. |
| Retry delivery or race two swaps for the same ticket | At most one effective reassignment per ticket version. Three distinct owners after recovery. |
| Reload all three carrier sites | Each site's own inventory verifies the final assignment. No new browser windows opened during the exchange. |

Isolate each demo session, including conformance checks. Start a new session on reset and let any unresolved exchange recover in its original session. Run the [official checker](https://github.com/cognizant-ai-labs/agentic-web/tree/main/conformance) on the exact entry URL. Verify the live model path separately from scripted tests. See the [partner interaction guide](https://github.com/cognizant-ai-labs/agentic-web/blob/main/skills/agentify-website/references/linking.md) and [runtime specification](https://github.com/cognizant-ai-labs/agentic-web/blob/main/docs/worldwide_agentic_web_mvp_spec.md).
