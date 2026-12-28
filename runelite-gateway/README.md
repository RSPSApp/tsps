# RuneLite gateway

Lets the official OSRS client (revision 243, launched through [RSProx](https://github.com/blurite/rsprox))
play on tsps. The gateway speaks the OSRS protocol to the client with
[rsprot](https://github.com/blurite/rsprot) and opens one tsps WebSocket session per player, the
same way the browser client does, translating both ways.

```
official client ── RSProx ── TCP ──▶ gateway (GATEWAY_PORT) ── WebSocket ──▶ tsps (WEBSOCKET_PORT)
```

[COVERAGE.md](COVERAGE.md) lists every tsps packet and what it becomes.

## Running

```bash
yarn start          # tsps, as usual
yarn gateway        # the gateway, in a second terminal
yarn gateway:test   # unit tests; the integration tests (it/) need `yarn start` running in this checkout
```

Tests that need `::` commands (teleports, instances) run as tsps's developer account: start tsps
with `DEV_USERNAME=<names>` (comma-separated) and run the tests with the same variable. They play
the last name, so you can play the first one meanwhile. Without it they're skipped; they also
skip while someone is logged in on the tests' account.

```bash
DEV_USERNAME=gwdev,gwtest yarn start
DEV_USERNAME=gwdev,gwtest yarn gateway:test
```

The gateway reads its ports from the root `.env`, the same block `scripts/wt` writes
([docs/worktrees.md](../docs/worktrees.md)): `GATEWAY_PORT` (43595 in the main checkout, 43900 + N
in slot N) and `WEBSOCKET_PORT`. It serves JS5 from the cache in `server/target.txt`, with the
few files the official client gets changed listed in
[`ClientCachePatches`](src/main/kotlin/gateway/cache/ClientCachePatches.kt): enum 850 suggests no
world in the Grouping tab, since a tsps server is one world. On a league world it also serves the
content data tsps sends the browser client in GAMEMODE_DATA, which the official client can't take:
the league's task list, relic catalog, area unlock thresholds, and for older leagues the rank
thresholds and tutorial pages ([`ContentPatches`](src/main/kotlin/gateway/cache/ContentPatches.kt)).
It reads them from tsps's `/api/league-content` when a client starts loading the cache, so a tsps
restart into another league needs no gateway restart; overrides that match the cache (Demonic
Pacts) change nothing. It also serves the definitions a seasonal event installs from an older
cache (the Christmas Dinner's Blue Moon Inn scenery and guests) and the files a newer cache added
(the 2026 Christmas event's people and items), read from tsps's
`/api/definition-archives` the same way ([`ArchivedDefinitions`](src/main/kotlin/gateway/cache/ArchivedDefinitions.kt),
[server/docs/definition-archives.md](../server/docs/definition-archives.md)). The startup log and
each change print a `JS5:` line with what was patched.

The login key is generated on first start into `runelite-gateway/keys/rsa.txt` (not committed). Startup
prints its modulus for the RSProx target.
Existing `gateway/keys/rsa.txt` keys are still used when the new path has no key. Move the key
to `runelite-gateway/keys/rsa.txt` to finish migrating without changing the modulus.

Use a revision-243 client (verified with RuneLite 1.13.10 and RSProx 1.0.6). Update the gateway, target cache and seasonal archives together; a revision-242 client cannot connect after this upgrade.

Install JDK 17 and git. JDK 17 builds and runs both the gateway and its tests. If `JAVA_HOME` points to
another JDK, it must be 11 to 23, as Gradle 8.11 doesn't run on 24 or later; JDK 17 is still needed for
the build. The first run clones RSProx at a pinned commit into `runelite-gateway/build/rsprox`; the test
client builds its revision-243 protocol module from there, with JDK 17 too.

## Playing with RuneLite

RSProx launches the client, RuneLite or the native one, and connects it to the gateway. tsps
serves the jav_config and world list RSProx needs on its own port.

1. Start tsps and the gateway (above). `yarn gateway` prints the RSProx target: the jav_config
   URL, the game port and the login key's modulus.
2. Add it to RSProx's custom targets, `.rsprox/proxy-targets.yaml` in your home directory, with
   the printed values:

   ```yaml
   config:
     - name: tsps
       jav_config_url: http://127.0.0.1:<WEBSOCKET_PORT>/gateway/jav_config.ws
       revision: 243.1
       game_server_port: <GATEWAY_PORT>
       modulus: <printed by yarn gateway>
   ```

   Each worktree has its own ports and target. The modulus stays the same while
   `runelite-gateway/keys/rsa.txt` exists.

   For players on other machines, set two things in the root `.env`:
   - `PUBLIC_HOST`: the IP address or domain they reach the server at. The jav_config and world
     list give it instead of 127.0.0.1.
   - `GATEWAY_BIND_HOST=0.0.0.0` (or one interface's address): the gateway's game listener
     otherwise only takes connections from this machine. Behind NAT or a domain, `PUBLIC_HOST`
     needn't be an address of this machine, so the two are separate.

   Both `WEBSOCKET_PORT` (HTTP) and `GATEWAY_PORT` (game) must be reachable.

   The gateway connects to the server on its own machine. If you forward that connection to a server
   elsewhere, so that it arrives from another address, set `TRUSTED_PROXY_ADDRESSES` in the server's
   `.env` to that address. Otherwise the server ignores the player addresses the gateway sends, and
   IP bans and the limit on wrong passwords treat all its players as one address.
3. In RSProx, pick the target and RuneLite as the client, and launch it. Log in with a tsps
   account; unknown names are created, as in the browser. After Existing User the client shows
   "The move is almost here" about Jagex Accounts; click Login (or press Enter) for the
   username and password box. The notice is part of the revision-243 client and shows for every
   username/password login, so the server can't turn it off.

Restart `yarn gateway` after pulling gateway changes. tsps restarts itself on server changes,
which logs everyone out.

### What doesn't work

[COVERAGE.md](COVERAGE.md) has every message. The ones you'll notice:

- tsps's own interfaces: `::teleports`, `::commands`, custom shops and the other plugin
  interfaces (group 30000 and up) aren't in the official cache
- browser-only features: the quest helper, voice chat, plugin HUDs and custom items (shown as
  their base item)
- camera target tracking and glides, which have no revision-241 or -242 form
- two players on one boat

### Boat scene re-entry

A boat that rsprot temporarily removes from a client's visible worlds can remain known to tsps.
When it re-enters view, the gateway rebuilds its deck and replays the current object overrides,
including facility changes and removals. Animations and other temporary effects are not replayed.
A tsps removal or replacement clears that boat's retained state.

This repairs the deck-object replay path related to [#5202](https://github.com/RSPSApp/tsps/issues/5202).
The original report of a fast boat losing its fittings on a RuneLite chunk load remains open;
this change does not establish its renderer or map-loading trigger.

### Reporting a problem

What helped most in fixing the gateway, roughly in order:

- **The RSProx recording:** RSProx writes a session to `.rsprox/binary/<target name>/` in your
  home directory, but only when the session ends, so log out first. RSProx recordings of live
  OSRS show what the official client expects for the same thing.
- **The gateway's `dropped:` line:** printed every minute, it counts what wasn't passed on.
  `missing:<group>:<component>` is an interface message for a component the client doesn't have.
- **RuneLite's log:** `.runelite/logs/client.log` in your home directory, for client errors.

## Layout

| Package | What |
| --- | --- |
| `config` | `.env` and `server/target.txt` |
| `crypto` | the login RSA key |
| `cache` | dat2/idx reader, containers, reference tables, the JS5 master index; `ClientCache` is the cache as JS5 serves it, with `ClientCachePatches` and tsps's own sprites (`CustomSprites`, from `server/data/sprites/<id>-<name>.png`), and `ServedCache` adds tsps's league content (`ContentPatches`) and its seasonal events' archived definitions (`ArchivedDefinitions`) |
| `net` | rsprot's network service: JS5 from the cache, login, the 243 codecs |
| `tsps` | the tsps WebSocket and its wire format |
| `session` | per-player state; `GatewaySession` bridges one client to tsps; `EntityWorld` is its rsprot player/NPC/world-entity world |
| `down` | tsps → client translation, one file per domain (interfaces, items, world, social, trade, sync) |
| `up` | client → tsps translation (`Upstream`), with the gateway's own decoder for the character designer |
| `coverage` | counts of dropped messages, logged every minute |

## How it maps tsps to OSRS

[COVERAGE.md](COVERAGE.md) lists every tsps message and client opcode, the revision-243 packet it
becomes, and whether it is mapped, dropped (with a reason) or still to do.

Each official client gets its own rsprot entity world. tsps decides who a player sees, so the
gateway mirrors exactly that view rather than letting rsprot work out visibility.

## Optional remembered login (experimental)

[Login Utilities](login-utilities/README.md) provides opt-in native Play Now login with rotating TSPS tokens and a standalone Windows encrypted-token helper. The HTTP broker is disabled by default; setup requires your own HTTPS endpoint and a dedicated RuneLite profile.
