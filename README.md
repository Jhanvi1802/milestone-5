# Product Pulse Workflow - Groww

An AI workflow that turns raw app-store reviews into two things a real team
would actually use: a **weekly internal product pulse** and a **reusable
customer explanation** for whichever fee users are most confused by. Both are
then logged through **approval-gated MCP tool calls** - nothing is written or
drafted until a human approves the exact payload.

**Live prototype:** https://jhanvi1802.github.io/milestone-5/  
**Repository:** https://github.com/Jhanvi1802/milestone-5
**Product:** Groww | **Corpus:** 10,832 public Google Play reviews, 13 Sep - 5 Dec 2026 (12 weeks)

---

## Contents

1. [What fee issue was identified](#1-what-fee-issue-was-identified-from-reviews)
2. [How to run](#2-how-to-run)
3. [Where MCP approval happens](#3-where-mcp-approval-happens)
4. [How the workflow works](#4-how-the-workflow-works)
5. [The data, and how it was collected](#5-the-data-and-how-it-was-collected)
6. [Deliverables map](#6-deliverables-map)
7. [Source list](#7-source-list)
8. [Known limits](#8-known-limits)

---

## 1. What fee issue was identified from reviews

**Brokerage on an equity order.**

This was derived from the corpus, not chosen in advance. Within the
"Charges & fee transparency" theme (164 substantive reviews), the specific
charges users name break down as:

| Charge named | Reviews | 1-2 star |
|---|---|---|
| **Brokerage on equity orders** | **59** | **35** |
| Account maintenance (AMC) | 9 | 5 |
| DP / demat sell charge | 5 | 4 |
| Intraday auto square-off | 4 | 4 |
| GST / STT / stamp duty | 4 | 4 |
| Mutual fund expense ratio | 2 | 2 |

Reading the actual review text, the confusion is not about the headline rate.
It is that **the total cost of an order is not visible or itemised before it
happens**. The reviews say it in their own words (verbatim, review ids in
[`data/reviews.csv`](data/reviews.csv)):

- **Not shown before confirming** - *"the per-order charges and other deductions
  are not clearly displayed. Customers should be able to see the complete
  brokerage, transaction charges, taxes, and total deductions before confirming
  every order."* (3-star, 9 Nov, `2c7dcabf`)
- **Not itemised afterwards** - *"should mention brokerage and tax charges after
  each transaction a little clearly"* (5-star, 28 Oct, `beccc5b7`)
- **Charged on the buy leg** - *"there is no brokerage on buy of shares groww is
  charging on buy of shares also"* (26 Oct)
- **Small trades feel the hit** - *"BROKERAGE OF RS.110.45 DEDUCTED OUT OF RS.230
  PROFIT"* (3-star, 18 Sep, `5ef1531e`)
- **Read as concealment** - *"They deduct small amounts from customers' accounts,
  seemingly hoping that people won't notice these minor charges."* (1-star, 8 Nov, `cd911c00`)

An honest note on what the data does **not** show: no review in this window
states outright that "Rs 20 is a flat fee". The explainer still states the
formula ("lower of Rs 20 or 0.1%, per executed order") because that is the
fact the pricing page and Groww's own help article S2 use to answer the
"why was I charged more than Rs 20?" question - but the finding itself rests on
the visibility and itemisation complaints above.

So the explainer does not describe brokerage in the abstract. It answers the
questions those reviews raise - how much, per what, on which leg, and what is
added on top - and separates **brokerage** from the **statutory bundle** (STT,
stamp duty, exchange, SEBI, GST, DP on sell) that users experience as one
unexplained number.

---

## 2. How to run

No build step and no dependencies.

**The prototype (steps 1-4, including the approval gate):**

```bash
git clone <this-repo>
cd groww-pulse
python -m http.server 8000      # then open http://localhost:8000
```

It must be served over HTTP rather than opened as a file, because the page
loads `data/corpus.js` as a script.

**The real MCP server, driven end to end:**

```bash
node mcp-server/test-client.mjs
```

This spawns `mcp-server/server.mjs` as a child process, speaks JSON-RPC to it
over stdio, and runs 27 checks - including that an **unapproved call writes
nothing**. It regenerates every artefact in `outputs/`.

**Run the server by itself** (for example to attach it to an MCP-capable client):

```bash
node mcp-server/server.mjs      # JSON-RPC 2.0 over stdio
```

### Files

| Path | What it is |
|---|---|
| `index.html`, `app.js` | the prototype UI, four workflow steps |
| `pipeline.js` | Step 1 - clustering, theme ranking, quote selection, fee detection |
| `generators.js` | Steps 2 and 3 - the pulse and the fee explainer |
| `refine.js` | live guardrails + the instruction-driven editor (offline rules, optional API-key rewrite) |
| `mcp-browser.js` | in-page MCP host, mirrors the stdio server exactly |
| `mcp-server/server.mjs` | **real MCP server**, JSON-RPC over stdio, zero dependencies |
| `mcp-server/test-client.mjs` | drives the server, 27 checks, writes `outputs/` |
| `data/reviews.csv` | 10,832 public reviews, the full corpus |
| `data/corpus.js` | the 1,328 substantive reviews the page analyses live |
| `tests/refine.test.js` | 25 checks on the guardrails and edit rules (`node tests/refine.test.js`) |
| `tools/collect_reviews.py` | re-collects the 12-week review window |
| `outputs/` | the appended doc, the structured entry, the email draft, the audit log |
| `sources.csv` | the 6 official URLs |
| `docs/screenshots/` | screenshots of the chat editor, the email draft, a blocked approval, and the published output |

---

## 3. Where MCP approval happens

Approval is enforced in **two independent places**, and both refuse by default.

### Review & refine - a chat, then approve (steps 3 and 4 on the page)

Step 3 shows the three drafts (weekly pulse, fee explainer, email) rendered as
documents, with a chat assistant beside them. You tell it what to change, as you
would in a chat, and the document updates, with an Undo link on each change.
Approval is the **last** step, so what you approve is what you reviewed.

- **Chat to edit.** Without any key, a built-in rule engine handles common
  requests offline: "make it shorter", "remove quote 2", "focus actions on
  support", "replace action 3 with ...", "simplify", "remove bullet 4", "add intro:
  ...", "to a@b.com". It says what it did, and says so honestly when it cannot map a
  request. With your own API key (the Key button; kept in the tab only, never
  saved), any free-form instruction works, and the result is held to the same
  checks as a hand edit.
- **Or edit by hand.** "Edit text" swaps the rendered document for the raw text.
  Undo, Redo and Reset-to-generated are on every document.
- **Live checks** enforce the brief and block approval while any fails:
  pulse <= 250 words, exactly 3 quotes and 3 actions, all four sections;
  **every quote must still appear word for word in the 10,832 real reviews**
  (an invented or altered quote is caught); explainer <= 6 bullets, exactly
  2 `https` source links, a "Last checked" date, no advice wording; email
  subject in the required format and valid recipients.
- Editing after a publish shows a banner asking you to approve again, so the
  logged version can never differ from what you reviewed.

### In the prototype - step 4, Approve

A plain-language summary of both tool calls, plus their **full JSON payload**, is
shown before anything runs. The Approve button stays disabled until you have:

1. ticked *"I have reviewed the drafts above"*, and
2. entered a name, which is recorded in the audit log

There is also a **"Test the safety gate"** button. It issues both calls with
the `approved` flag missing. Both are refused, nothing is written, and the
rejections appear in the audit log. The gate is demonstrable, not asserted.

### In the MCP server - `mcp-server/server.mjs`

The server does not trust its caller. Every tool begins with:

```js
function requireApproval(name, args) {
  if (args?.approved !== true) {
    audit('rejected_unapproved', { tool: name });
    return { isError: true, content: [{ type: 'text',
      text: `Refused: ${name} was called without approval. Nothing was written.` }] };
  }
  return null;
}
```

`approved: true` is in the `required` array of both input schemas, so the
requirement is visible to any MCP client through `tools/list`. A tool that can
be called without approval is not gated, it is merely polite - so the UI
collects the approval and the server enforces it.

### Attaching it to a real MCP client

The server is a standard stdio MCP server, so any MCP-capable client can load
it. For a client that reads a JSON config, the entry is:

```json
{
  "mcpServers": {
    "groww-product-pulse": {
      "command": "node",
      "args": ["<absolute-path-to-repo>/mcp-server/server.mjs"]
    }
  }
}
```

Once attached, `tools/list` returns both tools with their schemas, and
`approved` appears in each `required` array - so the client can see the
approval requirement before calling anything.

To watch the raw protocol instead, `node mcp-server/test-client.mjs` runs a
full handshake, discovery and both gated calls over actual stdio.

### What is and is not MCP here

Being exact, because it matters:

- **`mcp-server/server.mjs` is a real MCP server.** JSON-RPC 2.0 over stdio,
  implementing `initialize`, `tools/list`, `tools/call` and `ping`. It is
  protocol-compliant and driven over real stdio by the test client.
- **The hosted prototype does not speak MCP over the wire.** A static page
  cannot spawn a stdio process, so `mcp-browser.js` mirrors the same two tools,
  the same input schemas and the same approval rule in-page. That is the
  brief's third option - a simulated approval step - implemented so the gate is
  enforced in code rather than by disabling a button.

The brief allows any of three approaches and asks only that an approval step
precede any action. The hosted page meets that; the stdio server goes past it.

### The two tools

| Tool | Does | Never does |
|---|---|---|
| `append_to_doc` | appends the weekly entry to `outputs/product-pulse-doc.md` and writes `outputs/doc-entry.json` with the six fields the brief specifies | - |
| `create_email_draft` | writes `outputs/email-draft.txt`, headed `STATUS: DRAFT - NOT SENT` | **sends email** |

Every call, approved or refused, is appended to `outputs/mcp-audit.log` with a
timestamp and the approver's name.

---

## 4. How the workflow works

```
data/corpus.js  (1,328 substantive reviews, from 10,832)
      |
  Step 1  pipeline.js
      |     cluster into <= 5 themes     -> rank -> take top 3
      |     pick 3 verbatim quotes       -> one per top theme: negative, a strong theme match,
      |                                     most upvoted; the charges quote prefers reviews
      |                                     that call the charges confusing or hidden
      |     count named charges          -> the leading fee confusion
      |
  Step 2  generators.js  weekly pulse, <= 250 words
  Step 3  generators.js  fee explainer, <= 6 bullets, 2 official links, "Last checked"
      |
  Review & refine   chat + live checks   <-- a human edits; checks must pass
      |
  Publish  approval gate  <-- a human approves the exact payloads here
      |
      +-- append_to_doc        -> product-pulse-doc.md + doc-entry.json
      +-- create_email_draft   -> email-draft.txt   (never sent)
```

### Clustering

Five themes, each defined by word-boundary regular expressions. Each review is
assigned to the theme matching the **most** patterns, and the matched patterns
are kept on the record so any count can be traced back to the reviews behind it.

Word boundaries matter here. An earlier substring version matched `"fee"` inside
**"feedback"**, which pulled order-failure reviews into the charges theme and
changed the ranking. The patterns are anchored for that reason.

### Theme ranking (current corpus)

| # | Theme | Reviews | 1-2 star |
|---|---|---|---|
| 1 | App reliability & order execution | 179 | 65% |
| 2 | Charges & fee transparency | 164 | 66% |
| 3 | Support unresponsive | 135 | 81% |
| 4 | Money movement delays | 61 | 62% |
| 5 | Account opening & KYC | 30 | 80% |

The pulse's key observation leans on the third column rather than the second:
*support* is only the third-largest theme but has by far the worst negative
rate, which volume alone would hide.

---

## 5. The data, and how it was collected

- **Source:** public Google Play reviews for Groww, package `com.nextbillion.groww`
- **Collected:** 6 Dec 2026 with [`tools/collect_reviews.py`](tools/collect_reviews.py), paging the newest-first review feed to the 12-week boundary
- **Window:** 13 Sep 2026 - 5 Dec 2026, **12 weeks** (the brief asks for 8-12)
- **Volume:** 10,832 reviews, de-duplicated by review id
- **Rating mix:** 1-star 1,086 | 2-star 153 | 3-star 262 | 4-star 884 | 5-star 8,447

**Why only 1,328 are analysed.** The median review is **9 characters** long -
overwhelmingly "Good", "Nice", "Best app". Reviews under 60 characters cannot
carry a theme, so the analysis runs on the 1,328 substantive ones. The full
10,832 remain in `data/reviews.csv` so the filter can be checked or changed.

**Reviewer names are not carried.** The reviews are public, but a name adds
nothing to the analysis. Each row keeps a stable pseudonymous `author_ref` so
rows stay traceable without carrying an identity. Quotes are attributed by
date, rating and review id.

Quotes are reproduced **verbatim**, including spelling and grammar as written.
Nothing in this repository is a synthesised or illustrative review.

---

## 6. Deliverables map

| Asked for | Where it is |
|---|---|
| Working prototype link | GitHub Pages, see the submission form |
| Weekly product pulse (MD) | [`outputs/weekly-pulse.md`](outputs/weekly-pulse.md) |
| Notes/Doc snippet showing appended entry | [`outputs/product-pulse-doc.md`](outputs/product-pulse-doc.md) and [`outputs/doc-entry.json`](outputs/doc-entry.json) |
| Email draft text | [`outputs/email-draft.txt`](outputs/email-draft.txt) |
| Email draft screenshot + UI screenshots | [`docs/screenshots/`](docs/screenshots/) |
| Reviews CSV sample | [`data/reviews.csv`](data/reviews.csv) |
| Source list (4-6 URLs) | [`sources.csv`](sources.csv) - 6 URLs, all verified live |
| README: how to run | [section 2](#2-how-to-run) |
| README: where MCP approval happens | [section 3](#3-where-mcp-approval-happens) |
| README: what fee issue was identified | [section 1](#1-what-fee-issue-was-identified-from-reviews) |

Also included, beyond the brief: a **real MCP server** rather than only a
simulated approval step, and `outputs/mcp-audit.log` recording every approved
write and every refusal.

---

## 7. Source list

Six official pages. No blogs, no aggregators. All returned HTTP 200 on 6 Dec 2026.
Machine-readable copy with per-source notes: [`sources.csv`](sources.csv).

| # | Publisher | Page | URL |
|---|---|---|---|
| S1 | Groww | Pricing and charges | https://groww.in/pricing |
| S2 | Groww | Why is my brokerage more than 20 rupees? | https://groww.in/help/payments-&-withdrawals/payments-charges/why-is-my-brokerage-more-than-20-rupees--71 |
| S3 | Groww | What is the charge for buy order (delivery)? | https://groww.in/help/stocks,-f&o,-ipo-&-mtf/sx-pricing/what-is-the-charge-for-buy-order-delivery |
| S4 | Groww | What fees does Groww charge? | https://groww.in/help/payments-&-withdrawals/payments-charges/what-fees-does-groww-charge--58 |
| S5 | NSE | SEBI Turnover Fees, STT and Other Levies | https://www.nseindia.com/static/invest/first-time-investor-sebi-turnover-fees-stt-other-levies |
| S6 | NSE | Stamp Duty charges and taxes | https://www.nseindia.com/static/invest/first-time-investor-stamp-duty-charges-taxes |

S2 and S3 are not generic pricing pages. They are the two help articles that
answer the exact misreadings the reviews contain, which is why the explainer
cites them rather than the pricing table alone.

---

## 8. Known limits

1. **Fee figures are a snapshot.** Read from Groww's own pages and re-checked on 6 Dec 2026 and
   baked into `generators.js`. Charges change. Every output carries
   *"Last checked"* and links the source; the app does not re-fetch.

2. **Clustering is lexical, not semantic.** Five hand-built pattern sets, which
   is interpretable and auditable but will miss paraphrases. 759 of 1,328
   substantive reviews match no theme and are counted as unassigned rather than
   forced into one.

3. **A review can touch several themes.** Each is assigned to its strongest
   match only, so the theme counts do not sum to the number of reviews.

4. **Rating is a proxy for sentiment.** 1-2 star is treated as negative. No
   sentiment model is used, so sarcasm and mixed reviews are not detected.

5. **Play Store reviews are a biased sample.** They skew to the delighted and
   the furious - 78% are 5-star and 10% are 1-star, with little in between. These are
   signals to investigate, not a measure of the user base.

6. **One platform.** Android only. iOS reviews may differ.

7. **The browser host is not the stdio server.** A static page cannot spawn a
   process, so `mcp-browser.js` reimplements the same two tools, schemas and
   approval rule in-page. The real server is `mcp-server/server.mjs`, and
   `test-client.mjs` proves it over actual stdio.

---

**Disclaimer.** Student case-study prototype for a product-management
assignment. Not affiliated with, endorsed by, or an official product of Groww.
Review text is public Google Play content quoted for analysis. Fee figures come
from Groww's published pages on the date shown and change over time - confirm on
the linked source before relying on them. No email is ever sent.
