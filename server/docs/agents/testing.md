# Checking behaviour in-game

Start the server with the agent MCP enabled (see [perf.md](perf.md)). These tools let an agent
run the in-game checklist a PR asks for, without a client.

Bot tests are not limited to one bot: `bot_plan op run` runs any plan (several bots, minigame plans), and several bots often test better than one. A script not yet written as a file can be tried as a draft (`define_script`, then a plan row naming it; redefine it live); drafts live in memory only and cannot be saved in a plan.

An agent with MCP support uses the `tsps` server registered for the checkout. In a worktree that
entry can point at another checkout's server (see
[docs/worktrees.md](../../../docs/worktrees.md)). `scripts/agents/mcp` calls the same tools from
a POSIX shell such as Git Bash. Run from the worktree root. Check that the shell's
`AGENT_MCP_PORT` is unset or matches this checkout's `.env` before calling the wrapper.
Pass the tool name and one JSON object. Put `op` inside the object.

```bash
scripts/agents/mcp --list                                # every tool and its input schema
scripts/agents/mcp login '{"username":"t1","password":"pw123456","setup":{"location":[3222,3218,0],"skills":{"attack":70},"inventory":["Bronze axe"]}}'
scripts/agents/mcp bot_plan '{"op":"run","players":["t1"],"setup":{"location":[3093,3493,0],"equipment":["Rune scimitar"],"bank":[["Coins",100000]]}}'
```

### Setting up a player: account setup first

The default way to put a player in a scenario is an **account setup**: one object that says where
they stand and what they have, applied in one call and checked whole (an invalid setup changes
nothing). Pass it to `login` as `setup`, or apply it any time with `bot_plan { op: "run", players, setup }`
(a setup without a script: like every deployment, it goes through a plan, an automatic one).
It works on **any online player**: a bot, an account `login` made,
or your own player in a client. It is the same format bots are deployed with
(`plugins/accounts/setup/Setup.AccountSetup.js`):

```json
{ "location": [3222, 3218, 0],
  "skills": { "attack": 70, "strength": { "xp": 1000000 } }, "boosts": { "strength": 118 },
  "inventory": ["Bronze axe", ["Coins", 500], { "item": "Lobster", "amount": 50, "noted": true }],
  "equipment": ["Rune scimitar", "Amulet of glory(4)"], "bank": [["Coins", 100000]],
  "quests": { "Cook's Assistant": "complete", "Dragon Slayer I": 3 },
  "spellbook": "ancient", "hitpoints": 50, "prayer": 43, "runEnergy": 100, "specialEnergy": 100,
  "running": true, "autoRetaliate": false, "skull": "white",
  "heal": true, "cure": true, "poison": 6, "venom": false, "disease": false, "poisonImmunity": 360,
  "godmode": { "health": true, "prayer": true, "run": true, "runes": true, "special": true },
  "appearance": { "gender": "female", "kits": { "hair": 48, "torso": 57 }, "colors": { "skin": 3 } },
  "varbits": { "soul_wars_finished_tutorial": 1 }, "varps": { "281": 1000 },
  "attributes": { "warriors-guild:basement-unlocked": true },
  "replace": "all" }
```

Items are names or ids; `replace` (`"all"` or a list of `inventory`, `equipment`, `bank`) empties
those first, otherwise items are added; varps and varbits take ids or cache names; `attributes` sets
plugin state (`null` clears a key). `heal` puts every level back (hitpoints and prayer too), fills
run and special energy and cures; `cure` ends poison, venom, disease, freeze and stun; `poison` and
`disease` start one at that first hit (`false` ends it), `venom` is `true` or `false`, and
`poisonImmunity` gives seconds of antipoison (0 ends it). `godmode` switches the admin panel's
session testing modes per name (`health`, `prayer`, `run`, `runes`, `special`, `noclip`,
`invisible`; `true` or `false`): infinite hitpoints and the like until logout. `appearance` changes the
character's looks: `gender` ("male", "female"), `kits` (the identity kits, the base body parts, not worn items:
`hair`, `beard`, `torso`, `arms`, `hands`, `legs`, `feet`; -1 none) and `colors` (`hair`, `torso`, `legs`, `feet`,
`skin`), each an object of the parts to change or a full list in the character designer's order; a new gender
puts its default kits and colours back first. To try one phase of a boss, `::sethp <hp> [npc index or name]`
(through `command`) or `sdk.admin.setNpcHitpoints(npcIndex, hp)` in `execute_code` sets an NPC's hitpoints.
`quests: { "all": "complete" }` sets every quest, and named quests next to it override it. Fields after `heal` still apply, so
`{"heal":true,"boosts":{"strength":118}}` is a fresh, boosted fighter. `::commands` through `command` (`tele`, `item`, `setlevel`,
`master`, `cwar` ...) are still fine, for what a setup does not cover or a command does better (a
minigame's own test command), but prefer one setup over a string of commands. If a test needs
something a setup cannot say, add it to the setup format rather than working around it.

### Watching it on your own client

Everything works headless: never start a game client for the person. But tell them they can watch
a player live, and steer it, from their own client (they run it: `yarn start`, then the worktree's
client URL). The MCP sends this to its clients as its instructions; what to say:

- **A player you made with `login`:** give the username and password (`login` returns a `watch`
  line with both). One login per account, so the person cannot log in while it is online headless:
  `logout` it, let them log in, then keep driving the same name **without** `login` again.
- **An existing player** (theirs, already online): give just the username; never `login` or `logout` it.
- `bot_plan op run`'s setup, the action tools, `execute_code` and `bot_plan op run` act on whatever connection the
  player has, so their client shows every step as it happens. Their own clicks interrupt the agent;
  the camera is theirs.
- To watch a headless player without logging it out: the host panel's Bots section, Running, Watch
  (read-only, from their own logged-in player). The bot keeps playing while watched; the viewer's clicks do nothing.

A new account made by `login` skips the first-login screens and Tutorial Island: it stands at the
world's spawn (Lumbridge as shipped) with an empty inventory. Pass `"onboarding":"show"` to keep
them, for testing the island or the character design itself.

For a quest start-to-finish run (Quest Helper route, stages/varps, rewards, relog and recovery),
use the checklist in [quest-testing.md](quest-testing.md). To follow the helper's own steps
headless, see [quest-helper-testing.md](quest-helper-testing.md). To read a cache definition, its
links or what references it, see [cache-editor.md](cache-editor.md).

| Step | Tool |
| --- | --- |
| Get players | `login` (any number of accounts), `logout`, `disconnect` (drops the connection without logging out, like a closed tab), `list_players` (who is online, and where) |
| Set the scene | `bot_plan { op: "run", players: [player], setup }` (any online player; or `login { ..., setup }`) puts them in place with their stats, items, quests and state in one call: the default. `command { player, text }` runs a `::command` as a developer for that call: `tele x y z`, `item id amount`, `master`, `cwar`, `toa` ... `set_npc_hitpoints { player, npcIndex, hitpoints }` lowers an NPC's hitpoints once its real fight has started (it never starts combat or raises them) |
| Ask a rule | `can_attack { attacker, target: { player } or { npc } }`, `can_teleport { player, x?, y?, z? }` run the real checks and return the verdict and message, with no fight or teleport |
| Travel | `travel_to { player, x, y, z }` walks there like a player, through doors, stairs, shortcuts and boats, one normal click per hop (see [quest-testing.md](quest-testing.md)). `plan_route { player, x, y }` only plans a same-plane walk: waypoints and the closed doors on the way |
| Act | `walk_to`, `interact`, `npc_option`, `object_option`, `ground_item_option` (Take by default), `inventory_option` (Wear/Wield to equip; `subOption` picks a submenu entry, e.g. Rub → Air Altar; refuses an option not in the item's `options`, naming the ones that are, and Use points to `use_item`), `use_item`, `player_option` (Attack/Trade/Follow), `cast_spell { spell, target? }`, `chat` (public chat), `close_interface` (Esc), `wait_ticks { player, ticks }`. `npc_option`, `object_option`, `ground_item_option` and `inventory_option`, like `interact` and `use_item`, wait until the player is idle or a dialogue, input box or interface opens (`maxTicks`, 20 by default) and return `result`, the player's status fields and new game messages |
| Talk | `dialogue` reads the open dialogue (speaker, text, options; for an options box, `text` is the question the box asks, or "Select an Option"), or `kind=interface` when a conversation is held on an interface it opened (use it, then close it with `close_interface` when you are done); `dialogue_continue`, `dialogue_choose { option }` (its text or 1-based number), `dialogue_amount` answers an enter-amount prompt, `dialogue_text { text }` a box asking for text, or an item or NPC search (by id) |
| Bank and shop | On the open bank or shop, by item name: `bank`, `bank_withdraw`, `bank_deposit`, `shop`, `shop_buy`, `shop_sell` (amounts are a number or `"all"`) |
| Friends and clan chat | `social` (friends, ignores, clan chat), `friend` (add, remove, ignore), `friend_rank`, `private_message`, `clan_chat_setup`, `clan_chat` (join, leave, kick, talk; a join waits for the game's answer) |
| Anything else | `send_packet` sends any decoded client message (`ClientMessage` in `net/protocol/ClientProtocol.ts`) |
| Skip time | `advance_time { player, minutes }` moves timed content forward (farming, seedlings, bird houses) |
| Ask the guide | `quest_helper { player, quest, … }` evaluates the real Quest Helper headless for that player: current step text, dialogue choices, targets, and the quest's saved stage with the wire value it mirrors to and the cache's completion threshold (`contract`). `quest_helper_result` reads what a connected client was last told; `quest_helper_quests` lists keys with status and stage. Needs `yarn bridge` (see [quest-helper-testing.md](quest-helper-testing.md)) |
| Check a step's targets | `quest_helper` also resolves every target against the cache and the scene (`cache: known\|missing`, `scene: on-tile\|nearby\|absent\|carried\|on-ground`), so a step naming an id this cache does not have is caught before any click |
| Check the result | every action returns `area`, new `messages` and `client` (varbits, varps, interface opens/closes/hides and interaction modes sent since the last call); `observe` snapshots the player (position, stats, inventory with each item's right-click `options` and `subOptions`, equipment, what is nearby), and `observe { varbits, varps, widgets }` reads current values |

The other tools have their own pages: map editing (objects, NPCs, terrain, buildings) in
[map-editing.md](map-editing.md), load and performance (`load_*`, `server_perf`, `plugin_perf`,
`perf_sample`) in [perf.md](perf.md), and cache definitions (`cache_kinds`, `cache_search`,
`cache_inspect`, `cache_used_by`) in [cache-editor.md](cache-editor.md).

For example, Castle Wars friendly fire is: two `login`s, `command cwar` (or walk both into
the game), then `can_attack` between teammates (expect `CANT_ATTACK_IN_AREA` and the
message) and across teams (expect `CAN_ATTACK`).

A plugin with timed state opts in to `advance_time` by listening for the
`agent:advance-time` custom event (`{ player, ms, handledBy }`), moving its own deadlines
`ms` earlier and pushing its name onto `handledBy`.

To watch a run, see "Watching it on your own client" above.

What these can't check: how things look on screen, animation timing and feel, and anything
that depends on the real client's own scripts running.

## Seeing the screen (vision tools)

Two tools close that gap by driving a real headless game client through the worktree's own
client URL (PORT from the root `.env`; `VISION_CLIENT_URL` overrides). Every call boots its
own browser, logs the named player in through it, captures, and shuts down; arrange the
scene first with the tools above.

| Step | Tool |
| --- | --- |
| Screenshot | `vision_screenshot { player, yaw?, pitch?, run?, label? }` returns the PNG path |
| Clip | `vision_clip { player, seconds, yaw?, pitch?, run?, label?, }` returns the MP4 (10 fps screencast, ffmpeg) or JPEG frames when no encoder is available |

- **Camera:** yaw 0-2047, pitch 0 (level) to 512 (down); omit both to keep the player's view.
- **Runs:** pass the same `run` label across calls to group a session under
  `exports/<run>/`; without one, each call gets its own `<timestamp>-<username>` folder.
  Layout: `logs/run.log` (one tick-stamped line per call), `logs/harness-t<tick>-<label>.json`
  (one per call, named like its media), `screenshots/t<tick>-<label>.png`,
  `videos/t<tick>-<label>.mp4`. The tick ties media to the run.log lines.
- **Inspect:** read the PNGs/videos back; screenshots are also the fastest way to verify
  visual fixes a PR describes.
- **Decode failures:** a result carries `typeDecodeFailures` (e.g. `{ "locs": 120 }`, distinct
  types) when config types threw while the page decoded them; a failed capture names them in its
  error. The client keeps them half-decoded, so they show as
  missing locs, NPCs or items; see `docs/cache-revision-update.md` step 5. It counts the page
  only, not the map-building workers.
- **Toggles:** `VISION_EXPORTS=0` sends captures to the OS temp dir and writes no logs (use
  when probing without wanting to accumulate data); `VISION_KEEP_FRAMES=1` keeps clip frame
  JPEGs after a video builds (they are deleted otherwise); `VISION_CHROME_PATH` picks a
  specific Chromium (Chrome is preferred, Edge is the fallback).
- **Requirements:** a running client stack (`yarn start`) and a logged-out bot account
  (`VISION_BOT_PASSWORD`, default `vision1234`). A timed-out login (server restarting, ...)
  fails the tool with the saved login-screen path instead of pretending it captured gameplay.

## Iterating on a long run

`execute_code` with a short `waitSeconds` returns at once and the run continues; read its log lines
with `execution_status`, and replace it with a fixed `execute_code` (or `stop_execution`) without
resetting the game state. Details and setup quirks: the `tsps-bot-scripts-mcp` skill, "Iterate fast".
