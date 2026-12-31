# Windows player setup: design

> **Extended on 2026-12-31 to Linux and Mac.** The files below `windows/` are now in `play/` (`play/windows`,
> `play/linux`, `play/mac`, and shared code in `play/scripts`), and `.windows/` is `.tsps/`. Linux and Mac
> players install Git themselves, and Mac has no RuneLite option because RSProx has no Mac version. The
> current instructions are in `play/README.txt`.

Date: 2026-12-30. Status: draft for approval. When work starts, this file moves to
`docs/superpowers/specs/` on the tsps branch.

"Decided" marks what the user chose. "Call" marks a choice made while writing, open to correction.

## Why

Many people join the Discord asking how to get tsps running. Most of them are players, not
developers (decided). Today they must install Node, Git and Yarn, use a terminal, and for the extras
install two Java versions and hand-edit a file for RSProx. The user already plays through a folder
of double-click files; newcomers should get the same, plus a first run that does the setup.

**Who it's for:** players who can clone the repo or download it as a ZIP. Getting that far is the entry
bar; someone who can't isn't expected to run a world locally (decided).

**Success:** someone who has the repo but has never used a terminal double-clicks Setup, answers two
yes/no questions, and is standing in the game. The next day they double-click Play.

## Goals

1. `windows\Setup.cmd`, already in the repo, takes a clean Windows PC to a running game.
2. Double-click files for Play, Play with RuneLite, Stop, Update, Backup and World Settings.
3. Quest Helper and the RuneLite gateway are included as optional choices (decided: included;
   call: optional). If either fails, the browser game still works.
4. Running setup again repairs or continues an unfinished install, and can add an extra skipped earlier.
5. Updating never loses the player's data.
6. A failure says in plain words what went wrong, what to try, and which file to post on Discord.

## Non-goals

- Developing tsps. Contributors keep `npm run setup` and `yarn start`.
- A separate setup download or release page (decided).
- macOS and Linux.
- Hosting for other people (port forwarding, `PUBLIC_HOST`, HTTPS). Publishing through RSPS.app must
  still work when a player follows the existing README steps, so nothing here blocks outgoing connections.
- A graphical installer, a prebuilt download, or changes to the desktop launcher.

## Must not happen

- Losing or resetting characters.
- Losing a contributor's code changes, since this now runs inside an ordinary clone.
- Changing or removing the player's own Node, Git, Java or PATH, or another program's RSProx targets.
- Stopping a program we did not start, such as one already using port 3000.
- Exposing a newcomer's server to their network by default.
- An error window that closes before it can be read.

## Constraints

- Windows 10 22H2 and 11, x64. Setup stops with a clear message on anything else.
- Only what ships with Windows can be assumed: `cmd` and Windows PowerShell 5.1.
- The repository needs Node 22.16+ and Yarn 4.12.0, run through `npm exec` as `npm run setup` does.
- The bridge needs JDK 21, the gateway JDK 17. Both builds need git.
- The gateway needs revision-243 clients through RSProx. RSProx is third-party, with its own installer
  and no published checksums.
- On Windows a Node process can't be sent SIGTERM and shut down cleanly; it is just killed. A safe stop
  needs a message to the server process, as `Play/runtime/game-process.cjs` does today.

## Approaches

| | What | Trade-off |
| --- | --- | --- |
| **1. Setup file plus scripts in tsps (picked by the user)** | Double-click files in the repo download tools and build locally | Reuses existing commands; fixes ship with updates. First run is slow |
| 2. Ready-built zip | CI builds everything | Easiest for players; needs a release process maintainers must agree to and keep up |
| 3. Button in the desktop launcher | "Run my own world" | Nicest; most work, another repo, and still needs 1 or 2 underneath |

Option 1 was picked because it uses what exists, and 2 or 3 can reuse its run scripts later.

## What the player sees

```
tsps\                       the clone or unpacked ZIP, wherever the player put it
  windows\                  tracked in the repo
    Setup.cmd               first run, repair, and adding an extra later
    Play.cmd                starts the game, opens http://127.0.0.1:3000
    Play-RuneLite.cmd       says to run Setup if RuneLite wasn't chosen
    Stop.cmd
    Update.cmd
    Backup.cmd
    World-Settings.cmd
    README.txt              what each file does, where saves are, how to get help
    scripts\                what the files above run
  .windows\                 created by Setup, ignored by Git
    tools\  backups\  logs\
```

First run:

```
TSPS setup

This sets up a private Old School RuneScape world in this folder.
Outside that folder it only adds a Desktop shortcut. Choosing RuneLite also installs RSProx.

Add Quest Helper? Step-by-step quest guides in the browser game.        [Y/n]
Add RuneLite? Play in the RuneLite client as well as the browser.       [y/N]

[1/6] Checking your PC ............ ok
[2/6] Getting tools ............... ok
[3/6] Building the game ........... working
```

- Questions come first, so the player can walk away.
- Setup then creates a Desktop shortcut to Play and starts the game (call).
- Update and Setup never run while the game is running; they offer to stop it safely first.
- Play does not update by itself (call). It says when an update is available, without waiting on
  the network. The user's own Play file updates on every start, but for a newcomer that can turn
  "play" into a long rebuild or a broken build on main.

## How it works

### Tools (call: private copies, not winget)

The conversation assumed winget. Private copies are better here: no administrator prompts, no
clash with versions already installed, and uninstalling them means deleting the folder. npm, Yarn and
Gradle caches are redirected into `.windows\tools\` too, so that stays true. (RSProx and RuneLite keep their own
files in the user profile and have their own uninstallers.)

A tracked file, `windows/scripts/tools.json`, pins the version, URL and SHA-256 of portable x64
builds of Node (an LTS that meets the repository minimum), MinGit, Temurin JDK 21 and Temurin
JDK 17. Each is downloaded to a temporary name, checked, unpacked, then moved into place, so an
interrupted download is never mistaken for a finished one. Java is fetched only for a chosen extra.
The scripts put these tools on PATH only for the processes they start, and pass each Java explicitly
(`QUEST_HELPER_JAVA_HOME`, `JAVA_HOME`).

### Getting and building the game

- **From a clone:** build the version that is checked out. Setup never switches branch or commit.
- **From a ZIP:** a ZIP has no Git history, so Update couldn't work. Setup turns the folder into a
  shallow clone of `https://github.com/RSPSApp/tsps` at the newest deployed commit (below), before
  building. If that can't be done, it builds the ZIP as it is and says Update won't work until Setup
  is run again.
- **Newest deployed commit (call):** the newest successful `Deploy` run on `main`, from GitHub's public
  API. That commit has already built and gone live on World 1, so updates skip a broken `main` without
  new CI. If the API can't be reached or is rate-limited, Update says to try later. It never moves to
  an older commit than the one installed. Deploy builds on Linux, so a Windows-only failure is still possible.
- If a fresh clone of `main` doesn't build, Setup offers to move to the newest deployed commit, and only
  when the clone is on `main` with no changes.
- Long paths are enabled in this repository only.
- `npm run setup`, server build, `ensure-cache`, client build.
- The finished build is run, not the development server: compiled server plus `client/scripts/serve-build.mjs`.
- `.env` is created once with `HOST=127.0.0.1` and `WEBSOCKET_BIND_HOST=127.0.0.1`, so only this
  PC can connect and Windows Firewall has nothing to ask. An existing `.env` is never rewritten.
- `world.local.json` is not created. The shipped world settings apply until the player changes them.

### Running

One Node supervisor, based on `Play/runtime/control.cjs`, starts and watches the game, the website
and, for Play-RuneLite, the gateway. It keeps these behaviours from the Play folder:

- Refuses to start on an occupied port, and names the port.
- Starts in the background; Play waits until both the website and game answer, then opens the browser.
- Running Play again just opens the browser.
- Stop asks the server to save and exit, waits for confirmation, then backs up. If saving isn't
  confirmed, the server is left running and the player is told.
- The server can also exit normally after refusing to save one character: it writes a file to
  `server/data/saves/recovery/` and keeps that character out until it is dealt with. So a normal exit
  isn't proof of a full save. Stop checks for unused recovery files, names the character, and offers to
  restore it with the existing `recover-saves.mjs`, showing its preview first. It never uses `--force`
  or `--dismiss`; if a plain restore is refused, it points to Discord. Play repeats the warning, and
  Update won't continue while such a file is waiting.
- Sets `TSPS_SUPERVISED=1` and restarts on exit code 75, so "Save and restart" on the World Settings
  page works. Five restarts in ten minutes stops the loop.

It drops the Play folder's `local-only.cjs` network block, which would break publishing a world and
installing plugins from the hub. It also drops `quest-helper.cjs`, because the server now starts a
built bridge itself.

### Quest Helper

Runs the existing `quest-helper-bridge-setup.mjs`. Nothing else is needed. After an update it is
rebuilt only when files under `tools/quest-helper-bridge` changed.

### RuneLite

1. Build the gateway with Gradle's `installDist`, so Play-RuneLite starts it directly instead of
   running a build each time.
2. Download the RSProx installer from its GitHub release and check it against a hash we pin. Say what
   it is, then run it visibly for the player to click through. Skip this if RSProx is already installed;
   its launcher updates itself, so never replace or downgrade the player's copy. Say which version the
   gateway was tested with (1.0.6 today) in case an old copy fails.
3. On the first Play-RuneLite, read the target the gateway prints and write it into
   `%USERPROFILE%\.rsprox\proxy-targets.yaml` as `tsps-local`. Other targets and comments are kept,
   and the original is copied first. If the file can't be understood, leave it alone and show the
   values to paste.
4. Play-RuneLite starts the game and gateway, opens RSProx, and shows the steps that remain by hand:
   pick the `tsps-local` target, pick RuneLite, launch, and press Login past the Jagex Accounts notice.

RSProx has no documented way to launch a chosen target from outside, so step 4 stays manual.

### Updating

1. Stop if the game is running. Back up.
2. Find the newest deployed commit (above). If it is already installed, say so and finish. If the clone
   is on another branch, has local commits, or has code changes other than the game data below, stop and
   change nothing: it is being used for development, so point to `git pull`.
3. Set the current builds aside and copy the player's data out, then check out the new version and put
   the data back. The kinds of data are handled differently because Git treats them differently:
   - **All of `server/data/saves/`** is kept exactly as it was. Some of it is tracked by Git (the ban
     and mute lists) and some is neither tracked nor ignored (the party room chest, the Chambers of
     Xeric times), so Git alone would reset or remove it.
   - **Ignored files** stay in place: `.env`, `world.local.json`, map edits, imported plugins, uploaded
     artwork, the cache, the Quest Helper build and the gateway key. `git clean` is never run with `-x`.
   - **Tracked game data the player changed in game**, `npc-spawns.json` and `custom-definitions.json`:
     their changes are merged with the new version. If the two conflict or the result isn't valid JSON,
     the new version is used, theirs is saved in `.windows\backups\`, and the player is told.
   - **Other untracked files** are left alone. If one is in the way of a new tracked file, stop and name it.
4. Reinstall dependencies only when a lockfile changed. Get a new cache if the target changed. Rebuild
   the game, then any installed extra whose files changed.
5. If the game fails to build, return to the previous version, builds and dependencies, and say so.
   If only an extra fails, keep the update and report the extra.

An update can replace the double-click file that is running, and `cmd` reads those files as it goes. Each
one is a single line that starts a script and exits, and the scripts load fully before the checkout.

Rolling back code after a new version has already run is out of scope: a save may have changed format.
The backup from step 1 covers that by hand.

### Backups

Each is a dated folder with a consistent copy of `players.sqlite` (SQLite `VACUUM INTO`), the other
save files, `.env`, `world.local.json`, map edits, imported plugins, uploaded artwork, changed game data and the gateway key. The newest 20
are kept (call); older ones made by these scripts are deleted. `README.txt` explains how to restore one.
Backups contain private data and are never part of a help report.

### When something fails

- Every step logs to `.windows\logs\`. The window stays open with the step, a plain reason and what to try.
- Known causes get their own message: no internet, a blocked download, under 5 GB free, port in use,
  a hash mismatch, an antivirus lock, and a folder inside OneDrive or with characters the tools can't handle.
- Failures write `.windows\logs\help-report.txt` for Discord: Windows version, tsps version, tool versions, the
  failed step and its last log lines. Tokens, `.env` values, the Windows user name and player names are removed.

## Where it lives

- `windows/` in tsps: the double-click files, `scripts/` with the PowerShell and Node code, `tools.json`, tests.
- `.gitignore`: one line for `.windows/`.
- README and `docs/setup.md`: a short "Just want to play on Windows?" section above the developer steps:
  clone the repo or use Code > Download ZIP and unpack it, then double-click `windows\Setup.cmd`. It
  says Windows may warn about scripts from a downloaded ZIP.
- Nothing in the server or client changes. If that proves wrong, raise it before changing game code.

## Checks before release

Automated, focused on what could cost someone data: the updater keeps each kind of player data listed
under Updating, including the ban lists, the party room chest and placed NPCs; a failed build returns to the previous version; a clone with code
changes or on another branch is left untouched; the RSProx file edit keeps other targets; the help report
removes secrets; Stop doesn't report success without a confirmed save or while a recovery file is waiting.

By hand on a clean Windows 11 machine with none of the tools (Windows Sandbox or a virtual machine;
Sandbox isn't enabled on the user's PC today):

1. Setup with neither extra, once from a clone and once from a ZIP, then log in and play.
2. Setup interrupted during a download and during a build, then run again.
3. Both extras: a quest guide shows, and RuneLite logs in.
4. Change a world setting with "Save and restart".
5. Update from an older version with a character, a setting and an imported plugin present.
6. A standard (non-administrator) account, and a user name with a space.

Record the real first-run time and disk use, and put them in the README. The 5 GB figure is a
placeholder until then.

## Rollout

One PR to tsps. Because it adds a supported way to install, ask a maintainer to agree to it in the PR.
Try it with two or three Discord newcomers before pointing everyone at it.

## Left to the builder

File split inside `windows/scripts/`, exact wording, log format, how progress is shown, exact tool
versions, and how the previous build is set aside.
