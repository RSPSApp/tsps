# TSPS - TypeScript RuneScape Private Server

A browser-based Old School RuneScape private server with a TypeScript/WebGL client and TypeScript game server.

[Build a plugin](https://github.com/RSPSApp/tsps-plugins#readme) · [Report a problem](CONTRIBUTING.md#report-an-issue) · [Contribute a change](CONTRIBUTING.md) · [Use a coding agent](CONTRIBUTING.md#using-a-coding-agent)

In game, `::home` teleports to the world's configured spawn using the usual teleport restrictions.
`::staff` shows online staff and their ranks in a scroll. Press `Ctrl+;` to open `::teleports`
or `Ctrl+/` to open `::commands` while playing; page text fields keep their normal keyboard behavior.

## Packages

Content inventory, delivery evidence and agent update instructions:
[repository progress record](docs/progress/README.md).

- [`client/`](client/) — browser client (Forked from [xRSPS](https://github.com/xrsps/xrsps-typescript))
- [`server/`](server/) — game server (Official continuation of our [Elvarg](https://github.com/RSPSApp/elvarg-rsps) fork - Ported to TypeScript)

## Play on your own computer

Just want to play, on Windows, Linux or Mac? You don't need any of the developer steps below.

1. Clone this repository, or choose **Code > Download ZIP** and unpack it.
2. Run Setup for your system. It gets what it needs (about 5 GB of free space), builds the game and opens
   it in your browser. It can add Quest Helper too, and RuneLite on Windows and Linux.
   - Windows: double-click `play\windows\Setup.cmd`
   - Linux: run `sh play/linux/Setup.sh`
   - Mac: double-click `play/mac/Setup.command`

After that, use Play, Stop, Update and World-Settings in the same folder.
[play/README.txt](play/README.txt) explains each file, backups and removing it.

## Quick start

Install [Node.js 22.16 or later](https://nodejs.org/en/download) first, then Yarn 4.12.0, which the `yarn` commands need:

```bash
npm install --global @yarnpkg/cli-dist@4.12.0
```

If npm stops with `EEXIST`, an older Yarn is already installed: run `npm uninstall --global yarn`, then the command above again.

From the repository root:

```bash
npm run setup
yarn start
```

Open <http://localhost:3000>. The first start downloads the game cache automatically.

If setup is interrupted, run `npm run setup` again.

Running several branches at once, one worktree each on its own ports: see [docs/worktrees.md](docs/worktrees.md).

### Local world settings

Create `server/data/definitions/world.local.json` with the settings you want to override from
`world.json`; omitted top-level settings keep their shipped values. A nested object you set
replaces the shipped one whole, except `pluginConfig` and `plugins`, which merge by key (a single
`plugins` or `pluginConfig` entry is still replaced whole). This file is gitignored, so local
customizations survive updates without changing tracked files. Restart the server after edits.
Every setting is listed in [docs/world-configuration.md](docs/world-configuration.md).

### Optional: Java sidecars

Two optional local services are Java; neither is needed to run the server.

| Command | What it enables | Setup |
| --- | --- | --- |
| `yarn bridge:setup` | the in-game Quest Helper panel, from the upstream Java helper | **Java 21** and git; one-time build, see [`tools/quest-helper-bridge`](tools/quest-helper-bridge/README.md) |
| `yarn gateway` | the official OSRS client through RSProx, playing on this server | **Java 17** and git, see [`runelite-gateway/README.md`](runelite-gateway/README.md) |

Once the bridge is built, the server starts it itself with a token of its own, so `yarn start` is
enough. Without a built bridge, players see that Quest Helper isn't enabled on this world and the
server log says how to set it up. Tutorial Island and Recipe for Disaster still work, because the
server answers those itself. To run one shared bridge instead (`yarn bridge`, several worktrees),
put the same `QUEST_HELPER_TOKEN` (at least 24 characters) in `.env`; the server then leaves the
bridge to you. `QUEST_HELPER_AUTOSTART=0` turns the auto-start off. `QUEST_HELPER_URL` can point the
server at a bridge outside loopback, such as `http://quest-helper:16471` (start that bridge with
`QUEST_HELPER_BIND=0.0.0.0`); it must be an HTTP(S) URL without credentials, query parameters or a
fragment. The default is `http://127.0.0.1:${QUEST_HELPER_PORT:-16471}`. A browser-hosted world
can't run Java, so it gets the full Quest Helper only when it is given a shared bridge's
`QUEST_HELPER_URL` and `QUEST_HELPER_TOKEN` (see
[Shared bridge](tools/quest-helper-bridge/README.md#shared-bridge)).

## Publish your world

Create a server token at [RSPS.app](https://rsps.app/) under **Settings → Server tokens**, then add it to `.env` in the repository root:

```dotenv
WEBRTC_WORLD_ID=my-world
WEBRTC_WORLD_TOKEN=paste-your-token-here
```

Set `"name": "My World"` in `server/data/definitions/world.local.json` to choose the display name; it defaults to `Old School RuneScape`. This name is used by the login page, World list, welcome messages and bank title. The list also shows the `description` (up to 120 characters) and `spawn` from [`server/data/definitions/world.json`](server/data/definitions/world.json).

Run `yarn start`. Your world appears in the World list once it registers. Keep the token private.

### Browser client compatibility

The server announces its explicit wire protocol version before the existing welcome packet.
The browser client accepts a matching version and refuses a known mismatch before sending
login credentials. Worlds with no valid announcement remain accessible with a compatibility
warning; their version is unknown, even if they otherwise resemble a version 1 world.
Compatibility notices stay within the game area and disappear after three seconds. To hide
them, open Configuration → RSPS.app and turn off **Show protocol compatibility notices**.
This changes only the display; known mismatches still block login and explain the error.
The wire protocol version describes the compiled client/server packet format, not the OSRS
cache revision or an editable supported-version list. A mismatch notice shows both versions.
Existing clients can ignore the announcement on the existing plugin-message channel.

For an incompatible browser game wire change, increment the positive integer
`WIRE_PROTOCOL_VERSION` in both
`server/src/main/typescript/elvarg/net/protocol/WireProtocolVersion.ts` and
`client/network/serverConnection/protocolCompatibility.ts`, then rebuild and deploy both
packages. The focused server protocol test checks that the mirrored values agree. Source,
comments, gameplay changes and cache revisions alone do not change the protocol version.
The constants stay inside each package so the server's standalone build layout is preserved.
The optional native gateway retains its existing login behavior and ignores this announcement.

## Links

- [Discord](https://discord.com/invite/TCTDGVzejn) — questions, help and development chat
- [Progress](https://rsps.app/progress) — how much of OSRS is implemented, by category
- [Host a world](https://rsps.app/host)

## Credits

We want to thank Astrul/[@Lerl](https://github.com/Lerl), Detuks/[@Reinismu](https://github.com/Reinismu), Kraken/[@UnhealthyKraken](https://github.com/UnhealthyKraken), Vexus/[@Bandit-HaxUnit](https://github.com/Bandit-HaxUnit), [@xrsps](https://github.com/xrsps) and all the contributors of both the legacy Java project and the TypeScript continuation.

## Legal

This fan project is not affiliated with Jagex Ltd. Old School RuneScape and related assets and trademarks belong to their respective owners.
