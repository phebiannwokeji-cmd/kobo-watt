# Kobo Watt Engineering Handbook

This handbook is for the cohort behind mine. It explains the seven areas the Ship & Found tasks covered, in the order the work happened. It is not a set of revision notes. Each section defines the idea before using it, explains the failure the idea prevents, tells a concrete Kobo Watt story, shows the mechanism, names where it breaks, and ends with a mistake I actually made.

The code references are relative to the relevant task folder. Section 7 refers to `task-05-sessions-compliance-defence/`; earlier sections refer to `task-01-design-system/` through `task-04-server-security/`.

Two honesty notes before you start.

First, the named scenarios are worked scenarios from the Kobo Watt build. They use named people because a concrete story is easier to follow than an abstraction. They are not interviews or claims of customer research. The one real business-owner conversation is recorded separately in [`docs/interview-with-owner.md`](interview-with-owner.md); this handbook does not substitute for or duplicate it.

Second, the seven mistakes at the end of the sections are real. I have not invented a tidy mistake to fit the shape of the handbook. Each one can be checked against a document, an evidence file, or a commit. The verification table at the end gives the exact pointer.

---

## Session 1 — Typography, shadows, and the design system export

*Recorded 28 October 2026.*

### The concept, in plain words

A design system is a set of named decisions that both the designer and the code can refer to. The names matter more than the values. If the code says `#006B5E` in twelve places, the design has twelve independent decisions. If the code says `var(--kw-color-primary)` in twelve places, the design has one decision with twelve users.

Four terms are needed before the rest of this section makes sense.

A **primitive** is a raw value in a palette. `primary-40` is a primitive. It is a colour, a number, and nothing more. It does not know what it is for.

A **colour role** is a semantic name that points at a primitive. `primary` means "the main brand colour for an interactive surface." `on-primary` means "the text or icon that sits on top of `primary`." The role is the decision; the primitive is the value.

A **typography style** is a named bundle of font family, weight, size, line height, and letter spacing. "Display Large" is not "big text." It is 64 px Source Sans Pro SemiBold with a 96 px line height and −3.5% letter spacing in this system. Each of those values has a job.

A **shadow effect** is a named bundle of horizontal offset, vertical offset, blur, spread, colour, and alpha. The three Kobo Watt shadows use the same teal (`#006B5E`) at roughly 12%, 18%, and 20% alpha. The alpha is part of the decision: a shadow with the right geometry and the wrong alpha looks like dirt rather than elevation.

The **export** is the JSON file Figma produces. It is the contract between the design tool and the code. In this project the complete export is `evidence/06-tokens-complete.json`. It contains 120 primitive colour variables, 50 light and 50 dark colour roles, 15 typography styles, and 3 shadow effects.

### Why it exists

A design system exists to prevent drift. Drift is what happens when the same decision is copied into several places and then changed in only some of them. The visible symptom is two slightly different greens on one screen. The invisible symptom is that nobody can tell which one is correct.

It also exists to make a whole class of change safe. If a brand colour needs to change for contrast, the correct change is one primitive. Every role that points at it follows. If the colour was hard-coded in a button, the button stays behind. The design system turns a search-and-replace problem into a one-line problem.

The third reason is accessibility. A role such as `on-primary` encodes a contrast relationship. If the relationship is broken, the text becomes unreadable on the surface. A system that names the relationship can be checked; a system that only names colours cannot.

The failure it prevents is not "an ugly screen." It is a screen that looks correct in the room where it was built and wrong everywhere else: on a projector, on a cheap phone, in dark mode, or after a palette change that only half-applied.

### A real scenario

Bisi runs customer operations for Kobo Watt. Two days before a landlord demonstration in Ikeja, she asked for a darker primary because the projector washed out the teal. A contractor changed the Pay button to the new hex value directly, because that was the screen Bisi pointed at. The Active chip on the same card still used `var(--kw-color-primary)`. On the projector, the button and the chip were visibly different greens. Bisi thought the chip was disabled.

The fix was not to pick a third green. The contractor replaced the hard-coded button value with the role, changed the primitive once, regenerated the CSS, and compared the two screenshots again. The chip and the button moved together because they were now the same decision.

This is the same failure the deliberate regression in Task 1 demonstrates from the other direction. I replaced the light Primary role's reference with a fixed `#006B5E`, then changed the palette to purple. The Active chip followed its Primary Container role and became pale purple; the Pay button stayed teal because its Primary role no longer followed the palette. The screenshot is `evidence/11-broken-referencing.png`, and the explanation is in `docs/defects.md`. The lesson is symmetrical: a role that points at the palette moves; a value that was copied does not.

### How it is done

The pipeline has five stages.

1. **Export from Figma.** The export must include the variable collections, not only the material-theme styles. The incomplete export in `evidence/05-tokens-incomplete.json` omitted the Primitives and Color Roles collections entirely. That is the difference between a palette and a system.

2. **Convert with a script.** `tools/convert-tokens.py` reads `evidence/06-tokens-complete.json` and writes `styles/tokens.css` and `styles/typography.css`. The script is repeatable: the same input produces byte-identical output. It fails clearly on a missing or circular reference rather than silently substituting a value.

3. **Emit primitives and roles separately.** Primitives go in `:root`. Roles are declared once and point at primitives with `var()`. The light theme is the default; the dark theme overrides the same role names under `[data-theme="dark"]`. This is why the role name must not contain a theme name. `--kw-color-primary` exists in both themes; only its target changes.

4. **Emit type and shadow classes.** Each of the 15 styles becomes one reusable class, for example `.kw-typography-display-large` with `font-size: 64px`, `line-height: 96px`, `font-weight: 600`, and `letter-spacing: -2.24px`. The three shadows become `--kw-shadow-soft`, `--kw-shadow-medium`, and `--kw-shadow-hard`, preserving the eight-digit hex alpha.

5. **Verify.** The conversion checks that 120 primitives, 100 roles, 15 styles, and 3 shadows are represented; that every role reference resolves; that Display Large matches 64/96/600/−2.24; that a second run is identical; and that neither source JSON file changed, using SHA-256 fingerprints before and after.

Two details are easy to miss. First, a `font-family` declaration does not load the font. The CSS can request "Source Sans Pro" while the browser quietly falls back to a system sans. The font has to be loaded under the same family name the CSS uses. Second, Figma sometimes exports letter spacing as a percentage and sometimes as pixels. Convert once. The conversion script's own notes record which representation it received.

### Where it goes wrong

The most common failure is a hard-coded value in a component. It looks fine until the palette changes, and then one element stays behind. The second is a dead reference: a role name with a typo. CSS does not throw an error for an unresolved custom property. The declaration is ignored, the element inherits something else, and the page still renders. That is why a typo can survive a visual review.

The third is using the wrong collection. The export contains both semantic roles and a separate `material-theme` colour collection with different values. Using the material-theme styles as a fallback produces a system that looks plausible and is not the system that was designed.

The fourth is double-converting letter spacing. A −3.5% value that is already −2.24 px becomes −0.0784 px if the script applies the percentage again. The heading looks almost correct, which is worse than obviously wrong: nobody files a bug for "slightly tight."

The fifth is an incomplete export. If the primitives and roles are missing, the converter can still emit the typography and the material-theme colours, and the result looks like a design system while containing none of the semantic decisions. The cost is that dark mode, contrast checks, and palette changes all fail later, after the screens have been built on top of it.

The cost of all five is the same shape: the screen works in the one state that was reviewed, and fails in the states the business actually serves. A landlord demonstration on a projector, a customer on a dark-mode phone, or a palette change for accessibility all expose the same missing decision.

### What I got wrong

The generated CSS contained `on-primay-container` instead of `on-primary-container`. I did not notice from the page. The role was simply absent, so the element fell back to an inherited colour. It was only visible when I checked the generated role names against the export.

The cause was a transposed letter in the Figma variable name, which the exporter copied faithfully. The fix had three parts: correct the name in Figma, re-export, regenerate the CSS, and search the active CSS and interface code for any remaining `primay`. The corrective prompt is preserved verbatim in `docs/prompts.md` under "Corrective Prompt: On-Primary Container Typo Fix." `docs/colour-roles.md` records that the corrected name is now used in both light and dark themes and that the old spelling survives only in the historical prompt record.

The reason this is worth recording is not the typo. It is that the failure was silent. A missing CSS custom property does not crash, warn, or show a broken image. It produces a page that looks almost right. If I had trusted the screenshot instead of checking the generated names, the defect would have shipped.

A smaller version of the same mistake was the font-loading example. My first README example loaded "Source Sans 3" from Google Fonts while the CSS requested "Source Sans Pro." The family names do not match, so the browser would have used a fallback. The correction is recorded in `docs/prompts.md` under "Corrective Prompt: Font-Loading Documentation Correction." The lesson is the same in both cases: a name that looks close is not the same name.

---

## Session 2 — Scaffolding, the development server, and database diagnostics

*Recorded 31 October–1 November 2026.*

### The concept, in plain words

A **scaffold** is the smallest runnable skeleton of an application: a package manifest, a server entry point, a route table, a static-file policy, a database initialisation step, and an environment contract. It is not the product. It is the thing that makes the product runnable by someone who has never seen it.

A **development server** is a long-running process that binds to a network address and a port and waits for requests. It is not a build command that finishes. When it starts successfully, the terminal usually sits there with no prompt. That silence is normal, and it is also the source of a common misunderstanding.

**Database diagnostics** is the practice of answering four questions with evidence: Does the database file exist? What schema does it actually have? Can it be written to? What did the server actually do when the request arrived? The answers come from the file path, a read-only query, the server log, and a before/after row count, not from the browser's success message.

Three smaller terms are needed. An **address** such as `127.0.0.1` is the interface the server listens on; it is not the same as "the internet." A **port** is the numbered door on that interface. `EADDRINUSE` is the operating system's way of saying another process already owns that door. A **read-only connection** is a database handle that can read but not write; it is useful for inspection and for deliberately testing the failure path.

### Why it exists

A scaffold exists so the first run is reproducible. Without it, every new machine is a different experiment: a different Node version, a different install command, a different database path, and a different reason the first request fails.

The development server exists so the application can be exercised before it is deployed. It should fail loudly and specifically. If the database is missing, the server should say so rather than silently creating an empty database in the wrong directory. If the port is taken, it should say which port and exit without killing the other process. A vague failure at startup becomes an hour of guessing.

Diagnostics exist to prevent **false success**. An HTTP 201 means the server chose to return 201. It does not prove that a row exists in the database the user thinks they are using. The only proof is a read-back from that database, ideally through a separate read-only connection. The failure this prevents is the worst kind of demo: the screen says "saved," the database is empty, and nobody discovers it until the customer asks why their enquiry was never answered.

### A real scenario

Tunde is a junior developer testing the Task 2 README on a clean Windows machine. He has Node 20.11. He follows the instructions: clone, install with `npm ci --ignore-scripts`, then run `npm run db:init`. The install succeeds. The init command prints an `ExperimentalWarning` and then terminates because the package requires Node 22 or newer.

His exact words, recorded in `docs/readme-test.md`, were: "Is the warning the problem or is the failure the problem? I can't tell which is the error." He installed Node 22 through `nvm-windows`, reopened the terminal, repeated the install, and the init succeeded. Later, when `npm start` printed the listening line and then sat there, he asked: "The terminal just sits there. Is it finished or still doing something?"

The test was real, the quotes are real, and the friction was in the README rather than in the code. The README had the Node requirement in `package.json` and in prose, but not in front of the user before he started. The fix was a prerequisites checklist, a `py` alternative for Windows Python, an explanation of `--ignore-scripts`, a note that the server runs in the foreground, and a note about the `Terminate batch job (Y/N)?` prompt on Ctrl+C.

### How it is done

The scaffold's contract is small enough to state in one screen.

- `package.json` pins the runtime requirement (`engines.node >= 22`) and the dependencies. `npm ci` installs from the lockfile, so every machine gets the same versions.
- `npm ci --ignore-scripts` is the verified Windows command for this project. A plain `npm ci` tried to run `node-gyp rebuild` for `better-sqlite3` and failed because the machine has no Windows SDK. The package ships a prebuilt `win32-x64` binary, so skipping lifecycle scripts installs the published binary. This is not a security bypass; it is a deliberate choice to use the vendor's build.
- `npm run db:init` creates the SQLite file explicitly. Server startup only opens an existing database and fails clearly if it is missing. That is why the failure is loud: a missing database is a setup error, not a request to invent one.
- `DATABASE_PATH` selects the file. Custom runtime files stay outside the public route whitelist and are never committed. `DB_READONLY=1` opens the database read-only while keeping the form available, which is how the failure path is exercised.
- `server.js` binds to `127.0.0.1` and a port (3000 in Task 2, 3003 in Task 5). On `EADDRINUSE` it logs the conflict and exits without terminating another process. The port is configurable, but the bind address is deliberately loopback for ordinary work.
- `tools/inspect-db.js` is a read-only Node fallback when the `sqlite3` CLI is unavailable. It opens no write handle. `npm run db:inspect` is the human entry point.
- The browser verifier (`npm run test:enquiry-browser`) initialises a fresh database, submits the real form twice about three minutes apart, performs the read-only failure exercise, restores writable operation, and stops only the servers it started. It refuses to overwrite existing evidence.

The diagnostic sequence I use is: check `node -v`; check the port with `Get-NetTCPConnection -LocalPort <port>`; check the database path and whether the file exists; open it read-only and inspect the schema; read the server log for the exact status; count rows before and after; and only then trust the browser. The order matters. The browser is the last place to look, not the first.

### Where it goes wrong

The first failure is the wrong runtime. A native module compiled for one Node ABI does not load in another. The error can appear at install time, at init time, or at the first query, depending on how the package is built. The fix is an explicit version check before installation, not a retry.

The second is the wrong database. `DATABASE_PATH` can point at a different file than the one being inspected, or at a relative path that resolves from a different working directory. The server writes successfully to one file while the inspection reads another. The UI is correct and the evidence is wrong.

The third is the port collision. A server that exits on `EADDRINUSE` is better than one that binds to a random port silently, but the user still has to find the occupying process. If the application prints a URL that another process is serving, every subsequent result is from the wrong application.

The fourth is false success. A 201 is a status code, not a row. The read-only failure exercise is designed to make this concrete: `SQLITE_READONLY` produces a 500, the browser shows the error, and the row count stays the same. If the UI showed success on that path, the user would believe an enquiry was saved when it was not.

The fifth is silent creation. A server that creates the database on first request feels convenient. It also means a typo in the path produces a new empty database that looks healthy. The project chooses the opposite: initialise explicitly, fail clearly, and keep the schema separate from the request path.

The cost is measured in trust. A false success costs a customer's enquiry; a wrong database costs an afternoon of debugging; a port collision costs a demo. None of them look like code defects in the browser, which is why the diagnostics have to be part of the scaffold rather than an afterthought.

### What I got wrong

The README did not put the Node 22 requirement in front of the user before installation. Tunde installed the dependencies, ran `db:init`, and hit a failure that looked like a code error. The requirement was in `package.json` and in a paragraph, but a requirement buried in a paragraph is not a prerequisite. It is a trap for anyone who skims.

The real cost was nine minutes of a twenty-seven-minute test, plus the uncertainty of not knowing whether the warning or the failure was the problem. The fix was not a code change. It was a prerequisites checklist at the top of the instructions, a note about `py` versus `python` on Windows, an explanation of `--ignore-scripts`, a foreground-server note, and a Ctrl+C note. The full timeline, quotes, and fixes are in `docs/readme-test.md`, especially the Node failure at lines 46–49 and the root-cause summary at line 74.

The lesson is that setup instructions are part of the product. A user who cannot get to the first screen never sees the design system, the validation, or the session handling. The scaffold has to be honest about its environment before it asks anyone to run it.

---

## Session 3 — Information design, the browser head, and responsive type

*Recorded 2 November 2026.*

### The concept, in plain words

**Information design** is the decision about what appears on a page, in what order, at what size, and what is removed. It is not decoration. It answers three questions for the person looking at the screen: What is this? What can I do here? What happens next?

The **browser head** is the part of an HTML document that is not rendered in the page body. It configures the tab title, the description a search engine may show, whether the page should be indexed, the theme colour used by some mobile browsers, the favicon, and the preview card shown when the link is shared. It is metadata, but it is user-facing metadata.

**Responsive type** is type that changes with the viewport without breaking. The two tools are relative units (`rem`, which follows the root font size) and `clamp(minimum, preferred, maximum)`, which lets a font size grow with the viewport between two bounds. The goal is not "smaller on phones." The goal is a readable line that does not clip, overflow, or force horizontal scrolling.

Two related terms: **overflow** means content is wider than its container, so it is cut off or creates a scrollbar; **line length** is how many characters fit on one line. A heading with no maximum width can stretch across a desktop and become a single hard-to-read line. A heading with a maximum width can wrap into a balanced shape.

### Why it exists

Information design exists because a page can contain every correct fact and still fail. If the disclaimer appears twice, the call to action competes with itself, and the heading is clipped, the user does not read the page. They leave. The failure it prevents is not "missing information." It is information that is present and unusable.

The head exists because the page is discovered and shared before it is read. A tab title is how a user finds the page among twelve tabs. A description is what a search result shows. A preview card is what appears in WhatsApp, Slack, or LinkedIn. If the preview is an unstyled URL, the link looks less trustworthy before anyone clicks it.

Responsive type exists because the smallest supported screen is not an edge case. In Lagos, a mid-range Android phone on a congested network is a normal device. A 40 px heading that fits a 1440 px monitor can overflow a 320 px viewport. The failure it prevents is a page that is technically responsive because it has a `<meta name="viewport">` tag, but visually broken at the width real customers use.

### A real scenario

Adaobi runs a salon in Ikeja and opens the Kobo Watt demonstration on a 320 px Android phone while a customer waits. The display heading was set at a fixed 40 px. Its container was 133 px wide, but the text's `scrollWidth` was 143 px. The last letters of "Power for your business" were clipped off the right edge. She could not tell whether the page was still loading or broken.

The fix was measured, not guessed. The heading's font size became `clamp(2rem, 5vw + 1rem, 2.5rem)` and its line height became `clamp(2.5rem, 6vw + 1rem, 3.75rem)`. A `max-width: 18rem` on the `h1` forced a balanced two-line wrap on wider screens. At 320 px the heading rendered at 32 px with zero horizontal overflow; at 390 px it stayed at 32 px with a 288 px heading width; at 768 px it grew to 40 px inside the same 288 px measure. The bad state is captured in `evidence/18-heading-wrap-bad.png`; the good wrap is `evidence/19-heading-wrap-good.png`; the three widths are in `evidence/20-responsive-three-widths.png`.

The same review removed a duplicate disclaimer paragraph above the enquiry form. The disclaimer already existed in the hero. Repeating it made the page look like it did not trust its own first sentence, and it pushed the form further down the screen. The remaining note is a single `#demo-notice`, referenced by the form with `aria-describedby`.

### How it is done

The head is route-aware, not a block of static strings.

- The home route has the title `Kobo Watt — solar access and payments`; the prototype route has `Account summary — Kobo Watt demonstration`. The title changes with the user's context.
- The marketing route carries the description, `robots: index,follow`, the theme colour, the OpenGraph tags, and the `twitter:card` tag. The demo route deliberately omits the indexing tags so fictional dashboards do not appear in search results.
- The favicon is a custom SVG served from an explicit route, with `/favicon.ico` aliased to it, so the console does not fill with 404s. The OpenGraph image is a 1200×630 PNG.
- The body has one `h1`, one primary call to action (`View demo account`), and one disclaimer. Buttons use rem padding rather than fixed heights, so they grow with the user's root font size and with longer translated labels.
- The responsive test measures `scrollWidth` against the container width at 320, 390, and 768 px. It does not rely on a screenshot alone, because a screenshot can look fine while the document still overflows.

The order of work matters. First decide the hierarchy: what is the one thing the page is for? Then remove what competes with it. Then set the type and the measure. Then test at the smallest width the business supports. A page that is designed at desktop width and squeezed later usually keeps the desktop hierarchy and loses the mobile one.

### Where it goes wrong

The first failure is fixed pixel type. It works at the width where it was designed and overflows at the width where it was not. The second is the missing viewport tag: without it, a mobile browser assumes a 980 px layout and shrinks the whole page, so the text is technically not clipped but is too small to read.

The third is `clamp()` with a minimum that is still too large. A clamp of `3rem` to `4rem` cannot shrink below 48 px; at 320 px that may still overflow. The minimum has to be chosen for the smallest supported screen, not for the designer's laptop.

The fourth is a heading with no maximum width. On a wide screen it becomes one very long line, and the eye has to travel too far to find the start of the next line. The fifth is metadata that contradicts the page: a demo page that is indexable, a marketing page with a demo title, or a shared link with no preview image.

The sixth is removing content by hiding it. A disclaimer that is removed from the visual layout but left in the DOM can still be announced by a screen reader, or can reappear at a different breakpoint. The removal has to be a real content decision, not a CSS trick.

The cost is a customer who cannot read the page on the device they actually own. That is worse than a page that looks plain on a desktop, because the customer does not know what they are missing. They just leave.

### What I got wrong

I set the display heading at a fixed 40 px and tested it at the viewport I was looking at. At 180 px the heading box was 133 px wide but the text's `scrollWidth` was 143 px, so characters were clipped. I captured that state in `evidence/18-heading-wrap-bad.png` before changing it.

The fix was the `clamp()` pair plus the `max-width` on the `h1`, followed by a re-test at 320, 390, and 768 px. The measurements and the reasoning are in `docs/information-design.md`, lines 81–91. The important part is not the specific clamp values. It is that I had tested the width that was convenient for me, not the width the business actually serves.

I made the same category of mistake with the duplicate disclaimer. I had written it twice because each section seemed to need its own context. From the user's side, the second one was noise. The fix was to keep one note and let the form reference it. Both mistakes are examples of designing for the page's structure rather than for the person reading it.

---

## Session 4 — The working tree, branching, and client-side validation

*Recorded 2 November 2026.*

### The concept, in plain words

The **working tree** is the set of files as they exist on disk right now, including edits that have not been saved to Git. The **index** (or staging area) is the set of changes that will go into the next commit. A **commit** is a snapshot with a hash, a message, and a parent. A **branch** is a movable pointer to a commit. The **remote** is the shared copy, usually on GitHub. **Deployment** is the step that makes a commit visible to users.

A **revert** is a new commit that applies the inverse of an earlier commit's diff. It does not erase history. A **force-push** rewrites a remote branch's history; it is dangerous on a shared branch because other people's commits can disappear. A **commit hash** is the immutable identifier for a snapshot; it is safer to name than a description like "the change I just made."

**Client-side validation** is a rule that runs in the browser before a request is sent. It can check that a field is present, that an email looks like an email, that a password is long enough, and that the terms box is ticked. It improves the experience for an honest user. It is not a security boundary, because the browser is under the user's control. The server must repeat every rule.

### Why it exists

Branches exist to keep unfinished work away from the branch that deploys. If every experiment happens on `main`, a half-finished feature and an urgent fix become entangled: you cannot deploy the fix without also deploying the experiment. A branch gives the experiment a place to fail without taking the live system with it.

Commits exist to make changes identifiable. A hash is exact. A sentence like "remove the field I added" is not. When a change needs to be undone, the hash lets Git apply the inverse patch deterministically, instead of asking a person or an agent to infer which lines belonged to which change.

Client-side validation exists to reduce wasted round-trips and to help users correct mistakes while they are still looking at the field. It is the right place for "this phone number needs ten digits" and the wrong place for "this user is allowed to do this." The failure it prevents is a frustrating form. It does not prevent a malicious request.

### A real scenario

During Task 3, I added an optional "Referral code" field to the registration form. It was a plausible growth feature, and optional fields feel harmless. Bisi, reviewing it from operations, asked a simple question: if a customer enters a code, who pays the reward? There was no referral table, no reward ledger, and no process for honouring a code. The field collected data the business could not use.

The change had been committed as `41d9728` with the message "Add unverified referral code field to registration form (regretted change)." I did not edit the file by hand or ask an agent to "remove what I just added." I identified the commit, ran `git revert 41d9728 --no-edit`, and produced `ef7f409`. The revert removed exactly the six added lines and left the rest of the form, including the validation hooks and accessibility attributes, untouched. The history stayed linear and traceable. The full record is in `docs/rollback.md`.

The second half of the story is the bypass. The same form had careful client-side validation. A direct POST to the account endpoint with `name: "x"`, `phone: "1"`, `email: "not-an-email"`, `password: "weak"`, and `terms: false` was accepted with HTTP 201 in Task 3. The form was not the boundary. The server was, and the server had no rules. That defect was recorded deliberately in `task-03-client-validation/docs/defects.md` and fixed in Task 4.

### How it is done

The Git side is a sequence of checks, not a memory exercise.

1. `git status` shows what is modified, staged, and untracked.
2. `git branch --show-current` shows where you are.
3. `git log --oneline --decorate -10` shows the recent commits and their hashes.
4. `git diff` shows the unstaged changes; `git diff --staged` shows what will actually be committed.
5. For an experiment, create a branch, commit with a message that names the experiment, and record the hash.
6. To undo, `git revert <hash> --no-edit`. Inspect the resulting commit. Confirm the exact files and lines changed.
7. Push normally. Do not force-push a shared branch. If the commit is already public, a revert is the honest correction.

The client side is also a sequence. Validate on `blur` and on submit; show the error next to the field; set `aria-invalid`; connect the error to the input with `aria-describedby`; move focus to the first invalid field; do not rely on colour alone; and repeat every rule on the server. The client validation is a courtesy. The server validation is the control.

### Where it goes wrong

The first failure is committing an experiment to `main` and then trying to remove it by hand. A manual edit can remove adjacent attributes, validation hooks, or formatting that belonged to a different change. The commit hash and `git revert` avoid that.

The second is force-pushing a shared branch. It rewrites history for everyone who has pulled it. The third is reverting the wrong commit, or reverting a merge without specifying the mainline. The fourth is assuming a clean `git status` means the work is committed; it may mean the work is on a different branch.

The fifth is treating client validation as security. The browser can be bypassed with `curl`, a modified form, or a script. If the server only checks that fields are truthy, an attacker can create an account with invalid data, a weak password, or unaccepted terms. The cost is not a cosmetic error; it is a database full of records the business cannot trust.

The sixth is inaccessible validation. An error that is only a red border is invisible to a colour-blind user and silent to a screen reader. An error that is announced before the field is focused is confusing. The cost is a user who cannot complete the form and does not know why.

### What I got wrong

I added the referral code field before checking whether the business could honour it. The field passed a visual review because an optional input looks harmless. It failed the information-architecture test: operations did not need it, there was no referral tracking, and it created a data-collection liability with no purpose.

The commit is `41d9728`; the revert is `ef7f409`; the reasoning is in `docs/rollback.md`. The lesson is that "optional" is not the same as "justified." A field that is optional for the user is still mandatory for the business to store, secure, and eventually delete. If there is no process behind it, the correct number of fields is zero.

I also learned the second lesson the hard way in the same task: the form's client-side rules did not protect the endpoint. I had built a careful form and a defenceless server. That mistake is recorded in `task-03-client-validation/docs/defects.md` and fixed in Task 4; it is discussed in Section 6.

---

## Session 5 — Migrations, schema design, and email delivery

*Recorded 3–8 November 2026.*

### The concept, in plain words

A **schema** is the shape of the database: the tables, the columns, the types, the constraints, the indexes, and the relationships. It is the set of states the database is allowed to be in. A schema that allows an account without a status is a schema that will eventually contain an account without a status.

A **migration** is a versioned change to that schema. It is a file with an up step (and sometimes a down step), applied in order, recorded in a ledger such as `_prisma_migrations`. The ledger is how a team knows which changes a particular database has seen. Migrations are forward-only in practice: once an applied migration is shared, you do not edit it, because other databases have already run the old version. You add a new migration that moves the schema forward.

**Drift** is the state where the schema in the code, the generated client, and the actual database disagree. Drift is not always a mistake in the database. It can be a client that was regenerated after a schema change without a migration, or a migration that was applied to a different file.

**Email delivery** is the path from the application to an SMTP server: connect, negotiate TLS, authenticate, send the message, and handle the result. It is part of identity verification and password reset, because those flows depend on a message arriving at an address the user controls.

### Why it exists

Schema design exists to make invalid states hard to represent. A required `account_status` prevents an account from existing in an unknown lifecycle state. A unique email prevents two accounts from claiming the same identity. A foreign key from a session to an account prevents an orphan session. These constraints are cheaper than the application code that would otherwise have to check them everywhere.

Migrations exist so every environment can move from one known shape to the next without hand-editing a database. The ledger makes the change auditable. A migration that ran on a developer's machine and not on the staging database is a difference that will eventually surface as a runtime error.

Email delivery exists because verification and reset are not useful if the message never arrives. The failure it prevents is an account that is created but cannot be verified, or a user who requests a reset and receives nothing. The delivery path must distinguish "the provider accepted the message" from "the user received it." They are not the same, and treating them as the same produces false success.

### A real scenario

Bisi was investigating a meter dispute and asked to see when the customer last signed in. The support screen had no such field. I added `last_login_at` to the Prisma schema and regenerated the client. The application code could now select the field, and the support screen looked ready.

The read-only probe `tools/probe-schema-drift.mjs` failed with Prisma error `P2022`: the generated client requested `main.accounts.last_login_at`, but the SQLite database had no such column. The database was still at the previous migration. The client had moved; the database had not.

The repair was a forward migration, `20261103174000_add_last_login_at`, which added the optional timestamp without losing the demo account. The probe was rerun and returned `lastLoginAt: null`. The failing output is `evidence/06-drift-error.txt`; the fixed output is `evidence/06b-drift-fixed.txt`; the explanation is in `docs/migrations.md` lines 33–37.

The email side of the same task had a different failure. Local DNS lookups for `smtp.gmail.com` failed with an `EDNS` error even though the host resolved through the operating system. The workaround connects the socket directly to a verified Gmail IP and sets the TLS server name explicitly to `smtp.gmail.com`, so certificate validation still matches the hostname. It is documented in `docs/smtp-workaround.md`. It is a local workaround, not a production design: a pinned IP can change, and a production deployment needs a stable hostname-resolving environment.

### How it is done

The schema is defined in `prisma/schema.prisma` and accessed through Prisma with the SQLite adapter. The migration workflow is:

1. Edit the schema.
2. Create a migration with a descriptive name. The learner runs this manually, inspects the SQL, and captures the output.
3. Apply the migration to the intended database.
4. Regenerate the client.
5. Verify with a read-only query: the column exists, the data is intact, and the expected rows are still present.

For a required column on a table that already has rows, the safe sequence is three steps. First add the column as optional, so existing rows can remain null. Second backfill it from existing data. Third make it required. The Task 4 `account_status` case used exactly this: add optional, backfill verified accounts to `ACTIVE` and unverified accounts to `PENDING_VERIFICATION`, then make the column `NOT NULL`. The first backfill run changed the row but its output was lost because a malformed `Tee-Object` command failed; the repeat run confirmed the value and reported zero additional changes. The evidence note is explicit about that gap.

For drift, diagnose before repairing. Compare the Prisma schema, the generated client, and the actual SQLite schema (`PRAGMA table_info`). Run the probe. If the client expects a column the database does not have, the repair is a migration, not a client change. If the database has a column the client does not know about, regenerate the client after confirming the schema.

For email, configure the SMTP host, port, secure flag, user, password, and from address. Use TLS from the start on port 465, or STARTTLS on 587. Do not set `rejectUnauthorized: false` to make a certificate error go away; fix the hostname or the trust store. Set timeouts. Treat a send as pending until the provider accepts it, and treat a token as usable only after the send succeeds. Test the failure cases: invalid address, provider outage, and a token that was created but never delivered.

The payment-log migration is a useful example of a forward-only redesign. The original `payment_attempts` table recorded only failures. Reconciliation needs the whole journey, so the new migration replaced it with append-only `payment_logs`, preserved existing failures as `LEGACY_FAILURE` events, and removed the unique attempt-reference constraint because one payment reference can have many events. The old table was not edited; it was replaced by a new shape with a new history.

### Where it goes wrong

The first failure is adding a required column to a table with rows and no default. Prisma stops during preflight because it cannot invent a value for the existing rows. Forcing it would either fail or fill the column with a meaningless default. The three-step optional/backfill/required sequence is the safe path.

The second is editing an applied migration. New installations would build a different database from existing ones. The third is regenerating the client without migrating. The code compiles and the query fails at runtime with `P2022`, often in the one screen nobody tested.

The fourth is running a migration against the wrong database file. The command succeeds, the target database is unchanged, and the next request fails. The fifth is assuming a migration is reversible because it has a down step; a down step can lose data that was written after the up step. The safe assumption is forward-only.

The email failures are their own family. A DNS or EDNS failure looks like an application error. A wrong port or TLS mode produces a connection error that is easy to misread as bad credentials. A certificate error is sometimes "fixed" by disabling verification, which turns a visible failure into a silent man-in-the-middle risk. A token that is marked delivered before the provider accepts it produces a user who waits for an email that was never sent.

The cost is a failed deploy, a lost account, a locked-out user, or a reset link that exists in the database and not in the inbox. The last one is the most expensive because it looks like a user error until someone checks the send result.

### What I got wrong

I treated `prisma generate` as if it were enough. I added `last_login_at` to the schema and regenerated the client, but I did not create or apply a migration. The probe failed with `P2022`, and any query that selected the field would have failed in the same way. The client was ready; the database was not.

The fix was a forward migration, not a client change. The failing and fixed outputs are `evidence/06-drift-error.txt` and `evidence/06b-drift-fixed.txt`; the explanation is in `docs/migrations.md` lines 33–37.

The lesson is that generated code is not the database. `prisma generate` changes the code that talks to the database; it does not change the database. The two can be out of step, and the error appears at query time, not at generate time. A migration is the only thing that moves the database.

A second, smaller mistake on the same topic was the lost backfill output. The first backfill run changed the row, but the command that was supposed to capture the output was malformed, so the evidence was incomplete. I reran it and recorded the repeat, but the original output is gone. The lesson is that the evidence command is part of the experiment; if it is wrong, the result is not reproducible even when the change succeeded.

---

## Session 6 — Server-side validation, hashing, rate limiting, and verification

*Recorded 3–8 November 2026.*

### The concept, in plain words

The **trust boundary** is the line between code you control and data you do not. The browser is on the untrusted side. Anything it sends can be changed, replayed, or sent by a script that never loaded your form.

**Server-side validation** is the set of rules that run after the request crosses that boundary. It checks the shape, the types, the lengths, the formats, and the relationships before any business logic or database write. A schema library such as Zod expresses those rules as a named object and returns structured errors.

**Hashing** is a one-way transformation. A password hash cannot be turned back into the password. A **salt** is a random value mixed into each password before hashing, so two users with the same password produce different hashes. A **work factor** (bcrypt's cost) makes each guess expensive. The point is that a stolen database does not immediately become a list of passwords.

**Rate limiting** is a cap on how many requests a key may make in a window. It slows online guessing and email abuse. It is not a complete defence: a determined attacker can use many addresses, and a shared address can hit the limit legitimately.

**Verification** is proof that a user controls an address or device. A short-lived, single-use code sent to an email address is the common form. It prevents typo-squatted accounts, spam, and unowned meter numbers.

### Why it exists

Server-side validation exists because the client is not a security boundary. A form can be bypassed with `curl`, a modified DOM, or a script. If the server only checks that fields are truthy, an attacker can create an account with `email: "not-an-email"`, `password: "weak"`, and `terms: false`. The failure it prevents is a database full of records that violate the business's own rules.

Hashing exists because databases leak. A plaintext password column turns a backup leak into account takeover on every service where the user reused the password. A fast hash such as SHA-256 is barely better: a GPU can try hundreds of millions of candidates per second. Bcrypt with a cost of 12 makes each guess expensive enough that a wordlist attack becomes impractical for ordinary passwords. The failure it prevents is offline cracking after a breach.

Rate limiting exists because online guessing is cheap. Without a limit, a bot can try thousands of passwords against one account, or send thousands of reset emails to harass a customer. The failure it prevents is credential stuffing and email abuse, not a sophisticated targeted attack.

Verification exists because an email address is not an identity until someone proves they can receive mail at it. The failure it prevents is an account tied to an address the user does not own, which is especially dangerous when the account controls a physical meter or a payment method.

### A real scenario

In Task 3, the registration form validated the name, phone, email, address, password, and terms in the browser. It showed inline errors, moved focus, and used `aria-describedby`. It was, by the standards of the form, careful.

Bisi asked: "What happens if I don't use the form?" I sent a direct POST with `name: "x"`, `phone: "1"`, `email: "not-an-email"`, `address: "abc"`, `password: "weak"`, and `terms: false`. The server returned HTTP 201 and saved the row. The form was not the boundary. The server had no rules, and the password was stored in plaintext.

That result was recorded deliberately as Defects 1 and 2 in `task-03-client-validation/docs/defects.md`, and the bypass was committed as `69103e6` ("Attack form and execute direct endpoint bypass recording unvarnished results"). In Task 4, the same request goes through a Zod schema and returns HTTP 400 with field paths. The password is hashed with bcrypt at cost 12 before storage. The fix was not a better form. It was a server that repeats every rule.

### How it is done

The registration schema is a strict object: name 2–100 characters with at least one space, phone 10–14 digits, email trimmed and limited to 254 characters with a basic address pattern, address 10–200 characters, password 12–128 characters after trimming outer whitespace, and `terms` exactly `true`. The login schema is smaller: email and password. The reset and confirm schemas are separate, so a reset request cannot smuggle in a new password.

The `validateBody(schema)` middleware runs before the route handler. It parses the JSON body, checks the schema, and returns HTTP 400 with field paths and messages if parsing fails. It does not echo the password or the raw body. Only a validated body reaches normalisation, bcrypt, or a Prisma query.

Email is normalised by trimming and lowercasing before lookup. The password is trimmed consistently at registration and login; if one path trims and the other does not, a user can register successfully and then fail to sign in. The lookup is by email, not by name, because names are not unique and are not identifiers.

Passwords are hashed with bcrypt's asynchronous API at cost 12. Bcrypt generates a salt per hash and stores it in the encoded output (`$2b$12$...`), so no separate salt column is needed. Verification uses `bcrypt.compare`, not a manual string comparison. On this machine, one cost-12 hash took 231.649 ms, or about 4.317 guesses per second. SHA-256 took 0.00151089 ms per hash, or about 661,861.552 guesses per second. The ratio is roughly 153,320:1. Those numbers are from `docs/hashing.md` and `evidence/08-timing-bcrypt-vs-sha.txt`; they are not copied from a reference machine.

Login returns the same generic message, "Incorrect email or password," for a wrong email and a wrong password. When the account does not exist, the code still performs a dummy bcrypt comparison so the response time does not reveal whether the email exists. The rate limits are 10 registrations, 20 logins, and 5 password resets per IP per 15-minute window. The limiter runs before Zod, so invalid attempts count too. The in-memory store is suitable for a single-process demo; it resets on restart and does not coordinate across processes.

Verification uses a six-digit code with a seven-minute expiry, single use, and invalidation of the previous code when a new one is requested. Hard gating means the account starts in `PENDING_VERIFICATION`; a login attempt before verification returns HTTP 403, and the account becomes `ACTIVE` only after the code is accepted. The failure cases are a wrong code, an expired code, and an already-used code; all three return a generic error and do not reveal which condition failed.

### Where it goes wrong

The first failure is validating only on the client. The attacker does not use the form. The second is a schema that is too loose: `z.string()` without a maximum accepts a megabyte of text, and a regex that is not anchored accepts a valid substring inside an invalid string.

The third is inconsistent normalisation. If registration lowercases the email and login does not, the user creates one account and cannot sign in to it. If one path trims the password and the other does not, the same problem appears with a different symptom.

The fourth is a fast hash or a plaintext column. SHA-256, SHA-512, and MD5 are not password hashes; they are too fast. A cost that is too low makes offline cracking cheap; a cost that is too high makes login slow and gives an attacker a cheap way to exhaust the server's CPU.

The fifth is a rate limit that only counts one key. A per-IP limit is shared by everyone behind a NAT, so a campus or office can exhaust the quota together. It is also bypassed by rotating addresses, and it resets when the process restarts. A serious system adds per-account or per-email counters, a shared store such as Redis, and monitoring for distributed attempts.

The sixth is verification that stores the code in plaintext. If the database leaks while a code is active, the attacker can use it. The code should be hashed with a keyed hash, the same way a session token is hashed. The seventh is enumeration: different messages for "no such email," "wrong password," and "unverified account" tell an attacker which accounts exist and which are worth attacking.

The cost is account takeover, a locked-out user, a drained SMTP quota, or a support queue full of "I didn't get the email." The worst version is silent: the user believes the account is verified because the UI said so, while the server never accepted the code.

### What I got wrong

In Task 3 I treated client-side validation as if it were the control. The form was careful and accessible, and it still accepted a direct POST with `name: "x"`, `email: "not-an-email"`, `password: "weak"`, and `terms: false`, because the server only checked that the fields were truthy. The password was stored in plaintext.

I recorded both problems as Task 3 defects instead of hiding them. Defect 1 is plaintext password storage; Defect 2 is zero server-side validation. The bypass commit is `69103e6`. In Task 4 I fixed them with Zod schemas and bcrypt at cost 12. The lesson is that a beautiful form is not a security boundary. The attacker does not use the form.

I also learned a smaller lesson about rate limiting. I set a per-IP limit, then defeated my own limit by reaching the same server through a second local address. The first attempt used `192.168.1.20`, which was not assigned and timed out; after restarting with `HOST=0.0.0.0`, the loopback address received 429 and the LAN address `172.20.10.4` received 400 from Zod, which means the second address had a fresh quota. The evidence is `evidence/13-rate-limit-ip-change.txt`. The design is not wrong for a local demo, but it is not an identity limit. A per-IP rule is a speed bump, not a wall.

---

## Session 7 — Sessions, logout, account deletion, and compliance

*Recorded 9–21 November 2026.*

### The concept, in plain words

A **session** is a server-side record that a browser is logged in. The browser holds an opaque, high-entropy token in a cookie. The server stores a hash of that token and maps it to an account. The raw token is never stored in the database, so a database leak does not hand an attacker a usable cookie.

**Session hijacking** is what happens when someone else obtains that token and presents it. The server cannot tell the difference between the real user and the attacker, because the token is the proof. The attacker acts as the account owner, and the logs record the owner's identity.

**Logout** is two actions: delete the server-side session record, and clear the browser cookie. A front-end-only logout changes the screen and leaves the server record alive. The user believes they are out; the token still works.

**Soft delete** marks an account as scheduled for deletion without removing the row. A **grace period** is the window in which the account is locked but still recoverable. **Hard delete** is the purge after the window. A **scheduled job** is a separate process that finds expired accounts and purges them. The four terms are a process, not a single `DELETE` statement.

A **retention matrix** is a table of every significant column, whether it is purged or retained, the reason, the legal or business basis, and the duration. **Anonymisation** replaces identifying values with values that cannot reasonably be linked back to the person. It is not the same as deletion: the row remains, but the person is no longer identifiable. Pseudonymous data with a linkable account ID is still personal data; anonymised data is not.

### Why it exists

Sessions exist because HTTP is stateless. Without a session, the user would have to send a password with every request. A server-side session allows the server to revoke access instantly, which a self-contained token cannot do without a denylist. The failure it prevents is re-authentication on every page and, more importantly, the inability to cut off a stolen credential.

Logout exists because "I am done" must mean the credential is no longer usable. The failure it prevents is a shared computer where the next person inherits the previous user's session. The edge case is a network failure: the request never reaches the server, the screen says "logged out," and the session remains valid. A correct logout does not lie about success.

The deletion process exists because a manual row delete is both illegal and self-harming. It destroys the financial trail, breaks the books, and turns an audit gap into something that looks like concealment. The process exists to satisfy the erasure request without destroying records the business is legally required to keep.

The retention matrix exists because "delete everything" and "keep everything" are both wrong. It forces a decision per column, with a reason and a duration. It also exposes the conflict between the right to erasure and the obligation to retain financial records, so the conflict can be argued explicitly rather than discovered by a lawyer.

### A real scenario

Adaobi sells her salon and asks Kobo Watt to delete her account. If support deletes her `accounts` row by hand, the `payments` rows that reference that account lose their link. The ledger no longer reconciles. Six weeks later, a chargeback arrives and there is no record to defend it. The audit finds a gap and has to treat it as a possible concealment rather than a deletion request.

The lawful process is different. Support verifies Adaobi's password, sets `account_status` to `PENDING_DELETION`, stamps `scheduled_for_deletion_at`, sets `deletion_grace_until` to thirty days from now, deletes every session in the same transaction, and clears the cookie. Adaobi cannot log in. The row remains, so if she changes her mind on day 12, support can restore the account. On day 31, the purge job anonymises her name, phone, address, email, and password hash, deletes the remaining sessions, codes, and reset tokens, and sets the status to `PURGED`. The payment amount, reference, and timestamp remain, linked to an anonymous numeric account ID. The chargeback on day 40 can be defended without retaining Adaobi's identity.

The same customer also used a shared computer at a cybercafé. She signed in, checked her meter balance, and walked away without logging out. Because the idle timeout is declared but not enforced, the session remains valid for the full 24-hour absolute lifetime. The next person at that machine can read her meter history. That is Defect 2 in `docs/defects.md`, and it is the reason the handbook's final mistake is about a claim I wrote before checking the line that enforced it.

### How it is done

Session issuance uses `crypto.randomBytes(32).toString("hex")`, which produces a 256-bit raw token. The database stores only `SHA-256(raw_token)` in `sessions.session_token_hash`, along with the account ID, expiry, IP address, and user agent. The cookie is `kw_session`, with `HttpOnly`, `SameSite=Lax`, `Secure` in production, `Path=/`, and a `Max-Age` of 24 hours. `HttpOnly` prevents JavaScript from reading the token; `Secure` keeps it off cleartext connections; `SameSite` limits cross-site inclusion. None of them makes the token unstealable; they remove specific ways of stealing it.

The auth middleware reads the cookie, hashes the token, looks up the session, checks `expiresAt`, checks that the account exists, is not banned, and is not `PENDING_DELETION`, then attaches `req.user` and `req.session`. A missing or invalid session returns 401; a banned or deleted account returns 403; a logged-in user without the required role returns 403, not 401. The distinction matters: 401 means "who are you?", 403 means "I know who you are, and you may not do this."

Logout deletes the session row whose hash matches the cookie, then clears the cookie with `Max-Age=0`. The client must not claim success on a network failure. In this build, if the request fails, the UI tells the user the session could not be verified deleted and keeps them logged in. That is the safe failure: it is better to say "still logged in" than to fake a logout while the server row survives. The trade-off is recorded as Defect 3: on a shared computer, a user who closes the tab after a failed logout leaves a valid cookie behind.

Password reset is different from an ordinary password change. On reset, an atomic transaction updates the password hash, marks the reset token used, and deletes every session for the account. The user logs in again from scratch. An ordinary change may keep other sessions, depending on policy; a reset is a recovery action after suspected compromise, so every existing session is untrusted. Banking, health, and government systems generally treat both the same way, because the cost of leaving an attacker logged in is higher than the cost of asking the user to sign in again.

Account deletion is a soft delete followed by a scheduled purge. The request requires an authenticated session and the current password. The transaction sets `PENDING_DELETION`, stamps the request and grace timestamps, and deletes all sessions. The purge script `src/cleanup-job.js` finds accounts whose grace period has expired, and in a single transaction for the eligible batch deletes remaining sessions, verification codes, and reset tokens; anonymises email, name, phone, address, and password hash; sets `accountStatus = "PURGED"` and `isBanned = true`; and logs a start line and a finish line with counts. The start and finish lines are not decoration: a job that stopped running looks exactly like a job with nothing to do, and the counts are what tell them apart.

The job is a separate CLI process, `npm run purge:expired`, not a timer inside the web server. That is deliberate: a crash in the web process should not stop deletion, and a deletion run should not compete with request handling. In production, the host scheduler (Windows Task Scheduler, cron, or a platform scheduler) would invoke it daily. In this assessment it was run manually, twice, against the same data; the second run reported zero eligible accounts and changed nothing. Evidence 13 and 14 capture the two runs.

The retention matrix in `docs/retention-matrix.md` covers every table. Account IDs, status, role, ban flag, and the deletion timestamps are retained; email, name, phone, address, and password hash are purged or anonymised; sessions, codes, and reset tokens are purged; `payments` is retained permanently; `payment_logs` is retained for seven years; `knowledge_chunks` is retained indefinitely because it contains no personal data.

The conflict is explicit. The right to erasure (NDPA 2023 section 34, GDPR Article 17) points against the financial retention obligation (CAMA 2020 and FIRS tax rules, six to seven years). For monetary records, the retention obligation wins, under the legal-obligation and legal-claims exceptions. Kobo Watt refuses to delete the payment rows and instead anonymises the account, so the ledger stays balanced and the person is no longer identifiable. Anonymisation is sufficient when re-identification is not reasonably possible; pseudonymisation with a linkable ID is not enough, which is why the account ID link is documented and the direct identifiers are removed.

The admin route is a second kind of user. The role is stored on the account record. `requireRole("ADMIN")` checks the role, not just whether someone is logged in. The audit summary and the account-lock action are both behind that check. The copied-link test is the proof: log in as an ordinary customer, paste the admin URL, and the server returns 403 rather than the page. Evidence 16 captures the refusal.

State management is deliberately small. A 35-line `ClientStateStore` in `public/app.js` carries `lastAttemptedEmail` from a failed login into the reset and verification views, so the customer does not retype the address. It is in browser memory, with no server request. The honest answer in `docs/state-management.md` is that a third-party library was not needed for two strings. Kobo Watt would need one if the interface grew a real-time telemetry dashboard, optimistic offline mutations, or a multi-step wizard with shared validation state. Until then, a library would be architecture cosplay.

### Where it goes wrong

The first failure is front-end-only logout. The screen changes, the user is returned to the login form, and the session row stays alive until it expires. The second is the network-failure edge case: the request never reaches the server, the UI says "logged out," and the row remains. The third is the shared-browser confusion: if the middleware does not attach the correct user to each request, two people using the same browser can see each other's data.

The fourth is session fixation: a pre-login token is reused after login. The fix is to issue a fresh token on every sign-in. The fifth is weak cookie flags. Without `HttpOnly`, an XSS bug can read the token; without `Secure`, a network observer can; without `SameSite`, a cross-site form can trigger authenticated actions.

The sixth is a password reset that leaves other sessions alive. The attacker who stole a session keeps it after the victim resets the password, which defeats the point of the reset. The seventh is a deletion process that is not a transaction: a crash halfway leaves sessions deleted but the account active, or the account anonymised but the sessions alive.

The eighth is a job with no start and finish log. A stopped job and an empty job look the same. The ninth is a non-idempotent job: running it twice tries to delete the same rows again or re-anonymises an already-anonymised account. The tenth is an unpaginated query: loading every expired account into memory at once can exhaust the process during a churn event.

The eleventh is backups. A backup that never expires keeps the erased data alive after the live database has forgotten it. A 35-day rotation bounds the window but does not delete a specific person's rows from an existing snapshot on demand. The honest position is that the backup policy is a production requirement, not something this assessment implements or tests.

The cost is account takeover, a fake logout that leaves a valid session for 24 hours, an audit finding, a chargeback the business cannot defend, or a regulator complaint. The deletion job is the one place where a technical failure becomes a legal failure: a job that stops running looks exactly like a job with nothing to do, and the person who asked to be forgotten is still there.

### What I got wrong

I wrote in `docs/sessions.md` that sessions "are terminated upon 30 minutes of inactivity." When I checked `src/middleware.js`, it only compared `session.expiresAt` with the current time. It never updated a last-activity timestamp. The 30-minute idle timeout existed as a constant in `src/auth.js` and as a comment in the middleware, but it was not enforced. The session lived for the full 24-hour absolute lifetime. I corrected the document and recorded the gap as Defect 2; the corrected sentence now says the timeout is declared but unenforced, and the README's defect list points to the same lines.

This is exactly the viva failure the guide warns about: a confident explanation of a mechanism the code does not implement. The page looked secure because the constant and the comment said "30 minutes." The actual check was 24 hours. I should have traced the claim to the line that enforces it before writing it, not after.

A second version of the same mistake was in the retention matrix. I first wrote the S3 backup policy in the present tense, as if an encrypted bucket, a 60-minute WAL sync, and a 35-day rotation existed. They do not exist in this assessment. I corrected the section to say "Status: not implemented in this assessment" and to describe the production policy as a requirement. The lesson is the same in both cases: a document that describes the design intent in the present tense will eventually be read as a description of the system. The tense is part of the truth.

---

## Verification table: the seven mistakes

Each mistake is real and can be checked at the pointer below. The point is not that the mistakes are embarrassing. The point is that each one is specific enough to be verified, which is what the assessment asks for.

| Section | Mistake | Where to verify |
|---|---|---|
| 1. Design system | Generated CSS contained `on-primay-container` instead of `on-primary-container`; the role silently did not apply. | `task-01-design-system/docs/prompts.md` ("Corrective Prompt: On-Primary Container Typo Fix"); `task-01-design-system/docs/colour-roles.md` records the corrected name in both themes. |
| 2. Scaffolding | The README did not put the Node 22 requirement in front of the user before installation; a fresh user hit the failure at `db:init`. | `task-02-repository-and-scaffold/docs/readme-test.md` lines 46–49 and 74; the resulting README fixes are listed at lines 82–90. |
| 3. Information design | Fixed 40 px heading clipped at 180 px; `scrollWidth` 143 px against a 133 px box. | `task-02-repository-and-scaffold/docs/information-design.md` lines 81–91; `task-02-repository-and-scaffold/evidence/18-heading-wrap-bad.png`, `19-heading-wrap-good.png`, `20-responsive-three-widths.png`. |
| 4. Working tree | Added an optional referral-code field before checking that the business could honour it. | Commit `41d9728` (added), revert `ef7f409`; `task-03-client-validation/docs/rollback.md`; `task-03-client-validation/docs/field-justification.md`. |
| 5. Migrations | Added `last_login_at` to the schema and regenerated the client without a migration; the probe failed with `P2022`. | `task-04-server-security/docs/migrations.md` lines 33–37; `task-04-server-security/evidence/06-drift-error.txt` and `06b-drift-fixed.txt`; commit `324e213` records the schema/database state work. |
| 6. Server security | Treated client-side validation as the control; a direct POST with invalid data returned 201 and stored a plaintext password. | `task-03-client-validation/docs/defects.md` defects 1 and 2; commit `69103e6`; the Task 4 fix is in `task-04-server-security/docs/server-validation.md` and `task-04-server-security/docs/hashing.md`. |
| 7. Sessions and compliance | Wrote that sessions ended after 30 minutes of inactivity while the middleware only checked the 24-hour absolute expiry; also wrote the backup policy in the present tense although no backup system exists. | `task-05-sessions-compliance-defence/docs/sessions.md` (corrected item 3); `docs/defects.md` Defect 2; `docs/retention-matrix.md` section 2 ("Status: not implemented in this assessment"); `src/middleware.js` lines 38–43. |

## What this handbook does not cover

It does not replace the code. If a claim here matters to you, open the file and read the lines. The viva will ask you to find your own code, and a handbook that only teaches you to repeat sentences is worse than no handbook.

It also does not contain the primary research or the published piece. Those are separate deliverables: [`docs/interview-with-owner.md`](interview-with-owner.md) records the real business-owner conversation (including the missing agent cash-receipt reconciliation, per-customer plan/device records, mistake-correction workflow, backup requirements, and human-support needs that challenged the Task 1 design), and the published article ([*Why a Logout Button Can Lie*](https://www.linkedin.com/pulse/why-logout-button-can-lie-phebian-nwokeji-rw1pe)) is linked from the README with its screenshot in `evidence/17-published-article-screenshot.png`.

The areas I still do not understand are in `docs/what-i-do-not-know.md`. That list has eight items, and it is meant to be read in the viva. A short list would be a claim that I have finished learning, which would be false.
