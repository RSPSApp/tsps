"use strict";

// One tick of a boss fight: look, pray, eat, dodge, then leave, loot or attack, all as clicks. The boss is a table
// in data/ (what each projectile and graphic means, where the way out is); the player's skill is Skill.BotScripts.

const Cues = require("./Cues.BotScripts");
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
const HAUNT_TILES = 11;
const RESPAWN_WAIT_TICKS = 30;
/** Climbing in or out of the arena, and a boss that was called coming up, take this long before a click is made again. */
const WAY_TICKS = 6;
const CALL_TICKS = 25;
const SLAYER_TOO_LOW = "You need a higher Slayer level to know how to wound this monster.";
/** Why it left, when another trip would end the same way. */
const CANNOT_HURT = "its Slayer level is too low for this boss";
const NO_HARM = "nothing it does hurts this boss";
/** So many ticks of attacking without the target losing any health mean it cannot be hurt: an empty weapon, no Slayer task. A weak kit went up to 280 without a wound it could see. */
const FRUITLESS_TICKS = 1000;
/** A lair whose boss comes up once each time the player goes in (`oneKill`). */
const KILLED = "it is dead for this visit";
/** A spell cast at a minion gets this long to land. */
const SPELL_TICKS = 5;
const UNDER_ATTACK = "I'm already under attack.";
const BAG_SLOTS = 28;

function within(bounds, at) {
  return at.z === (bounds.z ?? at.z) && at.x >= bounds.minX && at.x <= bounds.maxX && at.y >= bounds.minY && at.y <= bounds.maxY;
}
/** The lair a run plays in: the one asked for where the boss has it, else the one everybody shares. */
const lairOf = (boss, params) => (boss.entrance.options?.[params.lair] ? params.lair : Object.keys(boss.entrance.options ?? {})[0] ?? "public");

/** The map tile the player stands on: in a lair that is a copy of the map (an instance), the tile it copies. */
const mapTile = (sdk) => sdk.client.read.getTemplateTile() ?? sdk.client.read.getPlayer();

/** The boss with its places where they are for this player: moved along when its lair is a copy of the map. */
function placed(sdk, boss) {
  const at = sdk.client.read.getPlayer();
  const map = mapTile(sdk);
  const by = { x: at.x - map.x, y: at.y - map.y, z: at.z - map.z };
  if (!by.x && !by.y && !by.z) return boss;
  const tile = (from) => from && { ...from, x: from.x + by.x, y: from.y + by.y, ...(from.z !== undefined && { z: from.z + by.z }) };
  const bounds = (from) => from && {
    ...from, minX: from.minX + by.x, maxX: from.maxX + by.x, minY: from.minY + by.y, maxY: from.maxY + by.y,
    ...(from.z !== undefined && { z: from.z + by.z }),
  };
  return {
    ...boss, lair: bounds(boss.lair), floor: bounds(boss.floor), arena: bounds(boss.arena), centre: tile(boss.centre), haunts: boss.haunts?.map(tile),
    exit: boss.exit && { ...boss.exit, tile: tile(boss.exit.tile) },
  };
}
/**
 * Whether the player is in the boss's lair. One laid over open ground (`exit.shows`) covers the same tiles as the world outside
 * it: its way out is there only inside.
 */
const inLair = (sdk, boss) => within(boss.lair, mapTile(sdk))
  && (!boss.exit?.shows || !!sdk.client.read.findNearbyLoc(boss.exit.object, { radius: EXIT_SIGHT, option: boss.exit.option }));

/** Whether a quest's boss is gone for this player: their quest list shows the quest complete. */
const beaten = (sdk, boss) => !!boss.quest && sdk.client.queries.questComplete(sdk.client.read.self(), boss.quest);

/** What the script remembers of this visit; a fresh one each time it goes in. */
function newVisit() {
  return { memory: Cues.newMemory(), deadIndex: null, killedAt: -Infinity, leaving: null, refusal: null, heldBy: null, clicked: {}, lootTries: new Map(), healTries: 0, wounded: false, mainIndex: null, lastSeen: null, searched: new Set(), struckAt: -Infinity, emptySince: null, healthOf: new Map() };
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

/** The boss and what is fought before it: its minions (in a shared lair only those on this player) and whatever heals it. A bar that emptied marks the body until it is gone. */
function look(sdk, boss, visit, me, mode, tick) {
  const npcs = sdk.client.read.getNearbyNpcs({ radius: SIGHT });
  const body = npcs.find((npc) => npc.name === boss.npc && npc.index === visit.deadIndex);
  if (!body) visit.deadIndex = null;
  // One that cannot be attacked (yet) is scenery: Count Draynor climbing out of his coffin.
  const fightable = (npc) => npc.hitpoints <= 0 || npc.options.includes("Attack");
  let main = npcs.find((npc) => npc.name === boss.npc && npc.index !== visit.deadIndex && fightable(npc)) ?? null;
  if (main && main.hitpoints <= 0) {
    visit.deadIndex = main.index;
    visit.killedAt = tick;
    visit.lootTries.clear();
    visit.healTries = 0;
    visit.wounded = false;
    visit.lastSeen = null;
    visit.searched.clear();
    main = null;
  }
  const minions = npcs.filter((npc) => npc.hitpoints > 0 && fightable(npc) && (boss.healers?.includes(npc.name) || (boss.minions.includes(npc.name)
    && (mode === "private" || (npc.interactingPlayer && npc.interactingIndex === me.index)))));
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
    style && sdk.data.server.protectingPrayer(style),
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
  const refused = sdk.client.read.getChat({ limit: 10 }).findLast((line) => line.text === UNDER_ATTACK);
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

/** Clicks one of the lair's objects, when it is due; false when it is not in view. */
function clickObject(sdk, visit, kind, object, tick, every) {
  const at = objectInView(sdk, object);
  if (at && clickDue(visit, kind, tick, every)) sdk.client.write.interactLoc(at.x, at.y, at.id, object.option);
  return !!at;
}

/** Wakes a boss that lies under water until its pools are disturbed: the first of the pools (`wokenBy`, by NPC id) still there; false when none is. */
function wake(sdk, boss, visit, tick) {
  const pools = sdk.client.read.getNearbyNpcs({ radius: SIGHT });
  const pool = boss.wokenBy.npcs.flatMap((id) => pools.filter((npc) => npc.id === id))[0];
  if (pool && clickDue(visit, `wake ${pool.index}`, tick, WAY_TICKS)) sdk.client.write.interactNpc(pool.index, boss.wokenBy.option);
  return !!pool;
}

/** Minions only one kind of weapon kills: takes it from the bag to hand; true when it clicked. */
function wieldFor(sdk, kind) {
  const isKind = (item) => item.name.toLowerCase().endsWith(` ${kind}`);
  if (sdk.client.read.getEquipment().some(isKind)) return false;
  const item = sdk.client.read.getInventory().find(isKind);
  return !!item && Gear.equip(sdk, item.id);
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
  if (clickDue(visit, "centre", tick, CLICK_AGAIN_TICKS * 2)) sdk.client.write.walk(centre.x, centre.y, true);
}

/** Out of the boss's reach, whether the click that attacks it would walk back into what is still falling. */
function wouldWalkInto(memory, boss, { tick, me, target, main, reach }) {
  return target === main && !Cues.inReach(me, main, boss.size, reach) && Cues.landsNear(memory, me, tick, reach + boss.size);
}

/** The way out: the lair's exit, or for a boss in the open a walk to where the trip came in. An exit too far to see is come nearer to first. */
function clickExit(sdk, boss, visit, me, tick) {
  if (boss.arena && within(boss.arena, me)) {
    clickObject(sdk, visit, "way", boss.arena.way, tick, WAY_TICKS);
    return;
  }
  if (!boss.exit) {
    const { x, y } = boss.entrance.tile;
    if (clickDue(visit, "exit", tick)) sdk.client.write.walk(x, y, true);
    return;
  }
  if (boss.exit.tile && apart(me, boss.exit.tile) > STRIDE_TILES) walkTowards(sdk, visit, me, boss.exit.tile, tick);
  else if (!clickObject(sdk, visit, "exit", boss.exit, tick)) goToCentre(sdk, boss, visit, me, tick);
}

/** Whether an attack is due: another target than the one it faces, or the same with no blow struck for a while. */
function attackDue(sdk, visit, me, target, tick) {
  if (sdk.client.queries.attackDelay(sdk.client.read.self()) > 0 || me.targetIndex !== target.index) visit.struckAt = tick;
  return me.targetIndex !== target.index || (tick - visit.struckAt >= IDLE_TICKS && clickDue(visit, "attack", tick, IDLE_TICKS));
}

/** Whether the game said this visit that the player cannot hurt the boss. */
function refused(sdk, visit) {
  const said = sdk.client.read.getChat({ limit: 10 }).findLast((line) => line.text === SLAYER_TOO_LOW);
  visit.saidBefore ??= said?.serial ?? -1;
  return !!said && said.serial !== visit.saidBefore;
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

/** Why the player should go now, or null: out of food in danger, or too little left to start (another) kill. */
function reasonToLeave({ fighting, looting, hurt, food, minFood, enoughKills, killed = false }) {
  if (hurt && food === 0) return "out of food";
  if (looting) return null;
  if (enoughKills) return "kills done";
  if (killed) return KILLED;
  if (fighting) return null;
  return food < minFood ? "supplies are low" : null;
}

/** Plays one tick in the lair. `random` is the player's luck (tests give their own). */
function turn(ctx, onMap, skill, random = Math.random) {
  const { sdk, state, params, log } = ctx;
  const boss = placed(sdk, onMap);
  const { read, write, queries } = sdk.client;
  const visit = state.visit;
  const tick = read.tick();
  const me = read.getPlayer();
  if (me.hitpoints <= 0) {
    // Dead on the way out is dead, not out.
    visit.leaving = null;
    return;
  }

  Cues.remember(visit.memory, boss, {
    tick, myIndex: me.index, projectiles: read.getProjectiles(), graphics: read.getGraphics(), me,
    pools: boss.pools ? read.getNearbyLocs({ radius: SIGHT }).filter((loc) => boss.pools.includes(loc.id)) : [],
    bodies: boss.animations ? read.getNearbyNpcs({ radius: SIGHT }).filter((npc) => npc.name === boss.npc && npc.hitpoints > 0) : [],
  }, skill, random);
  const { main, minions, attackers } = look(sdk, boss, visit, me, lairOf(boss, params), tick);
  if (visit.killedAt === tick) {
    state.kills += 1;
    state.fruitless = 0;
    log(`Kill ${state.kills}: ${boss.name}`);
  }
  if (main) {
    // A health bar that has faded shows as full: one seen wounded stays wounded.
    visit.wounded = main.hitpoints < main.maxHitpoints || (visit.wounded && visit.mainIndex === main.index);
    visit.mainIndex = main.index;
    visit.lastSeen = { x: main.x, y: main.y };
    visit.searched.clear();
  }
  const fighting = !!main || attackers.length > 0 || minions.length > 0 || visit.memory.attacks.length > 0;
  const { style: own, distance: reach = 1 } = queries.attackReach(read.self());
  const afar = !!main && !Cues.inReach(me, main, boss.size, 1);
  pray(sdk, state, { style: fighting ? Cues.incomingStyle(visit.memory, boss, tick, afar) : null, fighting }, own, skill);

  const eatAt = Math.min(me.maxHitpoints * 0.75, Math.max(boss.safeHitpoints, me.maxHitpoints * skill.eatAtRatio));
  const hurt = me.hitpoints <= eatAt;
  if (hurt) Supplies.eat(sdk);
  const drank = Supplies.curePoison(sdk) || (boss.dragonfire && !visit.leaving && Supplies.antifire(sdk, state, tick)) || (fighting && Supplies.restorePrayer(sdk));
  if (!drank && main && skill.boosts) Supplies.boost(sdk, own);
  const pruning = boss.minionWeapon && minions.length > 0 && !visit.leaving;
  if (pruning ? wieldFor(sdk, boss.minionWeapon) : Supplies.wearAgain(sdk, state.worn)) return;

  const blocked = (tile) => queries.tileBlocked(read.self(), tile);
  const striding = Cues.mustKeepMoving(visit.memory, tick);
  const step = striding
    ? Cues.strideTile(visit.memory, boss, { tick, me, corner: main, blocked })
    : Cues.dodgeTile(visit.memory, boss, { tick, me, corner: main, reach, blocked });
  if (step) {
    write.walk(step.x, step.y, !striding);
    return;
  }

  const looting = !main && !visit.leaving && loot(sdk, boss, visit, me, params.lootValue, tick);
  const awaited = !main && tick - visit.killedAt < LOOT_LANDS_TICKS;
  const why = visit.leaving ?? (refused(sdk, visit) ? CANNOT_HURT : null) ?? (state.fruitless >= FRUITLESS_TICKS ? NO_HARM : null) ?? reasonToLeave({
    // One that is untouched is not a fight yet; one that went out of sight wounded is looked for.
    fighting: visit.wounded && (!!main || !!boss.haunts), looting: looting || awaited, hurt, food: Supplies.foodCount(sdk), minFood: params.minFood,
    killed: !!boss.oneKill && visit.killedAt > -Infinity,
    enoughKills: (params.kills > 0 && state.kills >= params.kills) || beaten(sdk, boss) || (!!boss.quest && (state.kills > 0 || gone(visit, main, tick))),
  });
  if (why) {
    if (!visit.leaving) log(`Leaving: ${why}`);
    visit.leaving = why;
    // Out with its own weapon in hand: the bank would keep one still in the bag.
    if (Supplies.wearAgain(sdk, state.worn)) return;
    clickExit(sdk, boss, visit, me, tick);
    return;
  }
  const target = holder(sdk, visit, main, attackers) ?? minions.sort((a, b) => a.distance - b.distance)[0] ?? main;
  if (looting && !minions.length) return;
  if (boss.minionSpell && minions.length && queries.canCast(read.self(), boss.minionSpell)) {
    if (clickDue(visit, "spell", tick, SPELL_TICKS)) write.spellOnNpc(minions[0].index, boss.minionSpell);
    return;
  }
  if (target === main && main && Cues.isImmune(visit.memory, tick)) {
    // A click on its own tile stops the swings.
    if (me.targetIndex === main.index) write.walk(me.x, me.y, true);
    return;
  }
  if (target && boss.arena && !within(boss.arena, me)) {
    clickObject(sdk, visit, "way", boss.arena.way, tick, WAY_TICKS);
  } else if (!target) {
    healAtLair(sdk, boss, visit, me, tick);
    if (boss.wokenBy && wake(sdk, boss, visit, tick)) countFruitless(state, visit, null);
    if (boss.calledBy) clickObject(sdk, visit, "call", boss.calledBy, tick, CALL_TICKS);
    if (boss.haunts) search(sdk, boss, visit, me, tick);
    else goToCentre(sdk, boss, visit, me, tick);
  } else if (longWayTo(sdk, boss, me, target, reach)) {
    walkTowards(sdk, visit, me, target, tick);
  } else {
    countFruitless(state, visit, target);
    if (attackDue(sdk, visit, me, target, tick) && !wouldWalkInto(visit.memory, boss, { tick, me, target, main, reach })) write.interactNpc(target.index, "Attack");
  }
}

/** Outside: every prayer the fight used goes off. */
const rest = (ctx) => Prayers.allOff(ctx.sdk, ctx.state);

module.exports = { CANNOT_HURT, NO_HARM, KILLED, turn, lairOf, rest, inLair, beaten, newVisit, attackDue, reasonToLeave, wantsLoot, look };
