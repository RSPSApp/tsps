"use strict";

// Bot script: fights a boss as a player does, trip after trip (boss-fighter/). It walks to the lair, fights, prays,
// dodges, eats and loots by what its client shows, leaves when supplies run low, restocks at a bank and goes back.
// What a boss does comes from `sdk.data`; how this script takes it on is a table in boss-fighter/data/. How well the player
// fights is the skill parameter. The gear, the food and what is in the bank are the account's own: a new bot's come from its plan.

const Fight = require("./boss-fighter/Fight.BotScripts");
const Supplies = require("./boss-fighter/Supplies.BotScripts");
const Belongings = require("./boss-fighter/Belongings.BotScripts");
const { LEVEL_IDS, skillOf } = require("./boss-fighter/Skill.BotScripts");

const BOSSES = Object.freeze(Object.fromEntries([
  require("./boss-fighter/data/scurrius.json"),
  require("./boss-fighter/data/chaos-fanatic.json"),
  require("./boss-fighter/data/crazy-archaeologist.json"),
  require("./boss-fighter/data/chaos-elemental.json"),
  require("./boss-fighter/data/king-black-dragon.json"),
  require("./boss-fighter/data/scorpia.json"),
  require("./boss-fighter/data/obor.json"),
  require("./boss-fighter/data/bryophyta.json"),
  require("./boss-fighter/data/sarachnis.json"),
  require("./boss-fighter/data/giant-mole.json"),
  require("./boss-fighter/data/deranged-archaeologist.json"),
  require("./boss-fighter/data/kraken.json"),
  require("./boss-fighter/data/brutus.json"),
  require("./boss-fighter/data/count-draynor.json"),
  require("./boss-fighter/data/elvarg.json"),
  require("./boss-fighter/data/amoxliatl.json"),
  require("./boss-fighter/data/skotizo.json"),
  require("./boss-fighter/data/thermonuclear-smoke-devil.json"),
  require("./boss-fighter/data/shellbane-gryphon.json"),
  require("./boss-fighter/data/vorkath.json"),
  require("./boss-fighter/data/gemstone-crab.json"),
  require("./boss-fighter/data/the-mimic.json"),
  require("./boss-fighter/data/grotesque-guardians.json"),
  require("./boss-fighter/data/royal-titans.json"),
  require("./boss-fighter/data/araxxor.json"),
  require("./boss-fighter/data/cerberus.json"),
  require("./boss-fighter/data/dagannoth-kings.json"),
  require("./boss-fighter/data/phantom-muspah.json"),
  require("./boss-fighter/data/alchemical-hydra.json"),
  require("./boss-fighter/data/abyssal-sire.json"),
  require("./boss-fighter/data/kalphite-queen.json"),
  require("./boss-fighter/data/zulrah.json"),
].map((boss) => [boss.id, boss])));

/** Tiles that count as at the outer door, or as within it; ticks for getting through. */
const OUTER_REACH = 100;
const OUTER_TICKS = 20;
const ENTER_TRIES = 8;
const PRIZE_TICKS = 3;
/** Nearer than this it walks; a teleport takes no longer than so many ticks. */
const TELEPORT_FROM_TILES = 60;
const TELEPORT_TICKS = 10;
/** A bank and a boss can be the whole Wilderness apart. */
const TRAVEL_TICKS = 2000;
const WALK_TRIES = 3;
const WALK_AGAIN_TICKS = 5;
/** How long a player who died waits for its gear to be handed back before the script ends. */
const REGEAR_TICKS = 60;
/** A plan that gears its bot again after a death starts the script anew within this many ticks. */
const RESTART_TICKS = 100;
/** At the bank it eats up to this much of its hitpoints before it packs, for at most this long. */
const MENDED_RATIO = 0.9;
const MEND_TICKS = 40;
const DEATH_MESSAGE = "Oh dear, you are dead!";

const near = (at, tile, tiles) => at.z === tile.z && Math.max(Math.abs(at.x - tile.x), Math.abs(at.y - tile.y)) <= tiles;
const wornNames = (sdk) => sdk.client.read.getEquipment().map((item) => item.name);

function noteDeath({ sdk, state, log }) {
  if (state.diedAt !== null) return;
  state.deaths += 1;
  state.diedAt = sdk.client.read.tick();
  state.lastDeath = state.diedAt;
  log(`Died (${state.deaths})`);
}

/** The serial of the last death the chat tells of. */
const lastDeath = (sdk) => sdk.client.read.getChat({ types: ["game"] }).filter(({ text }) => text === DEATH_MESSAGE).at(-1)?.serial ?? 0;
/** Whether the player died since the last death it dealt with: outside the lair only the chat tells. One in the lair is "come out"'s. */
const diedSince = ({ sdk, state }) => state.visit === null && state.diedAt === null && lastDeath(sdk) > state.deathSeen;

/** Whether it died a moment ago, in this run or the one before, and has not seen to what that left behind. */
const justDied = (state, tick) => Number.isInteger(state.lastDeath) && tick - state.lastDeath <= RESTART_TICKS;

/** What a player keeps an eye on wherever it is: dying, poison and hitpoints. The fight has its own (Fight.turn). */
function lookAfter(ctx) {
  const { sdk, params } = ctx;
  const me = sdk.client.read.getPlayer();
  if (me.hitpoints <= 0) noteDeath(ctx);
  else if (!Supplies.curePoison(sdk) && me.hitpoints <= me.maxHitpoints * skillOf(params).eatAtRatio) Supplies.eat(sdk);
}

/** At the bank, eats what is left of the last trip before it is put away (the bank's own food is Supplies.restock's). */
async function mend({ sdk }) {
  for (let tick = 0; tick < MEND_TICKS; tick++) {
    const { hitpoints, maxHitpoints } = sdk.client.read.getPlayer();
    if (hitpoints >= maxHitpoints * MENDED_RATIO || Supplies.foodCount(sdk) === 0) break;
    Supplies.eat(sdk);
    await sdk.client.actions.waitForTicks(1);
  }
}

/** Walks there, looking after itself on the way. A death ends the walk: the task after it is "after a death". */
async function walkTo(ctx, tile, tolerance, what) {
  const { actions } = ctx.sdk.client;
  let walked = null;
  // Climbing out of a lair can hold the player a moment longer than the walk waits: it sets out again.
  for (let tries = 0; tries < WALK_TRIES && !walked?.success && ctx.state.diedAt === null; tries++) {
    if (tries) await actions.waitForTicks(WALK_AGAIN_TICKS);
    walked = null;
    const walk = actions.walkTo(tile.x, tile.y, tolerance, { z: tile.z, timeoutTicks: TRAVEL_TICKS }).then(
      (result) => { walked = result; },
      (error) => { walked = { success: false, message: error.message }; },
    );
    while (!walked) {
      lookAfter(ctx);
      await actions.waitForTicks(1);
    }
    await walk;
  }
  if (!walked.success && ctx.state.diedAt === null) throw new Error(`Could not reach ${what}: ${walked.message}`);
}

/** To the lair's entrance: first through its outer door, where it has one no route goes through (someone there turns the unprepared away). */
async function travel(ctx, boss) {
  const { read, write, actions } = ctx.sdk.client;
  const { outer, tile } = boss.entrance;
  const through = () => !near(read.getPlayer(), outer.tile, OUTER_REACH) && near(read.getPlayer(), outer.to, OUTER_REACH);
  if (outer && !near(read.getPlayer(), tile, OUTER_REACH)) {
    await walkTo(ctx, outer.tile, 2, `the way to ${boss.name}`);
    if (ctx.state.diedAt !== null) return;
    const door = read.findNearbyLoc(outer.object, { option: outer.option });
    if (door) write.interactLoc(door.x, door.y, door.id, outer.option);
    await actions.waitForCondition(through, OUTER_TICKS).catch(() => { throw new Error(`Was not let through to ${boss.name}`); });
  }
  await walkTo(ctx, tile, 2, `${boss.name}'s lair`);
}

/** From far off, uses the teleport it carries that leads to the lair (`teleport`). */
async function teleportThere({ sdk }, { teleport }) {
  const { read, write, actions } = sdk.client;
  const item = teleport && read.getInventory().find((held) => held.name === teleport.item);
  if (!item || near(read.getPlayer(), teleport.tile, TELEPORT_FROM_TILES)) return;
  write.useItem(item.slot, teleport.option);
  for (let waited = 0; waited < TELEPORT_TICKS && !near(read.getPlayer(), teleport.tile, TELEPORT_FROM_TILES); waited++) await actions.waitForTicks(1);
}

/** Goes in by the lair's entrance, answering its question; to a boss in the open it just walks up. */
async function enter(ctx, boss) {
  const { sdk, params, state, log } = ctx;
  const { read, write, queries, actions } = sdk.client;
  const { entrance } = boss;
  if (!entrance.object && !entrance.item) {
    await walkTo(ctx, entrance.inside, 1, boss.name);
    return undefined;
  }
  const option = entrance.options[Fight.lairOf(boss, params)];
  if (entrance.item) await walkTo(ctx, entrance.tile, 0, `the way in to ${boss.name}`);
  for (let attempt = 0; attempt < ENTER_TRIES; attempt++) {
    // An entrance used with an item is used where the player stands: a spade on a mole hill.
    const item = entrance.item && read.getInventory().find((held) => held.name === entrance.item);
    const way = entrance.object && read.findNearbyLoc(entrance.object, entrance.item ? {} : { option });
    if (item && way) write.useItemOnLoc(item.slot, way.x, way.y, way.id);
    else if (item) write.useItem(item.slot, option);
    // A lever someone just pulled has no options until it is up again.
    else if (way && !entrance.item) write.interactLoc(way.x, way.y, way.id, option);
    for (let waited = 0; waited < 10; waited++) {
      await actions.waitForTicks(1);
      lookAfter(ctx);
      if (state.diedAt !== null) return undefined;
      if (Fight.inLair(sdk, boss)) {
        state.visit = Fight.newVisit();
        return undefined;
      }
      if (queries.getWarning()?.question) await actions.answerWarning(true);
      const dialog = read.getDialog();
      if (dialog?.options?.includes(entrance.confirm)) write.clickDialog(dialog.options.indexOf(entrance.confirm));
      else if (dialog && !dialog.options?.length) write.continueDialog();
    }
  }
  log(`Could not get into ${boss.name}'s lair after ${ENTER_TRIES} tries`);
  return "stop";
}

/** Opens what a beaten boss's reward is in (`prize`): the item that let the player in, once it is out again. */
async function takePrize({ sdk }, { prize }) {
  const held = prize && sdk.client.read.getInventory().find((item) => item.name === prize.item);
  if (!held) return;
  sdk.client.write.useItem(held.slot, prize.option);
  await sdk.client.actions.waitForTicks(PRIZE_TICKS);
  await sdk.client.actions.closeInterface?.();
}

/**
 * A boss as the script plays it: what `sdk.data` knows about it (its size and fire, its attacks, its lair), and over that the
 * script's own table: when it eats, what it always picks up, which minions it leaves alone (`leaves`) and the food it keeps for
 * the way home (`keepFood`).
 */
function bossTable(data, id) {
  const table = BOSSES[id];
  const monster = data.db.monsters({ npc: table.npc })[0];
  if (!monster) throw new Error(`sdk.data.db.monsters does not know ${table.npc}`);
  const fight = data.server.bossFight(table.npc);
  if (!fight) throw new Error(`sdk.data.server.bossFight does not know ${table.npc}`);
  const boss = { ...fight, ...table, size: monster.size, dragonfire: monster.attackTypes.includes("dragonfire") };
  if (boss.lairs) boss.entrance = { ...boss.entrance, inside: boss.entrance.tile };
  return { ...boss, floor: boss.floor ?? boss.lair, minions: boss.minions.filter((name) => !table.leaves?.includes(name)) };
}
/** The boss in the room the player goes to now: one with several alike (`rooms`) has a lair, a way in and a way out for each. */
function bossOf({ state }) {
  const { boss } = state;
  const room = boss.rooms?.[state.room % boss.rooms.length];
  if (!room) return boss;
  return { ...boss, ...room, arena: boss.arena && { ...boss.arena, ...room.floor }, entrance: { ...boss.entrance, ...room.entrance }, exit: (boss.exit || room.exit) && { ...boss.exit, ...room.exit } };
}

const bossFighter = {
  id: "boss_fighter",
  name: "Boss fighter",
  description: "Fights a boss trip after trip: prays, dodges, eats and loots by what it sees, leaves when supplies run low, restocks at a bank and goes back.",
  members: true,
  params: {
    boss: { type: "choice", label: "Boss", choices: Object.keys(BOSSES), default: "scurrius" },
    lair: { type: "choice", label: "Lair (private only where the boss has one)", choices: ["private", "public"], default: "private" },
    skill: { type: "choice", label: "Skill", choices: [...LEVEL_IDS], default: "average" },
    reactionTicks: { type: "number", label: "Slowest reaction in ticks; empty for the skill's", min: 0, max: 10 },
    mistakePercent: { type: "number", label: "Chance (percent) it misses a cue; empty for the skill's", min: 0, max: 100 },
    kills: { type: "number", label: "Kills to get (0 = forever)", default: 0, min: 0 },
    minFood: { type: "number", label: "Leave between kills with less food than this", default: 4, min: 1, max: 28 },
    lootValue: { type: "number", label: "Least value (coins) of loot to pick up", default: 1000, min: 0 },
    restock: { type: "boolean", label: "Restock at a bank and go back; off ends after one trip", default: true },
  },
  onStart(ctx) {
    const { sdk, state } = ctx;
    state.boss = bossTable(sdk.data, ctx.params.boss);
    // Started inside one of several rooms, that is the one.
    state.room = Math.max(0, state.boss.rooms?.findIndex((room) => Fight.inLair(sdk, { ...state.boss, ...room, exit: null })) ?? 0) || (state.room ?? 0);
    // The trip's list is what the player carries as it starts. Once it has been in the lair that is used up in part, so until a
    // restock is done a new start keeps the list, unless the player brought other food, or more.
    const food = Supplies.foodCount(sdk);
    const sameTrip = !!state.packed && state.partUsed && food <= state.packedFood && Supplies.foodIsFrom(sdk, state.packed);
    if (!sameTrip) {
      state.packed = Supplies.packed(sdk);
      state.packedFood = food;
      state.partUsed = false;
    }
    // A restock broken off is finished first.
    const brokenOff = sameTrip && state.needsRestock && food < state.packedFood;
    const worn = wornNames(sdk);
    const regeared = justDied(state, sdk.client.read.tick()) && state.worn.every((name) => worn.includes(name));
    state.worn = worn;
    const ammo = Supplies.wornAmmo(sdk);
    if (!state.ammo || !Supplies.ammoLow(sdk, state.ammo)) state.ammo = ammo;
    state.kills = 0;
    state.fruitless = 0;
    state.deaths = 0;
    state.diedAt = null;
    state.deathSeen = lastDeath(sdk);
    state.needsRestock = brokenOff || food < Math.min(ctx.params.minFood, state.packedFood);
    state.belongings = regeared && bossOf(ctx).retrieval ? "discard" : null;
    state.visit = Fight.inLair(sdk, bossOf(ctx)) ? Fight.newVisit() : null;
  },
  tasks: [
    { name: "died on the way", when: diedSince, run: noteDeath },
    {
      name: "check supplies",
      when: ({ state }) => state.packedFood === 0 || !state.worn.length,
      run({ log }) {
        log("Set out with your gear on and your food and potions in the inventory; the script packs the same again from the bank");
        return "stop";
      },
    },
    {
      name: "fight",
      when: (ctx) => Fight.inLair(ctx.sdk, bossOf(ctx)) && !(bossOf(ctx).lairs && (ctx.state.visit?.leaving || ctx.state.needsRestock)),
      async run(ctx) {
        ctx.state.visit ??= Fight.newVisit();
        if (ctx.sdk.client.read.getPlayer().hitpoints <= 0) noteDeath(ctx);
        ctx.state.partUsed = true;
        Fight.turn(ctx, bossOf(ctx), skillOf(ctx.params));
        await ctx.sdk.client.actions.waitForTicks(1);
      },
    },
    {
      name: "come out",
      when: ({ state }) => state.visit !== null,
      async run(ctx) {
        const { leaving, killedAt } = ctx.state.visit;
        ctx.state.visit = null;
        Fight.rest(ctx);
        // A lair with a way out is only left by it or by dying; in the open the player can also stray.
        if (!leaving && bossOf(ctx).exit) noteDeath(ctx);
        if (!leaving || ctx.state.diedAt !== null) return undefined;
        if (killedAt > -Infinity) await takePrize(ctx, bossOf(ctx));
        if (leaving === Fight.TAKEN) ctx.state.room += 1;
        if (leaving === "kills done" || [Fight.CANNOT_HURT, Fight.NO_HARM, Fight.NOT_ITS_TASK].includes(leaving) || !ctx.params.restock) return "stop";
        // Its one kill made, it goes straight back in while it has the food and the thing that lets it in.
        const { sdk, params } = ctx;
        const { item } = bossOf(ctx).entrance;
        const ready = Supplies.foodCount(sdk) >= params.minFood && (!item || sdk.client.read.getInventory().some((held) => held.name === item));
        ctx.state.needsRestock = ![Fight.KILLED, Fight.TAKEN].includes(leaving) || !ready;
        await ctx.sdk.client.actions.waitForTicks(1);
        return undefined;
      },
    },
    {
      name: "already beaten",
      when: (ctx) => Fight.beaten(ctx.sdk, bossOf(ctx)),
      run(ctx) {
        ctx.log(`${bossOf(ctx).name} is beaten for good: ${bossOf(ctx).quest} is complete`);
        return "stop";
      },
    },
    {
      name: "after a death",
      when: ({ state }) => state.diedAt !== null,
      async run(ctx) {
        const { sdk, state, log } = ctx;
        const worn = wornNames(sdk);
        // Until the respawn it still wears what it is about to lose.
        if (sdk.client.read.getPlayer().hitpoints > 0 && state.worn.every((name) => worn.includes(name))) {
          state.diedAt = null;
          state.deathSeen = lastDeath(sdk);
          state.needsRestock = Supplies.foodCount(sdk) < state.packedFood;
          state.belongings = bossOf(ctx).retrieval ? "discard" : null;
          return undefined;
        }
        if (sdk.client.read.tick() - state.diedAt > REGEAR_TICKS) {
          if (bossOf(ctx).retrieval) {
            state.diedAt = null;
            state.deathSeen = lastDeath(sdk);
            state.belongings = "collect";
            return undefined;
          }
          log("Its gear is gone: fetch it from the grave, then start the script again");
          return "stop";
        }
        await sdk.client.actions.waitForTicks(1);
        return undefined;
      },
    },
    {
      name: "belongings",
      when: ({ state }) => state.belongings !== null,
      async run(ctx) {
        const { sdk, state, log } = ctx;
        const { retrieval, name } = bossOf(ctx);
        await walkTo(ctx, retrieval.tile, 2, `what it left at ${name}`);
        if (state.diedAt !== null) return undefined;
        const { belongings } = state;
        state.belongings = null;
        state.lastDeath = null;
        if (belongings === "discard") {
          await Belongings.discard(sdk, retrieval);
          return undefined;
        }
        if (!await Belongings.collect(sdk, retrieval, state.worn)) {
          log("Could not get its gear back; is there enough in the bank for the fee?");
          return "stop";
        }
        log("Got its gear back");
        state.needsRestock = true;
        return undefined;
      },
    },
    {
      name: "restock",
      when: ({ state }) => state.needsRestock,
      async run(ctx) {
        const { sdk, state, log } = ctx;
        await walkTo(ctx, bossOf(ctx).bank, 1, "the bank");
        if (state.diedAt !== null) return undefined;
        await mend(ctx);
        const short = await Supplies.restock(sdk, state.packed, state.ammo);
        if (short.length) log(`The bank ran short of ${short.join(", ")}`);
        if (Supplies.foodCount(sdk) < ctx.params.minFood) {
          log("Not enough food for another trip; stopping");
          return "stop";
        }
        state.needsRestock = false;
        state.partUsed = false;
        return undefined;
      },
    },
    {
      name: "travel",
      when: (ctx) => !near(ctx.sdk.client.read.getPlayer(), bossOf(ctx).entrance.tile, 4),
      async run(ctx) {
        await teleportThere(ctx, bossOf(ctx));
        await travel(ctx, bossOf(ctx));
      },
    },
    { name: "go in", run: (ctx) => enter(ctx, bossOf(ctx)) },
  ],
  onStop(ctx) {
    try {
      Fight.rest(ctx);
    } catch {
      // Logged out: nothing to turn off.
    }
  },
};

module.exports = { script: bossFighter, BOSSES, bossTable };
