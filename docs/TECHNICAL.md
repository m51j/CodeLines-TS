# Technical reference

Development, packaging, storage, and analysis details for CodeLines. See the [README](../README.md) for installation and everyday use. The desktop application uses Electron, TypeScript, and React.

## Updates and releases

`src/main/updater.ts` wraps electron-updater with the GitHub provider set in `package.json` (`build.publish`). Packaging writes `resources/app-update.yml` into the app and `release/latest.yml` next to the installer. The updater checks 10 seconds after startup and every six hours while `settings.updates.autoCheck` is on; **Check for updates** in About, the command palette and the tray always works. The installed app downloads in the background and installs on **Restart to update** (a silent NSIS run that keeps the install folder) or when the app quits. The portable build, detected by `PORTABLE_EXECUTABLE_DIR`, only reports a new version and opens the release page. Updates are off in development and under `CODELINES_TEST=1`. Set `CODELINES_UPDATE_FEED` to a URL serving a `release/` folder (for example `npx http-server release`) to test the whole flow against a local generic feed.

Update requests go through electron-updater's own `electron-updater` session. The request filter that keeps the app window offline applies only to the default session, so it does not block them.

To publish a release, set `version` in `package.json`, add a `## <version> — <date>` section to `CHANGELOG.md`, commit, then push a matching tag:

```powershell
git tag v1.2.0
git push origin v1.2.0
```

`.github/workflows/release.yml` checks the tag matches `package.json` and that CHANGELOG has notes for it. It runs the same audit, verification, packaging and packaged tests as the manual artifact workflow. Then a separate job with `contents: write` publishes the release: both executables, the installer `.blockmap`, `latest.yml` and `SHA256SUMS.txt`. Installed copies see a release once it is published (not a draft or prerelease). File names contain no spaces, so the names in `latest.yml` match the uploaded assets.

## Verify downloads

Packaging also generates `release/SHA256SUMS.txt` for both executables. Run `npm run checksums:verify` to check a local build. To verify downloaded files without Node.js, place both executables and `SHA256SUMS.txt` in one folder and run this PowerShell command from that folder; it throws if a file is missing or its content differs:

```powershell
$entries = @(Get-Content -LiteralPath .\SHA256SUMS.txt -ErrorAction Stop)
if ($entries.Count -ne 2) { throw "Expected checksums for both executables" }
$entries | ForEach-Object {
  if ($_ -notmatch '^([a-fA-F0-9]{64})  (.+)$') { throw "Invalid checksum entry" }
  $expected = $Matches[1]
  $file = $Matches[2]
  $actual = (Get-FileHash -LiteralPath $file -Algorithm SHA256 -ErrorAction Stop).Hash
  if ($actual -ine $expected) { throw "Checksum mismatch: $file" }
  Write-Host "Verified: $file"
}
```

Git must be installed on PATH only for the optional history feature. SQLite is part of Electron's bundled Node runtime. Both tokenizer vocabularies are bundled into the scan worker. Runtime analysis does not download anything.

## Reproducible development

Builds require Windows x64, Node.js 24+, npm, rustup with Cargo and the MSVC C++ build tools, and Git for history tests. The local build and all three Windows workflows use the toolchain in `rust-toolchain.toml`. CI caches Cargo downloads and the native build directory. Run the commands below from the repository root.

On Windows, double-click `run.bat` to build and launch the application, or `build-release.bat` to build both the installer and portable executable in `release/`. Both scripts work from any current directory and run `npm ci` automatically when the required local tools are missing. The release script pauses when finished; both scripts pause on errors so the details remain visible.

```powershell
npm ci
npm run dev
npm run typecheck
npm run lint
npm test
npm run build
npm run start
npm run test:desktop
npm run package
npm run checksums:verify
npm run test:desktop -- --packaged
npm run test:portable
```

`npm run verify` runs type checking, lint, unit/service tests, and a production build. `npm ci` uses the checked-in lockfile. Development and packaging dependencies require network access at installation; the installed app works offline. The development command builds desktop entry points and starts a loopback-only Vite server. Renderer changes reload automatically; restart the command after main/preload/worker changes. Production startup loads local built files. `npm run package` builds Windows x64 executables and their checksums without publishing them; `npm run checksums` regenerates the manifest only when both nonempty executables exist.

`npm run test:desktop` launches Electron with isolated temporary projects, agent roots, and data. `--packaged` tests `release/win-unpacked/CodeLines.exe`. Set `CODELINES_TEST_EXECUTABLE` to test an installed executable instead. Desktop tests cover real workers, dialogs with test-selected paths, exports, UI navigation, themes, cancellation, conflicting operations, and offline standalone reports. Screenshots are saved under `artifacts/desktop/`.

## Local data and import

Application data is stored under `%LOCALAPPDATA%\CodeLines-TS`:

- `settings.json`: schema version 1, projects, settings, latest scan, latest complete history.
- `daily-log.json`: legacy-compatible daily schema version 1.
- `ai-report.json`: typed combined and Claude payloads, adapter statuses, and active minutes per day and session.
- `widget.json`: the desktop widget's position, size, tab, and period.
- `ai-usage/cache/`: versioned per-source caches, one JSON line per log; full rescan bypasses them.
- `ai-usage/archive/`: usage whose source logs are gone, one append-only file per agent. It cannot be rebuilt, so include it in backups. Deleting a file here removes that agent's archived usage.
- `migration.json`, `migration-backups/`: import fingerprints and recoverable source and destination copies.

Electron's Chromium profile remains at `%APPDATA%\CodeLines TS` for compatibility with existing installations. The installer identifier and `%LOCALAPPDATA%\CodeLines-TS` application-data path are also unchanged by the display-name update. `CODELINES_DATA_DIR` overrides both locations for isolated tests or a custom data location. `CODELINES_AGENT_HOME`, `CODELINES_AGENT_APPDATA`, and `CODELINES_AGENT_LOCALAPPDATA` redirect agent discovery in tests; production defaults are the current user's actual local agent locations.

In Settings, choose **Import legacy CodeLines data** to read `%LOCALAPPDATA%\CodeLines\settings.json` and `daily-log.json`. Import is explicit; development never reads or modifies legacy files automatically. First import into an empty data store adopts legacy settings, project IDs, snapshots, and history. On subsequent imports current settings take precedence, projects merge by normalized path, identities are remapped consistently for duplicate roots, compatible snapshots merge, and daily entries keep the later per-project scan. Historical AI totals never shrink. Incompatible existing scan contracts remain separate in recovery copies. The exact source files and pre-import application state are backed up before writes. Repeating identical imports is idempotent. Every import also reads `%LOCALAPPDATA%\CodeLines\AgentUsage\cache` and archives the usage of logs that no longer exist.

Writes are serialized per file, flushed to unique temporary files, and atomically renamed. A `.bak` keeps the previous saved version, except for the AI usage caches, which are rebuilt from the logs. Malformed JSON/schema data is copied to `.invalid-<timestamp>-<id>` before recovery from `.bak` or defaults. An unreadable daily log prevents overwriting that log; resolve access and reopen the app to resume daily recording. Importing a malformed legacy document fails without changing it.

## Counting and exclusions

Available scopes include source only, source plus configuration, and all verified text. The scanner and Git history share 313 display groups across 596 extensions or suffixes and 25 exact names. Exact names take precedence over compound suffixes and extensions. Established groups such as C/C++ and TypeScript retain their display names while selecting the matching parser for each file. Ambiguous extensions have one owner, including Objective-C for `.m`, Perl for `.pl`, Verilog for `.v` and Vyper for `.vy`. Godot scripts and shaders count as source. Scenes, resources and `project.godot` count as configuration.

Each analyzer worker starts a local Tokei helper on demand and reuses it. The worker reads each file once, tokenizes the original decoded text and sends UTF-8 text over a length-prefixed pipe. Tokei counts code, comments and blanks, including embedded languages. CodeLines computes the overlapping mixed-line metric and handles documentation content, additional extensions and comment markers. Mixed lines count toward code only. A trailing newline creates no extra line. Jupyter line counts describe cell sources, excluding outputs, while bytes and tokens still describe the original file.

CodeLines examines candidate lines containing comment, template or regex delimiters to compute mixed lines. JavaScript and TypeScript regex literals that could confuse quote handling are masked only in the input sent to Tokei. The original token input stays unchanged. The [audit notes](AUDIT.md) describe the legacy analyzer.

| Path | How the scanner assigns it |
| --- | --- |
| `.d`, `.inc`, `.cls`, `.pp` | The first 16,384 decoded characters must contain recognizable syntax. Build dependencies and uncertain matches stay out of source counts. |
| `.in`, `.tpl` | Recognized template or Autoconf syntax selects the relevant language. Requirements and Makefile input templates count as configuration. |
| `.hex`, `.ihex`, `.svg` | Resources contribute content lines only under All verified text. |
| `.po`, `.pot`, subtitle `.srt` | Documentation contributes content under All verified text. Explicit SRecode syntax selects the template parser. |

Unrecognized text remains available under All verified text. These rules are heuristics and can miss a source file with little distinguishing syntax. For ambiguous Git paths the history worker streams blobs in batches from the compared revisions, including deleted files.

The Files tab and CSV/JSON exports identify the engine. An unavailable helper, failed parse or inconsistent total triggers a CodeLines fallback and a project warning. A worker restarts a disconnected helper on the next eligible file and waits 30 seconds after three consecutive failures. Daily entries track fallback counts separately. Comparisons recognize the earlier `(fallback)` suffix and flag genuine engine, scope and tokenizer changes. The new rules use the CodeLines v2 counting label.

The build and test scripts compile the pinned Rust helper with `cargo build --locked` and stage it under `artifacts/native` for packaging outside the ASAR. To update Tokei, update `native/Cargo.toml` and its lockfile, run `npm run native:sync`, then review the generated registry, conflicts and tests. End users need no additional runtime.

After building, run `npm run benchmark:lines -- path/to/frozen/src` against an unchanged source directory. It reports line analysis with a single reusable helper and the full scan with four warmed analyzer workers. Two warmup runs precede nine measured runs for each metric. Compare the medians and check file, line and token totals before interpreting any timing differences.

Scanning handles BOMs, strict UTF-8, UTF-16, binary detection, file-size limits, bounded I/O parallelism, cancellation, and unreadable-path warnings. Symbolic links/junctions are skipped to prevent loops. Nested checkouts/worktrees are excluded. A folder named `packages` is excluded only when its contents identify a NuGet restore folder, preserving npm/pnpm workspaces.

Ignore precedence is global rules → root/nested `.gitignore` → project rules. Ordered negation, directory rules, `*`, `**`, `?`, and anchoring are supported. Default-exclusion revision 1 removes the retired `packages/` default and adds AI worktree defaults once, preserving other user edits. Revision 2 adds Godot's editor caches (`.godot/`, `.import/`) the same way.

## Git history

Enable history in Settings. Periods are 7, 30, 365, or custom 1–36500 days. Activity compares every selected first-parent commit with its first parent; NetChange compares captured HEAD against the first older baseline or an empty tree. Merge changes are counted once. Working files are never included. Current ignore/scope settings apply to deleted and historical paths, repository subfolders, and renames across scope boundaries.

The app never fetches, checks out, writes Git objects, or accesses remotes. Missing Git, unavailable repositories, no commits, shallow boundaries, incomplete results, and cancellation have explicit states. Progress is coalesced at 250 ms, includes completed comparisons/files and partial project totals, and estimates only the current project's remaining time after sufficient progress. Estimated modified lines overlap additions/deletions; do not add them to added/deleted totals.

## Daily log

The latest scan of each project replaces that project's scan on the same local calendar day. Other projects remain. Timelines carry earlier values forward and identify them; deltas compare consecutive rows with line values. Compare two dates for overall and language differences. Scope/tokenizer changes and carried data produce comparison warnings. The default filter is all enabled projects, with individual project filters available.

AI facts use the selected local/UTC clock. Project usage is attributed by session start day and longest matching project root, including Git Bash/WSL paths. Historical AI totals cannot shrink when local source logs disappear; today is refreshed, and a day recorded under the other clock (local/UTC) is replaced. The “refresh AI usage after every scan” setting controls automatic post-scan refresh.

Active time is the sum of gaps of at most five minutes between consecutive records of one session, assigned to the day of the later record. Each day stores its active minutes next to its AI totals, and like them the stored value does not shrink when source logs disappear.

## AI adapters and reports

Supported: Claude Code, Codex (active and archived rollouts, plain or Zstandard-compressed), Antigravity IDE, Antigravity, agy, ZCode, opencode, Kilo Code, Cline, Copilot Chat, Hermes, and LM Studio. Adapters read local JSON, JSONL, SQLite, and protobuf conversation records. Databases are opened read-only, with an isolated DB/WAL/SHM copy fallback for unavailable/locked stores.

Agents remove their own logs, so a refresh compares what it reads with the previous cache and appends the records of missing logs to the archive before saving the new cache. A log counts as missing only when its path no longer exists; an unreadable folder or a removed extra Claude folder is not archived. Archived records are added to the report only while no present log contains the same request, which keeps moved, compressed, and restored logs from counting twice. Usage deleted before CodeLines first read it cannot be recovered. A compressed log that cannot be decoded is skipped and retried on the next refresh.

Claude deduplication retains the greatest-output record for each request; raw mode remains available in the Claude report. The combined report always deduplicates Claude even while its individual report is raw. Real token totals include both cache reads and writes; reasoning already included in output is not counted twice. Recorded costs take precedence, then frozen list prices. Claude session costs price each request at its own model's rate. Unknown agent prices remain unknown, partial costs carry `*`, and LM Studio's known zero is retained. Unknown Claude models use a fallback rate and are identified in the detailed report. Figures are API cost equivalents, not billing statements.

Combined/per-agent navigation, Overview/Models/Time/Tables/Projects tabs, date ranges, grouping, activity calendar, token-class distribution, daily/model stacks, hour/weekday heatmaps, monthly tables, cost coverage, full breakdowns, project tables, heaviest sessions, and Claude app-card comparisons share one typed report model and React implementation. Tables sort, search, paginate, and retain keyboard-focusable scroll regions, sticky headers/project columns, selectable full paths, truncation, and full-path tooltips. Agent tabs show all-time token counts and remember each agent’s tab, range, grouping and custom dates while the report stays open. Quick ranges are anchored to that agent’s latest recorded day and clear custom dates; entering a custom date switches to the custom period. Activity calendars include month/day labels, heatmaps include hour/day axes, and hover/focus tooltips show exact metrics. Agent source statuses are collapsible and highlight failures. These controls and visuals are shared with the offline HTML export.

Pricing version `codelines-2026-10-05-v1` contains frozen rates and fallback rules. Any future update must be explicit, versioned, sourced, and tested. See [attribution](../THIRD-PARTY-NOTICES.md).

## Desktop widget

**Settings → Desktop widget** turns on a frameless, transparent, sandboxed window loaded from `widget.html`. Its options apply immediately, like the theme. The widget has its own preload (`window.codelinesWidget`) and IPC channels (`codelines:widget:*`), checked against the widget's own web contents and page. It cannot call the main window's operations.

The main process computes everything the widget shows with `widgetSummary` (`src/widget/summary.ts`). Inputs are the current AI report, the daily log and the latest scan, so days that agents have deleted stay on the heatmap. It pushes new data after every scan, AI refresh, and settings change.

While the widget is visible, an AI refresh runs in the background every 1–60 minutes using the saved settings and the adapter caches. A refresh the user requests replaces one that is already running. Background refreshes never block settings changes. The main window then receives the new state without losing pending edits.

While the widget is on:

- closing the main window hides it to the notification area;
- the tray menu opens CodeLines, shows or hides the widget, toggles *Always on top* and *Start with Windows*, refreshes, turns the widget off, or quits;
- *Start with Windows* registers the installed or portable executable with `--widget`, which starts with only the widget visible.

Interaction:

- dragging moves the widget and the bottom-right corner resizes it;
- a click without movement opens CodeLines;
- position, size, tab and period persist in `widget.json`;
- a saved position that no longer falls on a connected display resets to the primary display's bottom-right corner.

The app and the widget share `src/renderer/motion.tsx` and the *Motion* section of `styles.css`:

- a rise when a value changes;
- a diagonal pop wave across heatmaps, whose cells keep their identity, so period changes only recolor them;
- bars that fill on mount;
- tab-panel, details and tooltip entrances.

Every animation starts from a `from` keyframe, so content stays visible when Windows' reduced-motion setting disables animation.

## Exports

- Projects: portable `codelines-projects` JSON; import also accepts a bare array or a legacy settings file's project list.
- Analysis: detailed per-file CSV and full snapshot JSON.
- History: CSV with `File`, `ProjectStatus`, and `Totals` record types; JSON with aggregate totals. Filter CSV to `File` before summing to avoid double counting.
- Daily log: CSV of the active project/AI filter, values, deltas, and carry-forward notes.
- AI usage: combined JSON or one self-contained offline HTML file. The export bundles React, charts, styles, data, and the exact same selectors as the desktop report. It has no iframe or IPC requirement. Open in browser writes that same report and asks the operating system to open it.

CSV string cells are escaped and protected against spreadsheet formula injection. HTML data escapes script delimiters; untrusted values render as React text.

## Architecture

`src/main/`: lifecycle, trusted IPC handlers, native dialogs, serialization, worker orchestration. The preload exposes only named operations. The renderer uses context isolation, Node integration off, sandboxing on, restricted navigation, denied permissions, and blocked external network requests. The main-process updater is the only component that goes online.

`src/shared/`: strict contracts, request validation, persisted schemas, structured failure envelopes. `src/domain/`: pure language/line/metric/daily/history calculations. `src/services/`: filesystem scanning, BPE, ignore matching, Git, persistence, migration, and exports. `src/ai/`: all adapters, cache, read-only SQLite access, protobuf, aggregation, and frozen rates. `src/reports/`: pure shared report selectors. `src/renderer/`: React UI, shared controls, reports, and theme tokens.

Heavy work runs in background workers. Scan/history share an exclusive lane; AI has its own lane. Cancellation IDs and active-generation checks prevent stale progress/results. Settings/project mutation is blocked during active work. No arbitrary filesystem, SQL, IPC, or shell API is available to renderer code.

See [feature parity](FEATURE-PARITY.md), [audit resolutions](AUDIT.md), and [verification](VERIFICATION.md) for evidence and exact verification limits. macOS/Linux packaging and platform-specific visual behavior have not been verified; native Git/path/data-root operations are isolated from the domain layer.

## Maintenance

GitHub Actions checks Windows/Node 24 installations, dependency advisories, source builds, and the desktop suite on pushes and pull requests. The manually dispatched **Build release artifacts** workflow also packages and tests the unpacked and portable executables, verifies checksums, and uploads build artifacts. It does not create a GitHub Release. Dependabot proposes weekly npm and workflow dependency updates; updates require review and are not automatically merged. Maintainers should follow the [publication checklist](PUBLISHING.md) before making the repository public or publishing binaries.
