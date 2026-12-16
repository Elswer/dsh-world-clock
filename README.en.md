# dsh-world-clock

**English** | [Русский](https://github.com/Elswer/dsh-world-clock/blob/main/README.md)

[npm](https://www.npmjs.com/package/dsh-world-clock) ·
[GitHub](https://github.com/Elswer/dsh-world-clock)

World clock and task balance in the DeepSeek Harness chat column.

A compact strip overlays the interface: two rows — Moscow and Beijing — with the
time and UTC offset. The strip lives in the corners of the **chat column** or in
its **header** strip: the sidebar width and an open right panel do not move it.
The top corners are measured from the bottom of the column header, so the strip
does not cover the session title, mode, or background-task counter. You can drag
the strip to any of the four corners or into free space in the header: while
dragging, dashed targets appear and the nearest one is highlighted. In the
header the strip becomes a single row and holds one city, selected in settings
(right-click the clock). The built-in city catalog contains 25 cities: Moscow,
Beijing, Tokyo, London, New York, and others.

Under the strip is the **current task balance**: a ▶ button on the left and an
amount to its right. By default the amount is in **dollars**; click the currency
symbol to toggle `$ ↔ ¥`. The button opens a panel with the total, a "Chat |
Folder" switch, the cost of each subagent (a scrollable list), providers, price
version, and exchange rate. A checkbox in settings hides the balance row if it
gets in the way.

Tokens are shown optionally: **uncached input**, **cached input**, and **output**
— each has a separate switch. The selected types appear in the row below the
clock, in the panel for the task, folder, and each subagent, and in the report.
The cost report is exported as `.md`, `.csv`, or `.xlsx`: what every chat, every
subagent, and the whole folder spent, with tokens broken down by provider.

![The clock in the lower-right corner of the chat column](screenshot.png)

## What it does

| | |
| --- | --- |
| Slot | `shell.overlay` (list, root) — above the frame, outside layout columns |
| Zones | `CITY_CATALOG` (25 cities, IANA zones); defaults `Europe/Moscow` (UTC+03) and `Asia/Shanghai` (UTC+08) |
| Placement | four chat-column corners (`br` by default, `bl`, `tr`, `tl`) and the strip in its header (`header`) |
| Position | measured from the DOM: the central column of the frame (`grid-area: 1/2`); top corners start at the bottom of its `header`; the free header strip starts at the left edge of the right-hand controls; falls back to window corners if the column is not found |
| Movement | drag with snapping to the nearest corner or the header; `←` `→` `↑` `↓` on the strip |
| Refresh | once a minute, on the minute boundary; with seconds enabled, on the second boundary |
| Time source | browser `Intl.DateTimeFormat`, with a calculated fallback |
| Settings | click the strip toggles seconds; drag sets the position; click the currency sign to switch currency; the "chat/folder" label switches scope; right-click opens settings (cities, balance checkbox, tokens, report); choices are stored in `localStorage` |
| Balance | projection `worldClockSpend` from the host: money from the session log and its subagents |
| Tokens | the same events, four kinds; published as a projection (`tokens`, `providers[].tokens`) and shown on demand |
| Report | session + provider table for the folder; export to `.md`, `.csv`, `.xlsx` — the file is assembled in the browser |
| Currency | USD by default, CNY by clicking the sign; DeepSeek uses two official tables, others use the `cnyPerUsd` rate (7) |
| Breakdown | panel on ▶: total, Chat/Folder, scrollable subagents, providers, models, price version, rate |
| Prices | built-in `lib/pricing.js`; overridden by `prices` in the plugin configuration |
| Dependencies | only `react` from the shell's static table |

Time is computed locally from the computer's system clock: the plugin makes no
network requests for it. Spending, on the other hand, comes as a ready value
from the host — the projection is calculated by the session registry itself,
without requests from the strip (see "Task balance").

## Installation

The plugin is a regular DSH bundle package. Use npm for the published package;
for local installation there are three equivalent routes.

### From npm

The package is published at <https://www.npmjs.com/package/dsh-world-clock>.

In DSH open **Plugins → Add plugin**, enter `dsh-world-clock`, and click
**Install**. Or run:

```powershell
dsh plugin --profile desktop add dsh-world-clock
```

If the command only adds the package to `dependencies`, include
`"dsh-world-clock"` in the profile's `dsh.profile.bundles` and restart DSH.

### 1. From a local archive via the Plugins page

1. Build the archive: `pnpm pack` in the plugin directory (this produces
   `dsh-world-clock-<version>.tgz`).
2. In DSH open **Plugins → Add plugin**, specify the full path to the archive
   or the plugin directory, and click **Install**. Then click **Enable now**.
3. Reload the window (Ctrl+R).

The field accepts a package name, a git URL, a tarball, or an absolute local
path.

### 2. With the `dsh plugin` command

```powershell
dsh plugin --profile desktop add "D:\path\to\dsh-world-clock"
```

or from an archive:

```powershell
dsh plugin --profile desktop add "D:\path\to\dsh-world-clock-<version>.tgz"
```

Then add the package to the profile's `dsh.profile.bundles` —
`dsh plugin add` only adds it to `dependencies`:

```jsonc
// C:\Users\<you>\.dsh\profiles\desktop\package.json
"dsh": { "profile": { "bundles": [ /* … */ "dsh-world-clock" ] } }
```

Restart DSH.

### 3. Manually

1. Copy the plugin directory to
   `C:\Users\<you>\.dsh\profiles\desktop\node_modules\dsh-world-clock`.
2. In `C:\Users\<you>\.dsh\profiles\desktop\package.json`, add
   `"dsh-world-clock"` to `dsh.profile.bundles` (and a
   `"dsh-world-clock": "0.5.2"` entry to `dependencies` if you track versions).
3. Restart DSH Desktop.

### Updating an existing installation

From the plugin repository: build the archive and install it into the profile
with one command.

```powershell
pnpm pack
node scripts/install-profile.mjs desktop
```

The script copies the package files over `node_modules\dsh-world-clock` and
points the profile's `dependencies` entry to the new archive. Then press Ctrl+R
in the DSH window. The `--dry` flag prints the plan without writing; the profile
name (`desktop`, `web`, …) is the first argument.

## Configuration

There is no separate settings page — the plugin is intentionally minimal.
Appearance lives in `lib/client.js`:

- **City list** — the `ZONES` array: `timeZone` (any IANA zone), `labelKey`, and
  `accent` (label colour).
- **Default corner** — `DEFAULT_ANCHOR` (`"br"`); the edge inset is
  `SNAP_INSET_PX` (12 px, also used by `.dshwc[data-anchor=…]`).
- **Seconds by default** — `readSecondsPreference()` returns `false`; change it
  to `true` if you always want seconds.
- **Currency and scope** — click the currency sign and the "chat/folder" label;
  the choice is stored in `localStorage` (`dsh-world-clock:currency`,
  `dsh-world-clock:scope`), not in the configuration.
- **Visible subagent rows** — `SUBAGENT_ROWS_VISIBLE` (3) and
  `SUBAGENT_ROW_PX` (24) in `lib/client.js`; the list height is their product.

The only profile-level setting is **model prices**. It lives in
`cordis.patch.yml`, in the `config` section of the plugin entry:

```yaml
- insert:
    - id: dsh-world-clock
      name: dsh-world-clock
      config:
        prices:
          "my-model": { cacheHit: 0.1, cacheMiss: 1, output: 2, currency: "USD" }
        cnyPerUsd: 7
```

Values are per 1,000,000 tokens (`cacheHit` — cache reads, `cacheMiss` — fresh
input, `cacheWrite` — cache writes, `output` — responses). An entry overrides
the built-in price for exactly that model; specify `currency` only when the
model needs a currency other than the vendor's native one (Chinese vendors —
CNY, foreign vendors — USD). The built-in price list and its version are in
`lib/pricing.js` (`V4_RATES`, `MODEL_PRICES`, `PRICES_VERSION`); the version is
printed in the amount tooltip so you can see which snapshot was used.

`cnyPerUsd` is an approximate rate for models without an official price in the
second currency: **1 $ = 7 ¥**. DeepSeek is calculated in USD and CNY from two
official tables; the rate is not applied to it. The rate is printed in the panel
and tooltip so the source of the second currency is clear.

The label languages are Russian, English, and Chinese (`DICT`); captions come
from the shell dictionary when the `locale` service is available.

## Strip placement: corners and header

The strip sits in one of the four corners of the chat column **or** in its
header strip — the free space between the session title and the right-hand
controls (context indicator, language, mode, "⋯"). The position is stored in
`localStorage` under `dsh-world-clock:anchor` with values `br`, `bl`, `tr`,
`tl`, or `header`.

| Action | What happens |
| --- | --- |
| Mouse or touch drag | after 4 px (`DRAG_THRESHOLD_PX`) the strip follows the pointer; dashed targets appear at the column corners and in the header strip, and the nearest one is highlighted |
| Release over the column | the corner is chosen by the strip centre (`nearestAnchor`), and the strip snaps with a 12 px inset |
| Release in the header strip | binding `header`: the clock becomes one row; on the first such move, settings open so you can choose the city |
| Leaving the column | impossible: coordinates are clamped to its rectangle (`clampValue`) |
| Short click | still toggles seconds; a click after dragging is suppressed by `skipClick` |
| Right-click | opens settings — an entry point exists even when the balance checkbox is cleared |
| `←` `→` `↑` `↓` | move the binding along one axis: horizontal or vertical position is preserved; `↑` from a top corner moves into the header, `↓` from the header returns to `tr` |
| `Ctrl+R` | resets nothing — position, cities, checkboxes, and tokens survive a reload |

**Where exactly in the header.** The header belongs to the shell: the plugin
does not insert its own nodes, it overlays a layer. The right limit is the left
edge of the right-hand controls group (`headerSlot`): elements pinned to the
right edge are joined into a chain using an 8 px gap, and its left edge becomes
the boundary. The left limit is the right edge of the session title. Shell class
names are not used, so CSS-module renames do not break the measurement; if the
header or controls cannot be found, the strip stays at the right edge of the
header with a 12 px inset.

Header height is accounted for as well: if the header is taller than 56 px, it
is two-row (the "Chat / Trace" tabs follow the title), and the clock aligns with
the first row rather than the middle of the whole header.

While dragging, the root gets `data-dragging="1"`, the targets become visible,
and the strip itself gets pixel `left`/`top` coordinates; after release the
inline styles are removed and only CSS rules keyed by `data-anchor` apply. The
gesture does not interfere with clicks or block the page: `touch-action: none`
applies only to the strip, and the `shell.overlay` layer remains click-through.

## Task balance

Under the strip is the balance of the open task: a `▶` button on the left and
the amount to its right. By default the amount is shown as `≈ $0.18`; the
currency sign is a separate button that toggles `$ ↔ ¥` on click. Below the
amount is the "chat/folder" label: clicking it switches scope.

**Where the number comes from.** Not from a request or polling: the host half of
the plugin (`lib/index.js`) declares the `worldClockSpend` projection in the
`sessionProjections` registry. The registry runs it over committed log events,
stores the finished value in the session-list summary and the open chat stream,
and the client reads it from the list store (`useSyncExternalStore`). The number
therefore updates on its own without a single network operation from the strip.
Without the registry (an older profile), the row simply is not rendered and the
clock still works.

**What is included.** "Chat" mode — the cost of the open session plus all its
subagents, including nested ones, each session counted exactly once. "Folder"
mode — all root chats with the same `cwd` as the open task, together with their
subagents; tasks in other folders are excluded. "Folder" is unavailable when
the task has no working folder: the tab in the panel is disabled and the label
stays "chat". A normal fork is not a subagent and counts as a separate chat.

**What is counted.** Only events of the session itself: context inherited from
the parent on fork is only model context; the parent already paid for it. The
usage sample comes from `assistant/message` (the `usage` field or the last usage
chunk of the stream) and from `assistant/attempt`; a repeated sample for the
same turn and step **replaces** the previous one instead of adding to it, so a
retry is not counted twice, and `llm/retry-started` closes the replacement slot
for the next attempt.

**How money is counted.** Tokens × price per million, separately by kind: fresh
input uses `cacheMiss`, cache reads use `cacheHit`, responses use `output`.
Cache writes are priced at their own rate, falling back to the normal input
price when the vendor does not publish one. For DeepSeek the rate depends on
the phase, taken from the event time rather than calculation time: weekdays
09:00–12:00 and 14:00–18:00 Beijing time are peak; everything else (including
weekends and Chinese holidays) is off-peak. Tokens are counted internally but
are not shown in the interface — only money is.

**Currencies.** **US dollars** by default. DeepSeek in USD and CNY uses two
official provider tables, so `$` and `¥` are not conversions of each other.
Other models publish a price in one currency; the second is derived at the
`cnyPerUsd` rate (7 by default, configurable). The rate is printed in the panel
and tooltip. If an override uses a currency other than USD or CNY (for example,
EUR), it cannot be converted: the amount stays in its native currency and is
listed under "Not converted".

**Subagents.** The panel shows an aggregate "Subagents (N)" and a list of
"name — cost" rows sorted from highest to lowest. **3 rows** of 24 px are
visible; the rest are reachable by scrolling (the scrollbar is thin and the list
is keyboard-focusable). A subagent with no data yet is shown with a dash and
counted in "No data for N" so the total does not look complete.

**When there are no numbers.** While the log has no spending events, the row
shows `≈ —` and the panel says "no data". If a model has no price in the price
list, its tokens are counted internally but yield no money: the model is listed
under "No price in price list". An invented price is worse than no price.

**Panel.** The button has `aria-expanded` and `aria-controls`; the panel closes
on a second click, on `Esc`, and on a click outside the stack, returning focus
to the button. The panel is absolutely positioned inside the stack, so it moves
with the strip when dragged; from bottom bindings it opens upward, from top
bindings and the header downward, flips at the window edge, and its height is
limited by the remaining window space. The `▶` triangle is drawn with CSS
borders and rotates 90° when the panel is open.

The panel has three modes (`data-mode`): `balance` — breakdown, `settings` —
settings, `report` — report. They are switched by the gear in the panel header,
the "Cost report" button, and the "Back to balance" button; the cross closes the
panel.

The `▶` button means "task balance" specifically, not "the panel in general":
if the panel was open on settings or the report, `▶` switches it to the
breakdown; after closing, it opens the breakdown again rather than the previous
mode. Settings are opened by the gear and by right-clicking the clock; the
report is opened from settings.

## Cities and the balance checkbox

The header holds one city; a corner holds two. Both are chosen in settings
(right-click the clock or the gear in the panel):

| Setting | `localStorage` key | Default |
| --- | --- | --- |
| Header city | `dsh-world-clock:city-1` | `moscow` |
| Second city for corners | `dsh-world-clock:city-2` | `beijing` |
| "Show task balance" checkbox | `dsh-world-clock:balance` | `1` |

The `CITY_CATALOG` list contains 25 cities with IANA zones and names in three
languages: Moscow, Beijing, Hong Kong, Tokyo, Seoul, Singapore, Bangkok, Delhi,
Dubai, Tel Aviv, Istanbul, Tbilisi, Yerevan, Almaty, Tashkent, Minsk, Warsaw,
Berlin, Paris, Madrid, London, New York, Los Angeles, São Paulo, Sydney. To add
a city, just add a row to the array — no YAML or restart is required.

The balance checkbox hides the row with `▶` and the amount but does not prevent
opening settings: right-clicking the clock always works. Choosing the same city
twice does not duplicate the row.

## Providers and keys

The plugin contains no provider keys — neither qcode nor DeepSeek. It does not
read, store, or send them anywhere: the plugin makes no network requests at all
(`test/secrets.test.mjs` guards that boundary). Browser storage under settings
contains only `dsh-world-clock:*` keys — city, currency, scope, the balance
checkbox, and token types. There is no API-key field in the interface either:
the clock does not need one.

Providers and their keys are DSH's responsibility, not the plugin's:

- a provider is configured in DSH settings (providers and models) or by an
  entry in the profile's `cordis.patch.yml`;
- the key is read from the environment variable named by the provider
  (`apiKeyEnv`) — for example `QCODE_API_KEY` for qcode. The profile's
  `cordis.patch.yml` contains only the variable name, not the key itself;
- `deepseek-account` uses the DSH account token and needs no separate key.

Clock settings include a **"Providers"** section: it shows which connections
have contributed to this task's spending and reminds you that keys are not
entered here. Its rows match the balance panel: provider name and its share of
the amount, in the display currency. If there have been no requests yet, the
section says "no requests in this task yet".

The practical meaning: if a provider is not connected in DSH, there are no
requests through it and it does not appear in spending; if it is connected but
the model is missing from the price list, no money is charged for it and the
model name goes under "No price in price list". The number under the clock does
not depend on any key: it is an estimate from the session log.

## Tokens

Settings have three independent switches: **uncached input**, **cached input**,
**output**. All are off by default, so the row looks as before.

| Where | What is shown |
| --- | --- |
| Row below the clock | selected types in a third row: `in 12.3k · cache 8.1k · out 4.2k` |
| Panel: this session, "Current chat", subagents, providers | the same types to the right of the amount |
| In the header | amount and scope label in one row, tokens below |

"Cached input" means cache reads plus cache writes: both price-list rows apply
to cached context. In the report they are separated into columns again. Tokens
are not recalculated on the client: the host half publishes them as part of the
projection (`tokens` and `providers[].tokens`); the client only sums rows.

Tokens in the row are secondary, not money: the amount stays primary. No
invented abbreviation for small numbers is used; thousands are printed as
`12.3k`, millions as `1.23M`.

## Cost report

The "Cost report" button in the panel (also available from settings) builds a
table for the whole working folder: each row is a "session + provider" pair, so
switching providers inside a task does not lose money.

| Column | What it contains |
| --- | --- |
| Type | "Task" or "Subagent" |
| Task / subagent | session title, otherwise a short id |
| id | session identifier |
| Provider | `deepseek-account`, `qcode`, … |
| Cost | in the display currency (USD by default) |
| Uncached input, Cache: read, Cache: write, Output | tokens by kind |

Below the table is the folder total. Export uses three buttons: `.md`, `.csv`,
and `.xlsx`. The file is assembled in the browser (`Blob` + `a[download]`);
the plugin needs no disk access. CSV is written with a BOM and semicolons so
Excel with a Russian locale opens it correctly. XLSX is assembled by hand: an
uncompressed ZIP plus a minimal XML set, bold headers, and numeric cells.
The file name is `world-clock-<folder>-<date>-<time>.<ext>`.

## How the chat column is found

The chat column has no slot of its own, so its rectangle is read from the DOM:

1. walking up `parentElement` from the component root looks for the
   `[data-shell-overlay]` layer (`findLayer`);
2. from that layer's parent (the frame), it takes the child with computed
   `grid-column-start: 2`, the central column (`findColumn`); the fallback is
   the `…_centerCol` class from the shell CSS module;
3. the column rectangle is translated into layer coordinates and applied to the
   root as inline `left`/`top`/`width`/`height` styles (`measureSeat`). The root
   corners become column corners, and four `data-anchor` rules position the
   strip around them. The `data-area` attribute reports the result: `chat` or
   `window`;
4. inside the column it finds the header — the first full-width `header`
   (`headerGuard`) — and its bottom goes into the root's `--dshwc-top` variable.
   Top bindings are computed as `calc(var(--dshwc-top) + 12px)`, so the strip
   sits below the session title instead of on top of it. Bottom bindings stay
   at the column edge;
5. the free strip in that header is measured by `headerSlot`: from the header
   descendants it finds the left edge of the right-hand controls group, which
   becomes the right limit of the strip. The strip is included in the
   measurement (`headTop`, `headHeight`, `headLeft`, `headRight`, `headBottom`),
   and the `header` binding places the stack there with inline styles.

The header is found by semantics, not by CSS-module name: any `header` at least
half the column width and no taller than 60% of column height qualifies. This
rejects headers inside the conversation, and class renames in the shell do not
break the measurement.

Position is recalculated when the layout changes: `ResizeObserver` on the frame
and the column itself (drag-resizing, opening the right panel, window size),
`MutationObserver` on the frame (column replacement), window `resize`, and a
fresh measurement at the start of a gesture. Comparison uses a half-pixel
tolerance (`sameSeat`), so width animations do not cause extra redraws.

If the column cannot be found — a different layout, a test, or a preview
without a frame — the root stays stretched across the entire layer (`inset: 0`)
and the binding honestly works by window corners.

## Removal

- Through the Plugins page: **Remove** on the plugin card.
- Manually: remove `"dsh-world-clock"` from `dsh.profile.bundles`, then delete
  the `node_modules\dsh-world-clock` directory.
- Reload the window.

## How it works

DSH assembles the GUI browser side from packages' "client halves". The plugin
declares its client half in `package.json`:

```json
"dsh": {
  "bundle": { "patch": "./cordis.patch.yml" },
  "client": { "platform": "web", "inject": [] }
}
```

`cordis.patch.yml` inserts an entry into the loader tree; by its name,
client-modules finds the package, reads `dsh.client`, serves `./client`
(`lib/client.js`) to the browser, and turns it into a lazy CJS module.

`lib/client.js` registers a factory in `window.__ModuleLoader__` and exports
`apply(ctx)` and `inject = ["slots"]`. In `apply` the plugin:

1. registers dictionaries in the `locale` service (if present),
2. adds CSS to `<head>` through `ctx.effect` (removed when the plugin is
   disabled),
3. registers the component in the `shell.overlay` slot through `slots.inject`.

`shell.overlay` is a list above the frame: the layer stretches across the frame
but has `pointer-events: none`; only the strip itself is clickable, so the clock
does not interfere with the chat or panels. The component root is placed over
the chat-column rectangle, and the strip inside it is positioned by
`data-anchor`: moving to any corner is a change of one attribute, without
recomputing layout.

Inside the component, time uses `Intl.DateTimeFormat` with `timeZone` and
`hourCycle: "h23"`, and the offset comes from `timeZoneName: "shortOffset"`. The
timer is re-armed for the minute boundary (or second boundary), so time does not
drift and does not wake the browser with unnecessary ticks; returning to the tab
updates the reading immediately.

The host half (`lib/index.js`, `lib/usage.js`, `lib/pricing.js`) draws nothing
and caches nothing on disk: it is a pure function "log → tokens → money". Its
only integration point is `ctx.inject(["sessionProjections"], …)`, so without a
projection registry the plugin degrades to a clock instead of failing.

## Checks

```powershell
node test/client.test.mjs      # time, cities, corners and header, tokens, settings, report, panel
node test/usage.test.mjs       # log folding: usage, retries, fork, display currencies, price overrides
node test/pricing.test.mjs     # price list, DeepSeek phases, price lookup, currency conversion, cost
node test/projection.test.mjs  # projection: client view, tokens, registration, configuration
node test/license.test.mjs     # notices, both copyrights, archive and installation contents
node test/secrets.test.mjs     # no keys and no network: code, configuration, browser storage
node test/render-preview.mjs   # theme, placement, and header previews + geometry checks
```

All files except the preview are plain Node tests with no browser and no
dependency installation; each prints a list of checks and a final summary.

`test/client.test.mjs` has a dedicated block for the new behaviour: the city
catalog (unique ids, zones accepted by `Intl`, three names), choice storage, the
balance checkbox and token types, free header strip measurement (right limit by
left-hand controls, gap chain), single-row header rendering, token sums per
task, subagent, and provider, report rows, and `.md`, `.csv`, `.xlsx` assembly
from the same data. A separate test pins down `▶` behaviour: after settings and
after closing the panel it opens the balance breakdown rather than the previous
mode. Two more check the "Providers" section: the list of connections with
amounts in the display currency, and the absence of any key fields there — only
checkboxes.

`test/secrets.test.mjs` keeps the "no keys" promise: it reads exactly the files
that go into the profile (`lib/*.js`, `cordis.patch.yml`, `package.json`) and
fails if `fetch`, `XMLHttpRequest`, `WebSocket`, `Authorization`, an `sk-…` key,
reading a key from `process.env`, or a password field appears. It also checks
browser storage: every settings key begins with `dsh-world-clock:` and is
written only through the constant.

`test/license.test.mjs` prevents shipping the package without the upstream
license: it verifies that `THIRD-PARTY-NOTICES.md` exists, carries the upstream
copyright verbatim and the full MIT text of dsh-api-dashboard, that both
copyrights are in `LICENSE`, and that the file is listed in `files` (otherwise
`pnpm pack` would omit it) and in the installer's `FILES` (otherwise it would be
missing from the profile).

`test/render-preview.mjs` starts a mini-React and the real `lib/client.js` in
headless Chrome: two screenshots show the strip in the interface, a third
(`out/preview-corners.png`) shows all four bindings, a drag state with a
highlighted target, and the expanded balance panel, and a fourth
(`out/preview-header.png`) shows the clock in the header with balance and
tokens, the header without balance, settings, and the report. The script also
reads the geometry report from the page and checks its numbers: the root must
match the chat column, bottom bindings must be 12 px from its edge, top ones
12 px below the header without covering it, the balance row must hug the same
edge as the strip, the expanded panel must stand above the row and stay inside
the window, and the header variant must fit its height without reaching the
right-hand controls. The browser also tests `▶` behaviour with a real click:
after settings and after the report, the panel must open in `balance` mode,
not the previous one. If Chrome is not found (or the sandbox prevents launching
it), the pages are still generated in `out/` and screenshots are skipped.

## License and third parties

The package's own code is MIT, see [LICENSE](LICENSE). The balance is not all
original code: the price table, Chinese holidays, and log-folding rules were
ported from [dsh-api-dashboard](https://github.com/133563825as-ai/dsh-api-dashboard)
1.7.2 (MIT, Copyright (c) 2026 dsh-api-dashboard contributors). The upstream
plugin's author is [133563825as-ai](https://github.com/133563825as-ai). The full
list of borrowed material, the upstream source link, and its license text are in
[THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md); the file is included in the
archive and in the profile installation, so it ships with the package.

## Limitations

- The strip covers the corner where it sits: in the lower-right it may overlap
  composer buttons, and in the upper corners — the first message in the
  conversation (but not the header). Move it with a gesture or change
  `SNAP_INSET_PX`.
- The free header strip is calculated from other elements: if the shell
  rearranges its right-hand cluster (for example, hides the context indicator),
  the boundary shifts, but the clock stays in the header with a different inset.
  If the header cannot be found, the `header` binding is not offered and a move
  snaps to a corner.
- The header holds one city; corners hold two. This is a space limit, not a
  logic limit — the second city is chosen in settings and shown in corners.
- The report counts only sessions visible in the list: a session not yet in the
  snapshot will not appear until the list refreshes.
- The column rectangle is read from shell markup (`[data-shell-overlay]`,
  `grid-column-start: 2`). If DSH changes its layout, the plugin will not break
  but will fall back to window corners — visible as `data-area="window"` on the
  root.
- Dragging requires pointer precision: the strip chooses the nearest corner by
  its own centre, not by the cursor. The arrow keys are available for keyboard
  use.
- The clock shows the computer's time; if the system clock is wrong, so is the
  clock.
- The amount below the clock is **an estimate from the log**, not a provider
  bill: discounts, bonuses, refunds, and billing errors are invisible in the
  log and therefore in the number. That is why the amount starts with `≈`.
- For non-DeepSeek models, the second currency is approximate: conversion uses
  `cnyPerUsd` (7 by default). DeepSeek is converted between USD and CNY using
  official tables. An override currency other than USD/CNY is not converted and
  is marked "Not converted".
- A subagent's cost comes from the cached view of its row in the session list:
  it may lag until a checkpoint or list refresh. External subagents
  (`mode: "external"`) have no local log and are not counted.
- A model missing from the price list costs no money even though tokens were
  spent: its name appears under "No price in price list". A price can be added
  through `prices` in the plugin configuration.
- Spending is calculated from committed log events, so the latest response may
  appear in the number with a small delay — until the event is committed.
