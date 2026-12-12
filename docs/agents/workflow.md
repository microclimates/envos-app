# Workflow rules

Version: 1.1

The rules that every workflow piece follows: the `grill-me` and `show-me` skills, the workflow service, the builder (`dev build`), `board-fields` and `readiness`. Each one reports the version it follows ("workflow rules 1.0"). The rules come from the decisions table on issue #60 in the `devtools` repo of the `microclimates` org; `[D9]` cites decision 9 there, and `[EA39-D8]` cites decision 8 on issue #39 in `microclimates/envos-agent`. Edit this file only in devtools, bump the version in the same commit (minor for an added or clarified rule, major when a reader of the old version would now do the wrong thing), then run `skills-sync`.

## 1. Words

- **Area**: a standing part of the business where work is managed and reviewed. One GitHub Project each, named `<Area group> / <name>`, e.g. Product / EnvOS. Not "project" or "board". [D12]
- **Area group**: the prefix of an Area's name: Company, Commercial, Delivery, Engineering or Product. [D3, D12, D13]
- **Area repo**: the one repo kept for an Area, named `area-{group}-{name}` (section 3). [D3, D6]
- **Project**: an outcome being delivered. One parent issue in its home Area's repo, possibly shown on other Areas. Not "initiative" or "epic". [D12]
- **Home Area**: the Area whose repo holds an issue and which manages it day to day. [D4, D7]
- **GitHub Project**: GitHub's board feature, which each Area uses. Say "Area" for ours; never say "project" for one.

## 2. Areas

1. An Area is an org GitHub Project in `microclimates` named `<Area group> / <name>`. The Area groups are Company, Commercial, Delivery, Engineering and Product. There is no Initiative group: a cross-cutting effort is a Project (an issue tree), not an Area. [D3, D13]
2. A workstream earns its own Area only once it has its own roadmap, schedule and regular review. Until then it is a field or a view on a broader Area, e.g. a Component field on Product / EnvOS. [D3]
3. Every Area has its own Area repo. It holds the Area's issues, its ADRs and glossary, and advice for workers such as connection profiles. It never holds secrets. Customer records and money stay in Odoo; GitHub tracks the work. [D3]
4. An issue may sit on several Areas. The service creates each Area's core fields (section 7). [D3, D17]
5. All eleven Areas exist from launch, so grill-me can always offer the right place for an issue: [D11]

| Area | Owns |
|---|---|
| Company / Portfolio | Review across all Areas: priorities, deadlines and progress of the business as a whole. It reviews only, and is never an issue's home (section 4). |
| Company / Operations | Running the company: internal tools and IT, vendors, facilities, hiring and admin. |
| Company / Accounting | Books, invoicing, payables, payroll, taxes and budgets. The money itself stays in Odoo. |
| Company / Legal & Compliance | Contracts, IP, corporate filings, insurance and regulatory compliance. |
| Commercial / Sales | Leads, pipeline, quotes, partner and customer deals. |
| Commercial / Marketing | Website, content, campaigns, launches and brand. |
| Delivery / Consulting | Paid consulting engagements for customers. |
| Delivery / Deployments | Installing, commissioning and handing over customer sites. |
| Delivery / Support | Keeping running customer sites working: tickets, fixes in the field, upgrades. |
| Engineering / Development | Engineering work that no product owns: developer tooling, infrastructure, shared libraries, the build system. |
| Product / EnvOS | The EnvOS product: roadmap, features, releases and their packaging. |

## 3. Area repo names

1. The service derives an Area's repo from its name, with no lookup table: [D6]
   1. Take the whole Area name, group included: `Company / Legal & Compliance`.
   2. Lowercase it: `company / legal & compliance`.
   3. Replace each run of characters other than `a`-`z` and `0`-`9` with one hyphen. This turns spaces and slashes into hyphens and drops `&`: `company-legal-compliance`.
   4. Trim hyphens from both ends, then prefix `area-`: `area-company-legal-compliance`.
2. An Area name uses only ASCII letters, digits, spaces, `/` (once, after the group) and `&`. The service refuses to create an Area whose name breaks this rule, or whose repo name would match an existing Area's.
3. The launch Areas:

| Area | Repo |
|---|---|
| Company / Portfolio | `area-company-portfolio` |
| Company / Operations | `area-company-operations` |
| Company / Accounting | `area-company-accounting` |
| Company / Legal & Compliance | `area-company-legal-compliance` |
| Commercial / Sales | `area-commercial-sales` |
| Commercial / Marketing | `area-commercial-marketing` |
| Delivery / Consulting | `area-delivery-consulting` |
| Delivery / Deployments | `area-delivery-deployments` |
| Delivery / Support | `area-delivery-support` |
| Engineering / Development | `area-engineering-development` |
| Product / EnvOS | `area-product-envos` |

## 4. Where issues live

1. grill-me puts issues, parents and sub-issues alike, in the home Area's repo. This holds for development and other work. It may still put an issue or sub-issue in a code repo where that suits the work. [D4]
2. A build starts from an issue in an Area repo and changes the code repos listed on its `Repos:` line (section 6). [D4, D8]
3. An issue that concerns several Areas lives in the most specific one, the Area that manages the work day to day. That Area is never Company / Portfolio, which only reviews. grill-me picks the home Area. When a more specific Area is created later, grill-me moves the issue there. [D7]
4. An issue is always on its home Area's board, and may also be shown on others. [D3, D7]
5. A move between repos is a GitHub issue transfer. The transfer keeps the issue's history, Area membership, field values and body, including the `Repos:` line, and grill-me reports the new URL. Routine moves need no approval. When a transfer is not possible, the service reports it and never creates a duplicate in its place. [D7, D8]
6. Moving off the old board (org Project 2, "Microclimates projects") happens lazily. Each parent moves to its Area, and transfers to its Area repo, the next time it is grilled or built. There is no bulk move. The old board stays read-only until it is empty, then it is closed. [D5]

## 5. Cross-Area projects

1. A Project is one issue tree. Its parent issue lives in the home Area's repo. Each other Area's share of the work is a sub-issue in that Area's repo and on that Area's board. [D13, D14]
2. show-me rolls the tree up from the parent and counts each issue once, by its GitHub node id, however many Areas show it. It uses no separate links or name matching. [D14]

## 6. The `Repos:` line

1. grill-me writes the code repos that a build changes on one line of the issue body: [D8]

   ```
   Repos: microclimates/envos-agent, microclimates/mc-controller-io
   ```

2. Format: the line starts with `Repos:`, followed by one or more `owner/repo` names separated by commas. The match is case-sensitive, and spaces around the commas are optional. A line matches `^Repos:[ \t]*[A-Za-z0-9-]+/[A-Za-z0-9._-]+([ \t]*,[ \t]*[A-Za-z0-9-]+/[A-Za-z0-9._-]+)*[ \t]*$`. A line inside a fenced code block is not read.
3. An issue has at most one such line. Readiness requires exactly one for code work (section 10). `dev build` leases one slot per listed repo. [D8]
4. The line is part of the body, so it moves with the issue on transfer. `dev build` and `dev create` read it as well as the existing sub-issue and `Part of` links. [D8]

## 7. Core fields

1. Every Area carries the same core fields, with the same names, types and options in the same order. The service creates them on each Area, keeps the options aligned and enforces their values. [D9, D10, D17]

| Field | Type | Options or meaning |
|---|---|---|
| Status | Single select | Grilling, AFK-ready, Queued, Building, Verifying, Blocked, Delivered, Done |
| Priority | Single select | P0 Emergency, P1 Accelerated, P2 Normal, P3 Deferred |
| Target | Date | The desired deadline |
| Hard deadline | Date | The date the work must be done by |
| Deadline | Single select | Hard, Desired only, None, Unknown |

2. The Status values: [D9]
   - **Grilling**: being defined; not yet AFK-ready. It replaces the old board's Deciding, Unshaped and AFK candidate, which are now readiness reasons (section 10).
   - **AFK-ready**: an agent could run it unattended (glossary: AFK-ready).
   - **Queued**: `dev build` has authorized the build and is waiting for slots.
   - **Building**: the builder holds its leases and runs are under way.
   - **Verifying**: the build is checked against its acceptance criteria.
   - **Blocked**: the work can't proceed without someone or something outside it. The Build status comment names the blocker.
   - **Delivered**: the delivery criteria are met: released, deployed or handed over.
   - **Done**: the issue is closed.

   A closed issue, a merged PR or a released lease does not make work Delivered unless the delivery criteria are met. Lease details belong in the Build status comment, not in Status.
3. Priority and the deadline fields are set independently of each other. [D10]
4. Deadline says what the two dates mean, so an empty date is never ambiguous. Hard means Hard deadline is set; Target may also be set. Desired only means Target is set and Hard deadline is empty. None means there is no deadline and both dates are empty. Unknown means nobody has decided yet, and both dates are empty. [D10]
5. A conflict is escalated to the person and never silently changed. Conflicts include a Deadline that disagrees with the dates, a Target later than the Hard deadline, and a P3 Deferred issue with a Hard deadline that has passed. [D10]
6. An Area may add its own fields, e.g. Component on Product / EnvOS or Customer on Delivery Areas. The service discovers them and grill-me fills them in. show-me groups by core fields only. Labels stay free-form per repo, apart from those `skills-sync` keeps in every repo. [D17]
7. Mapping from the old board's Status values: Deciding, Unshaped and AFK candidate become Grilling; AFK-ready stays AFK-ready; In Progress becomes Building; Done stays Done. Its Size and Start fields are not core fields. Size remains the `afk:short` and `afk:long` labels. [D9, D17]

## 8. Lifecycle

1. Work moves Grilling → AFK-ready → Queued → Building → Verifying → Delivered → Done. Blocked can interrupt Queued, Building or Verifying, and the work returns to its earlier phase when the blocker clears. The builder resumes from its own run state, not from the comment. [D9, D15]
2. Who sets each Status:
   - grill-me sets Grilling.
   - Loren sets AFK-ready, with the `ready-for-agent` label and one size. Readiness (section 10) only says whether the work qualifies.
   - `dev build` sets Queued. Readiness is not authorization to build: `dev build` is the go-ahead.
   - The builder sets Building, Verifying, Blocked and Delivered.
   - Closing the issue sets Done.

   Work with nothing to release, deploy or hand over may go from Verifying straight to Done.

## 9. Build status comment

1. On each phase change the builder sets Status (section 7) and edits one Build status comment on the parent issue. It never posts a second one. The service and show-me read the comment from GitHub only: there is no push API and no tunnel. [D15]
2. Format: a marker line, a title line, then one `Key: value` line per field, in this order:

```
<!-- build-status v1 -->
**Build status**
Phase: Building
Slots: microclimates/envos-agent (ai-cloud:2), microclimates/mc-controller-io (orin:1)
Runs: 2
Blocker: none
Next: Run the integration suite on both slots
Updated: 2026-12-10T18:04:00Z
```

| Field | Value |
|---|---|
| Phase | One Status value from Queued, Building, Verifying, Blocked or Delivered. |
| Slots | `owner/repo (host:slot)` for each leased slot, separated by commas, or `none`. |
| Runs | The number of runs in flight, as an integer. |
| Blocker | What the build waits on and who can clear it, or `none`. Not `none` when Phase is Blocked. |
| Next | The next step, in one line. |
| Updated | When the builder last wrote the comment: ISO 8601 UTC, to the second, ending in `Z`. |

3. Parsing: find the comment whose first line is exactly `<!-- build-status v1 -->`. Read the lines matching `^(Phase|Slots|Runs|Blocker|Next|Updated): (.*)$`. Ignore other lines, so later versions can add fields. If a field is missing or malformed, report the comment as unreadable; never guess its value. A change that breaks this format changes the marker to `v2`.
4. While Phase is Queued, Building, Verifying or Blocked, the builder rewrites Updated at least every 10 minutes. If Updated is more than 30 minutes old, the service and show-me report the build status as stale. [D15]

## 10. Readiness

1. Readiness says whether an issue qualifies to become AFK-ready, and why not. It evaluates the issue as it stands and returns: [D8, D9]
   - `ready`: true when nothing is missing;
   - `work_type`: `code` or `non-code`;
   - `missing`: one entry for each failed item, in the order of the table below, each giving the item's id and its reason text.

   A ready result is not AFK-ready: Loren still applies `ready-for-agent`. Nor is it authorization to build: `dev build` gives that.
2. Work type: an issue is `code` when it has a `Repos:` line and `non-code` when it has none, wherever it lives. grill-me writes the `Repos:` line for any work that changes code, including an issue in the code repo it changes. Readiness cannot detect code work that has no `Repos:` line.
3. Section names below match `##` or `###` headings, ignoring case.
4. The items:

| Item | Applies to | Requirement | Reason text when missing |
|---|---|---|---|
| `decisions` | all | No "Open decisions" or "Open questions" section with content other than "None", no `wayfinder:map` label, and no unanswered grilling question (section 12). | "Open decisions remain: resolve them with grill-me first." |
| `acceptance` | all | An "Acceptance", "Acceptance criteria" or "Done when" section with at least one `- [ ]` item. | "No acceptance criteria: add an Acceptance section with checkable items." |
| `priority` | all | Priority is set on the home Area. | "No priority: set P0-P3 on the home Area." |
| `deadline` | all | Deadline is set and agrees with the dates (section 7). Unknown counts as set: the work can be built before its deadline is decided. | "Deadline unset or in conflict: set Deadline and its dates, or resolve the conflict." |
| `size` | all | Exactly one of `afk:short` and `afk:long`. Larger work is split first. | "No single size: add afk:short or afk:long, or split work that needs more than a week." |
| `repos` | code | Exactly one valid `Repos:` line (section 6). | "No valid Repos line: list the code repos as `Repos: owner/repo, ...`." |
| `keep-working` | code | A "Must keep working" section that isn't empty. | "Nothing said about what must keep working: add a Must keep working section." |
| `deliverable` | non-code | A "Deliverable" section saying what the agent hands over and where. | "No deliverable: say what the agent hands over and where it goes." |

5. The old board's stages map to these items. Deciding fails `decisions`. Unshaped fails `acceptance`. An AFK candidate has acceptance items but has not been made AFK-ready. [D9]

## 11. Skill delivery

1. Each workflow skill (`grill-me`, `show-me`) has one SKILL.md source, kept in devtools. [D16]
2. The workflow service in envos-agent serves the same text as MCP prompts and through a `get_instructions` tool. That way ChatGPT and other MCP clients get the same text and version as Claude Code, which loads the same files as `mc` plugin skills. Each skill states the version of these rules that it follows. [D16]

## 12. Attention

What `show-me` and the workflow service's `get_blockages` lead with, beyond Blocked Status and stale or unreadable Build status comments (section 9).

1. An unanswered grilling question is either an open issue labelled `wayfinder:grilling`, or an "Open questions" or "Open decisions" section with content other than "None" in an issue whose Status is Grilling. [EA39-D8]
2. A deadline is threatened when the issue is not Delivered or Done and its date (Hard deadline, else Target) either has passed, or is within 7 days while Status is Grilling, AFK-ready, Queued or Blocked. Work in Building or Verifying is not threatened until its date passes. [EA39-D9]
3. A threatened Hard deadline and a threatened Target are reported separately, each with its date. [EA39-D9]
