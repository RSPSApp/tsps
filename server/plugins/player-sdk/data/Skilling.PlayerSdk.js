"use strict";

// The `data` group. One class per core it is installed on (Install.PlayerSdk.js joins them).
// Topic: Skilling

const { dropCatalogue, mergeDrops, monsterCatalogue } = require("../runtime/Queries.PlayerSdk").shared;

// Installed on ClientQueries by Queries.PlayerSdk.js, which holds the class, its state and its shared helpers.
class QueriesDataSkilling {
  /**
   * What an item is worth, as a player looks it up (the Grand Exchange guide price and the high alchemy value, the Wiki's prices):
   * `{ id, name, guide, highAlch }` for one of it, or null for no such item. `item`: an id, or an item record with `id` (from the
   * inventory, the bank or the ground). Multiply by the stack's amount for a stack's worth.
   */
  itemValue(item) {
    const id = typeof item === "number" ? item : item?.id;
    if (!Number.isInteger(id) || id < 0) return null;
    const definition = this.core.ItemDefinition.forId(id);
    const name = definition?.getName?.();
    if (!name || name === "null") return null;
    return { id, name, guide: Math.max(0, definition.getGuidePrice?.() ?? 0), highAlch: Math.max(0, definition.getHighAlchValue?.() ?? 0) };
  }

  /** Whether a fishing tool name is one the fishing skill knows. */
  fishingTool(tool) {
    return require("./DataServer.PlayerSdk").DataServer.fishingTool(tool);
  }

  /** The names of fire objects food can be cooked on. */
  fireNames() {
    return require("./DataServer.PlayerSdk").DataServer.fireNames();
  }

  /**
   * What a player learns about a boss's fight from the wiki, by the boss's name; null for one TSPS has not described:
   * `{ minions, minionWeapon?, minionSpell?, healers?, restingStyle, fromAfar?, lair?, centre?, floor?, projectiles, fallingGraphics, animations?, pools?, entrance?, exit?, arena?, calledBy?, wokenBy?, oneKill?, haunts?, healing?, quest?, prize?, remains?, lairs?, follow?, binds?, planted?, retrieval?, walls?, shelter?, names?, forms?, finish?, orbs?, cage?, tramples?, pursuers?, cover?, atOnce?, stalkers?, refuses?, rooms?, phases?, poolTiles?, poolsMild?, teleport?, horde?, bank }`. `restingStyle` is the style it uses between them, `bank` the tile players set out from. `projectiles` and
   * `fallingGraphics` are by id: the `style` to protect from (`hits`: its hardest hit, for a fight in which two can land on one tick), `immuneFor` how long the boss then takes no damage, or the `area` (tiles around where it lands) to step out of, and `landsAfter`
   * in ticks. `pools` are the ids of objects that hurt
   * whoever stands on them. `fromAfar`: the style it uses on a player
   * out of its melee reach. `oneKill`: it comes up once each time the player goes in. `animations` are the boss's wind-ups by id: a `style`, or the `shape` of what it hits (`front`: the tiles
   * before it, `dash`: `length` tiles it runs over, `under`: where the player stood and `length` tiles round it), or `keepMoving` for as many ticks (a volley at wherever the player stands), and `landsAfter`. `minionSpell` is the
   * spell that kills its minions. `entrance` and `exit` are the objects and options to click. `centre` is where to wait for a boss that is out
   * of sight. `arena` is the part of the lair the boss
   * is fought in, with the object that is the way in and out of it; `calledBy` the object that brings the boss back after a kill;
   * `minionWeapon` the kind of weapon only which kills the minions; `wokenBy` the NPCs (ids, in order) to use
   * `option` on until it comes up; `haunts` the tiles a boss that moves about its lair turns up
   * at, its spawn first; `quest` the quest of a boss that is gone once it is complete. An exit that `shows` is there only inside: the lair lies
   * over open ground. An entrance with an `item` is gone in by using that item's option on the entrance's tile, and `prize` is an
   * item to open for the reward after the kill. An entrance or exit with `confirm` asks first: the answer to click. A boss that is never
   * killed leaves `remains` (the NPC ids, the option on them, the bag slots it fills); one that moves between `lairs` has the object in
   * each that leads after it in `follow`.
   * `tephra` is a boss no weapon hurts (Zalcano): the names of its ore as it is mined, `refined` and `imbued`, the objects for each (`rock`, `furnace`, `altar`,
   * with how many tiles across), the `golem` that mends it, its id once `fallen`, what `empowers` a throw, its `range` and when the shockwave comes.
   * `horde` is a fight against waves of mixed monsters (npc "TzTok-Jad", the Fight Cave): the `monsters` by id, each with the `order` to kill
   * them in, the style it `uses` and what it does to a player `close` to it, the animations of its `blows`, the `range` of one that
   * shoots less far than most, how many ticks before a shot it `reads` which protection is up (it uses the other), whether one blow is to `draw` it off the boss and which is the `last`; `over` is how the game says it is won, where
   * that is not the last one's death. An entrance may be an `npc` to ask, with a `menu` of what there is to go into. An animation that is
   * `watched` is one nobody misses.
   * `reward` is what pays for the rounds of an activity: the object, its option, the varbit of what is owed and the tool it is searched with. `cove` is
   * Tempoross's (npc "Tempoross"), its tiles on the chart every crew has its own copy of: the `islands`, `tethers` and `crates`, what the `hud` script's
   * numbers are, how long a wave takes, what the fish and the spirit pool do to him and at which share of his energy he is `calm`.
   * `crypts` and `tunnels` are the Barrows' (npc "Barrows", its brothers a `squad`): each brother's `mound`, crypt and the varbit that shows him `beaten`,
   * what the coffin over the tunnels asks, the floor of each tunnel room, the `passages` between them with the leaves of their doors, the `chest` and the
   * answer to each picture on its `lock`.
   * `cold` is the Wintertodt's (npc "Wintertodt"): its `corners`, what the `hud` script's numbers are, the `varbits` of the rest between rounds, the warmth and
   * the rewards owed, the outline nothing reaches (`safe`), the names of what is gathered and brewed there and the id of the `snow` that warns; `camp` is outside.
   * `rousedBy` is what is killed until the boss comes up (`npcs`, by name), what the game then `says` to everyone there and
   * how many ticks it `stays`; a hint arrow or its `haunts` lead to it.
   * `builtBank` is a bank chest nearer the lair that is there once the player has built it (its `varbit` at 1).
   * `remains` with an `object` lie in that scenery instead, and a boss that is `planted` comes up once for each seed grown. `binds` holds the player
   * fast from what the game `says` until it says they are `freed`, or for as long as it `lasts`: every click to move works it loose.
   * A fight of several bodies or phases (`names`) has `forms`, by NPC id: the `style` that hurts it, what it `uses`, whether it
   * `repeats` its last style, and which is the `last`; a form not listed takes nothing. With `squad` they are several bosses in one lair instead,
   * each a kill of its own, `names` in the order to take them on. `finish` is the item used on it at or below
   * `threshold` hitpoints. `orbs` are graphics to walk into before they arrive, `cage` the graphic on each wall of a cell with one
   * opening, and `tramples` a body that hurts whoever is under it.
   * `refuses` is what the game says to a player it will not fight. `walls` are NPCs that hurt whoever stands on them (all of their tiles), `shelter` the NPC that marks the one tile a blast spares and how many ticks it `lasts`.
   * `pursuers` are the ids of objects that step after the player, one tile at a time. `cover`: a blast over the whole room, `from` its middle, that
   * spares whoever has one of its `objects` in between; its `animations` by id say how many ticks after each it `landsAfter`, and `unless` is the NPC
   * whose coming says it is another attack. A form with `kite` hits harder the longer it stands, and is made to walk (a number: it comes after the
   * player and strikes what it reaches, so many tiles ahead is far enough, `swings` the ticks each of its animations keeps it, and `frozenBy` the spells that hold it still, the strongest first);
   * `spread` is how many tiles players keep between them where what hits one hits its neighbours, `leeches` that its minions drain whoever is beside them, and `wilderness` that the way there crosses the Wilderness;
   * `roomStyle` is the style of what it does to everyone in its room and `minionStyles` each minion's, by name; `bySpell` says that a trip there and
   * home best starts with a teleport spell; `declines` is part of a question to say no to on the way to the fight; its entrance may name a `key` it takes and what the way there asks to be worn (`wears`); one with `smite` has a shield
   * that Smite drains, in the ticks between its attacks (one `every` so many). A form with `lure` is shielded until it has stood over that tile (it
   * `follows` the player to within so many) and the game has `said` it is weakened; one that `alternates` changes style with every attack.
   * One that `rests` is not a fight until it is woken. While one with `guards` is up, those NPCs can be hurt and go first, each at a living `object`;
   * one with `within` is fought from that near, whatever the weapon's reach; the `helpers` (NPC ids) of a form are killed as they come.
   * `atOnce`: the prayer that counts is the one up as it attacks, not as it lands; an animation that `switches` tells its next attacks are the other
   * style. A falling graphic that `lasts` stays on the floor that many ticks; `stalkers` are graphics that step after the player in any direction.
   * A form that `takesTurns` keeps to what it `uses` until its first attack of the other style since it came up, then changes with every attack; a
   * `steady` one is always met with the prayer for what it `uses`. A projectile that is `wide` covers so many tiles each way from the one it
   * lands on, its south-west one, as a pool object does with `poolTiles`; `poolsMild`: a pool hurts less than what else comes down.
   * `phases`: it comes up in one of a few set `orders`, after the `opening` and before the `closing` one: each phase the `form`, where it is (`at`),
   * the south-west corners of the `clouds` it throws (`cloudTiles` wide) and the style it `turns` begin with; `rises` and `dives` are its animations.
   * `teleport`: the player's own `item` that leads to the lair (its `option`, what to `pick` on its menu if it goes to several places, and the `tile` it lands on), and out of it while there is no exit.
   * `sweeps`: by NPC id, helpers that throw a blade over the middle of the floor `landsAfter` ticks after they come up: it starts `inset` tiles in, is `size` wide and moves on by `steps`.
   * `brew`: it sleeps (`asleep`) until it is fed `doses` of a `potion`: the `tools` lying there, the `parts` it is made of (`amount` of each; where each is found, what it
   * is ground from and how much one gives from which level on), the `vat` and what comes up out of the floor meanwhile (`marks` by NPC id, `fallingGraphics`), on its own `floor`.
   * A `cover` with `spots` lists the tiles it cannot see.
   * A `cover` with `rain` counts only what came down since that `animation` began: the last of it is thrown `over` ticks after, the blast `landsAfter` it.
   * `keepOff`: whoever stands within so many tiles of it is struck. A falling graphic that is `delayed` lands `landsAfter` ticks after it shows with that delay, sooner
   * or later with another. A `keepMoving` animation that `pauses` leaves time for a shot between two steps. An `arena` that comes `first` is climbed into before the boss is there.
   * `stun`: once its attacks fly no longer than `flies` ticks, and `above` that share of its hitpoints, one of the `spells` stuns it, which the game `says`, for as long as it `lasts`: only a blow
   * from behind it hurts it then, so far `back` from its middle and no more than so far `aside`. `aura`: near this NPC (`reach` tiles from its middle) prayers hold again; its middle walks `round` that rectangle.
   * `realm`: a second lair under the first, tile for tile (`offset` along x, its `varbit` at 1 while there), crossed to with an `item`'s `option` while the player holds that id of it.
   * `rays`: an NPC that strikes the `length` tiles from its middle through where the player stood as it came up, `landsAfter` ticks later. `grasp`: in this `form` it holds the player fast and
   * comes to blows (`style`) unless one of the `spells` hits it. An entrance with a `step` is a tile to walk onto.
   * `specials`: attacks the game `says` are coming, each `over` so many ticks later: `leeches` (the `light` ones to tread on, the `dark` ones not, both told apart in the realm), a `screech` to stand
   * behind `columns` for (`blasts`: on which ticks; each takes `wear` of what a column has, which its `bar` shows in the realm; `until` when the item works), `souls` to silence by `sets`, known by what each `says`.
   * `struggle`: an `interface` over the game that holds the player while bits of its `varp` are set: a click on the component of each frees them.
   * `waves` are graphics that roll over the floor, each tile's delay the moment it gets there, to step over as they come; `fallen` the NPC ids a boss that is beaten without dying lies there as until it comes round.
   * An exit that is `shut` opens only once the boss is dead.
   * A projectile that is `foretold` follows a wind-up (`animation`) `within` so many ticks: whoever saw that is waiting for it.
   * `coven`: a boss who tells aloud what comes and has mages at her back (Nex): the `forms` she can be hit in and how she dies (`dying`: the form and
   * what she `says`), how far her spells reach (`range`) and how near nobody should `keep`, the `lanes` she charges down, each of her `phases` by the
   * line that starts it with the style of its spell, the mages she `calls` (each by name, NPC id and tile), the scenery that `erupts` under a
   * player, the `siphon` during which a hit heals her and the `helper` that comes with it, how far players `spread`, and her ice `prison`
   * (its scenery and how to break it, how long it `lasts`, the most it hits for and its phase).
   * `dream`: a boss whose shield is beaten down phase by phase (The Nightmare): her `forms`, the `weak` ones that only the `totems` can hurt (where they stand, their
   * NPC ids `ready` and `charged`) and the one that gathers a `blast` from the `walkers` that reach her; the style of each of her `blows` by its animation, the `rifts` that open under a graphic, the `husks`
   * that hold a player by the style each uses, the `flowers`' cross and which are `safe`, the lines of her `curse` and which prayer then `answers` which style, the `parasite`'s lines, the `spores`, and the
   * `surge` down one of her `lanes` so many ticks after she `appears` there.
   * `theatre`: a raid of rooms one after another (the Theatre of Blood). `party`: the notice `board`, the screens a party is made and joined on, the `mode` all of
   * this is about (its name in the list and how to choose it) and the `door` in; the `barrier` a room starts behind and the `passages` on; the `supplies` chests and what their `points` buy; the words a room is `won` with. `rooms`: each its
   * name in that line (`wave`), the `cells` its dead wait in, its `box`, where a party arrives (`gate`), goes `out` and `on`, the `floor`, its boss's NPC ids (`forms`, or by name) and what it shows before it hits: Maiden's `blood`, Bloat's `corners` and
   * falling `hands`, the Nylocas' `styles`, Sotetseg's `balls` and `realm`, Xarpus' `spits` and `stare`, Verzik's `blast` with the `pillars` to hide behind and the `clock` from each animation
   * to her next attack. `rewards`: the vault's `chests`, what empties one (`loot`) and the `crystal` out.
   * `archive`: a raid through a hub (the Fractured Archive). `party`, `yes` and `won` as of the theatre; `slots` the varbits that show who is alive or `dead`, `mySlot` which of them is the player's; `weakens` is the special that wears a boss's Defence down (`hits` of it are enough) and
   * `supplies` what the `seller` in the hub has for the `points` of each boss, a list (`stocks`) for each shop the varp `shop` names. `rooms`: each its `title`, `box`, `floor` and where a party gathers (`landing`), what
   * begins it (`start`) and leads `on`: the Guardian's `battery` to take its beam, its `mushroom`s and `vine`s; the `doors` of the `nexus`; Ezekiel's flying `sword`s, his `star` and the `pen` of his end with the
   * `rows` each light strikes; the Dreadnoth's `volley`, `jump` and `burning` floor; Xarth's `corpse`s, `heaps`, `shower` and `blast`; and Ocellus': the `crack`s to stand on before what is in them `flows` back,
   * what he then `spends`, the `portals` that fire while the `blade` is struck and the way `out`, his `slash`, `wave` and `cog` (prayers down between its turns), the `vine` that holds a raider, the `flares`,
   * the `slam` to be beside him for, the `crossings` over the stones when a quarter `falls`, and at the `last` which head icon `deflects` which style and the `orb` each has to fetch. `vault`: the `chests`, by the player's number.
   * `tombs`: a raid of paths off a hub (the Tombs of Amascut). `party`, `slots`, `yes`, `won` and `weakens` as of the archive, with the slot value of a raider who is `dead` or `elsewhere` and what the game says as a room
   * `began` or is `lost`. `rooms`: the `nexus` with its `doors` in the order they are taken; the puzzles: Crondis' `container`, `waterfall`, `lanes`, `palm`, `spears` and `acid`; Scabaras' `chambers` with the plates of
   * `lights`, `sums` and `memory`, the `obelisks`, the `crossings` between its `sides` and the boards to `match`; Apmeken's `crates`, `vents`, `supports`, the `hazards` (what the one with Sight is `shown` and `says`) and
   * its `baboons` with the style each is `weak` to; Het's `walls`, `mirrors`, `beam` and `shield`; then each path's boss by its forms, lights and blows, the Wardens and the chests of the `rewards`.
   * `chambers`: a raid whose floors are made of other rooms each time (the Chambers of Xeric). `party` with the board, its screens and what the leader `says`, `weakens` and `yes` as above, `begin` the button and the
   * varbits of who leads, how many there are and the `stage`. A room is described as it lies on the map (`getTemplateTile` with `turned` tells which way it was turned): `rooms` by name, each its south row (`y`) and
   * plane, `posts` (where to look for what is fought, for each version), what `shut`s its way out or `guards` it until it is done, the `gates` that close behind whoever goes in, and what its fight or puzzle shows and
   * needs; `versions` where each of the three alike lies in its row of the map and by which side it leads `on`, `passage` the way through and `size` its tiles. `spoils`: the potions its fights leave that heal or restore.
   * `olm`: the chamber at the bottom, its `gate`, `floor`, the head and claws and when they are `down`, its `shots` and `spheres` by the style each asks for, the ticks from a shadow, `bomb`, `siphon`, `swap` or `wall`
   * of fire until it `lands`, the `acid`, `clusters` and `burning` to keep off, and the chest of the `rewards`.
   * `delve`: a boss met level after level (`varp`: which, from 0), each `deeper` by the same step across the map: its `rock`s, the `larvae` by NPC id with the one
   * `style` that hurts each and how they `burst`, the `charge` a melee blow stops, its `shielded` and `burrowed` forms (how it `runs`, how fast on each level and what its `slam`
   * reaches), the `wave` of shocks (`times` and the shield's `walks` by level) with the earth that calls a shield, the `hole` down and the `screen` that pays out.
   * `burster`: the helper (`npc`) that stops `near` the player and bursts `landsAfter` ticks later, `length` tiles round it.
   * `row`: helpers (`styles` by NPC id) that attack once each from west to east, the `first` so many ticks after they stand up, then `every` so many.
   * `rooms`: the lairs of a boss that has several alike, each `{ lair, floor, centre, entrance: { tile }, exit: { tile } }`; the first is the one above.
   * With `beaten` (a varbit) each room is a boss of its own (`npc`) that stays down, for this player, until the `prize` is taken: one round is all of them.
   * `prize` is an item to open, or an `object` at `tile` whose `option` opens it and whose `takeAll` component sends all of it to the bank.
   * `glyphs`: the lit ground (`npc`, `size` tiles wide) to fight a boss from, which moves round it over `places`; anywhere else burns.
   * `moon`: what a Moon of Peril (`corner`, `size`) does besides: `jaguars` (`marks` lights the player's own, `strikes` the tiles they hit), `ice` (the
   * `blocks`, `focus` which one holds the weapon, `frozen` while one does), `storms` and the `braziers` they put `out`, `clones` to turn to before
   * they strike `strikesAfter` ticks up, and the `shield` to stand behind, outside its `ring`.
   * A wind-up of shape `half` covers half the floor, on the hand (`side`) it swings from; one with `strikes` lands on each of those ticks, and with `flick` the
   * prayer blocks all of it only when it goes up just as it lands. A falling graphic or wind-up with a `beat` comes again within that many ticks, so
   * it is no surprise after the first. One that is `unprayed` hurts only whoever has a protection prayer up. An orb that `stays` is a mark to stand on until what was thrown gets there.
   * `lair.except` are bounds inside a lair that are not part of it.
   * `retrieval` is the object that keeps what a death in the lair lost, and shuts the lair until it is empty.
   * An entrance's `outer` is a door on the way there that no planned route takes (someone there turns the unprepared away), and `to` where it leads.
   */
  bossFight(npc) {
    return require("./DataServer.PlayerSdk").DataServer.bossFight(npc);
  }

  /**
   * The skill catalogue: every way to train a skill TSPS's skill content defines (trees, rocks, fish, logs, food, bars and anvil
   * products, herbs and potions, bones buried, offered on an altar or worshipped at the Ectofuntus, pickpockets, stalls, Agility courses, combat
   * spells (`maxHit`: the hardest one hits before gear and weakness, at the level it is first cast; `maxHits`: `[{ level, maxHit }]`, each Magic level from which it hits harder, when it does; `staves`: the weapons that cast it, any one of them, when it needs one; `limitedTargets`: it refuses some, as Crumble Undead does the living) and the spellbook teleports with the runes each cast takes and where a teleport lands), with level, XP, tools, inputs,
   * outputs and what to click (DataServer.PlayerSdk.js reads the committed skill-methods.json that scripts/player-sdk-data.cjs exports). `{ skill, level }` keeps one skill and what that level allows.
   * `makes` is how many one action makes, on a row that makes more than one; where the number is random it is the least, and `makesMax` the most. Rune
   * and farming rows have neither: how many they give depends on level or luck.
   * `spell` is a spell that must be active while the row is made (Magic Imbue for aether runes).
   * A combat row's `needs` is the Slayer gear its monster asks for (protection, an item to harm it, the attacks that hurt it, a finishing
   * item: scripts/player-sdk-skill-methods.cjs slayerNeeds), and a Slayer task row's `replacesTasks` whether its master replaces a task.
   */
  skillMethods(query = {}) {
    return require("./DataServer.PlayerSdk").DataServer.skillMethods(query);
  }

  /**
   * What monsters drop, as the wiki lists it (static: npc-drops.json and its shared tables). `query.npc` (an NPC id or name): that NPC's
   * drops, `[{ id, name, rarity, tertiary?, notes? }]`, likeliest first; a name covers every NPC of that name (a Zombie of each level),
   * each item at its highest chance among them, as an NPC's alternative tables (members' or free-to-play worlds, on or off task) are.
   * `query.item` (an item id or name): who drops it, `[{ npc: { id, name }, rarity }]`,
   * likeliest first. `rarity` is the chance per kill (null when the wiki gives none; "Always" is 1); a shared table's extra rolls are not
   * counted. A tertiary drop (a clue scroll, an ensouled head, a pet) has `tertiary: true` and the wiki's `notes` on when it drops.
   */
  drops(query = {}) {
    const byName = (value) => (typeof value === "number" ? (x) => x.id === value : (x) => String(x.name ?? "").toLowerCase() === String(value).toLowerCase());
    const likeliest = (a, b) => (b.rarity ?? -1) - (a.rarity ?? -1);
    if (query.npc !== undefined) {
      // Each item at its highest chance among the variants (mergeDrops; fresh copies, the catalogue is not shared out).
      return mergeDrops([...dropCatalogue().values()].filter(byName(query.npc)).map((npc) => npc.items)).sort(likeliest);
    }
    if (query.item === undefined) return [];
    const isItem = byName(query.item), out = [];
    for (const npc of dropCatalogue().values()) {
      const item = npc.items.find(isItem);
      if (item) out.push({ npc: { id: npc.id, name: npc.name }, rarity: item.rarity, ...(item.tertiary ? { tertiary: true, ...(item.notes ? { notes: [...item.notes] } : {}) } : {}) });
    }
    return out.sort(likeliest);
  }

  /**
   * A monster's wiki facts, as a player looks them up before going near it (static: monsters-complete.json). `query.npc` (an NPC id or
   * name): `[{ id, name, combatLevel, aggressive, poisonous, maxHit, attackSpeed, members, size, hitpoints, attackTypes, levels,
   * bonuses, elementalWeakness }]`; a name covers every level of it (each Giant rat), by id one entry. Empty for an unknown monster or no
   * query. The last five are its page's stat block: `levels` (attack, strength, defence, magic, ranged), `bonuses` (attack, strength, magic,
   * magicDamage, ranged, rangedStrength and `defence`: stab, slash, crush, magic, light, standard, heavy) and `elementalWeakness`
   * (`{ element: "earth", percent: 25 }`, or null). `aggressive` is the wiki's flag: whether it attacks a player
   * on sight (within the game's level rule, which the caller applies).
   */
  monsters(query = {}) {
    if (query.npc === undefined) return [];
    const match = typeof query.npc === "number" ? (m) => m.id === query.npc : (m) => m.name.toLowerCase() === String(query.npc).toLowerCase();
    return monsterCatalogue().filter(match).map((m) => ({ ...m }));
  }

  /** A smelting recipe by bar name ("bronze_bar", "Iron bar") or bar id: `{ barId, name, ingredients: [[itemId, amount]] }`, or null. */
  smeltingRecipe({ bar, barId } = {}) {
    return require("./DataServer.PlayerSdk").DataServer.smeltingRecipe({ bar, barId });
  }

  /** The object ids of a bots' catalog entry (`{ catalog: "tree", tier: "oak" }`, a range, a furnace). */
  catalogObjectIds(spec) {
    return require("./DataServer.PlayerSdk").DataServer.catalogObjectIds(spec);
  }

  /** The widget id of the presets interface's Load button (what a player clicks to load the preset it picked). */
  presetsLoadButton() {
    return require("./DataServer.PlayerSdk").DataServer.presetsLoadButton();
  }
}

module.exports = { Queries: QueriesDataSkilling };
