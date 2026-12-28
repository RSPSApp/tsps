# Plugins

Detail behind the plugin rules in [AGENTS.md](../../AGENTS.md).

## What goes where

- All gameplay features, content systems, QoL behaviour and overrides go in `plugins/` by
  default.
- Core server code stays foundational: networking, entity lifecycle, synchronisation,
  packet decode/encode, hook dispatch.
- If a change is not foundational, it probably belongs in a plugin.
- Prefer composable plugin hooks over hardcoded branching in core systems.

`PluginManager` holds shared guardrails and hook plumbing, nothing per-feature. Keep
validation and safety checks centralised in its emit/register paths so plugins stay simple.
Do not add feature-specific logic to it unless it is genuinely generic hook infrastructure.

## Extending login

`api.registerLoginExtension(factory)` installs one per-connection login extension. The factory receives
`api`, packet sending, pending-login access, name reservations, busy-name checks and a rejecting callback.
It can return `authenticated`, `accepted`, `packet` and `entered` handlers. Authentication stays in core;
`authenticated` runs after credential checks and can select the pending player/save. `accepted` runs after
the unchanged login response. `packet` returns false synchronously for messages it does not handle, so
ordinary game-turn processing does not gain an asynchronous wait. `entered` runs after world admission.
The factory and authentication/packet handlers fail closed; name locks and socket cleanup stay in core.
Only one extension can register, to prevent competing authentication flows. See the disabled-by-default
`plugins/accounts/Characters.plugin.js` and its units.

## Account onboarding and gameplay extensions

Use these hooks for account-wide onboarding, progression modifiers, seasonal rules, or accessibility
features. Register listeners with `api.onCustomEvent`. Mutable request fields carry an answer
back to the caller. Leave a request alone when your plugin does not own the action.

- `onPlayerLogin` supplies the primary `accountName` even when an alternate character is selected.
  `isNewLoginAccount` reports missing account credentials. `isNewAccount` still reports a missing
  save for the selected character and profile.
- `api.core.Accounts.getAttribute(accountName, key)` reads a namespaced string shared across that
  account's characters. `compareAndSetAttribute(accountName, key, expected, value)` writes it
  durably if the current value matches, returns false if it differs, and throws on a write failure.
  Use this for immutable mode selections, account-wide consent, or completion markers. In a
  Browser Host, use it only when the host has durable account-file storage.
- Answer `account:creation-pending` with `{ player, pending: true }` while your setup owns
  onboarding. Emit `account:creation-complete` with `{ player }` after releasing your modal.
  Tutorial Island, the welcome screen, and tutorial-off Ironman setup then resume normally.
  Honor `account:skip-onboarding` for clients such as the headless agent.
- `account:initial-name` { player, login, then, handled } comes before a new character's first design:
  set `handled` and call `then` when the designer may open. The Set display name screen
  ([display names](../../../docs/display-names.md#a-new-accounts-name-screen-captured)) answers it, and
  `account:creation-pending` while its name is still to be set.
- `player:input` { player, packet, handled } comes first for every packet of a player in the world, whatever its kind;
  `handled` drops it. A view of another place (`plugins/world/ViewLock.js`) uses it to take nothing but what ends the view.
  For a scene's clicks use `holdSceneClicks` (`QuestScenes.js`).
- Use `player:before-movement-input` to intercept keyboard movement before other controllers see
  it. The request contains `player`, `packet`, and `handled`. Set `handled` to true to suppress
  downstream dispatch. `api.core.NATIVE_CLIENT_ATTRIBUTE` identifies clients that need stock
  chatbox menus for custom onboarding.
- `combat:experience` exposes the player, skill, source XP, target, and a multiplier before
  world rates. `combat:hit-finalize` runs after rerolls and now distinguishes ordinary rolled hits
  from fixed or special hits with `standard`. Ammo and rune consumption requests carry the target
  where there is one. These allow PvE-only bonuses and rules that leave PvP or special attacks alone.
- `skills:action-experience` supplies `{ player, skill, itemId, xp, multiplier }` for supported
  ordinary actions before world rates. `skills:bonus-item` supplies
  `{ player, skill, itemId, chance }` for eligible one-item yields. The host checks backpack
  capacity and awards an extra item after the normal output. A perk, event, or difficulty plugin
  can change those fields without reimplementing a skill or modifying quest reward XP.

Skill-specific events cover narrower mechanics:

| Mechanic | Events |
| --- | --- |
| Production and ingredient use | `cooking:burn-chance`, `cooking:recover-ingredient`, `crafting:thread-wear`, `fletching:bowstring-consumption`, `herblore:adjust-consumption`, `herblore:adjust-output`, `smithing:coal-consumption`, `smithing:smelt-failure` |
| Gathering and treatment | `fishing:bait-consumption`, `mining:rock-preservation`, `mining:gem-delivered`, `woodcutting:ration-consumption`, `farming:treatment-item`, `farming:herb-harvest-life`, `hunter:trap-duration`, `hunter:recover-bait` |
| Duration and recovery | `firemaking:fire-duration`, `firemaking:campfire-duration`, `agility:course-obstacle-completed`, `sailing:salvage-miss`, `sailing:trim-boost`, `sailing:workbench-paste`, `sailing:manual-repair` |
| Consumption and credit | `prayer:scatter-consumption`, `slayer:kill-credit`, `thieving:stun-outcome`, `food:eaten` |

Query the player's current Slayer assignment by emitting `slayer:on-task` with
`{ player, npc, assignedOnly: true, onTask: false }` and reading `onTask`. For an NPC lookup by ID,
supply `npcId` and `location` in place of `npc`. Omit `assignedOnly` for queries that include
`slayer:always-on-task` and `slayer:on-task-match` bonuses.

For example, an equipment plugin can preserve bait, a world event can extend campfires, or a
challenge mode can adjust salvage odds with the existing skill checks and output paths still
in charge. `food:eaten` reports whether a bite was an ordinary heal, whether standard Cooking
makes the product, and whether the location allows blighted supplies. Read `heal` for the
actual Hitpoints restored. The event producer is the source for each request's fields and limits.

`agility:course-obstacle-completed` allows bonus energy after a successful course obstacle
that grants XP. XP from a failed attempt does not trigger that event.

## Core access

Core classes and helpers are exposed on the shared, frozen `api.core` object (built once by
`PluginManager.getCoreApi()`):

```js
module.exports = {
  name: "Example",
  register(api) {
    const { Animation, ItemIdentifiers, Skill } = api.core;
    ...
  },
};
```

- If a class you need is missing from `api.core`, add it to `getCoreApi()` and
  `PluginCoreApi` - never add the relative require.
- Relative requires between files inside the same plugin directory are fine (that is plugin
  code, not core): `require("./specials/AbyssalWhip.SpecialAttack")`.
- Existing core relative requires in plugins are legacy. Converting one to `api.core` is a
  welcome cleanup.

## Shape: `register` is attach-only

It wires hook names to handlers and does nothing else. Handlers are named functions declared
at module scope, so they are readable, reusable and greppable. Reading `register` should tell
you everything the plugin hooks, in one screen.

```js
// good
function prayerAltar({ player }) {
  ...
}

module.exports = {
  name: "Altars",
  register: (api) => {
    api.onObjectInteraction("Altar", { "Pray-at": prayerAltar, Pray: prayerAltar });
  },
};
```

```js
// bad - logic buried in register
register: (api) => {
  const cache = new Map();
  api.onObjectInteraction("Altar", {
    "Pray-at": ({ player }) => {
      /* twenty lines */
    },
  });
};
```

## Splitting large plugins

When a plugin covers many independent units (one weapon special per weapon, one quest per
quest), it is a registration list, not a home for all of them. Keep the top-level file thin
and give each unit its own file in a folder named after the plugin:

- The folder sits next to the plugin and is lowercase: `SpecialAttacks.plugin.js` keeps its
  units in `./specials/`.
- Files end with the plugin name, singular where that reads better:
  `AbyssalWhip.SpecialAttack.js`, `DragonClaw.SpecialAttack.js`,
  `Gravedigger.RandomEvents.js`.
- Each file exports an attach function that takes `api` and calls `api.register*` itself.

Delegation lines are the one allowed addition to `register`:

```js
// plugins/combat/SpecialAttacks.plugin.js
module.exports = {
  name: "SpecialAttacks",
  register(api) {
    require("./specials/AbyssalWhip.SpecialAttack")(api);
    require("./specials/DragonClaw.SpecialAttack")(api);
    // one line per unit
  },
};
```

See `plugins/combat/SpecialAttacks.plugin.js` and `plugins/combat/specials/` for the
canonical example.

## Name-based hooks

Use the name-based overloads wherever they exist. They read as the game reads, and they
cover every id the cache gives that name - including variants a hand-written id list will
always miss.

```js
api.onObjectInteraction("Ladder", { "Climb-up": climbUp });
api.onNpcInteraction("Banker", { Collect: openCollectionBox });
api.onNpcsInteraction(["Niles", "Miles", "Giles"], { "Talk-to": talk, Dismiss: dismiss });
api.onItemAction("Spade", { Dig: dig });
api.onItemOnObject("Knife", "Web", slashWeb, { noted: false });
```

An item option with a submenu (Rub > Xeric's Glade) reaches the handler as that option, with
`event.subOption` set to the entry's cache label and `event.subOpId` its 1-based index. Answer
the entry when it is set: a handler that only reads `event.option` reopens the option's own menu
([docs/item-submenus.md](../../../docs/item-submenus.md)).

An object option can carry cache sub-ops too (a fairy ring's Favourites, one row per saved
slot). The client opens them as a nested menu, and the chosen 1-based row reaches the handler
as `event.subOpId`; the row has no label on the server, so answer it from its slot index.

`onNpcsInteraction` is the many-names-one-handler form: it registers the same actions for
each exact, case-sensitive name, so a family of NPCs that share a transcript needs one line.

`onItemOnObject(handler, { fallback: true })` runs after every other item-on-object handler and
only when none of them took the use: an object's own refusal in place of "Nothing interesting
happens." (Cooking's "You can't cook that." on a fire or range).

`onItemOnNpc(handler, { fallback: true })` does the same for an item used on an NPC: a repairer's
"Sorry friend, but I can't do anything with that." for an item no quest or repair took.

An item used on an NPC, a player or an item on the floor that no handler took gets "Nothing interesting happens." from
core. An `onItemOnNpc`, `onItemOnPlayer` or `onItemOnGroundItem` handler that did or said anything sets
`event.handled = true`, or that line follows; one that has no use for the item at this point returns before it sets
that, or the player reads nothing at all. Core walks the player to the floor item before `onItemOnGroundItem` runs, so
its handlers don't walk themselves. They act on `event.groundItem`, the stack that was clicked, and don't look one up by
its id and tile: another can lie there by then.

Core sends that line on the engine's channel, as live does for most NPCs. An NPC recorded with it on the game's channel
goes into the list in `plugins/npcs/NothingInteresting.plugin.js`, with the recording.

`onObjectInteraction(name, actions, { fallback: true })` sorts after every object handler
registered without it, whatever the load order: a family's plain answer that any plugin's own
handler for the same name still beats (ScenerySearch's bookcases and sacks). Return false to
leave the object to core.

Fall back to raw ids only when the name is genuinely ambiguous or the behaviour is
id-specific (a single transformed variant, for example). When you do, use a named constant
from `IdEnums` / the generated identifier files, never a bare number.

## Plugin data

Data that only drives one plugin's own behaviour lives in a `data/` directory in the
plugin's directory - at the level of its `.plugin.js`, shared by the plugins in that
directory - and is read relative to the plugin file, never through the core definitions
path:

```
plugins/world/data/spirit-trees.json
plugins/skills/sailing/data/boats.json
plugins/skills/data/slayer-tasks.json
```

```js
const DATA = require("./data/spirit-trees.json");
// or, for a file named at runtime:
const file = path.join(__dirname, "data", name);
JSON.parse(fs.readFileSync(file, "utf8"));
```

World data stays in `data/definitions/`: the world and item/shop/music/equipment definitions,
and everything about NPCs - definitions, animations, drops, dialogues, spawns and
`dormant-npcs.json` - plus the bot population config. Core loaders, tools and several plugins
share it, so it is not any one plugin's file. Names there and in plugin `data/` are lowercase
kebab-case.

## Cross-plugin events

Plugins talk to each other only through the generic custom-event API. A bespoke
`onSlayerAssignRequest` / `emitSlayerAssignRequest` pair on `PluginManager` is exactly the
hardcoded event this rule bans.

```js
// emitter: a mutable payload is the reply channel
const request = { player, npcId, line: null };
api.emitCustomEvent("slayer:assignment", request);
if (request.line) { /* use request.line */ }

// listener
api.onCustomEvent("slayer:assignment", (request) => {
  request.line = "...";
});
```

- Names are namespaced `domain:event` (`slayer:assignment`, `duelarena:validate-winnings`,
  `mining:success`).
- `emitCustomEvent` is synchronous and fire-and-forget; it returns nothing. A handler that
  answers back mutates the payload it was given (`request.line`, `event.accept`,
  `event.handled`), and the emitter reads it straight after.
- The emitter owns the event name and payload shape; the listener owns the handler. Adding
  a new cross-plugin interaction means a new event name, not new `PluginManager` surface.
- Before a plugin asks another player something (an invitation, a challenge, a window to accept), it emits
  `player:can-answer` `{ player, canAnswer: true }` and refuses when `canAnswer` comes back false. The bots
  plugin answers for bots, so no other plugin checks for one there.

## Account setup and reward providers

Use `ironman:setup-options` to offer an external setup during an eligible Ironman
onboarding. A provider that opens its own UI sets `handled`. It calls `openStandard()`
to hand back to the built-in picker, `commit(mode, initialize)` to lock a solo mode,
or `cancel()` when its UI dismisses the offer. Closing an offer releases the built-in
onboarding callback once. A provider may also contribute a chat badge through
`account:custom-chat-icons` and `account:chat-icon`.

Use `ironman:mode` with `{ player }` to read `mode`, `label`, and the boolean `locked`.
`ironman:mode-changed` publishes `{ player, mode, locked }` when a mode is set or an
administrator clears a lock. Providers can use the lock status to gate features tied
to a locked account.

`skilling:recipe-catalog` is a synchronous request with a `recipes` array. Providers
publish supported award sources with a stable `key`, original `itemId`, lowercase
`skill`, `level`, `amount`, `members`, `form` (`single`, `stack`, or `note`), and
`category` (`production`, `gathering`, or `rewards`). Supply an optional `source`
and factual fields useful to consumers. For example, Mining publishes the rock's
label, a weighted loot source can publish `chance`, and Wintertodt publishes the
supporting skill's first possible `sourceLevel`. A catalogue lookup is independent
of the player's mode. Rules about eligible gear, categories, probability bands, and
permutations belong to the consumer.

Built-in skills invoke `skilling:recipe-output` with
`{ player, recipeKey, itemId, amount, bonus }` before checking capacity and granting
the output. A resolver can propose a different `itemId`. The helper checks that
the item exists, retains the same item form, is available on the world, and will
not replace Tutorial Island's output. The skill retains native checks for the action,
including input requirements and protected reward paths. Use `skilling:recipe-granted`
to observe a changed output after delivery. It carries `originalItemId` and the
granted `itemId` and amount. Gatherers can ask for a bonus separately after awarding
the original item.

`rewards:loot-catalog` and `rewards:loot-output` expose supported personal loot.
Clue caskets report the raw row `chance` so an extension can define its own reward
bands while keeping the source's roll and quantities.

## Turning plugins on and off

Every plugin is on unless it exports `enabled: false` (VoiceChat does). world.json
`plugins` overrides that per plugin, by its registered `name`; a name that matches no plugin
is logged as a warning:

```json
"plugins": { "PvpMode": false, "VoiceChat": true }
```

The older `disabledPlugins` array still loads but is deprecated: when present, it alone
decides (what it lists is off, everything else on).

## Members content

Every plugin whose content is members-only in OSRS (members skills, areas, bosses, minigames,
members items) must export `members: true`. When world.json enables `plugins.FreeToPlay`,
`PluginManager` skips those plugins entirely.

- Check the OSRS wiki page's "Members" field when unsure; F2P content (e.g. Castle Wars,
  Emir's Arena, Obor) stays untagged.
- Quests are not plugins: add members quests to `QUESTS` only and free-to-play ones to
  `F2P_QUESTS` as well, in `plugins/quests/Quests.plugin.js`.
- Members gating that a whole-plugin skip can't express (items, XP, spawns, shop stock, areas)
  lives in `plugins/modes/FreeToPlay.plugin.js` via the `onCan*` hooks, not in core.

## Command rights

Commands are rights-checked by the core, never by the handler. Pass the lowest rank that
may run the command as the third argument to `registerCommand`; rights ids are ordered
(none < moderator < administrator < owner < developer) so everyone above it passes too.
Omit it and any player may run it.

```js
api.registerCommand("npc", spawnNpc, PlayerRights.OWNER); // owner and developer
api.registerCommand("players", listPlayers);              // anyone
```

Give commands a description as the fourth argument. The Commands interface reads the live
registry and filters it using the same permissions as command execution:

```js
api.registerCommand("tele", teleport, api.core.PlayerRights.OWNER, "Teleport to coordinates (x y [z])");
api.getRegisteredCommands(player); // [{ command: "tele", description: "..." }, ...]
```

`api.setCommandRights(command, minimumRights)` overrides whatever a command registered
with, so a plugin can widen or narrow someone else's command.

World owners set ranks without a plugin through world.json `pluginConfig`
`"commands:permissions"`, a map of command name (no `::`) to a `PlayerRights` name. It
wins over both of the above:

```json
"pluginConfig": { "commands:permissions": { "items": "NONE", "teleports": "OWNER" } }
```

A deployment keeps its own settings in `data/definitions/world.local.json` (gitignored), layered
over world.json: each top-level key replaces world.json's, and `pluginConfig` and `plugins`
merge key by key. A live world can then change its XP rate or turn plugins on and off and still
update from main by fast-forward:

```json
{ "experienceMultiplier": 10, "plugins": { "TutorialIsland": false } }
```

The bot population is `pluginConfig` `"Bots:population"`: bot plans and bot groups
started at startup (docs/player-sdk.md).

## Conventions

- Do not hardcode semantic ids when a named symbol exists (rights, opcodes, states,
  interface ids, item/npc/object ids). If a constant does not exist yet, add one in the
  appropriate shared module instead of repeating raw numbers.
- Attribute keys are kebab-case, namespaced with `:` (`warriors-guild:basement-unlocked`,
  `pvp:open-presets-on-death`, `blast-furnace`). Declare each key once in a `*_ATTRIBUTE`
  constant and read/write through it; item `getMetaValue`/`setMetaValue` keys follow the
  same rule.
- world.json `pluginConfig` keys are `<plugin name>:<camelCaseOption>`, the plugin's `name`
  as registered (`TutorialIsland:allowSkip`, `Bots:population`). Read them with
  `api.getPluginConfig(key, defaultValue)`, and give the key one constant. Every new
  `getPluginConfig` read must also be declared in the plugin's `config` export
  (tests/world-config-completeness.test.cjs fails on an undeclared key).
- Derive from the cache where the cache knows the answer. A rule that reads definitions
  (`plugins/objects/Doors.plugin.js` builds its open/closed pairs this way) beats a
  hand-picked id list that only covers what someone happened to test.
- `onCanAttack` handlers are predicates: Retribution, cannons, relic scanners and bots ask them
  too. Never message from one; refuse with `event.allow = false` and set `event.message` (sent
  once, on the player's own attack) or `event.response` (a `CanAttackResponse` name such as
  `"ALREADY_UNDER_ATTACK"`, which gets the core's own message and handling).
- `onCanUnequip` is asked for every worn item about to leave its slot: a Remove, a deposit, and
  an item pushed off by wearing another. `event.replacement` is the item taking its place, null
  otherwise; read it when a swap should be allowed. `onCanEquip` judges the new item.
- Keep changes incremental and isolated. Avoid large rewrites of core systems unless asked.
- Removing a dead smoke script and its `package.json` entry is a welcome PR on its own:
  ~75 exist, none run in CI, and most have never run twice.
