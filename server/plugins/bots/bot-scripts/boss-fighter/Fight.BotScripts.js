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
const LOOT_TRIES = 6;
const HEAL_BELOW_RATIO = 0.75;
const HEAL_TRIES = 5;
const CENTRE_TILES = 6;
/** Climbing in or out of the arena, and a boss that was called coming up, take this long before a click is made again. */
const WAY_TICKS = 6;
const CALL_TICKS = 25;
const UNDER_ATTACK = "I'm already under attack.";
const BAG_SLOTS = 28;

function within(bounds, at) {
  return at.z === (bounds.z ?? at.z) && at.x >= bounds.minX && at.x <= bounds.maxX && at.y >= bounds.minY && at.y <= bounds.maxY;
}
/** The lair a run plays in: the one asked for where the boss has it, else the one everybody shares. */
const lairOf = (boss, params) => (boss.entrance.options?.[params.lair] ? params.lair : "public");
const inLair = (sdk, boss) => within(boss.lair, sdk.client.read.getPlayer());

/** What the script remembers of this visit; a fresh one each time it goes in. */
function newVisit() {
  return { memory: Cues.newMemory(), deadIndex: null, killedAt: -Infinity, leaving: null, refusal: null, heldBy: null, clicked: {}, lootTries: new Map(), healTries: 0, wounded: false, mainIndex: null };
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
  let main = npcs.find((npc) => npc.name === boss.npc && npc.index !== visit.deadIndex) ?? null;
  if (main && main.hitpoints <= 0) {
    visit.deadIndex = main.index;
    visit.killedAt = tick;
    visit.lootTries.clear();
    visit.healTries = 0;
    visit.wounded = false;
    main = null;
  }
  const minions = npcs.filter((npc) => npc.hitpoints > 0 && (boss.healers?.includes(npc.name) || (boss.minions.includes(npc.name)
    && (mode === "private" || (npc.interactingPlayer && npc.interactingIndex === me.index)))));
  const attackers = npcs.filter((npc) => npc.hitpoints > 0 && npc !== body && npc.interactingPlayer && npc.interactingIndex === me.index);
  return { main, minions, attackers };
}

/** Protects against `style` (null: nothing) and keeps the offensive prayer for its own style with it. */
function pray(sdk, state, style, own, skill) {
  const P = sdk.data.server.prayers;
  const me = sdk.client.read.self();
  const canUse = (id) => Prayers.isOn(sdk, state, id) || sdk.client.queries.canPray(me, id);
  const offensive = { melee: [P.PIETY, P.CHIVALRY, P.ULTIMATE_STRENGTH], ranged: [P.RIGOUR, P.EAGLE_EYE, P.HAWK_EYE], magic: [P.AUGURY, P.MYSTIC_MIGHT, P.MYSTIC_LORE] };
  const wanted = [
    style && sdk.data.server.protectingPrayer(style),
    style && skill.offensivePrayer ? (offensive[own] ?? []).find(canUse) : null,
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

/** Clicks one of the lair's objects, when it is due; false when it is not in view. */
function clickObject(sdk, visit, kind, { object, option }, tick, every) {
  const at = sdk.client.read.findNearbyLoc(object, { radius: SIGHT, option });
  if (at && clickDue(visit, kind, tick, every)) sdk.client.write.interactLoc(at.x, at.y, at.id, option);
  return !!at;
}

/** Minions only one kind of weapon kills: takes it from the bag to hand; true when it clicked. */
function wieldFor(sdk, kind) {
  const isKind = (item) => item.name.toLowerCase().endsWith(` ${kind}`);
  if (sdk.client.read.getEquipment().some(isKind)) return false;
  const item = sdk.client.read.getInventory().find(isKind);
  return !!item && Gear.equip(sdk, item.id);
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
  if (!clickObject(sdk, visit, "exit", boss.exit, tick)) goToCentre(sdk, boss, visit, me, tick);
}

/** Why the player should go now, or null: out of food in danger, or too little left to start (another) kill. */
function reasonToLeave({ fighting, looting, hurt, food, minFood, enoughKills }) {
  if (hurt && food === 0) return "out of food";
  if (looting) return null;
  if (enoughKills) return "kills done";
  if (fighting) return null;
  return food < minFood ? "supplies are low" : null;
}

/** Plays one tick in the lair. `random` is the player's luck (tests give their own). */
function turn(ctx, boss, skill, random = Math.random) {
  const { sdk, state, params, log } = ctx;
  const { read, write, queries } = sdk.client;
  const visit = state.visit;
  const tick = read.tick();
  const me = read.getPlayer();
  if (me.hitpoints <= 0) {
    // Dead on the way out is dead, not out.
    visit.leaving = null;
    return;
  }

  Cues.remember(visit.memory, boss, { tick, myIndex: me.index, projectiles: read.getProjectiles(), graphics: read.getGraphics() }, skill, random);
  const { main, minions, attackers } = look(sdk, boss, visit, me, lairOf(boss, params), tick);
  if (visit.killedAt === tick) {
    state.kills += 1;
    log(`Kill ${state.kills}: ${boss.name}`);
  }
  if (main) {
    // A health bar that has faded shows as full: one seen wounded stays wounded.
    visit.wounded = main.hitpoints < main.maxHitpoints || (visit.wounded && visit.mainIndex === main.index);
    visit.mainIndex = main.index;
  }
  const fighting = !!main || attackers.length > 0 || minions.length > 0 || visit.memory.attacks.length > 0;
  const own = Gear.styleOf(sdk, read.self()) ?? "melee";
  pray(sdk, state, fighting ? Cues.incomingStyle(visit.memory, boss, tick) : null, own, skill);

  const eatAt = Math.min(me.maxHitpoints * 0.75, Math.max(boss.safeHitpoints, me.maxHitpoints * skill.eatAtRatio));
  const hurt = me.hitpoints <= eatAt;
  if (hurt) Supplies.eat(sdk);
  const drank = Supplies.curePoison(sdk) || (boss.dragonfire && !visit.leaving && Supplies.antifire(sdk, state, tick)) || (fighting && Supplies.restorePrayer(sdk));
  if (!drank && main && skill.boosts) Supplies.boost(sdk, own);
  const pruning = boss.minionWeapon && minions.length > 0 && !visit.leaving;
  if (pruning ? wieldFor(sdk, boss.minionWeapon) : Supplies.wearAgain(sdk, state.worn)) return;

  const reach = queries.attackReach(read.self()).distance ?? 1;
  const step = Cues.dodgeTile(visit.memory, boss, {
    tick, me, corner: main, reach,
    blocked: (tile) => queries.tileBlocked(read.self(), tile),
  });
  if (step) {
    write.walk(step.x, step.y, true);
    return;
  }

  const looting = !main && !visit.leaving && loot(sdk, boss, visit, me, params.lootValue, tick);
  const why = visit.leaving ?? reasonToLeave({
    // One that is untouched is not a fight yet: some are up again before the player could have left.
    fighting: !!main && visit.wounded, looting, hurt, food: Supplies.foodCount(sdk), minFood: params.minFood,
    enoughKills: params.kills > 0 && state.kills >= params.kills,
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
  if (target && boss.arena && !within(boss.arena, me)) {
    clickObject(sdk, visit, "way", boss.arena.way, tick, WAY_TICKS);
  } else if (!target) {
    healAtLair(sdk, boss, visit, me, tick);
    if (boss.calledBy) clickObject(sdk, visit, "call", boss.calledBy, tick, CALL_TICKS);
    goToCentre(sdk, boss, visit, me, tick);
  } else if (me.targetIndex !== target.index && !wouldWalkInto(visit.memory, boss, { tick, me, target, main, reach })) write.interactNpc(target.index, "Attack");
}

/** Outside: every prayer the fight used goes off. */
const rest = (ctx) => Prayers.allOff(ctx.sdk, ctx.state);

module.exports = { turn, lairOf, rest, inLair, newVisit, reasonToLeave, wantsLoot, look };
