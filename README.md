# Shadefall Companion Power-Up

A lightweight, local-only toolkit that extends the **Shadefall Companion** dashboard (`http://127.0.0.1:8730`) and **Team Fortress 2** with custom player aliases, a Recent Players log, quick mark switching, external profile lookups, and team-aware party chat announcements.

> **Disclaimer:** This is an unofficial community add-on and does **not** modify any Shadefall executable or TF2 game files. All data stays locally on your machine.

---

## Features

### 1. Browser Userscript (`shadefall-custom-aliases.user.js`)
Works standalone with any userscript manager (such as **Violentmonkey**, **Tampermonkey**, or **Userscripts**) — no Node.js helper required unless you want party chat announcements or silent disk backups.

- **Full Multi-Language UI Patch (English / 한국어, Easily Extensible)**
  - Auto-detects your browser language on first launch and adds a **Language** button in the sidebar (right above **Settings**) that opens a compact language selector popover (automatically scrolls when more than 4 locales are registered).
  - Translates **both** this script's custom views and **Shadefall Companion's entire built-in UI** (Playerlist, Player Detail Panel, Stats, Marks, Auto-mark rules, Settings, Community Lists, Connected Apps, and TF2 Setup) without modifying any user names or custom tags — and switches back to English losslessly without reloading.
  - Adding a new locale only requires adding entries to `LANGUAGES`, `I18N`, and (optionally) `NATIVE_UI` in the userscript.

- **Custom Aliases by SteamID64**
  - Assign a persistent custom alias to any player; it stays attached even when they change their Steam name.
  - Displays cleanly on a single line across **Playerlist**, **Player Detail Panel**, **Marks**, and **Recent**: `(Alias) (In-game name) (Marks)`.
  - Includes a built-in **Manage Aliases** modal with search, edit, delete, and **JSON Export / Import**.
- **Recent Players Tab (`Recent`)**
  - Automatically records players you encounter in matches while the dashboard is open, including their latest name, past names seen, avatar, last map, last seen time, and encounter count.
  - Filter by **All / Marked / Aliased** and search by alias, name, past names, map, or SteamID64.
  - **Permanent pinning:** Players with a custom alias or mark are never pruned when the 500-player recent cap is reached.
  - **500-player automatic JSON backups** (when paired with the local helper) plus a **Backup / Restore** menu to back up or merge-restore from any JSON backup file (falls back to browser download if the helper isn't running).
- **Quick Mark Management in `Marks` & `Recent`**
  - Click **Marks** on any player row to add marks, click an active mark again to remove it, or one-click **Switch** to move a player from one mark type to another.
  - Fixes narrow-window name truncation on the `Marks` page.
- **External Profile Links Popover (`↗`)**
  - Open any player's **Shadefall Archive**, **Steam Community** (`/profiles/<SteamID64>`), or **SteamHistory** (`/id/<SteamID64>`) page from one menu.

### 2. Optional Party Chat & Backup Helper (`party-helper.js`)
A zero-dependency **Node.js** companion script that runs quietly alongside Shadefall Companion and talks to TF2 over the same local RCON port Shadefall already configured.

- **Team-Aware Party Chat Announcements**
  - Announces marked players (including followed community lists in Shadefall) with their team (`BLU` / `RED`) and custom alias:
    - `[Cheater] InGameName (Alias) joined BLU`
    - `[Cheater] InGameName (Alias) switched to RED`
    - `[Cheater] InGameName (Alias) left (Kicked by console : ...)` or `[Cheater] InGameName (Alias) left the game`
  - If a player has no alias (or their alias matches their current name), only their in-game name is shown.
- **Real-Time Browser Alias Sync**
  - Listens on `127.0.0.1:8731` (localhost only, CORS restricted to `127.0.0.1:8730`) so edits made in the browser sync immediately to `aliases.json`.
- **Silent Automatic Recent Backups**
  - Saves every 500-player batch to `backups/recent-batch-*.json` and maintains a deduplicated master archive at `backups/recent-all.json`.
- **Unified Launcher**
  - `Start-Shadefall-Silent.vbs` launches Shadefall Companion and `party-helper.js` together with no console window, and automatically exits the helper when Shadefall closes.

---

## Installation

### Part A: Browser Userscript (Required for UI features)

1. Install a userscript manager extension for your browser (e.g., **Violentmonkey**, **Tampermonkey**, or **Userscripts**).
   - **Chromium browsers (Chrome, Edge, Brave, Opera, etc.):** If scripts do not run automatically, open your browser's Extensions page → open the userscript manager's **Details** → enable **Allow User Scripts** (or **Developer Mode**).
2. Install [`shadefall-custom-aliases.user.js`](./shadefall-custom-aliases.user.js) using either method:
   - **One-click:** Open [`shadefall-custom-aliases.user.js`](./shadefall-custom-aliases.user.js) on GitHub and click **Raw** — most userscript managers will detect the `.user.js` file and prompt to install it.
   - **Manual:** Create a new script in your userscript manager, paste the contents of [`shadefall-custom-aliases.user.js`](./shadefall-custom-aliases.user.js), and save.
3. Open or refresh `http://127.0.0.1:8730/players`.

### Part B: Party Chat & Auto-Backup Helper (Optional)

**Requirements:** Windows + [Node.js](https://nodejs.org/) v18+ (no `npm install` needed).

1. Copy `config.example.json` to `config.json` and update:
   - `shadefallDir`: Folder containing your `shadefall-app-*.exe` (both launchers read this path automatically).
   - `localSteamId64`: Your own 17-digit SteamID64 (so you are never announced).
2. **Avoid duplicate party chat messages:** In Shadefall's **Marks** tab, turn off Shadefall's built-in **Announce in party chat** option for each mark kind.
3. Launch using `Start-Shadefall-Silent.vbs` (or create a shortcut to `wscript.exe "C:\path\to\Start-Shadefall-Silent.vbs"`).
   - For first-time testing with live console output, run `Start-Shadefall.bat` or `node party-helper.js --probe` while TF2 is running.

---

## Optional: Showing Kick / Disconnect Reasons in Party Chat

By default, the helper always announces joins, team switches, and leaves (`left the game`) via RCON `g15_dumpplayer`.

To include **kick/leave reasons** (e.g., `left (Kicked by console : ...)` or `left (Removed from match by system)`), TF2 must write disconnect lines to `console.log`. If you currently disable text chat (`cl_enable_text_chat 0`) in your `autoexec.cfg`, TF2 suppresses those lines. To keep chat hidden on screen while still logging join/leave reasons:

```cfg
cl_enable_text_chat 1
cl_chatfilters 1
hud_saytext_time 0
```

If you don't need kick/disconnect reasons, you can leave `cl_enable_text_chat 0` as is — marked players leaving the match are **still announced in party chat** (`left the game`), just without the specific kick or disconnect reason.

---

## Configuration (`config.json`)

| Option | Default | Description |
| --- | --- | --- |
| `shadefallDir` | — | Folder containing `shadefall-app-*.exe` (latest version is auto-detected) |
| `localSteamId64` | `""` | Your own SteamID64 to exclude from announcements |
| `pollIntervalMs` | `3000` | RCON `g15_dumpplayer` polling interval in milliseconds |
| `announceUnassignedAfterMs` | `8000` | Wait time before announcing a player who hasn't picked RED/BLU yet |
| `announceTeamSwitch` | `true` | Announce when a marked player switches between RED and BLU |
| `announceLeave` | `true` | Announce when a marked player leaves the match |
| `announceListMarks` | `true` | Also announce players from followed Shadefall community lists |
| `excludeKindLabels` | `[]` | Array of mark labels to mute (e.g. `["Known"]`) |
| `aliasSyncPort` | `8731` | Localhost port for browser alias sync & automatic backups |

---

## Privacy & Security

- Both the userscript and helper communicate **only** with `127.0.0.1` (your local Shadefall Companion and local TF2 RCON). No data is sent to any third-party server.
- All player names and disconnect reasons are sanitized (stripping quotes, semicolons, and control characters) before being passed to `tf_party_chat` to prevent console command injection.
- A `.gitignore` is included so personal files (`config.json`, `aliases.json`, `backups/`, `helper.log`) are not accidentally committed if you publish this folder.
