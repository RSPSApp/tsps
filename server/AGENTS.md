# AGENTS.md

A TypeScript OSRS server. The TypeScript is the source of truth, and behaviour is judged
against live OSRS, never against another private server.

## Rules

1. **Plugins first.** Gameplay, content, QoL and overrides go in `plugins/`. Core is for
   foundations only (networking, entity lifecycle, sync, packets, hook dispatch) and gets
   generic hooks, never feature logic.
2. **Core through `api.core`.** Plugins never `require("../../src/main/typescript/...")`. If a
   class is missing from `api.core`, add it to `getCoreApi()` and `PluginCoreApi`.
3. **`register` is attach-only.** One line per hook, wired to a named module-level function.
   No logic, state setup or closures with bodies inside `register`.
4. **Hook by name.** `api.onObjectInteraction("Ladder", { "Climb-up": climbUp })`, not id
   lists. Where an id is unavoidable, use a named constant, never a bare number.
5. **Plugins talk through custom events.** `api.emitCustomEvent("domain:event", payload)` /
   `api.onCustomEvent(...)`. Never add a feature-specific hook or emit to `PluginManager`.
6. **Members content exports `members: true`**, or it leaks into free-to-play worlds.
7. **Area-scoped content is an `Area`**, registered with `api.registerArea`, not global
   `onPlayerProcess` / `onCanAttack` / `onCanTeleport` hooks that run for every player.
8. **Commands declare their rank:** `api.registerCommand("npc", spawnNpc, PlayerRights.OWNER)`.
   Handlers never check rights themselves.
9. **Ids come from the cache** (`yarn dump:widget`, `dump:cs2`, `dump:enum` ...), never from
   guesswork or old RSPS constants.
10. **Behaviour comes from live recordings, then the OSRS Wiki** (see
    [sources.md](docs/agents/sources.md)); the cache wins on ids. Never cite another RSPS as
    justification - if RSPS code is your only source, say so in the PR.
11. **No new smoke scripts.** Extend an existing one, or say in the PR how you verified.
12. **Follow the pattern already in the module you touch.** When a large plugin splits into
    unit files, every file ends with the plugin's name (`Gravedigger.RandomEvents.js` under
    `plugins/npcs/random-events/`, `AbyssalWhip.SpecialAttack.js` under
    `plugins/combat/specials/`). Ask before deviating.
13. **No one-offs.** No single-item special cases, override layers or abstractions for one
    value. Edit the canonical data (`data/definitions/items.json`, `shops.json`) instead.
    For generated data, rule 16 applies: fix its dumper rather than its output.
14. **Attribute keys** are kebab-case and namespaced (`warriors-guild:basement-unlocked`),
    declared once in a `*_ATTRIBUTE` constant. A saved attribute passes the value a new player
    starts with: `api.persistAttribute(KEY, 0)`. Values equal to it aren't saved, and a save
    without the key loads it. Leave it out only when there is no fixed starting value (a
    per-player random offset, a timestamp).
15. **Plugin data lives with the plugin.** Data that only drives one plugin's own behaviour
    goes in a `data/` directory in its plugin directory (`plugins/world/data/`,
    `plugins/skills/sailing/data/`), loaded relative to the plugin file. World data stays in
    `data/definitions/`: world/shops/items/music, and everything about NPCs - definitions,
    animations, drops, dialogues, spawns, dormants - plus the bot population config.
16. **Never manually modify generated JSON from
    [RSPSApp/osrsreboxed-db](https://github.com/RSPSApp/osrsreboxed-db).** This strictly
    includes `npc-dialogues.json`, `npc-dialogue-index.json`, generated drops/subtables,
    shops, examines and every other imported export. No hand merges, one-off edits or
    post-generation patches. Fix the source/parser/dumper in `../osrsreboxed-db`, add the
    relevant regression check, regenerate, and import the output. Repeat dumps from the
    same inputs must match. Resolve conflicts through regeneration and disclose any
    remaining difference; never hide it with a local override.
17. **Deployment lives only in plans and `sdk.plan`; no bot logic in content.** Content plugins
    never check for bots, log bots in, run a plan, prompt a player about bots, set
    players up for bots, or decide when bots should come: a minigame is the same game with or
    without bots. Who runs what, where and when is a plan (data and trigger:
    `plugins/bots/plans/`), carried out by `sdk.plan` (`plugins/player-sdk/plan/`). A bot
    script never gets `sdk.plan` and holds no trigger logic, so it runs the same on existing
    players. Every login is a plan's (one script run makes an automatic plan). Only the operator
    surfaces (`::bots`, the agent MCP, the world-admin panel) pass a request on to
    `bots:control`. `tests/bot-scripts-sdk-only.test.cjs`, `tests/minigame-bot-scripts.test.cjs`
    and `tests/bot-scripts-plans.test.cjs` enforce it: [docs/agents/bot-deployment.md](docs/agents/bot-deployment.md).

## A plugin that follows them

```js
const LAST_PRAYED_ATTRIBUTE = "altars:last-prayed";

function prayAtAltar({ player }) {
  player.setAttribute(LAST_PRAYED_ATTRIBUTE, Date.now());
  ...
}

module.exports = {
  name: "Altars",
  register(api) {
    api.onObjectInteraction("Altar", { "Pray-at": prayAtAltar, Pray: prayAtAltar });
  },
};
```

## Read when the task touches it

| Topic | File |
| --- | --- |
| Custom content that OSRS doesn't have: an addin, never a change here (skill `tsps-addins`) | [addins/README.md](../addins/README.md) |
| Plugin structure, splitting large plugins, events, members, commands | [docs/agents/plugins.md](docs/agents/plugins.md) |
| Area-scoped content (wilderness, minigames, boss rooms) | [docs/agents/areas.md](docs/agents/areas.md) |
| Finding ids: cache dump scripts, generated identifiers | [docs/agents/cache.md](docs/agents/cache.md) |
| Interfaces that don't exist in the cache | [docs/agents/interfaces.md](docs/agents/interfaces.md) |
| Where behaviour comes from, packet captures, reference codebases | [docs/agents/sources.md](docs/agents/sources.md) |
| Measuring performance before and after a change (MCP load + perf tools) | [docs/agents/perf.md](docs/agents/perf.md) |
| Checking behaviour in-game (MCP test tools, incl. headless screenshots/clips) | [docs/agents/testing.md](docs/agents/testing.md) |
| Editing the map over MCP (objects, NPCs, terrain, presets, the 65 KB budget) | [docs/agents/map-editing.md](docs/agents/map-editing.md) |
| Building something that looks right (verified objects, walls, terrain, screenshots); add what you learn | [docs/agents/map-building-notes.md](docs/agents/map-building-notes.md) |
| Testing a quest start-to-finish (Quest Helper route, stages/varps, rewards, relog) | [docs/agents/quest-testing.md](docs/agents/quest-testing.md) |
| Reviewing your own change before opening a PR (what PR review checks) | [docs/agents/self-review.md](docs/agents/self-review.md) |
| Deploying bots: `sdk.plan`, plans, triggers (when bots come), runs, solo plans (`<script>_solo`) and plan categories, ask-first, player setup, where plans are stored, adding a trigger (`plugins/player-sdk/plan/`, `plugins/bots/plans/`) | [docs/agents/bot-deployment.md](docs/agents/bot-deployment.md) |
| Writing or changing a bot script (one script = one player's brain, SDK-only rules, extending the SDK, trying it with the agent MCP, plans, building from an RSProx log; skills `tsps-bot-scripts-mcp`, `tsps-bot-script-from-rsprox`) | [docs/agents/bot-scripts.md](docs/agents/bot-scripts.md) |

Project layout: [`docs/ARCHITECTURE.md`](../docs/ARCHITECTURE.md). Custom items, special
attacks and plugin pets: [`docs/custom-content.md`](../docs/custom-content.md).
