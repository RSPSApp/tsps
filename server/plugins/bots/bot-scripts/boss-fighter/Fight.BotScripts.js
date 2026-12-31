"use strict";

// One tick of a boss fight: look, pray, eat, dodge, then leave, loot or attack, all as clicks. The boss is a table
// in data/ (what each projectile and graphic means, where the way out is); the player's skill is Skill.BotScripts.

const Aura = require("./Aura.BotScripts");
const Beam = require("./Beam.BotScripts");
const Stun = require("./Stun.BotScripts");
const Siege = require("./Siege.BotScripts");
const Whisper = require("./Whisper.BotScripts");
const Cues = require("./Cues.BotScripts");
const Phases = require("./Phases.BotScripts");
const Supplies = require("./Supplies.BotScripts");
const Gear = require("../pvp-fighter/Gear.BotScripts");
const Prayers = require("../pvp-fighter/Prayers.BotScripts");

const SIGHT = 25;
/** A click that has not worked yet is made again after this many ticks. */
const CLICK_AGAIN_TICKS = 3;
/** Loot is looked for this long after a kill, and one item tried this many times. */
const LOOT_TICKS = 60;
const GONE_TICKS = 60;
/** How far off the way out of a lair is still seen on the map. */
const EXIT_SIGHT = 50;
/** Ready to strike and not striking for this long: the last click came to nothing (a pool it disturbed is the boss it now faces). */
const IDLE_TICKS = 4;
/** How long after its last blow a boss may take to sink and leave its loot: nobody walks out before that. */
const LOOT_LANDS_TICKS = 17;
const LOOT_TRIES = 6;
const HEAL_BELOW_RATIO = 0.75;
const HEAL_TRIES = 5;
const CENTRE_TILES = 6;
/** How far off a tile a player clicks to walk on, and how near a haunt has to be to see that nothing is there. */
const STRIDE_TILES = 14;
/** Farther off than this a tile is out of what the client has loaded round the player, and a click on it does nothing. */
const VIEW_TILES = 40;
const HAUNT_TILES = 11;
const RESPAWN_WAIT_TICKS = 30;
/** Climbing in or out of the arena, and a boss that was called coming up, take this long before a click is made again. */
const WAY_TICKS = 6;
/** Different things on the screen a player clicks in a tick. */
const STRUGGLE_CLICKS = 2;
const CALL_TICKS = 25;
/** Digging up a patch takes about this long. */
const DIG_TICKS = 10;
/** A boss that moves on to another place is followed when it has been out of sight this long. */
const FOLLOW_TICKS = 8;
const SLAYER_TOO_LOW = "You need a higher Slayer level to know how to wound this monster.";
/** Why it left, when another trip would end the same way. */
const CANNOT_HURT = "its Slayer level is too low for this boss";
const NO_HARM = "nothing it does hurts this boss";
/** So many ticks of attacking without the target losing any health mean it cannot be hurt: an empty weapon, no Slayer task. A weak kit went up to 280 without a wound it could see. */
const FRUITLESS_TICKS = 1000;
const NOT_ITS_TASK = "it takes no interest in a player without its Slayer task";
/** A boss with several rooms (`rooms`): this one is another player's, so on to the next. */
const TAKEN = "someone else is fighting it";
/** A lair whose boss comes up once each time the player goes in (`oneKill`). */
const KILLED = "it is dead for this visit";
/** Why it leaves once it has the kills it was asked for. */
const DONE = "kills done";
/** A spell cast at a minion gets this long to land. */
const SPELL_TICKS = 5;
/** How often it looks whether its weapon's style still suits. */
const STYLE_TICKS = 10;
/** How long a boss counts as someone else's after the game last said so: longer than between two tries to attack it. */
const SOMEONE_ELSES = "Someone else is fighting that.";
const TAKEN_TICKS = 12;
/** Out of food it still finishes a boss this near its end, while it has this much of its own hitpoints left. */
const NEARLY_DEAD_RATIO = 0.06;
const NERVE_RATIO = 0.35;
/** Between walks to a clean tile to fight from. */
const SPOT_TICKS = 2;
/** How far a spell reaches, and how long after one it waits for the boss to be out. */
const SPELL_REACH = 10;
/** Ticks from a shot between two steps to the next. */
const SHOT_TICKS = 3;
const STUN_TICKS = 9;
const UNDER_ATTACK = "I'm already under attack.";
const BAG_SLOTS = 28;
/** Where something that steps a tile at a time, never diagonally, can be next. */
const STEPS = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]];

function within(bounds, at) {
  if (bounds.except && within(bounds.except, at)) return false;
  return at.z === (bounds.z ?? at.z) && at.x >= bounds.minX && at.x <= bounds.maxX && at.y >= bounds.minY && at.y <= bounds.maxY;
}
/** The lair a run plays in: the one asked for where the boss has it, else the one everybody shares. */
const lairOf = (boss, params) => (boss.entrance.options?.[params.lair] ? params.lair : Object.keys(boss.entrance.options ?? {})[0] ?? "public");

/** The map tile the player stands on: in a lair that is a copy of the map (an instance), the tile it copies. */
const mapTile = (sdk) => {
  const me = sdk.client.read.getPlayer();
  return sdk.client.read.getTemplateTile(me.x, me.y, me.z, { turned: true }) ?? me;
};

/** The same for a boss with a second lair under the first (`realm`), tile for tile: the one of the first it lies under. */
function lairTile(sdk, { realm, delve, lair }) {
  const map = mapTile(sdk);
  // Or one further down, on another square.
  const up = delve && !within(lair, map) && { ...map, x: map.x - delve.deeper.x, y: map.y - delve.deeper.y };
  if (up && within(lair, up)) return up;
  return inRealm(map, { realm, lair }) ? { ...map, x: map.x - realm.offset } : map;
}

/** Whether a map tile lies in a boss's second lair. */
const inRealm = (map, { realm, lair }) => !!realm && within(lair, { ...map, x: map.x - realm.offset });

/** The boss with its places where they are for this player: moved along when its lair is a copy of the map. */
function placed(sdk, boss) {
  const at = sdk.client.read.getPlayer();
  const map = lairTile(sdk, boss);
  if (boss.lairs) {
    const lair = boss.lairs.find((bounds) => within(bounds, map)) ?? boss.lairs[0];
    return { ...boss, lair, floor: lair, centre: lair.centre };
  }
  const by = { x: at.x - map.x, y: at.y - map.y, z: at.z - map.z };
  if (!by.x && !by.y && !by.z) return boss;
  const tile = (from) => from && { ...from, x: from.x + by.x, y: from.y + by.y, ...(from.z !== undefined && { z: from.z + by.z }) };
  const bounds = (from) => from && {
    ...from, minX: from.minX + by.x, maxX: from.maxX + by.x, minY: from.minY + by.y, maxY: from.maxY + by.y,
    ...(from.z !== undefined && { z: from.z + by.z }),
  };
  return {
    ...boss,
    inRealm: inRealm(mapTile(sdk), boss), lair: bounds(boss.lair), floor: bounds(boss.floor), arena: bounds(boss.arena), centre: tile(boss.centre), haunts: boss.haunts?.map(tile),
    cover: boss.cover && { ...boss.cover, from: tile(boss.cover.from), spots: boss.cover.spots?.map(tile) },
    biteTiles: boss.biteTiles?.map(tile),
    beam: boss.beam && { ...boss.beam, centre: tile(boss.beam.centre) },
    aura: boss.aura && { ...boss.aura, round: bounds(boss.aura.round) },
    brew: boss.brew && { ...boss.brew, floor: bounds(boss.brew.floor) },
    exit: boss.exit && { ...boss.exit, tile: tile(boss.exit.tile) },
    delve: boss.delve && { ...boss.delve, burrowed: { ...boss.delve.burrowed, stays: bounds(boss.delve.burrowed.stays) } },
  };
}
/**
 * Whether the player is in the boss's lair. One laid over open ground (`exit.shows`) covers the same tiles as the world outside
 * it: its way out is there only inside.
 */
const inLair = (sdk, boss) => (boss.lairs ?? [boss.lair]).some((lair) => within(lair, lairTile(sdk, boss)))
  && (!boss.exit?.shows || !!sdk.client.read.findNearbyLoc(boss.exit.object, { radius: EXIT_SIGHT, option: boss.exit.option }));

/** Whether a quest's boss is gone for this player: their quest list shows the quest complete. */
const beaten = (sdk, boss) => !!boss.quest && sdk.client.queries.questComplete(sdk.client.read.self(), boss.quest);

/** What the script remembers of this visit; a fresh one each time it goes in. */
function newVisit() {
  return { memory: Cues.newMemory(), course: Phases.newCourse(), deadIndex: null, killedAt: -Infinity, leaving: null, refusal: null, heldBy: null, clicked: {}, lootTries: new Map(), healTries: 0, wounded: false, mainIndex: null, fighting: null, lastSeen: null, searched: new Set(), felled: new Set(), guard: null, struckAt: -Infinity, emptySince: null, healthOf: new Map(), remains: null, down: null, emptied: null, fallen: null, bound: null, quarry: null };
}

/** Whether a quest's boss has not shown itself for long enough to be dead already, the quest not yet handed in. */
function gone(visit, main, tick) {
  if (main) visit.emptySince = null;
  else visit.emptySince ??= tick;
  return !main && tick - visit.emptySince >= GONE_TICKS;
}

/** Whether a click of this kind may be made now (not again until it has had time to work). */
function clickDue(visit, kind, tick, every = CLICK_AGAIN_TICKS) {
  if (tick - (visit.clicked[kind] ?? -Infinity) < every) return false;
  visit.clicked[kind] = tick;
  return true;
}

/** Whether the game just refused the player's attacks because the boss is someone else's to fight, in single-way combat. */
const isTaken = (sdk, tick) => Cues.told(sdk, 10).some((line) => line.text === SOMEONE_ELSES && tick - line.tick <= TAKEN_TICKS);

/** Which of several bosses in one lair to fight: the one it is on, else one that is on the player, else the first in their order. */
function nextOfSquad(boss, visit, mains, me) {
  const onMe = (npc) => npc.interactingPlayer && npc.interactingIndex === me.index;
  const rank = (npc) => (npc.index === visit.mainIndex ? 0 : onMe(npc) ? 1 : 2) * boss.names.length + boss.names.indexOf(npc.name);
  return mains.sort((a, b) => rank(a) - rank(b))[0];
}

/** The boss is dead: what the visit remembers of this fight goes with it. */
function felled(sdk, visit, tick) {
  // Another player's kill is not this one's.
  if (!isTaken(sdk, tick)) visit.killedAt = tick;
  visit.remains = null;
  visit.lootTries.clear();
  visit.healTries = 0;
  visit.wounded = false;
  visit.lastSeen = null;
  visit.searched.clear();
}

/** The boss and what is fought before it: its minions (in a shared lair only those on this player) and whatever heals it. A bar that emptied marks the body until it is gone. */
function look(sdk, boss, visit, me, mode, tick) {
  const npcs = sdk.client.read.getNearbyNpcs({ radius: SIGHT });
  // One body at a time: a boss of several forms is dead with its last, but each of a squad is a boss.
  const oneBody = !boss.forms || boss.squad;
  const body = npcs.find((npc) => oneBody && (boss.squad ? !!boss.forms[npc.id] : npc.name === boss.npc) && npc.index === visit.deadIndex);
  if (!body) visit.deadIndex = null;
  // One that cannot be attacked (yet) is scenery: Count Draynor climbing out of his coffin.
  const fightable = (npc) => npc.hitpoints <= 0 || npc.options.includes("Attack");
  const isMain = boss.forms ? (npc) => !!boss.forms[npc.id] : (npc) => npc.name === boss.npc && fightable(npc);
  // Of two that fight side by side, the weaker one: the first to fall is the one it is on.
  const mains = npcs.filter((npc) => npc.index !== visit.deadIndex && isMain(npc)).sort((a, b) => (boss.remains?.npcs?.length > 1 ? a.hitpoints - b.hitpoints : 0));
  let main = (boss.squad ? nextOfSquad(boss, visit, mains, me) : mains[0]) ?? null;
  // Its bar fades while it waits for the item that finishes it, and a faded bar shows as full: once empty it stays empty until it shows otherwise.
  if (main && boss.finish) {
    const seen = `${main.index} ${main.id}`;
    if (main.hitpoints <= 0) visit.emptied = seen;
    else if (visit.emptied === seen && main.hitpoints >= main.maxHitpoints) main = { ...main, hitpoints: 0 };
    else visit.emptied = null;
  }
  // One of several forms waits at no hitpoints for the item that finishes it, and is dead once its last is gone.
  const wentDown = visit.down !== null && !npcs.some((npc) => npc.index === visit.down);
  if (!oneBody) visit.down = main && main.hitpoints <= 0 && boss.forms[main.id].last ? main.index : wentDown ? null : visit.down;
  if (oneBody ? main && main.hitpoints <= 0 : wentDown) {
    visit.deadIndex = oneBody ? main.index : null;
    felled(sdk, visit, tick);
    main = null;
  }
  // One that is beaten without dying lies there in another form until it comes round.
  const lying = boss.fallen && npcs.find((npc) => boss.fallen.includes(npc.id));
  if (lying && visit.fallen === null && visit.wounded) felled(sdk, visit, tick);
  visit.fallen = lying?.index ?? null;
  const minions = npcs.filter((npc) => npc.hitpoints > 0 && fightable(npc) && (boss.healers?.includes(npc.name) || (boss.minions.includes(npc.name)
    && (mode === "private" || (boss.leeches && npc.distance <= 1) || (npc.interactingPlayer && npc.interactingIndex === me.index)))));
  const attackers = npcs.filter((npc) => npc.hitpoints > 0 && npc !== body && npc.interactingPlayer && npc.interactingIndex === me.index);
  return { main, minions, attackers };
}

/** Protects against `style` (null: nothing to protect from) and, while it fights, keeps the offensive prayer for its own style on. */
function pray(sdk, state, { style, fighting }, own, skill) {
  const P = sdk.data.server.prayers;
  const me = sdk.client.read.self();
  const canUse = (id) => Prayers.isOn(sdk, state, id) || sdk.client.queries.canPray(me, id);
  const offensive = { melee: [P.PIETY, P.CHIVALRY, P.ULTIMATE_STRENGTH], ranged: [P.RIGOUR, P.EAGLE_EYE, P.HAWK_EYE], magic: [P.AUGURY, P.MYSTIC_MIGHT, P.MYSTIC_LORE] };
  const wanted = [
    style === Cues.SMITE ? P.SMITE : style && sdk.data.server.protectingPrayer(style),
    fighting && skill.offensivePrayer ? (offensive[own] ?? []).find(canUse) : null,
  ].filter((id) => Number.isInteger(id) && canUse(id));
  for (const id of Prayers.managed(sdk)) if (!wanted.includes(id)) Prayers.set(sdk, state, id, false);
  for (const id of wanted) Prayers.set(sdk, state, id, true);
}

/** What an item on the floor is worth picking up for: listed for the boss, or worth the player's minimum. */
function wantsLoot(sdk, boss, item, minValue) {
  if (boss.alwaysLoot.includes(item.name)) return true;
  return (sdk.data.db.itemValue(item.id)?.guide ?? 0) * (item.amount ?? 1) >= minValue;
}

/** Goes for the nearest wanted item; true while there is one to get. */
function loot(sdk, boss, visit, me, minValue, tick) {
  if (tick - visit.killedAt > LOOT_TICKS) return false;
  const key = (item) => `${item.id}@${item.x},${item.y}`;
  const item = sdk.client.read.getGroundItems({ radius: SIGHT })
    .filter((entry) => within(boss.floor, entry) && wantsLoot(sdk, boss, entry, minValue) && (visit.lootTries.get(key(entry)) ?? 0) < LOOT_TRIES)
    .sort((a, b) => Math.hypot(a.x - me.x, a.y - me.y) - Math.hypot(b.x - me.x, b.y - me.y))[0];
  if (!item) return false;
  const bag = sdk.client.read.getInventory();
  const stacks = bag.some((held) => held.id === item.id && held.count > 1);
  if (bag.length >= BAG_SLOTS && !stacks) {
    // An empty vial goes first, then a bite makes room; with neither there is none to make.
    if (Supplies.dropVial(sdk)) return true;
    if (Supplies.foodCount(sdk) === 0) return false;
    Supplies.eat(sdk);
    return true;
  }
  if (clickDue(visit, "loot", tick)) {
    visit.lootTries.set(key(item), (visit.lootTries.get(key(item)) ?? 0) + 1);
    sdk.client.write.pickup(item.x, item.y, item.id);
  }
  return true;
}

/** Uses the lair's own healing between kills, when the client shows it ready. */
function healAtLair(sdk, boss, visit, me, tick) {
  const { healing } = boss;
  if (!healing || visit.healTries >= HEAL_TRIES || me.hitpoints >= me.maxHitpoints * HEAL_BELOW_RATIO) return;
  if (sdk.client.read.getVarbit(healing.cooldownVarbit) > 0) return;
  const source = sdk.client.read.findNearbyLoc(healing.object, { radius: SIGHT, option: healing.option });
  if (!source || !clickDue(visit, "heal", tick, CLICK_AGAIN_TICKS * 2)) return;
  visit.healTries += 1;
  sdk.client.write.interactLoc(source.x, source.y, source.id, healing.option);
}

/**
 * In single-way combat a rat can hold the player off the boss: the game refuses the attack and says so. Then the one
 * holding it is fought first, until it is dead or gone. Null when nothing holds it.
 */
function holder(sdk, visit, main, attackers) {
  const refused = Cues.told(sdk, 10).findLast((line) => line.text === UNDER_ATTACK);
  if (refused && refused.serial !== visit.refusal) {
    visit.refusal = refused.serial;
    visit.heldBy = attackers.filter((npc) => npc.index !== main?.index).sort((a, b) => a.distance - b.distance)[0]?.index ?? null;
  }
  const held = attackers.find((npc) => npc.index === visit.heldBy) ?? null;
  if (!held) visit.heldBy = null;
  return held;
}

const apart = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));

/** One of the lair's objects in view, or null: the nearest, or the one nearest its `tile` where the lair has another like it (Vorkath's ice chunks). */
function objectInView(sdk, { object, option, tile }) {
  if (!tile) return sdk.client.read.findNearbyLoc(object, { radius: SIGHT, option });
  return sdk.client.read.getNearbyLocs({ radius: SIGHT })
    .filter((loc) => loc.name === object && loc.options?.includes(option))
    .sort((a, b) => apart(a, tile) - apart(b, tile))[0] ?? null;
}

/** How much it carries that is not food: what a body gives adds to it, a stack it already has included. */
const lootHeld = (sdk) => sdk.client.read.getInventory().filter((item) => !sdk.data.server.isFood(item.id)).reduce((sum, item) => sum + item.count, 0);

/**
 * What a boss leaves to be worked by hand (`remains`): one that was fought counts as beaten when they appear, and
 * they are worked until the player's share is in the bag. True while there is something to take.
 */
function takeRemains(sdk, boss, visit, tick) {
  if (!boss.remains) return false;
  if (boss.remains.object) return digUp(sdk, boss, visit, tick);
  const bodies = sdk.client.read.getNearbyNpcs({ radius: SIGHT }).filter((npc) => boss.remains.npcs.includes(npc.id));
  // Of a boss of several, all of them have to be down.
  if (bodies.length < boss.remains.npcs.length) return false;
  const [left] = bodies.sort((a, b) => a.index - b.index);
  const slots = sdk.client.read.getInventory().length;
  const held = lootHeld(sdk);
  if (visit.remains?.index !== left.index) {
    // Somebody else's, from before this player came.
    visit.remains = { index: left.index, held, taken: !visit.wounded && tick - visit.killedAt > LOOT_LANDS_TICKS };
    if (visit.wounded) visit.killedAt = tick;
    visit.wounded = false;
  }
  if (held > visit.remains.held) visit.remains.taken = true;
  if (visit.remains.taken || BAG_SLOTS - slots < boss.remains.slots) return false;
  if (clickDue(visit, "remains", tick, WAY_TICKS)) sdk.client.write.interactNpc(left.index, boss.remains.option);
  return true;
}

/** The same for one that leaves it in the scenery it grew from: cleared until that is bare. */
function digUp(sdk, { remains }, visit, tick) {
  const { read } = sdk.client;
  const plot = read.findNearbyLoc(remains.object, { radius: SIGHT, option: remains.option });
  if (!plot) {
    if (visit.remains) visit.remains.taken = true;
    return false;
  }
  visit.remains ??= { taken: false };
  if (BAG_SLOTS - read.getInventory().length < remains.slots) return false;
  if (clickDue(visit, "remains", tick, DIG_TICKS)) sdk.client.write.interactLoc(plot.x, plot.y, plot.id, remains.option);
  return true;
}

/** Whether the player is held fast by something that lets go once it has struggled enough (`binds`), as the game last said. */
function isBound(sdk, visit, { binds }, tick) {
  if (!binds) return false;
  const said = Cues.told(sdk, 12).findLast((line) => line.text.includes(binds.says) || line.text.includes(binds.freed));
  if (!said?.text.includes(binds.says)) return false;
  if (visit.bound?.serial !== said.serial) visit.bound = { serial: said.serial, since: tick };
  return tick - visit.bound.since < binds.lasts;
}

/** Clicks one of the lair's objects, when it is due; false when it is not in view. */
function clickObject(sdk, visit, kind, object, tick, every) {
  const at = objectInView(sdk, object);
  if (at && clickDue(visit, kind, tick, every)) sdk.client.write.interactLoc(at.x, at.y, at.id, object.option);
  return !!at;
}

/** Held in something that is shown over the game: clicks away what still stands of it (`struggle`: the bits of a varp, a component each). True while it is held. */
function struggle(sdk, { struggle: { interface: group, varp, components } }, visit, tick, skill, random) {
  const { read, write } = sdk.client;
  const standing = read.isInterfaceOpen(group) ? read.getVarp(varp) : 0;
  if (!standing) {
    visit.heldFrom = null;
    return false;
  }
  visit.heldFrom ??= tick + skill.reactionTicks[0] + Math.floor(random() * (skill.reactionTicks[1] - skill.reactionTicks[0] + 1));
  if (tick < visit.heldFrom) return true;
  components.filter((_, bit) => standing & (1 << bit)).slice(0, STRUGGLE_CLICKS).forEach((component) => write.clickComponent((group << 16) | component));
  return true;
}

/** Turns down what a boss offers for something the player happens to carry (`declines`, part of the question): an awakener's orb it dropped, which makes it far harder. */
function turnDown({ client: { read, write } }, { declines }) {
  const dialog = declines ? read.getDialog() : null;
  const no = dialog?.title?.includes(declines) ? dialog.options?.indexOf("No.") ?? -1 : -1;
  if (no >= 0) write.clickDialog(no);
  return no >= 0;
}

/** Wakes a boss that lies under water until its pools are disturbed: the first of the pools (`wokenBy`, by NPC id) still there; false when none is. */
function wake(sdk, boss, visit, tick) {
  const pools = sdk.client.read.getNearbyNpcs({ radius: SIGHT });
  const pool = boss.wokenBy.npcs.flatMap((id) => pools.filter((npc) => npc.id === id))[0];
  if (pool?.options.includes(boss.wokenBy.option) && clickDue(visit, `wake ${pool.index}`, tick, WAY_TICKS)) sdk.client.write.interactNpc(pool.index, boss.wokenBy.option);
  return !!pool;
}

/** Whether the game has told the player that the boss came up somewhere in the lair (`rousedBy.says`), and it is not dead or gone since. */
function isUp(sdk, visit, { rousedBy }, tick) {
  const said = Cues.told(sdk, 30).findLast((line) => line.text.includes(rousedBy.says));
  return !!said && said.tick > visit.killedAt && tick - said.tick < rousedBy.stays;
}

/** What to fight until the boss comes (`rousedBy`): the one it is on, else the nearest that is on nobody else. */
function rouser({ rousedBy }, visit, npcs, me) {
  const free = (npc) => npc.interactingIndex < 0 || !npc.interactingPlayer || npc.interactingIndex === me.index;
  const quarry = npcs.filter((npc) => rousedBy.npcs.includes(npc.name) && npc.hitpoints > 0 && free(npc))
    .sort((a, b) => (b.index === visit.quarry) - (a.index === visit.quarry) || a.distance - b.distance)[0] ?? null;
  visit.quarry = quarry?.index ?? null;
  return quarry;
}

/** Goes to a boss that came up: where the hint arrow points once it is near enough for one, else round its places. */
function goToRoused(sdk, boss, visit, me, tick) {
  const hint = sdk.client.read.getHintArrow();
  if (hint?.kind === "tile") walkTowards(sdk, visit, me, hint, tick);
  else search(sdk, boss, visit, me, tick);
}

/** Minions only one kind of weapon kills: takes it from the bag to hand; true when it clicked. */
function wieldFor(sdk, kind) {
  const isKind = (item) => item.name.toLowerCase().endsWith(` ${kind}`);
  if (sdk.client.read.getEquipment().some(isKind)) return false;
  const item = sdk.client.read.getInventory().find(isKind);
  return !!item && Gear.equip(sdk, item.id);
}

/** Where to walk to from a body that comes after the player (`form.kite`: true steps out of its reach, a number of tiles runs that far ahead of it), or null to stand and shoot. */
function kiteTo(sdk, boss, visit, chase, form) {
  const delay = sdk.client.queries.attackDelay(sdk.client.read.self());
  const { tiles } = Cues.distanceTo(chase.me, chase.body, chase.size);
  if (form.kite === true) return delay > 1 && tiles < Cues.KITE_TILES ? Cues.kiteTile(visit.memory, boss, chase) : null;
  const run = { ...chase, ticks: Math.max(1, delay - 1), kite: form.kite, swings: form.swings };
  // A shot is worth standing still for unless it comes to blows.
  if (delay <= 1 && !Cues.runInto(chase.me, { ...run, ticks: 0 }).struck) return null;
  return tiles < form.kite ? Cues.runTile(visit.memory, boss, run) : null;
}

/** Walks on towards a tile, which may be farther off than the client shows: a click on the way there. */
function walkTowards(sdk, visit, me, to, tick) {
  if (!clickDue(visit, "stride", tick)) return;
  let next = to;
  if (apart(me, to) > STRIDE_TILES) {
    const { waypoints } = sdk.client.queries.findPath(to.x, to.y);
    const beyond = waypoints.findIndex((point) => apart(me, point) > STRIDE_TILES);
    next = waypoints[beyond < 0 ? waypoints.length - 1 : Math.max(0, beyond - 1)] ?? to;
  }
  sdk.client.write.walk(next.x, next.y, true);
}

/** In view, but round the walls: an attack click would only pace along them. */
function longWayTo(sdk, boss, me, target, reach) {
  if (!boss.haunts || Cues.inReach(me, target, boss.size, reach)) return false;
  return (sdk.client.queries.findPath(target.x, target.y).tiles ?? 0) > STRIDE_TILES + boss.size;
}

/**
 * Looks for a boss that moves about its lair (`haunts`): where it was last seen, where it comes up after a kill, then the
 * nearest of its places not looked at since.
 */
function search(sdk, boss, visit, me, tick) {
  const { haunts } = boss;
  haunts.forEach((haunt, index) => { if (apart(me, haunt) <= HAUNT_TILES) visit.searched.add(index); });
  if (visit.lastSeen && apart(me, visit.lastSeen) <= HAUNT_TILES) visit.lastSeen = null;
  if (visit.lastSeen) {
    walkTowards(sdk, visit, me, visit.lastSeen, tick);
    return;
  }
  const [spawn] = haunts;
  if (tick - visit.killedAt < RESPAWN_WAIT_TICKS || (!visit.wounded && !visit.searched.has(0))) {
    if (apart(me, spawn) > CENTRE_TILES) walkTowards(sdk, visit, me, spawn, tick);
    return;
  }
  if (visit.searched.size === haunts.length) visit.searched.clear();
  const next = haunts.filter((_, index) => !visit.searched.has(index)).sort((a, b) => apart(me, a) - apart(me, b))[0];
  if (next) walkTowards(sdk, visit, me, next, tick);
}

/** With nothing to fight or no way out in view, goes where the boss comes up (a lair larger than what the client shows). */
function goToCentre(sdk, boss, visit, me, tick) {
  const { centre } = boss;
  if (!centre || Math.max(Math.abs(me.x - centre.x), Math.abs(me.y - centre.y)) <= CENTRE_TILES) return;
  const to = { x: centre.x, y: centre.y, z: me.z };
  // Farther than a click reaches: a stretch at a time, along the way there.
  if (apart(me, to) > VIEW_TILES) {
    walkTowards(sdk, visit, me, to, tick);
    return;
  }
  const next = Cues.cleanStep(visit.memory, { me, to, blocked: (tile) => sdk.client.queries.tileBlocked(sdk.client.read.self(), tile) });
  if (next !== to || clickDue(visit, "centre", tick, CLICK_AGAIN_TICKS * 2)) sdk.client.write.walk(next.x, next.y, true);
}

/** Out of the boss's reach, whether the click that attacks it would walk back into what is still falling. */
function wouldWalkInto(memory, boss, { tick, me, target, main, reach }) {
  return target === main && !Cues.inReach(me, main, boss.size, reach) && Cues.landsNear(memory, me, tick, reach + boss.size);
}

/** The tiles something covers, its south-west one given. */
const tilesOf = (corner, size) => Cues.bodyTiles(corner, size).map((tile) => ({ x: Number(tile.split(",")[0]), y: Number(tile.split(",")[1]) }));

/** The static and visible floor tiles that hurt now: explicit map geometry, pools, pursuers and walls, and generic keepOff squares. */
function hazardPools(boss, around, objects) {
  return [
    ...(boss.biteTiles && around.some((npc) => npc.name === boss.npc && npc.hitpoints > 0) ? boss.biteTiles : []),
    ...objects.filter((loc) => boss.pools?.includes(loc.id)).flatMap((loc) => tilesOf(loc, boss.poolTiles ?? 1)),
    ...objects.filter((loc) => boss.pursuers?.includes(loc.id)).flatMap((loc) => STEPS.map(([dx, dy]) => ({ x: loc.x + dx, y: loc.y + dy }))),
    ...around.filter((npc) => boss.walls?.includes(npc.id)).flatMap((npc) => tilesOf(npc, npc.size ?? 1)),
    ...(boss.keepOff ? around.filter((npc) => npc.name === boss.npc && npc.hitpoints > 0) : [])
      .flatMap((npc) => tilesOf({ x: npc.x - boss.keepOff, y: npc.y - boss.keepOff }, npc.size + boss.keepOff * 2)),
  ];
}

/** On the menu of a teleport item that goes to several places (`pick`), picks the lair's; true when it did. */
function pickTeleport(sdk, { teleport }) {
  const place = teleport.pick ? sdk.client.read.getDialog()?.options?.indexOf(teleport.pick) ?? -1 : -1;
  if (place >= 0) sdk.client.write.clickDialog(place);
  return place >= 0;
}

/** The way out: the lair's exit, or for a boss in the open a walk to where the trip came in. An exit too far to see is come nearer to first. */
function clickExit(sdk, boss, visit, me, tick) {
  // What shuts the arena off may be gone with the boss (Cerberus' fire wall).
  if (boss.arena && !boss.arena.first && within(boss.arena, me) && clickObject(sdk, visit, "way", boss.arena.way, tick, WAY_TICKS)) return;
  if (!boss.exit) {
    const { x, y } = boss.entrance.tile;
    if (clickDue(visit, "exit", tick)) sdk.client.write.walk(x, y, true);
    return;
  }
  const dialog = boss.exit.confirm && sdk.client.read.getDialog();
  if (dialog?.options?.includes(boss.exit.confirm)) {
    sdk.client.write.clickDialog(dialog.options.indexOf(boss.exit.confirm));
    return;
  }
  if (boss.exit.tile && apart(me, boss.exit.tile) > STRIDE_TILES) walkTowards(sdk, visit, me, boss.exit.tile, tick);
  else if (!clickObject(sdk, visit, "exit", boss.exit, tick)) {
    if (!boss.teleport) {
      goToCentre(sdk, boss, visit, me, tick);
      return;
    }
    // A lair without a way out while the boss lives: by the player's own teleport.
    const item = sdk.client.read.getInventory().find((held) => held.name === boss.teleport.item);
    if (item && clickDue(visit, "teleport", tick, WAY_TICKS)) sdk.client.write.useItem(item.slot, boss.teleport.option);
  }
}

/** The item in the bag that finishes this one off now, or undefined. */
const finisherFor = (sdk, finish, target) => (finish && target && target.hitpoints <= finish.threshold
  ? sdk.client.read.getInventory().find((held) => finish.items.includes(held.name)) : undefined);

/** A boss that no blow kills (`finish`): the item it carries for it, used once the boss is down to it. True when it does. */
function finishOff(sdk, { finish }, visit, target, tick) {
  const item = finisherFor(sdk, finish, target);
  if (item && clickDue(visit, "finish", tick)) sdk.client.write.useItemOnNpc(item.slot, target.index);
  return !!item;
}

/** Whether an attack is due: another target than the one it faces, or the same with no blow struck for a while. Never one whose option the game has taken away for now. */
function attackDue(sdk, visit, me, target, tick, option = "Attack") {
  if (target.options && !target.options.includes(option)) return false;
  if (sdk.client.queries.attackDelay(sdk.client.read.self()) > 0 || me.targetIndex !== target.index) visit.struckAt = tick;
  return me.targetIndex !== target.index || (tick - visit.struckAt >= IDLE_TICKS && clickDue(visit, "attack", tick, IDLE_TICKS));
}

/** Whether the game has said that the form it is in now is weakened. */
function weakened(sdk, visit, main, { said }) {
  const line = Cues.told(sdk, 30).findLast((entry) => entry.text === said);
  if (visit.form?.id !== main.id) visit.form = { id: main.id, serial: line?.serial ?? -1 };
  return (line?.serial ?? -1) !== visit.form.serial;
}

/** Why the game said this visit that the player gets nowhere with the boss: too low a Slayer level, or no task for it (`refuses`); or null. */
function refused(sdk, visit, { refuses }) {
  const said = Cues.told(sdk, 10).findLast((line) => line.text === SLAYER_TOO_LOW || (!!refuses && line.text === refuses));
  visit.saidBefore ??= said?.serial ?? -1;
  if (!said || said.serial === visit.saidBefore) return null;
  return said.text === SLAYER_TOO_LOW ? CANNOT_HURT : NOT_ITS_TASK;
}

/**
 * Counts a tick of attacking `target` (null: of waking the boss), from nothing again once a target loses health. The count is the
 * run's, not the visit's: a trip to the bank does not fill an empty weapon.
 */
function countFruitless(state, visit, target) {
  const before = visit.healthOf.get(target?.index);
  // A health bar that has faded shows as full: that is no healing, and the next one seen no wound.
  const faded = target && before !== undefined && target.hitpoints === target.maxHitpoints;
  if (target && !faded) visit.healthOf.set(target.index, target.hitpoints);
  state.fruitless = target && target.hitpoints < (before ?? target.maxHitpoints) ? 0 : state.fruitless + 1;
}

/**
 * The food below which it leaves between kills: the run's `minFood`, or more where the way home costs food too (the boss's
 * `keepFood`), though never more than half of what it packed: with a small bag it would turn round at the door.
 */
const leavesBelow = ({ params, state }, boss) => Math.max(params.minFood, Math.min(boss.keepFood ?? 0, Math.floor((state.packedFood ?? 0) / 2)));

/**
 * A boss that a spell stuns (`stun`): cast once it shoots too fast to pray against, then round to its back while it is out, and
 * shoot it there. Whether this tick's click is made.
 */
function stunned(sdk, boss, visit, { main, me, tick, reach, blocked }) {
  const { read, write, queries } = sdk.client;
  const { stun } = boss;
  const told = Cues.told(sdk, 10).findLast((line) => line.text.includes(stun.says));
  if (told && told.tick > (visit.stun?.at ?? -Infinity)) {
    const at = visit.memory.stood.get(told.tick - stun.castBefore) ?? me;
    visit.stun = { at: told.tick, until: told.tick + stun.lasts, face: Stun.facing(main, at, stun) };
  }
  // What it does next says that it has come round.
  if (tick < visit.stun?.until && !(main.animationTick > visit.stun.at && boss.animations[main.animation])) {
    const to = Stun.isBehind(visit.stun.face, stun, me) ? me : Stun.behindTile(visit.stun.face, stun, visit.memory, { me, tick, body: main, reach, blocked });
    if (!to) return false;
    if (to !== me) {
      const next = Cues.cleanStep(visit.memory, { me, to, blocked });
      write.walk(next.x, next.y, true);
    } else if (attackDue(sdk, visit, me, main, tick)) write.interactNpc(main.index, "Attack");
    return true;
  }
  if (main.hitpoints <= main.maxHitpoints * stun.above || !Stun.tooFast(visit.memory, stun, tick) || queries.attackDelay(read.self()) > 1) return false;
  const spell = stun.spells.find((name) => queries.canCast(read.self(), name));
  if (!spell || !Cues.inReach(me, main, main.size, SPELL_REACH) || !clickDue(visit, "stun", tick, STUN_TICKS)) return false;
  write.spellOnNpc(main.index, spell);
  return true;
}

/** Why the player should go now, or null: out of food in danger, or too little left to start (another) kill. */
function reasonToLeave({ fighting, looting, hurt, food, minFood, enoughKills, killed = false, full = false, ammoLow = false, nearly = false }) {
  if (hurt && food === 0 && !nearly) return "out of food";
  if (looting) return null;
  if (enoughKills) return DONE;
  if (killed) return KILLED;
  if (fighting) return null;
  if (full) return "the bag is full";
  if (ammoLow) return "ammunition is low";
  return food < minFood ? "supplies are low" : null;
}

/** Of a boss that follows a set order: what it does now, and once it goes under what comes after that, where it will be. */
function phasePlan(boss, visit, main) {
  const { course } = visit;
  if (Phases.follow(course, boss.phases, main)) visit.memory.styles = [];
  const under = main.animation === boss.phases.dives;
  const now = Phases.ahead(course, boss.phases, under ? 1 : 0);
  if (!now || (under && !now.known)) return null;
  return { now: under ? { ...now, turns: undefined } : now, later: Phases.ahead(course, boss.phases, under ? 2 : 1), corner: under ? now.known.at : { x: main.x, y: main.y } };
}

/** Plays one tick in the lair. `random` is the player's luck (tests give their own). */
function turn(ctx, onMap, skill, random = Math.random) {
  const { sdk, state, params, log } = ctx;
  let boss = placed(sdk, onMap);
  const { read, write, queries } = sdk.client;
  const visit = state.visit;
  const tick = read.tick();
  const me = read.getPlayer();
  if (me.hitpoints <= 0) {
    // Dead on the way out is dead, not out.
    visit.leaving = null;
    return;
  }
  if (turnDown(sdk, boss)) return;

  const around = read.getNearbyNpcs({ radius: SIGHT });
  if (boss.aura) Aura.observe(visit.memory, boss.aura, around.find((npc) => npc.id === boss.aura.npc), around, tick);
  const bodies = boss.animations || boss.tramples || boss.cover
    ? around.filter((npc) => (boss.names ?? [boss.npc]).includes(npc.name) && npc.hitpoints > 0) : [];
  const objects = boss.pools || boss.pursuers || boss.cover ? read.getNearbyLocs({ radius: SIGHT }) : [];
  const blocked = (tile) => queries.tileBlocked(read.self(), tile);
  // Where what lands on one player hurts those beside it: the others in view, who are each given room (`spread`).
  const others = boss.spread ? read.getNearbyPlayers({ radius: SIGHT }) : [];
  const crowded = (tile, by) => by.some((other) => apart(tile, other) < boss.spread);
  Cues.remember(visit.memory, boss, {
    tick, myIndex: me.index, projectiles: read.getProjectiles(), graphics: read.getGraphics(), me,
    // While it sweeps its beam round it does not bite.
    pools: hazardPools(boss.beam && bodies.some((body) => Beam.sweeping(boss.beam, body)) ? { ...boss, biteTiles: null } : boss, around, objects),
    shelter: boss.shelter ? around.find((npc) => npc.id === boss.shelter.npc) : null,
    callers: boss.row ? around.filter((npc) => boss.row.styles[npc.id]) : [],
    sweepers: boss.sweeps ? around.filter((npc) => boss.sweeps[npc.id]) : [],
    strikers: boss.rays ? around.filter((npc) => npc.id === boss.rays.npc) : [],
    bursters: boss.burster ? around.filter((npc) => npc.name === boss.burster.npc && npc.hitpoints > 0) : [],
    covers: boss.cover ? objects.filter((loc) => boss.cover.objects?.includes(loc.id)) : [], blocked,
    otherSign: !!boss.cover?.unless && around.some((npc) => npc.id === boss.cover.unless),
    bodies,
  }, skill, random);
  if (boss.beam) Beam.observe(visit.memory, boss.beam, { body: bodies[0], graphics: read.getGraphics(), tick, me });
  const taking = takeRemains(sdk, boss, visit, tick);
  const { main, minions, attackers } = look(sdk, boss, visit, me, lairOf(boss, params), tick);
  const form = main && boss.forms?.[main.id];
  if (form) boss = { ...boss, size: main.size, restingStyle: form.uses, repeats: form.repeats, alternates: form.alternates, takesTurns: form.takesTurns, steady: form.steady, smite: queries.canPray(read.self(), sdk.data.server.prayers.SMITE) ? form.smite : null };
  // Come up anew, in another form or place: what it did before says nothing of what it does next.
  const place = form && `${main.id}@${main.x},${main.y}`;
  if (form?.takesTurns && visit.place !== place) visit.memory.styles = [];
  if (form) visit.place = place;
  // In the form it comes to blows in, between what still flies.
  const grasping = !!main && !!boss.grasp && [main.id, main.shownId].includes(boss.grasp.form);
  if (grasping) boss = { ...boss, restingStyle: boss.grasp.style };
  const plan = main && boss.phases ? phasePlan(boss, visit, main) : null;
  if (plan) boss = { ...boss, nextStyle: Phases.turnStyle(plan.now, visit.memory.styles.at(-1)) };
  if (visit.killedAt === tick) {
    state.kills += 1;
    state.fruitless = 0;
    log(`Kill ${state.kills}: ${boss.squad ? visit.fighting : boss.name}`);
  }
  if (main) {
    // A health bar that has faded shows as full: one seen wounded stays wounded.
    visit.wounded = main.hitpoints < main.maxHitpoints || (visit.wounded && ((!!boss.forms && !boss.squad) || visit.mainIndex === main.index));
    visit.mainIndex = main.index;
    visit.fighting = main.name;
    visit.seenAt = tick;
    visit.lastSeen = { x: main.x, y: main.y };
    visit.searched.clear();
  }
  // Going, with the boss out of sight: what it sent after the player still lands.
  const resting = !main || !!form?.rests;
  const fighting = !resting || (!!visit.leaving && visit.wounded) || attackers.length > 0 || minions.length > 0 || visit.memory.attacks.length > 0;
  const { style: own, distance = 1 } = queries.attackReach(read.self());
  // Some forms punish whoever shoots from further off (`within`).
  const reach = Math.min(distance, form?.within ?? distance);
  const afar = main ? !Cues.inReach(me, main, boss.size, 1) : !!visit.leaving;
  pray(sdk, state, { style: fighting ? Cues.bystanderStyle(boss, { main, attackers, myIndex: me.index }) ?? Cues.incomingStyle(visit.memory, boss, tick, afar) : null, fighting }, own, skill);

  const eatAt = Math.min(me.maxHitpoints * 0.75, Math.max(boss.safeHitpoints, me.maxHitpoints * skill.eatAtRatio));
  const hurt = me.hitpoints <= eatAt;
  if (hurt) Supplies.eat(sdk);
  const drank = Supplies.curePoison(sdk) || (boss.dragonfire && !visit.leaving && Supplies.antifire(sdk, state, tick)) || (fighting && Supplies.restorePrayer(sdk)) || (!visit.leaving && Supplies.keepRunning(sdk));
  if (!drank && !resting && skill.boosts) Supplies.boost(sdk, own);
  const dressing = !!form && !visit.leaving && Supplies.dressFor(sdk, form.style);
  if (main && !dressing && own !== "magic" && skill.picksStyle && clickDue(visit, "style", tick, STYLE_TICKS)) Supplies.pickStyle(sdk, main.id);
  if (boss.struggle && struggle(sdk, boss, visit, tick, skill, random)) return;
  // A step would shut the menu again.
  if (visit.leaving && boss.teleport && pickTeleport(sdk, boss)) return;
  if (main && isBound(sdk, visit, boss, tick)) {
    write.walk(me.x + (me.x > main.x ? 1 : -1), me.y, true);
    return;
  }
  const pruning = boss.minionWeapon && minions.length > 0 && !visit.leaving;
  if (pruning ? wieldFor(sdk, boss.minionWeapon) : !(boss.forms && visit.wounded && !visit.leaving) && !form && Supplies.wearAgain(sdk, state.worn)) return;

  if (grasping && !visit.leaving && queries.attackDelay(read.self()) <= 1 && Cues.inReach(me, main, main.size, SPELL_REACH)) {
    const spell = boss.grasp.spells.find((name) => queries.canCast(read.self(), name));
    if (spell && clickDue(visit, "grasp", tick, boss.grasp.every)) {
      write.spellOnNpc(main.index, spell);
      return;
    }
  }
  const special = boss.specials && Whisper.current(visit, boss.specials, Cues.told(sdk, 30), tick, skill, random);
  if (special && !visit.leaving) {
    // From where it shelters it shoots on, if it can: an attack with no clear line walks out into the open.
    const idle = () => {
      const inSight = main && queries.projectileClear(read.self(), me, { x: Math.min(Math.max(me.x, main.x), main.x + boss.size - 1), y: Math.min(Math.max(me.y, main.y), main.y + boss.size - 1), z: me.z });
      if (inSight && Cues.inReach(me, main, boss.size, reach) && attackDue(sdk, visit, me, main, tick)) write.interactNpc(main.index, "Attack");
      return true;
    };
    if (Whisper.play({ sdk, boss, visit, special, me, tick, around, blocked, clickDue, idle })) return;
  }
  if (boss.stun && main && !visit.leaving && stunned(sdk, boss, visit, { main, me, tick, reach, blocked })) return;
  const striding = Cues.mustKeepMoving(visit.memory, tick);
  // A beam that comes round after the player: on ahead of it, with a shot whenever there is time to stand for one.
  if (striding && visit.memory.beam) {
    const { tile, mayStand } = Beam.plan(visit.memory, boss, { tick, me, corner: main, blocked });
    if (mayStand && main && !visit.leaving && queries.attackDelay(read.self()) === 0 && Cues.inReach(me, main, boss.size, reach) && clickDue(visit, "shot", tick, SHOT_TICKS)) write.interactNpc(main.index, "Attack");
    else if (tile.x !== me.x || tile.y !== me.y) write.walk(tile.x, tile.y, true);
    return;
  }
  // What is thrown at where it stands takes long enough for a shot between two steps.
  if (striding && visit.memory.moving.pauses && main && !visit.leaving && queries.attackDelay(read.self()) === 0
    && Cues.inReach(me, main, boss.size, reach) && clickDue(visit, "shot", tick, SHOT_TICKS)) {
    write.interactNpc(main.index, "Attack");
    return;
  }
  const step = striding
    ? Cues.strideTile(visit.memory, boss, { tick, me, corner: main, blocked })
    : Cues.dodgeTile(visit.memory, boss, { tick, me, corner: main, reach, blocked });
  // The one tile a blast spares: there, and nowhere else until it is over.
  const shelter = Cues.shelterNow(visit.memory, tick);
  if (shelter && (me.x !== shelter.x || me.y !== shelter.y)) {
    // Round where the rocks land, not through it: one that hits also shoves it off its way.
    const next = Cues.cleanStep(shelter.off ? { pools: new Set([...visit.memory.pools, ...shelter.off]) } : visit.memory, { me, to: shelter, blocked });
    write.walk(next.x, next.y, true);
    return;
  }
  // By what shelters whoever is near it, as it walks: what lands on the way is part of where it steps.
  const sheltering = boss.aura && around.find((npc) => npc.id === boss.aura.npc);
  if (sheltering && !shelter && !visit.leaving) {
    const by = Aura.step(boss.aura, sheltering, visit.memory, { me, tick, blocked });
    if (by) {
      write.walk(by.x, by.y, true);
      return;
    }
  }
  // Under a boss that tramples whoever is there: out first, unless the other one only waits to be finished (stepping aside again and again never gets there).
  const over = boss.tramples && !finisherFor(sdk, boss.finish, main) && bodies.find((npc) => Cues.distanceTo(me, npc, npc.size).tiles === 0);
  const aside = over && Cues.stepAside(visit.memory, boss, { tick, me, corner: over, size: over.size, blocked });
  if (aside) {
    write.walk(aside.x, aside.y, true);
    return;
  }
  const past = Cues.overWave(visit.memory, { tick, me, blocked });
  if (past) {
    write.walk(past.x, past.y, true);
    return;
  }
  const out = Cues.wayOut(visit.memory, { tick, me, blocked });
  if (out) {
    if (clickDue(visit, "out", tick)) write.walk(out.x, out.y, true);
    return;
  }
  // On its way out it runs on over a pool: stepping back off it is crossing it again.
  const crossing = !!visit.leaving && !striding && visit.memory.pools.has(`${me.x},${me.y}`);
  if (step && !shelter && !crossing && !(plan && visit.memory.pools.has(`${me.x},${me.y}`))) {
    write.walk(step.x, step.y, !striding);
    return;
  }

  // Where this phase leaves room, before it fills up.
  const stand = plan && !visit.leaving && Phases.standTile(visit.course, visit.memory, { tick, me, corner: plan.corner, size: main.size, reach, blocked, phase: plan.now, later: plan.later, floor: boss.floor });
  if (stand && (me.x !== stand.x || me.y !== stand.y) && Cues.landsOnIn(visit.memory, stand, tick) === null) {
    const next = Cues.cleanStep(visit.memory, { me, to: stand, blocked });
    write.walk(next.x, next.y, true);
    return;
  }

  const orb = Cues.orbToTake(visit.memory, tick, me);
  if (orb && (orb.x !== me.x || orb.y !== me.y)) {
    write.walk(orb.x, orb.y, true);
    return;
  }
  // On the mark it stays, and hits the boss only from there.
  if (orb && !(main && Cues.inReach(me, main, boss.size, reach))) return;

  // On its way out too: a frozen player gets nowhere, and what comes for it does.
  if (boss.minionSpell && minions.length && queries.canCast(read.self(), boss.minionSpell)) {
    if (clickDue(visit, "spell", tick, SPELL_TICKS)) write.spellOnNpc(minions[0].index, boss.minionSpell);
    return;
  }

  const looting = resting && !visit.leaving && (taking || loot(sdk, boss, visit, me, params.lootValue, tick));
  // Loot can take a while to land, and a body to lie there to be searched.
  const awaited = resting && !visit.remains?.taken && tick - visit.killedAt < LOOT_LANDS_TICKS;
  const why = visit.leaving ?? refused(sdk, visit, boss) ?? (state.fruitless >= FRUITLESS_TICKS ? NO_HARM : null) ?? (boss.rooms && main && isTaken(sdk, tick) ? TAKEN : null) ?? reasonToLeave({
    // One that is untouched is not a fight yet; one that went out of sight wounded is looked for.
    fighting: visit.wounded && (!!main || !!boss.haunts || (!!boss.forms && !boss.squad)), looting: looting || awaited, hurt, food: Supplies.foodCount(sdk), minFood: leavesBelow(ctx, boss),
    // A team goes in together, so it goes home together: whoever stayed would begin the next one short of the others.
    killed: (!!boss.oneKill || params.party > 1) && visit.killedAt > -Infinity,
    full: !!boss.remains && BAG_SLOTS - read.getInventory().length < boss.remains.slots,
    nearly: !!main && visit.wounded && main.hitpoints > 0 && main.hitpoints <= main.maxHitpoints * NEARLY_DEAD_RATIO && me.hitpoints > me.maxHitpoints * NERVE_RATIO,
    ammoLow: Supplies.ammoLow(sdk, state.ammo ?? []) || Supplies.runesOut(sdk),
    enoughKills: (params.kills > 0 && state.kills >= params.kills) || beaten(sdk, boss) || (!!boss.planted && !!visit.remains?.taken) || (!!boss.quest && (state.kills > 0 || gone(visit, main, tick))),
  });
  // A way out that is shut while the boss lives: it fights on.
  if (why && !(boss.exit?.shut && main)) {
    if (!visit.leaving) log(`Leaving: ${why}`);
    visit.leaving = why;
    // Out with its own weapon in hand: the bank would keep one still in the bag.
    if (Supplies.wearAgain(sdk, state.worn)) return;
    // Mines in the open: it just walks off (the script's own travel).
    if (boss.lairs) return;
    clickExit(sdk, boss, visit, me, tick);
    return;
  }
  // One that bursts comes to the player by itself: going for it is walking into the blast, away from the boss.
  const pests = main ? minions.filter((npc) => npc.name !== boss.burster?.npc) : [...minions];
  // What only this form leaves open to a blow (`guards`): seen from afar by the scenery each lives in.
  const guards = form?.guards ? around.filter((npc) => form.guards.npcs.includes(npc.id)) : [];
  if (form?.rests) visit.felled.clear();
  for (const npc of guards) if (npc.hitpoints <= 0) visit.felled.add(`${npc.x},${npc.y}`);
  // The one it is on until that falls, then the nearest.
  const guard = guards.filter((npc) => npc.hitpoints > 0).sort((a, b) => (b.index === visit.guard) - (a.index === visit.guard) || a.distance - b.distance)[0];
  visit.guard = guard?.index ?? null;
  // The scenery a fallen one lived in takes a moment to go.
  const lives = form?.guards && !guard && read.getNearbyLocs({ radius: EXIT_SIGHT }).filter((loc) => loc.id === form.guards.object && !visit.felled.has(`${loc.x},${loc.y}`)).sort((a, b) => apart(me, a) - apart(me, b))[0];
  // Called up by some forms (`helpers`), and worth a shot before they grow or pile up.
  if (form?.helpers && !resting) pests.push(...attackers.filter((npc) => form.helpers.includes(npc.id) && (!stand || Cues.inReach(me, npc, npc.size ?? 1, reach))));
  const up = !!boss.rousedBy && isUp(sdk, visit, boss, tick);
  const quarry = boss.rousedBy && !main && !up ? rouser(boss, visit, around, me) : null;
  const target = holder(sdk, visit, main, attackers) ?? pests.sort((a, b) => a.distance - b.distance)[0] ?? guard ?? main ?? quarry;
  // It stays by a body that is yet to lie there: from the middle of a large lair it may be out of sight.
  if ((looting || (awaited && boss.remains)) && !minions.length) return;
  if (target === main && main && Cues.isImmune(visit.memory, tick)) {
    // A click on its own tile stops the swings.
    if (me.targetIndex === main.index) write.walk(me.x, me.y, true);
    return;
  }
  if (dressing) return;
  // It shrugs off most of a blow until it has stood where it is weakened: led there first.
  if (form?.lure && target === main && !shelter && !weakened(sdk, visit, main, form.lure) && Cues.distanceTo(form.lure, main, main.size).tiles > 0) {
    const to = { ...Cues.lureTile(boss, { lure: form.lure, body: main, size: main.size }), z: me.z };
    if ((me.x !== to.x || me.y !== to.y) && Cues.landsOnIn(visit.memory, to, tick) === null) {
      const next = Cues.cleanStep(visit.memory, { me, to, blocked });
      if (next !== to || clickDue(visit, "lure", tick, SPOT_TICKS)) write.walk(next.x, next.y, true);
      return;
    }
  }
  // The longer it stands the harder it hits: between two shots it is made to follow.
  if (form?.kite && target === main && !shelter) {
    const away = kiteTo(sdk, boss, visit, { tick, me, body: main, size: main.size, reach, blocked }, form);
    if (away) {
      const next = Cues.cleanStep(visit.memory, { me, to: away, blocked });
      write.walk(next.x, next.y, true);
      return;
    }
  }
  if (lives && target === main) {
    walkTowards(sdk, visit, me, lives, tick);
    return;
  }
  // Behind cover it shoots from where it stands or not at all.
  // A rock that stops the blast stops its shots too: one would walk it out into the open.
  if (shelter && target && (boss.cover?.rocks || !Cues.inReach(me, target, target.size ?? 1, reach))) return;
  if (target && target === main && finishOff(sdk, boss, visit, target, tick)) return;
  let spot = null;
  // Of two that stand too close the one with the lower index stays, so that they do not both step aside again and again.
  const pressed = target === main && main && crowded(me, others.filter((other) => other.index < me.index));
  const room = pressed && Cues.attackTile(visit.memory, boss, { tick, me, body: main, size: main.size, reach, blocked: (tile) => blocked(tile) || crowded(tile, others) });
  if (room && !shelter) {
    if (clickDue(visit, "room", tick, SPOT_TICKS)) write.walk(room.x, room.y, true);
    return;
  }
  if ((target || boss.arena?.first) && boss.arena && !within(boss.arena, me)) {
    clickObject(sdk, visit, "way", boss.arena.way, tick, WAY_TICKS);
  } else if (!target && read.getDialog() && !read.getDialog().options?.length) {
    // What is said on arrival holds some bosses back until it is read.
    write.continueDialog();
  } else if (!target) {
    healAtLair(sdk, boss, visit, me, tick);
    if (boss.wokenBy && wake(sdk, boss, visit, tick)) countFruitless(state, visit, null);
    if (boss.calledBy && !visit.wounded) clickObject(sdk, visit, "call", boss.calledBy, tick, CALL_TICKS);
    if (boss.follow && tick - (visit.seenAt ??= tick) > FOLLOW_TICKS) clickObject(sdk, visit, "follow", boss.follow, tick, WAY_TICKS);
    else if (boss.rousedBy && !up) goToCentre(sdk, boss, visit, me, tick);
    else if (boss.rousedBy) goToRoused(sdk, boss, visit, me, tick);
    else if (boss.haunts) search(sdk, boss, visit, me, tick);
    else goToCentre(sdk, boss, visit, me, tick);
  } else if (longWayTo(sdk, boss, me, target, reach)) {
    walkTowards(sdk, visit, me, target, tick);
  } else if ((visit.memory.pools.size || (reach > 1 && visit.memory.falling.length) || (form?.within && target === main)) && !Cues.inReach(me, target, target.size ?? 1, reach) && (spot = Cues.attackTile(visit.memory, boss, { tick, me, body: target, size: target.size ?? 1, reach, blocked }))) {
    // An attack click would walk it to whichever side is nearest, pool or not.
    const next = Cues.cleanStep(visit.memory, { me, to: spot, blocked });
    if (next !== spot || clickDue(visit, "spot", tick, SPOT_TICKS)) write.walk(next.x, next.y, true);
  } else {
    countFruitless(state, visit, target);
    if (attackDue(sdk, visit, me, target, tick) && !wouldWalkInto(visit.memory, boss, { tick, me, target, main, reach })) write.interactNpc(target.index, "Attack");
  }
}

/** Outside: every prayer the fight used goes off, and Auto Retaliate is as it was. */
function rest(ctx) {
  Siege.atEase(ctx.sdk, ctx.state);
  return Prayers.allOff(ctx.sdk, ctx.state);
}

module.exports = { turnDown, leavesBelow, DONE, pray, clickDue, clickExit, TAKEN, CANNOT_HURT, NO_HARM, NOT_ITS_TASK, KILLED, turn, lairOf, rest, inLair, beaten, newVisit, attackDue, reasonToLeave, wantsLoot, look, nextOfSquad, LOOT_LANDS_TICKS, loot, placed, STYLE_TICKS, pickTeleport, struggle, walkTowards, mapTile, hazardPools };
