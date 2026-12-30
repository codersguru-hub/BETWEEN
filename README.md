# BETWEEN

**Three travelers can trade sold-out tickets even when no two can swap.**

Ahmed’s daughter goes on stage at 19:00. His shuttle arrives at 22:00. How can a bus that arrives at 20:00 get him there by 18:00?

Each carrier controls its own tickets. With your permission, their agents share signed offers. One “no” stops the entire exchange.

[Try the guided demo](https://between.xpworx.com/) · [Run locally](#run-locally) · [Read the exchange rules](SPEC.md)

## Try the exchange

Start at [Dusk Shuttle](https://between.xpworx.com/) as Ahmed. The guided demo runs in one tab without an account or API key.

1. **Try a two-person swap.** Select **Check Pine Rail** and **Allow read**. Sara’s train arrives in time for Ahmed, but it leaves before she can get away. His shuttle arrives 90 minutes too late for her.
2. **Bring in the bus.** Select **Use demo link**, then **Connect carrier** and **Allow read**. The bus arrives at 20:00. Too late for Ahmed, too. So why does it help?
3. **Change one minute.** Choose **Try 17:59**. The train misses Ahmed’s deadline. Choose **Add one minute**. At 18:00 all three trips fit.
4. **Test a refusal.** Choose **Review exchange**, select **Test a refusal from the coach company** and confirm. Tide Coach declines. Everyone keeps their original ticket.
5. **Verify the trade.** Choose **Review again** and confirm with the refusal box clear. Open Ahmed’s record, reload it and choose **Back to exchange**. Repeat for Sara and Youssef. Compare the exchange number across all three sites.

Sara can take Youssef’s bus. Youssef can take Ahmed’s shuttle. That frees the train for Ahmed.

Every trip is still sold out. Ahmed arrives an hour early thanks to a bus he never rides.

## Run locally

Use Node.js 22.13 or newer with its built-in SQLite module and a recent Chrome or Edge browser. No package installation is needed.

```sh
git clone https://github.com/codersguru-hub/BETWEEN.git
cd BETWEEN
node server.mjs
```

Open [Dusk Shuttle](http://shuttle.localhost:4171/) and follow the steps above. **Use demo link** selects the right invitation for your environment.

| Carrier | Local address | Role after the exchange |
| --- | --- | --- |
| Dusk Shuttle | [shuttle.localhost:4171](http://shuttle.localhost:4171/) | Coordinates the decision and issues Youssef’s shuttle ticket |
| Pine Rail | [rail.localhost:4172](http://rail.localhost:4172/) | Issues Ahmed’s train ticket |
| Tide Coach | [coach.localhost:4173](http://coach.localhost:4173/) | Issues Sara’s bus ticket |

If a port is busy, set `BETWEEN_PORT` to the first of three free consecutive ports before starting the server. For example, `4811` selects ports 4811–4813. Use the address printed at startup. If local hostnames do not resolve, run `node server.mjs --ip` to use loopback addresses.

Keep the same origins while an exchange is pending. The ignored `.state/` directory holds the three databases, including private signing keys. Keep it private.

## What the agents do

Each site publishes an agent network. With the rider’s permission, the shuttle agent requests signed offers through read-only actions on the other sites. Pine Rail is linked at startup. The third carrier is discovered from the supplied URL.

The guided path scripts tool selection through the browser runtime. To try the optional model-backed chat, connect a provider in **AI model settings**. With all three offers visible, ask “I need to arrive by 5:59 PM.” Check that the deadline changes to 17:59.

The application checks the travel constraints in code. Ahmed must confirm the trade. The carriers then vote on the same plan and record one decision using two-phase commit. The tickets move on screen only after the receipts and fresh inventory reads agree.

## Scope and source

All bookings are synthetic. One Node.js process hosts three origins with separate SQLite databases. A link lets the browser request an offer. Only the three preconfigured carriers can settle an exchange. A prepared seat can remain on hold until a disconnected carrier receives the decision.

| Start here | What to inspect |
| --- | --- |
| [Matching](web/match.js) | Which combinations satisfy the riders’ times, date, route and fare |
| [Networks](networks.mjs) and [guided search](web/guided.js) | Agent tools, link resolution, read consent and signed offers |
| [Carrier logic](carrier.mjs) and [server](server.mjs) | Reservations, votes, durable decisions and recovery |
| [Exchange tests](tests/exchange.test.mjs) | Refusal, concurrent trades, duplicate delivery and restart recovery |

Run the full test suite from the repository root in a second terminal.

```sh
node --test "tests/*.test.mjs"
```

## License and attribution

BETWEEN is licensed under the [Apache License, Version 2.0](LICENSE).

The [browser runtime](runtime/README.md) and [action bridge](web/bridge/action-bridge.html) are unchanged copies from the [Open Agentic Web toolkit](https://github.com/cognizant-ai-labs/agentic-web/tree/b747a436d67a61ba09849e582977e732480575fd/skills/agentify-website). The [runtime license](runtime/LICENSE.txt) and upstream notes are included.

The runtime bundle includes [js-sha256 0.11.1](https://github.com/emn178/js-sha256/tree/v0.11.1) under its [MIT license](licenses/js-sha256-MIT.txt).
