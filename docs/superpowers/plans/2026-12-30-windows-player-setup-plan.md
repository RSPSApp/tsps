# Windows Player Setup Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A player who has cloned or unpacked tsps on Windows double-clicks `windows\Setup.cmd` and ends up in their own running world, with double-click files for everything after that.

**Architecture:** Each `.cmd` is one line that starts `run.ps1`, which makes sure a private Node exists and then runs `cli.cjs <command>`. All other logic is CommonJS using only Node built-ins. A detached supervisor owns the game, website and gateway processes and is controlled over a token-protected loopback port.

**Tech Stack:** `cmd`, Windows PowerShell 5.1, Node built-ins (`node:test`, `node:sqlite`), Git, Gradle for the two extras.

**Spec:** `2026-12-30-windows-player-setup-design.md`, beside this file. Both move to `docs/superpowers/` in Task 1.

**Starting point:** a new worktree of `RSPSApp/tsps` from current `origin/main` under `OSRS-Local/Testing/`, branch `windows-player-setup`. Not the `Play` clone: its updater deletes untracked files.

## Global Constraints

- Windows 10 build 19045 or later, or Windows 11; x64 only.
- Before Node exists, only `cmd`, Windows PowerShell 5.1 and the `tar.exe` that ships with Windows may be used.
- Node 22.16+; Yarn 4.12.0 through `npm exec`, as `npm run setup` does. JDK 21 for the bridge, JDK 17 for the gateway.
- Never change the player's PATH, installed Node/Git/Java, or another program's RSProx targets.
- Never stop a process we did not start.
- No changes to server or client code. If one seems needed, stop and ask.
- Everything we create goes in `.windows\`, except `.env`, build output, dependencies, the cache, the Desktop shortcut and the RSProx target.
- `git clean` is never run with `-x`. `recover-saves.mjs` is never run with `--force` or `--dismiss`.
- Every external command and download has a time limit, and its output goes to `.windows\logs\`.
- Player-facing text is plain English: what happened, then what to do. No stack traces on screen.
- Tests use temporary folders and fake repos, never a real save folder. Run only the file being worked on.

## Review Focus

1. **A folder with spaces, `&` or brackets in its path:** everything still works. (Tasks 1, 5)
2. **The PC lost power or the window was closed during an update:** the next Play, Setup or Update finishes returning to the old version instead of starting a half-updated game. (Task 6)
3. **The same clone is already running through `yarn start`:** Update, Setup and recovery refuse, because the save database is in use. (Tasks 5, 6)
4. **The state file survived a crash and its process ID now belongs to another program:** treat the game as stopped, and never stop that program. (Task 5)
5. **A Wi-Fi sign-in page answers instead of the download or GitHub:** reported as an internet problem; nothing is unpacked and no version is chosen. (Tasks 2, 6)

## Files

```
windows/
  Setup.cmd Play.cmd Play-RuneLite.cmd Stop.cmd Update.cmd Backup.cmd World-Settings.cmd
  README.txt
  scripts/
    run.ps1           gets Node, sets up the process environment, runs cli.cjs, keeps the window open
    cli.cjs           command table; loads every module up front, so an update can't swap code mid-run
    tools.json        pinned downloads
    lib/layout.cjs    all paths, settings from .env, install.json
    lib/report.cjs    steps, logs, PlayerError, help report
    lib/exec.cjs      run a command with a time limit and a log
    lib/tools.cjs     download, verify, unpack; environment for child processes
    lib/checks.cjs    PC and folder checks
    lib/build.cjs     dependencies, builds, cache
    lib/backup.cjs    dated backups
    lib/playerdata.cjs  carry player data across a checkout
    lib/source.cjs    git state, newest deployed commit, ZIP to clone
    lib/setup.cjs lib/update.cjs lib/extras.cjs lib/rsprox.cjs lib/recovery.cjs
    lib/control.cjs   play, stop, status, world settings (talks to the supervisor)
    supervisor.cjs    owns the running processes
    game-process.cjs  runs the server and turns a "shutdown" message into a clean stop
  tests/*.test.cjs
```

Modify: `.gitignore`, `.gitattributes`, `README.md`, `docs/setup.md`.

---

### Task 1: Double-click files, paths and error reports

**Files:** create the seven `.cmd` files, `run.ps1`, `cli.cjs`, `tools.json` (Node entry), `lib/layout.cjs`, `lib/report.cjs`, `lib/exec.cjs`; modify `.gitignore` (`/.windows/`) and `.gitattributes` (`/windows/*.cmd` and `/windows/scripts/*.ps1` as `text eol=crlf`). Test: `layout.test.cjs`, `report.test.cjs`, `launch.test.cjs`.

**Interfaces — produces:**
- `layout(root) -> { root, data, tools, backups, logs, saves, stateFile, installFile, updateFile }`
- `readSettings(root) -> { host, webPort, gamePort, gatewayPort, adminPort }`: root `.env` then `server/.env`; defaults `127.0.0.1`, 3000, 43594, 43595, 49600
- `readInstall(root)` / `writeInstall(root, patch)`: `install.json`, `{ revision, questHelper: bool, runelite: bool, bridgeTree, gatewayTree }`, written through a temporary file and a rename
- `class PlayerError extends Error { constructor(message, { fix, step }) }`
- `step(n, total, label, fn)`; `writeHelpReport(root, { step, error, logFile }) -> path`; `redact(text, { userName, envValues, tokens, players })`
- `exec(file, args, { cwd, env, log, timeoutMs }) -> Promise<{ code, output }>`; rejects with `PlayerError` on a timeout or failure to start

- [ ] **Step 1: Write failing tests**
  - `readSettings` returns the defaults with no `.env`, and `server/.env` overrides the root file.
  - `redact("C:\\Users\\Jane Doe\\x token=abc123 Zezima", { userName: "Jane Doe", tokens: ["abc123"], players: ["Zezima"], envValues: [] })` contains none of the three values.
  - `launch.test.cjs`: copy `windows/` into `<temp>/a b & (c)/tsps/`, put the current `node.exe` where the private one belongs, run `Stop.cmd --help` through `cmd.exe`; exit code 0 and the output includes `Stop`.
- [ ] **Step 2:** Run `node --test windows/tests/layout.test.cjs windows/tests/report.test.cjs windows/tests/launch.test.cjs`. Expected: FAIL, modules not found.
- [ ] **Step 3: Implement.**
  - Every `.cmd` is exactly this line with its own command name:
    `@powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\run.ps1" play %* && exit /b 0 || exit /b 1`
  - `run.ps1` reads the Node entry in `tools.json`, downloads to `<name>.partial`, checks the hash with `Get-FileHash`, unpacks with `tar.exe` into a temporary folder, then renames it to `.windows\tools\node-<version>`. Only `setup` may download; other commands say to run Setup first. On a non-zero exit it waits for Enter.
  - Pin Node **26.15.1** win-x64, the version the existing Play folder already builds and runs tsps with. Take the hash from `https://nodejs.org/dist/v26.15.1/SHASUMS256.txt`.
- [ ] **Step 4:** Run the same command. Expected: PASS.
- [ ] **Step 5:** Copy the design and this plan into `docs/superpowers/specs/` and `docs/superpowers/plans/`, and commit: `Windows setup: double-click files and error reports`.

### Task 2: Private tools and PC checks

**Files:** create `lib/tools.cjs`, `lib/checks.cjs`; extend `tools.json`. Test: `tools.test.cjs`, `checks.test.cjs`.

**Interfaces — consumes:** `layout`, `PlayerError`, `exec`. **Produces:**
- `tools.json` entry: `{ version, url, sha256, folder, exe }` for `node`, `git`, `jdk21`, `jdk17`, `rsprox` (`rsprox` has no `folder`; it is an installer)
- `ensureTool(root, name, { fetch, manifest }) -> Promise<exePath>`; `download(entry, target, { fetch })`
- `toolEnv(root, { java: 17 | 21 | null }) -> env`
- `checkPc({ platform, arch, build, freeBytes, root }) -> { errors: [], warnings: [] }`

- [ ] **Step 1: Write failing tests** with a local HTTP server and small generated ZIPs:
  - a good download is installed; a second call makes no request
  - a leftover `.partial` file is replaced, not trusted
  - wrong bytes: rejects with a message containing `did not match`, and no tool folder exists
  - `Content-Type: text/html` with status 200: rejects with a message containing `sign in to your Wi-Fi`
  - a rename that fails with `EPERM` or `EBUSY` is retried for 10 seconds, then rejects with a message containing `antivirus`
  - `toolEnv` puts private Node and Git first on PATH, sets `npm_config_cache`, `YARN_GLOBAL_FOLDER`, `YARN_CACHE_FOLDER` and `GRADLE_USER_HOME` under `.windows\tools\cache`, and leaves `process.env` unchanged
  - `checkPc`: build 19044, `arm64` and 9 GB free are each errors; a path containing `OneDrive` or longer than 100 characters is a warning
- [ ] **Step 2:** Run both files. Expected: FAIL, modules not found.
- [ ] **Step 3: Implement.** Git is MinGit 64-bit, latest stable at implementation, hash from its GitHub release. The JDKs are Temurin ZIPs, hashes from the Adoptium API. `toolEnv` sets `QUEST_HELPER_JAVA_HOME` to JDK 21 whenever it is installed, and `JAVA_HOME` to the requested version. OneDrive is a warning because GitHub Desktop's default folder is often inside it: advise moving the folder, then let the player continue.
- [ ] **Step 4:** Run both files. Expected: PASS. Then download each real entry once and confirm its hash.
- [ ] **Step 5:** Commit: `Windows setup: private Node, Git and Java`.

### Task 3: Backups and carrying player data across an update

**Files:** create `lib/backup.cjs`, `lib/playerdata.cjs`. Test: `backup.test.cjs`, `playerdata.test.cjs`.

**Interfaces — produces:**
- `backup(root, { reason, now, keep = 20 }) -> folder | null` (null when there are no saves yet)
- `takeOut(root, { git, target }) -> carried`: copies player data to `.windows\carry\` and records which tracked files the player changed
- `putBack(root, carried, { git }) -> { merged: [], replaced: [{ file, savedAs }] }`
- `GAME_DATA = ["server/data/definitions/npc-spawns.json", "server/data/definitions/custom-definitions.json"]`

- [ ] **Step 1: Write failing tests** against a temporary git repo with an old and a new commit:
  - `Bans.txt` changed by the player keeps their text; an unchanged tracked save file takes the new version
  - `party-room.json` (untracked, not ignored) and `players.sqlite` survive byte for byte
  - a spawn row added by the player and a different row added upstream are both present, and the file parses
  - the same row changed on both sides: the new version is in place, `replaced` names the file, and `savedAs` holds the player's copy
  - `backup` of an open WAL database contains the last committed row; the 21st backup removes the oldest; a folder without our `backup.json` is never removed
- [ ] **Step 2:** Run both files. Expected: FAIL.
- [ ] **Step 3: Implement.** Reuse the `VACUUM INTO` approach from `Play/runtime/control.cjs`. Merge with `git merge-file -p <player> <old> <new>`, then `JSON.parse` the result. Backup contents are the list under "Backups" in the design; leave out `*.pid`, `-wal` and `-shm`.
- [ ] **Step 4:** Run both files. Expected: PASS.
- [ ] **Step 5:** Commit: `Windows setup: backups and keeping player data`.

### Task 4: Build the game and Setup from a clone

**Files:** create `lib/build.cjs`, `lib/setup.cjs`. Test: `setup.test.cjs`.

**Interfaces — consumes:** `ensureTool`, `toolEnv`, `checkPc`, `exec`, `step`, `writeInstall`. **Produces:**
- `installDependencies(root)`, `buildServer(root)`, `ensureCache(root)`, `buildClient(root)`
- `writeDefaultEnv(root) -> boolean` (false when `.env` exists)
- `setup(root, { ask, run })`; `ask(question, default) -> Promise<boolean>`

- [ ] **Step 1: Write failing tests** with fake `ask` and `run`:
  - `.env` is created as exactly `HOST=127.0.0.1\nWEBSOCKET_BIND_HOST=127.0.0.1\n`; an existing one is unchanged
  - the questions come before the first command; Quest Helper defaults to yes and RuneLite to no
  - order is dependencies, server, cache, client; a failure in one stops the rest and names its log
  - Setup on a finished install asks only about extras not yet added
  - Setup refuses while the game is running or `players.sqlite` is in use
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3: Implement.** Commands: `npm run setup`; then, through `npm exec --yes --package @yarnpkg/cli-dist@4.12.0 -- yarn`, `--cwd server build`, `--cwd server ensure-cache`, `--cwd client build`. Set `core.longpaths true` in this repository only. "In use" is `serverUsing()` from `server/plugins/persistence/SavesInUse.js`, given the absolute path of `players.sqlite`. Create the Desktop shortcut through PowerShell's `WScript.Shell`, finding the Desktop with `[Environment]::GetFolderPath('Desktop')`.
- [ ] **Step 4:** Run it. Expected: PASS. Then run the real `Setup.cmd` in the worktree and confirm `server/dist/Server.js` and `client/build/index.html` exist.
- [ ] **Step 5:** Commit: `Windows setup: build from a clone`.

### Task 5: Play, Stop, World Settings and unsaved characters

**Files:** create `supervisor.cjs`, `game-process.cjs`, `lib/control.cjs`, `lib/recovery.cjs`. Test: `supervisor.test.cjs`, `recovery.test.cjs`.

**Interfaces — consumes:** `readSettings`, `toolEnv`, `backup`. **Produces:**
- `play(root, { runelite = false })`, `stop(root) -> { saved, backup, waiting: [file] }`, `status(root) -> { running, gateway, pid } | { running: false }`, `openWorldSettings(root)`
- supervisor routes, bearer token required: `GET /status`, `POST /stop`, `POST /gateway`
- `waitingCharacters(root) -> [{ file, key }]`; `offerRestore(root, { ask, run })`

- [ ] **Step 1: Write failing tests** using a small fake server and website script in a folder named `a b & (c)`:
  - Play twice starts one supervisor
  - port 3000 already taken: the error names port 3000 and the other process is still running
  - Stop waits for the fake server to write its save marker, then returns `saved: true`
  - a server that never confirms: Stop fails, the server is still running, and no "stopped" text is shown
  - exit 0 with a file in `recovery/`: `saved` is false and `waiting` has that file
  - exit code 75 restarts the server; the sixth within ten minutes does not
  - a state file with this test's own process ID and a dead port: `status` is not running, and `stop` leaves the process alive
  - `offerRestore` runs the preview before asking; it adds `--repair` only when the preview asks for it; it never passes `--force` or `--dismiss`
- [ ] **Step 2:** Run both files. Expected: FAIL.
- [ ] **Step 3: Implement**, starting from `Play/runtime/control.cjs` (`createStop`, restart handling, state file).
  - The server runs with the variables and Node flags in `server/package.json`'s `start:prod`, plus `TSPS_SUPERVISED=1`, over an IPC channel. `run-with-env.mjs` can't be used, because it hides that channel, so load `.env` with the same precedence it does.
  - `game-process.cjs` calls `Server.main(["1"])`, and `Server.shutdown(...)` on the `shutdown` message.
  - Ready means both the website and `http://127.0.0.1:<gamePort>/regions` answer, within 120 seconds.
  - Recovery uses `unusedRecoveryFiles` and `ownerOf` from `server/plugins/persistence/RecoveryFile.js`, and runs `server/scripts/recover-saves.mjs` from `server/` with the game stopped.
  - World Settings follows `Play/Open-World-Settings.ps1`, using `WORLD_ADMIN_TOKEN` when set. The token is never logged.
  - After opening the browser, Play checks for an update with a 3-second limit and prints one line if there is one (`newestDeployed`, added in Task 6; leave the call out until then).
- [ ] **Step 4:** Run both files. Expected: PASS. Then, in the worktree on free ports with a gitignored `world.local.json`: Play, log in, "Save and restart" from World Settings, Stop, Play, and confirm the character is where it was.
- [ ] **Step 5:** Commit: `Windows setup: play, stop and world settings`.

### Task 6: Update, and Setup from a ZIP

**Files:** create `lib/source.cjs`, `lib/update.cjs`; modify `lib/setup.cjs`, `lib/control.cjs`. Test: `source.test.cjs`, `update.test.cjs`.

**Interfaces — consumes:** `takeOut`, `putBack`, `backup`, the `build.cjs` functions, `waitingCharacters`. **Produces:**
- `newestDeployed({ fetch }) -> { sha } | null`
- `relation(head, sha, { fetch }) -> "ahead" | "identical" | "behind" | "diverged" | "unknown"`
- `developmentReasons(root, { git }) -> string[]`
- `zipToClone(root, sha, { git })`
- `update(root, deps) -> { from, to, notes: [] }`; `finishInterrupted(root)`

- [ ] **Step 1: Write failing tests** with a local bare repo as `origin` and a fake GitHub:
  - `newestDeployed` returns the first successful run's `head_sha`; HTML, status 403 or a timeout returns null
  - `behind`, `diverged` and `unknown` each leave HEAD and every file unchanged
  - another branch, an edited source file, or a staged file: Update changes nothing and names the reason; edits only to `GAME_DATA` or `server/data/saves/` are allowed
  - a player's untracked file at a path the new version adds: stops before the checkout and names it
  - a normal update keeps `.env`, `world.local.json`, `plugins/imported/`, the gateway key and saves
  - dependencies are installed only when one of the three `yarn.lock` files changed
  - a failing build returns HEAD, `server/dist`, `client/build` and player data to exactly what they were
  - `update.json` left at each stage: `finishInterrupted` returns to the old version, and Play calls it first
  - ZIP: files the target doesn't have are gone, a `party-room.json` is kept, and the branch is `main`
- [ ] **Step 2:** Run both files. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - Deployed commit: `GET https://api.github.com/repos/RSPSApp/tsps/actions/workflows/deploy.yml/runs?branch=main&status=success&per_page=1`.
  - Relation: `GET .../compare/<HEAD>...<sha>` and its `status`. Local history is shallow, so git can't answer this. A 404 means a local commit, so `diverged`. Only `ahead` updates.
  - Order: finish an interrupted update; refuse if running, in use, in development or a character is waiting; back up; `git fetch --depth 1 origin <sha>`; check for files in the way; write `update.json`; `takeOut`; move `server/dist` and `client/build` into `.windows\previous\`; `git reset --hard <sha>`; `putBack`; dependencies; builds; delete `update.json`.
  - ZIP: `git init -b main`, add `origin`, `git add -A`, then fetch and `git reset --hard <sha>`. Staging first is what makes the reset remove files the target doesn't have; without it, an old plugin file would stay and be loaded. Wrap it in `takeOut`/`putBack`.
  - If a clone of `main` with no changes fails to build in Setup, offer the newest deployed commit.
- [ ] **Step 4:** Run both files. Expected: PASS. Then check out a week-old `main` in a scratch clone, create a character, and run the real `Update.cmd`.
- [ ] **Step 5:** Commit: `Windows setup: updates and ZIP downloads`.

### Task 7: Quest Helper and RuneLite

**Files:** create `lib/extras.cjs`, `lib/rsprox.cjs`; modify `lib/setup.cjs`, `lib/update.cjs`, `supervisor.cjs`. Test: `rsprox.test.cjs`, `extras.test.cjs`.

**Interfaces — produces:**
- `addQuestHelper(root)`, `addRunelite(root)`, `refreshExtras(root) -> notes[]`
- `parseTarget(line) -> { javConfigUrl, port, revision, modulus } | null`
- `withTarget(yaml, target) -> string | null` (null means "don't touch this file")
- `findRsprox() -> exePath | null`

- [ ] **Step 1: Write failing tests**
  - `parseTarget` reads the line `Main.kt` prints (`RSProx target: jav_config_url ..., game_server_port ..., revision 243, modulus ...`)
  - `withTarget`: an empty or missing file gives one `tsps-local` target; other targets and comments stay byte for byte; a second run changes nothing; a new modulus replaces only ours; tabs, flow style or a missing `config:` list return null
  - a failed extra leaves Setup and Update successful, with a note naming the extra
  - `refreshExtras` rebuilds only when `git rev-parse HEAD:tools/quest-helper-bridge` or `HEAD:runelite-gateway` differs from `install.json`
- [ ] **Step 2:** Run both files. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - Quest Helper: `node scripts/quest-helper-bridge-setup.mjs` with JDK 21.
  - Gateway: `runelite-gateway\gradlew.bat -p runelite-gateway installDist --no-daemon --console=plain` with JDK 17. Run it as `java -cp "runelite-gateway/build/install/tsps-gateway/lib/*" gateway.MainKt` from the repository root, where it reads `.env` and `server/target.txt`.
  - The target's `revision` is `<revision>.1`, as `runelite-gateway/README.md` shows. Copy `proxy-targets.yaml` before changing it.
  - RSProx: `RSProxSetup.exe` from `blurite/rsprox` release `v1.0`, with a hash we record. If the hash no longer matches, link to the releases page and carry on. Find an existing install through the Windows uninstall registry entries; if it can't be found, tell the player to open RSProx from the Start menu.
- [ ] **Step 4:** Run both files. Expected: PASS. Then build both extras in the worktree and confirm the server log says the bridge started and the gateway prints its target.
- [ ] **Step 5:** Commit: `Windows setup: Quest Helper and RuneLite`.

### Task 8: Instructions and a clean-machine check

**Files:** create `windows/README.txt`; modify `README.md`, `docs/setup.md`.

- [ ] **Step 1:** Write "Just want to play on Windows?" above the developer steps in both files: clone, or **Code > Download ZIP** and unpack it, then double-click `windows\Setup.cmd`; Windows may warn about scripts from a downloaded ZIP. `README.txt` covers each file, where saves are, restoring a backup, and removing everything.
- [ ] **Step 2:** On a clean Windows 11 machine, run all six by-hand checks in the design. **This needs the user:** turning on Windows Sandbox (administrator and a restart) or providing a virtual machine, and clicking through RSProx's installer. Sandbox forgets everything on a restart, so do each check in one session.
- [ ] **Step 3:** Put the measured first-run time and disk use in the README, and replace the 10 GB check with the measured size plus 25%.
- [ ] **Step 4:** Commit: `Windows setup: instructions`. Have a fresh reviewer check the whole branch.
- [ ] **Step 5:** Ask the user before pushing or opening the PR. The body uses the repo's Change / Related work / Verified / Not verified template, asks a maintainer to agree to supporting this install, and ends with "Please wait for our own review before merging".
- [ ] **Step 6:** After it merges, have two or three Discord newcomers try it before pointing everyone at it.

## Not included

There is no GitHub check that runs these tests on Windows, so a later change to the repo's setup commands could break this unnoticed. Adding one is a small separate PR if maintainers want it.
