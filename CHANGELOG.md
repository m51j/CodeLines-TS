# Changelog

## Unreleased

## 1.4.1 — 2026-12-23

Download the Windows x64 [installer](https://github.com/m51j/CodeLines-TS/releases/download/v1.4.1/CodeLines-Setup-1.4.1.exe), [portable app](https://github.com/m51j/CodeLines-TS/releases/download/v1.4.1/CodeLines-1.4.1-portable.exe) or [SHA256SUMS.txt](https://github.com/m51j/CodeLines-TS/releases/download/v1.4.1/SHA256SUMS.txt). Installed copies from 1.2.0 onward can update automatically. Portable copies show a **Download** button. The Windows executables are unsigned.

### AI usage

- Read the Codex sessions that Codex compresses to `.jsonl.zst` about a week after their last use. They were skipped, so Codex totals covered only recent days.
- Keep usage after an agent deletes its logs, as Claude Code does after 30 days by default. Records already read move to a permanent archive, and logs that still exist are never counted twice. This also covers conversations deleted from agent databases and agents that were uninstalled.
- **Import legacy CodeLines data** also recovers AI usage whose logs were deleted since the original app last read them, even if the import was run before.
- Store the usage cache line by line. A single cache document stopped loading at 512 MB, after which Claude Code usage could not be refreshed. Existing caches are converted on the first refresh.
- Fix Claude Code usage failing with "Maximum call stack size exceeded" once a history reaches about 500,000 requests.

### Security

- Update `es-toolkit`, which the charts use, to 1.54.0 for [GHSA-mc5p-3gj7-h877](https://github.com/advisories/GHSA-mc5p-3gj7-h877), and the build-time `plist` package to 5.0.1 for [GHSA-rwwr-mcmf-whxp](https://github.com/advisories/GHSA-rwwr-mcmf-whxp).

## 1.4.0 — 2026-12-19

Download the Windows x64 [installer](https://github.com/m51j/CodeLines-TS/releases/download/v1.4.0/CodeLines-Setup-1.4.0.exe), [portable app](https://github.com/m51j/CodeLines-TS/releases/download/v1.4.0/CodeLines-1.4.0-portable.exe) or [SHA256SUMS.txt](https://github.com/m51j/CodeLines-TS/releases/download/v1.4.0/SHA256SUMS.txt). Installed copies from 1.2.0 onward can update automatically. Portable copies show a **Download** button. The Windows executables are unsigned.

### Line counting

- CodeLines now bundles Tokei 15.0.0 to count code, comments and blank lines offline. No extra installation is needed. The built-in engine handles additional formats, tracks lines containing both code and comments, and takes over if Tokei fails.
- See which engine handled each file in the analysis tables and exports. A temporary fallback shows a warning and the app can restart the helper for later files.
- Count source inside Jupyter cells while retaining the original file size and token counts. Improve handling of JavaScript regular expressions that contain comment markers.

### File recognition and history

- Expand language and file type groups from 114 to 313. Project scans and Git history use the same rules for 596 extensions or suffixes and 25 exact filenames.
- Inspect ambiguous files such as `.d`, `.inc`, `.cls`, `.pp`, `.in` and `.tpl` before counting them as source. Firmware images, SVGs, translations and subtitles stay out of **Source only**.
- Counts can change on the first scan after upgrading. The Daily log flags changes to the counting method without treating a temporary fallback as a new method.

## 1.3.0 — 2026-11-23

Downloads are `CodeLines-Setup-1.3.0.exe`, `CodeLines-1.3.0-portable.exe`, and `SHA256SUMS.txt` under [v1.3.0](https://github.com/m51j/CodeLines-TS/releases/tag/v1.3.0). Installed copies of 1.2.0 update to this version by themselves; the portable app shows a **Download** button.

### Languages

- Recognize Godot projects: GDScript (`.gd`) and Godot shaders (`.gdshader`, `.gdshaderinc`) count as source; scenes, resources and project settings (`.tscn`, `.tres`, `project.godot`, `.gdextension`) count as configuration. Godot's editor caches (`.godot/`, `.import/`) join the default exclusions, and existing settings get them once.
- Add 76 languages, from 38 to 114: shaders (GLSL, HLSL, ShaderLab, WGSL, Metal), game scripting (GameMaker, Ren'Py, Haxe, Squirrel, Wren), Scala, Groovy, Perl, Haskell, OCaml, Elixir, Erlang, Clojure, Lisp, Scheme, Zig, Nim, Julia, Fortran, Pascal, Ada, COBOL, Assembly, Verilog, VHDL, Structured Text, CMake, Terraform, Protocol Buffers, GraphQL, Solidity, web templates (ERB, EJS, JSP, Jinja, Twig, Handlebars, Liquid, Pug, Astro) and more.
- Add extensions to existing languages, including `.axaml` (XAML), `.ino` and C++ module files (C/C++), `.pyi` and `.pyx` (Python), `.csx` (C#), `.luau` (Lua), `.vbs` and `.bas` (Visual Basic), `Gemfile` and `Rakefile` (Ruby), `.cfg` and `.conf` (INI), and more MSBuild and XML files.
- Match exact file names before extensions, so `CMakeLists.txt` counts as CMake instead of text.
- Projects that contain these files report more files and lines on their next scan than in earlier Daily log entries.

### Fixes

- Fix **Cancel** being ignored when pressed right after starting a scan, Git history or AI refresh. A cancel that arrived while settings were still being saved, before the work began, was dropped and the operation ran to the end.

## 1.2.0 — 2026-11-19

Downloads are `CodeLines-Setup-1.2.0.exe`, `CodeLines-1.2.0-portable.exe`, and `SHA256SUMS.txt` under [v1.2.0](https://github.com/m51j/CodeLines-TS/releases/tag/v1.2.0). This is the first version that updates itself; earlier versions need to install it by hand once.

### Automatic updates

- Check GitHub Releases for a new version shortly after startup and every six hours. The installed app downloads updates in the background and installs them on **Restart to update**, or the next time it closes. The portable app shows a **Download** button that opens the release page.
- Add an **Updates** block to About in every skin with the status, a download progress bar, **Check for updates**, and a switch to turn off automatic checks. Add **Check for updates** to the command palette and the tray's Help menu, a tray item to restart into a downloaded update, and a corner notice when one is ready.
- Publish releases from a `v<version>` tag: the workflow tests and packages the app, then uploads the executables, `latest.yml`, the installer blockmap and checksums, with notes taken from this changelog.
- Name release files without spaces (`CodeLines-Setup-<version>.exe`, `CodeLines-<version>-portable.exe`) so they match the update feed.
- Versions before this one have no updater; install it by hand once.

### Fixes

- Fix the portable app showing "Untrusted desktop request" instead of the dashboard when the Windows temporary folder is a short 8.3 path (for example `C:\Users\JOHNSM~1\...`, common with long or non-English user names). Node encodes `~` in file URLs and Chromium does not, so the app rejected its own window; trusted pages now compare by file path.
- Make the portable smoke test wait for the window on slow starts, and stop its cleanup from hiding the error that ended a run.

### Appearance

- Add three skins: Linework (the new default), Classic and Instrument, each with its own accents, light and dark themes, motion and density settings. Settings saved before skins existed open in Linework; a saved skin is kept.
- Restyle the Classic title bar after Linework's, with a logo mark, a caption beside the brand, thin window controls, a desktop-widget toggle and an appearance popover.
- Give the app a Linework icon, with pixel-aligned artwork at 16 and 24 px; `npm run icon` rebuilds it.
- Replace native dropdowns and date fields with themed ones that follow each skin. The AI usage report gets one date range picker with presets (Today, Last 7 days, This month, All time and more), and Daily log comparison dates use a day picker limited to days with data.
- Select table rows by clicking anywhere in the row in Classic and Linework, as Instrument already did.
- Keep Linework's footprint terrain inside its card when many projects overlap.

### About and help

- Add an About section to Settings in every skin with the version, the developer (NEXTE, nex-te.com) and links to the GitHub repository, issues and release notes. Links open in the default browser; the app window itself stays offline.
- Add Help entries to the command palette (About, GitHub repository, report an issue, release notes, NEXTE website) and a Help submenu to the tray menu.
- Show the version, the developer and a GitHub link in Instrument's title-bar About popover.
- Credit NEXTE in the installer and executable copyright line.

### Documentation

- Replace the README screenshots with the default Linework skin (dark dashboard, light AI usage and the desktop widget) and describe skins and the command palette.
- Add `--scale` and `--widget` options to `scripts/skin-shots.ts` for sharp, reproducible README screenshots.

## 1.1.0 — 2026-11-03

Downloads are `CodeLines.Setup.1.1.0.exe`, `CodeLines.1.1.0.exe`, and `SHA256SUMS.txt` under [v1.1.0](https://github.com/m51j/CodeLines-TS/releases/tag/v1.1.0).

### Desktop widget and motion

- Add an optional desktop widget, turned on in Settings. It shows tokens, active time and streak for today, 30 days or all time, a heatmap sized to the window, per-project time and tokens, and all-time and code totals.
- Refresh AI usage in the background while the widget is visible. Keep CodeLines in the notification area when the main window closes, with a tray menu and an optional start with Windows.
- Record active time (gaps of up to five minutes between a session's records) in the AI report and the daily log.
- Animate value changes, heatmap entry, usage bars, tab panels, details and tooltips across the app, the widget and the offline report, respecting reduced motion.

## 1.0.0 — 2026-10-23

### Naming and documentation refresh

Version 1.0.0 is refreshed in place with the CodeLines name. Downloads are `CodeLines.Setup.1.0.0.exe`, `CodeLines.1.0.0.exe`, and an updated `SHA256SUMS.txt`.

- Use CodeLines as the application name, including the title bar, launch scripts, and newly built installer and portable executables.
- Present features, installation, and everyday use in the README, with detailed development and analysis documentation in [the technical reference](docs/TECHNICAL.md).
- Preserve the existing application-data directory, Chromium profile, installer identity, and published release links.

### Initial publication

Initial public release. Downloads and release notes are available under [v1.0.0](https://github.com/m51j/CodeLines-TS/releases/tag/v1.0.0).

- Offline Windows x64 desktop application with Dashboard, Projects, Analysis, Code changes, Daily log, AI usage, and Settings.
- Local source metrics, optional Git history, daily comparisons, synthetic-fixture-tested agent usage adapters, and self-contained offline reports.
- JSON and CSV exports, local data recovery and legacy import, custom title bar, light/dark themes, and keyboard-accessible report controls.
- MIT license, bundled dependency notices, Windows installer and portable builds, automatically generated SHA256 checksums, and checksum verification.
- Windows CI, manual release-artifact builds, dependency update proposals, and contribution/security-reporting guidance.

Builds are unsigned. AI costs use frozen API-equivalent rates, not billing statements. See README.md and docs/VERIFICATION.md for limitations and measured validation results.
