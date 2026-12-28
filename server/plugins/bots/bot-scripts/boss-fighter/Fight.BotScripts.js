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
const BAG_SLOTS = 28;

function within(bounds, at) {
  return at.z === (bounds.z ?? at.z) && at.x >= bounds.minX && at.x <= bounds.maxX && at.y >= bounds.minY && at.y <= bounds.maxY;
}
const inLair = (sdk, boss) => within(boss.lair, sdk.client.read.getPlayer());

/** What the script remembers of this visit; a fresh one each time it goes in. */
function newVisit() {
  return { memory: Cues.newMemory(), deadIndex: null, killedAt: -Infinity, leaving: null, clicked: {}, lootTries: new Map(), healTries: 0 };
}

/** Whether a click of this kind may be made now (not again until it has had time to work). */
function clickDue(visit, kind, tick, every = CLICK_AGAIN_TICKS) {
  if (tick - (visit.clicked[kind] ?? -Infinity) < every) return false;
  visit.clicked[kind] = tick;
  return true;
}

/** The boss and its minions in view. A bar that emptied marks the body until it is gone. */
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
    main = null;
  }
  const minions = npcs.filter((npc) => boss.minions.includes(npc.name) && npc.hitpoints > 0
    && (mode === "private" || (npc.interactingPlayer && npc.interactingIndex === me.index)));
  return { main, minions };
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

function clickExit(sdk, boss, visit, tick) {
  const way = sdk.client.read.findNearbyLoc(boss.exit.object, { radius: SIGHT, option: boss.exit.option });
  if (way && clickDue(visit, "exit", tick)) sdk.client.write.interactLoc(way.x, way.y, way.id, boss.exit.option);
}

/** Why the player should go now, or null: out of food in danger, or too little left to start another kill. */
function reasonToLeave({ fighting, looting, hurt, food, minFood, enoughKills }) {
  if (hurt && food === 0) return "out of food";
  if (fighting || looting) return null;
  if (enoughKills) return "kills done";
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
  const { main, minions } = look(sdk, boss, visit, me, params.lair, tick);
  if (visit.killedAt === tick) {
    state.kills += 1;
    log(`Kill ${state.kills}: ${boss.name}`);
  }
  const fighting = !!main || minions.length > 0 || visit.memory.attacks.length > 0;
  const own = Gear.styleOf(sdk, read.self()) ?? "melee";
  pray(sdk, state, fighting ? Cues.incomingStyle(visit.memory, boss, tick) : null, own, skill);

  const eatAt = Math.min(me.maxHitpoints * 0.75, Math.max(boss.safeHitpoints, me.maxHitpoints * skill.eatAtRatio));
  const hurt = me.hitpoints <= eatAt;
  if (hurt) Supplies.eat(sdk);
  if (fighting && !Supplies.restorePrayer(sdk) && main && skill.boosts) Supplies.boost(sdk, own);

  const step = Cues.dodgeTile(visit.memory, boss, {
    tick, me, corner: main, reach: queries.attackReach(read.self()).distance ?? 1,
    blocked: (tile) => queries.tileBlocked(read.self(), tile),
  });
  if (step) {
    write.walk(step.x, step.y, true);
    return;
  }

  const looting = !main && !visit.leaving && loot(sdk, boss, visit, me, params.lootValue, tick);
  const why = visit.leaving ?? reasonToLeave({
    fighting: !!main, looting, hurt, food: Supplies.foodCount(sdk), minFood: params.minFood,
    enoughKills: params.kills > 0 && state.kills >= params.kills,
  });
  if (why) {
    if (!visit.leaving) log(`Leaving: ${why}`);
    visit.leaving = why;
    clickExit(sdk, boss, visit, tick);
    return;
  }
  const target = minions.sort((a, b) => a.distance - b.distance)[0] ?? main;
  if (looting && !minions.length) return;
  if (!target) healAtLair(sdk, boss, visit, me, tick);
  else if (me.targetIndex !== target.index) write.interactNpc(target.index, "Attack");
}

/** Outside: every prayer the fight used goes off. */
const rest = (ctx) => Prayers.allOff(ctx.sdk, ctx.state);

module.exports = { turn, rest, inLair, newVisit, reasonToLeave, wantsLoot, look };
