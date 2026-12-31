"use strict";

// Bot script: fights a boss as a player does, trip after trip (boss-fighter/). It walks to the lair, fights, prays,
// dodges, eats and loots by what its client shows, leaves when supplies run low, restocks at a bank and goes back.
// What a boss does comes from `sdk.data`; how this script takes it on is a table in boss-fighter/data/. How well the player
// fights is the skill parameter. The gear, the food and what is in the bank are the account's own: a new bot's come from its plan.

const Fight = require("./boss-fighter/Fight.BotScripts");
const Moons = require("./boss-fighter/Moons.BotScripts");
const Colosseum = require("./boss-fighter/Colosseum.BotScripts");
const Coven = require("./boss-fighter/Coven.BotScripts");
const Delve = require("./boss-fighter/Delve.BotScripts");
const Dream = require("./boss-fighter/Dream.BotScripts");
const Pact = require("./boss-fighter/Pact.BotScripts");
const Brew = require("./boss-fighter/Brew.BotScripts");
const Tephra = require("./boss-fighter/Tephra.BotScripts");
const Archive = require("./boss-fighter/Archive.BotScripts");
const Theatre = require("./boss-fighter/Theatre.BotScripts");
const Tombs = require("./boss-fighter/Tombs.BotScripts");
const Chambers = require("./boss-fighter/Chambers.BotScripts");
const Waves = require("./boss-fighter/Waves.BotScripts");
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
  require("./boss-fighter/data/callisto.json"),
  require("./boss-fighter/data/venenatis.json"),
  require("./boss-fighter/data/vet-ion.json"),
  require("./boss-fighter/data/corporeal-beast.json"),
  require("./boss-fighter/data/general-graardor.json"),
  require("./boss-fighter/data/kree-arra.json"),
  require("./boss-fighter/data/commander-zilyana.json"),
  require("./boss-fighter/data/kril-tsutsaroth.json"),
  require("./boss-fighter/data/hueycoatl.json"),
  require("./boss-fighter/data/moons-of-peril.json"),
  require("./boss-fighter/data/mad-angel.json"),
  require("./boss-fighter/data/maggot-king.json"),
  require("./boss-fighter/data/hespori.json"),
  require("./boss-fighter/data/revenant-maledictus.json"),
  require("./boss-fighter/data/zalcano.json"),
  require("./boss-fighter/data/tztok-jad.json"),
  require("./boss-fighter/data/jaltok-jad.json"),
  require("./boss-fighter/data/tzkal-zuk.json"),
  require("./boss-fighter/data/sol-heredit.json"),
  require("./boss-fighter/data/doom-of-mokhaiotl.json"),
  require("./boss-fighter/data/vardorvis.json"),
  require("./boss-fighter/data/duke-sucellus.json"),
  require("./boss-fighter/data/leviathan.json"),
  require("./boss-fighter/data/the-whisperer.json"),
  require("./boss-fighter/data/nex.json"),
  require("./boss-fighter/data/the-nightmare.json"),
  require("./boss-fighter/data/yama.json"),
  require("./boss-fighter/data/theatre-of-blood.json"),
  require("./boss-fighter/data/the-fractured-archive.json"),
  require("./boss-fighter/data/tombs-of-amascut.json"),
  require("./boss-fighter/data/chambers-of-xeric.json"),
].map((boss) => [boss.id, boss])));

/** Tiles that count as at the outer door, or as within it; ticks for getting through. */
const OUTER_REACH = 100;
const OUTER_TICKS = 20;
const ENTER_TRIES = 8;
const MEET_TICKS = 100;
const MEET_AGAIN_TICKS = 10;
const PRIZE_TICKS = 3;
/** From the click on a reward chest to its lid being up. */
const CHEST_TICKS = 5;
/** How long it stands open before it can be opened again, and how often it is (something left in it, a click that was lost). */
const CHEST_SHUTS_TICKS = 10;
const CHEST_TRIES = 4;
/** Nearer than this it walks; a teleport takes no longer than so many ticks. */
const TELEPORT_FROM_TILES = 60;
const TELEPORT_TICKS = 20;
const TELEPORT_AGAIN_TICKS = 5;
/** A bank and a boss can be the whole Wilderness apart. */
const TRAVEL_TICKS = 2000;
const WALK_TRIES = 3;
const WALK_AGAIN_TICKS = 5;
/** How long it may take to change into what the way there or the fight asks for, and to drink for it. */
const DRESS_TICKS = 20;
/** The least prayer it goes in with, while it has something to drink. */
const READY_PRAYER_RATIO = 0.6;
/** With less than this it eats before it goes in. */
const READY_HITPOINTS_RATIO = 0.75;
/** How long a team waits at the way in for the last of it, and how near they stand. */
const GATHER_TICKS = 500;
const GATHER_TILES = 8;
/** So many such waits before it gives the team up. */
const GATHER_WAITS = 3;
/** Whoever it saw by the way in so lately is still about, or has gone in. */
const SEEN_TICKS = 40;
/** A lair no farther than this from its way in is one whose players it can see from there. */
const LAIR_SEEN_TILES = 100;
/** How long it waits for a fight that others are at. */
const BUSY_TICKS = 2000;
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
  if (params.party > 1 && near(me, bossOf(ctx).entrance.tile, GATHER_TILES * 2)) teamHere(ctx); // who goes in ahead of it is seen going
  if (me.hitpoints <= 0) noteDeath(ctx);
  else if (!Supplies.curePoison(sdk) && me.hitpoints <= me.maxHitpoints * skillOf(params).eatAtRatio) Supplies.eat(sdk);
}

/** Eats from the bag until it is well: at the bank what is left of the last trip, before it is put away (the bank's own food is Supplies.restock's). */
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
  const { actions, queries, write } = ctx.sdk.client;
  let walked = null;
  // walkTo leaves it to its caller to say yes to a warning on the way into the Wilderness (Ferox Enclave's barrier): it is where this one is going.
  const stopOnQuestion = !!ctx.state.boss?.wilderness || queries.wildernessLevelAt(tile.x, tile.y) > 0;
  // Climbing out of a lair can hold the player a moment longer than the walk waits: it sets out again.
  for (let tries = 0; tries < WALK_TRIES && !walked?.success && ctx.state.diedAt === null; tries++) {
    if (tries) {
      // Some ways ask for hitpoints it may have lost on the road (the God Wars ice bridge: 70).
      await mend(ctx);
      await actions.waitForTicks(WALK_AGAIN_TICKS);
    }
    walked = null;
    const walk = actions.walkTo(tile.x, tile.y, tolerance, { z: tile.z, timeoutTicks: TRAVEL_TICKS, stopOnQuestion, teleports: !!ctx.state.boss?.bySpell }).then(
      (result) => { walked = result; },
      (error) => { walked = { success: false, message: error.message }; },
    );
    while (!walked) {
      lookAfter(ctx);
      await actions.waitForTicks(1);
    }
    await walk;
    const yes = walked.reason === "dialogue" ? walked.dialog?.options?.findIndex((option) => option.startsWith("Yes")) ?? -1 : -1;
    if (yes >= 0) write.clickDialog(yes);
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
  let picked = false;
  for (let waited = 0; waited < TELEPORT_TICKS && !near(read.getPlayer(), teleport.tile, TELEPORT_FROM_TILES); waited++) {
    // A click right after a login may do nothing. One that did leaves a menu, or uses up what it was on.
    const [now] = read.getInventory().filter((held) => held.slot === item.slot);
    if (!picked && waited % TELEPORT_AGAIN_TICKS === 0 && now?.name === item.name && now.amount === item.amount) write.useItem(item.slot, teleport.option);
    picked = Fight.pickTeleport({ client: { read, write } }, { teleport }) || picked;
    await actions.waitForTicks(1);
  }
}

/** Asks whoever lets people in; one it has not met yet only talks at first (`greeting`). */
function askIn({ client: { read, write } }, { npc, greeting }, option) {
  const host = read.findNearbyNpc(npc, { option }) ?? read.findNearbyNpc(npc, { option: greeting });
  if (host) write.interactNpc(host.index, host.options.includes(option) ? option : greeting);
}

/** On the open menu of what there is to go into (`menu`), picks the last row the player may enter; true when it clicked one. */
function pickFrom({ client: { read, write } }, menu) {
  if (!read.isInterfaceOpen(menu.interface)) return false;
  const texts = read.getWidgetScripts().findLast(({ scriptId }) => scriptId === menu.script)?.args.filter((arg) => typeof arg === "string") ?? [];
  const row = (texts.find((text) => text.includes("|"))?.split("|") ?? []).findLastIndex((text) => text.endsWith(menu.rows) && !text.startsWith(menu.closed) && !menu.leaves?.some((name) => text.includes(name)));
  if (row < 0) return false;
  write.clickComponentWithOption((menu.interface << 16) | menu.child, 1, row);
  return true;
}

/** Has the talk whoever is by the way in wants first (`host`): until its varbit says they have met, the way is shut. */
async function meet({ sdk }, { npc, option, met }) {
  const { read, write, actions } = sdk.client;
  for (let tick = 0; tick < MEET_TICKS && !read.getVarbit(met); tick++) {
    if (read.getDialog()) write.continueDialog();
    else if (tick % MEET_AGAIN_TICKS === 0) askIn(sdk, { npc, greeting: option }, option);
    await actions.waitForTicks(1);
  }
}

/** Goes in by the lair's entrance, answering its question; to a boss in the open it just walks up. */
async function enter(ctx, boss) {
  const { sdk, params, state, log } = ctx;
  const { read, write, queries, actions } = sdk.client;
  const { entrance } = boss;
  if (!entrance.object && !entrance.item && !entrance.npc && !entrance.step) {
    await walkTo(ctx, entrance.inside, 1, boss.name);
    return undefined;
  }
  const option = entrance.options[Fight.lairOf(boss, params)];
  await makeReady(ctx);
  const together = await gather(ctx);
  if (together !== true) return together;
  await makeReady(ctx);
  await Supplies.readySpell(sdk, Object.values(boss.forms ?? {}).flatMap((form) => form.frozenBy ?? []));
  if (entrance.host) await meet(ctx, entrance.host);
  if (boss.theatre) return Theatre.goIn(ctx, boss, Fight, lookAfter);
  if (boss.archive) return Archive.goIn(ctx, boss, Fight, lookAfter);
  if (boss.tombs) return Tombs.goIn(ctx, boss, Fight, lookAfter);
  if (boss.chambers) return Chambers.goIn(ctx, boss, Fight, lookAfter);
  if (entrance.item) await walkTo(ctx, entrance.tile, 0, `the way in to ${boss.name}`);
  for (let attempt = 0; attempt < ENTER_TRIES; attempt++) {
    // An entrance used with an item is used where the player stands: a spade on a mole hill.
    const item = entrance.item && read.getInventory().find((held) => held.name === entrance.item);
    const way = entrance.object && read.findNearbyLoc(entrance.object, entrance.item ? {} : { option });
    if (entrance.npc) askIn(sdk, entrance, option);
    else if (entrance.step) write.walk(entrance.step.x, entrance.step.y, false);
    else if (item && way) write.useItemOnLoc(item.slot, way.x, way.y, way.id);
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
      if (Fight.turnDown(sdk, boss)) continue;
      if (entrance.menu && pickFrom(sdk, entrance.menu)) continue;
      if (queries.getWarning()?.question) await actions.answerWarning(true);
      const dialog = read.getDialog();
      if (dialog?.options?.includes(entrance.confirm)) write.clickDialog(dialog.options.indexOf(entrance.confirm));
      else if (dialog && !dialog.options?.length) write.continueDialog();
    }
  }
  log(`Could not get into ${boss.name}'s lair after ${ENTER_TRIES} tries`);
  return "stop";
}

/** Puts on what the way there asks to be worn (`entrance.wears`: a crossbow and a grapple for a gap to swing over). */
async function dressForWay({ sdk }, { entrance }) {
  for (let tick = 0; entrance.wears && tick < DRESS_TICKS && Supplies.wearAgain(sdk, entrance.wears); tick++) await sdk.client.actions.waitForTicks(1);
}

/** At the way in, its own gear on again, its prayer back (some ways there drain it) and what it lost on the road eaten back. */
async function makeReady({ sdk, state }) {
  for (let tick = 0; tick < DRESS_TICKS; tick++) {
    const { hitpoints, maxHitpoints } = sdk.client.read.getPlayer();
    const ate = hitpoints < maxHitpoints * READY_HITPOINTS_RATIO && Supplies.eat(sdk);
    if (!Supplies.wearAgain(sdk, state.worn) && !Supplies.restorePrayer(sdk, READY_PRAYER_RATIO) && !ate) return;
    await sdk.client.actions.waitForTicks(1);
  }
}

/**
 * Who of the team is with this player at the way in, or in the lair ahead of it: the plan names the team (its briefing). A player
 * who runs the script on their own account has no such list and goes by who stands on this side of the way in.
 */
function teamHere({ sdk, params, state }) {
  const { read } = sdk.client;
  const boss = bossOf({ state });
  const team = params.briefing?.team;
  const inside = (at) => (boss.lairs ?? [boss.lair]).some((lair) => at.x >= lair.minX && at.x <= lair.maxX && at.y >= lair.minY && at.y <= lair.maxY && at.z === lair.z);
  const me = read.getPlayer();
  const present = read.getNearbyPlayers().filter((other) => {
    if (team && !team.includes(other.name.toLowerCase())) return false;
    return inside(other) ? !!team : near(me, other, GATHER_TILES);
  });
  const lair = boss.lair ?? boss.lairs[0];
  if (near(me, { x: lair.minX, y: lair.minY }, LAIR_SEEN_TILES)) return present.length;
  // A lair out of sight of its way in: who stood here a moment ago has gone in ahead.
  const tick = read.tick();
  state.seen ??= new Map();
  for (const { index } of present) state.seen.set(index, tick);
  return [...state.seen.values()].filter((at) => tick - at <= SEEN_TICKS).length;
}

/**
 * At the way in, waits until the whole team (`party`) is there: true then. It never goes in short of them: after a long wait it
 * packs again if it has eaten too much meanwhile and waits on (undefined), and in the end gives up ("stop").
 */
async function gather(ctx) {
  const { state, params, sdk, log } = ctx;
  const { actions, read } = sdk.client;
  // Shut while others are at it (`entrance.busy`): there is no going in until they are done.
  const { busy } = bossOf(ctx).entrance;
  for (let waited = 0; waited < BUSY_TICKS && busy && state.diedAt === null && read.getNearbyLocs({ radius: GATHER_TILES }).some((loc) => loc.id === busy); waited++) {
    await actions.waitForTicks(1);
    lookAfter(ctx);
  }
  if (state.diedAt !== null) return undefined;
  if (params.party <= 1) return true;
  for (let waited = 0; waited < GATHER_TICKS; waited++) {
    if (teamHere(ctx) >= params.party - 1) {
      state.waits = 0;
      return true;
    }
    await actions.waitForTicks(1);
    lookAfter(ctx);
    if (state.diedAt !== null) return undefined;
  }
  state.waits = (state.waits ?? 0) + 1;
  const here = `${teamHere(ctx) + 1} of ${params.party}`;
  if (state.waits >= GATHER_WAITS) {
    log(`Only ${here} of the team came; stopping`);
    return "stop";
  }
  log(`Only ${here} of the team are here; waiting on`);
  state.needsRestock = params.restock && Supplies.foodCount(sdk) < params.minFood;
  return undefined;
}

/** Where it restocks: at the bank chest near the lair if the player has built it (`builtBank`), else at the nearest bank. */
const bankOf = (ctx) => {
  const { bank, builtBank } = bossOf(ctx);
  return builtBank && ctx.sdk.client.read.getVarbit(builtBank.varbit) ? builtBank.tile : bank;
};

/** Of rooms that each stay empty for this player once their boss is down (`beaten`), the first that is still to do; -1 with none. */
const roomToDo = ({ sdk, state }) => state.boss.rooms.findIndex((room) => !sdk.client.read.getVarbit(room.beaten));
const takesEachOnce = ({ state }) => !!state.boss.rooms?.[0].beaten;
const allBeaten = (ctx) => takesEachOnce(ctx) && roomToDo(ctx) < 0;

/**
 * Walks to the chest the reward is in and sends what is in it to the bank, until this round's own reward is out of it: what was
 * left there before comes out first. False, with the reason told, when it does not get that far.
 */
async function openChest(ctx, { prize, name }) {
  const { read, write, actions } = ctx.sdk.client;
  const within = (condition, ticks) => actions.waitForCondition(condition, ticks).then(() => true, () => false);
  const shown = () => read.isInterfaceOpen(prize.takeAll >> 16);
  await walkTo(ctx, prize.tile, 1, `the chest of ${name}`);
  for (let tries = 0; tries < CHEST_TRIES && ctx.state.diedAt === null && allBeaten(ctx); tries++) {
    // It stands open for a moment after each time.
    const chest = await actions.waitForCondition(() => read.findNearbyLoc(prize.object, { option: prize.option }), CHEST_SHUTS_TICKS).catch(() => null);
    if (!chest) throw new Error(`No ${prize.object} at ${prize.tile.x}, ${prize.tile.y}`);
    write.interactLoc(chest.x, chest.y, chest.id, prize.option);
    if (!(await within(shown, CHEST_TICKS))) continue;
    write.clickComponent(prize.takeAll);
    // It shuts once all of it is in the bank, and only then.
    if (await within(() => !shown(), CHEST_TICKS)) continue;
    await actions.closeInterface();
    ctx.log(`Could not bank what is in the chest of ${name}; is there room in the bank?`);
    return false;
  }
  if (ctx.state.diedAt !== null) return false;
  if (allBeaten(ctx)) {
    ctx.log(`The chest of ${name} did not give this round's reward`);
    return false;
  }
  ctx.log("Opened the chest");
  return true;
}

/** Opens what a beaten boss's reward is in (`prize`): the item that let the player in, once it is out again. */
async function takePrize({ sdk }, { prize }) {
  const held = prize && sdk.client.read.getInventory().find((item) => item.name === prize.item);
  if (!held) return;
  sdk.client.write.useItem(held.slot, prize.option);
  await sdk.client.actions.waitForTicks(PRIZE_TICKS);
  await sdk.client.actions.closeInterface();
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
    delves: { type: "number", label: "How deep to go where a boss waits level after level (0 = as deep as the skill level can)", default: 0, min: 0, max: 8 },
    minFood: { type: "number", label: "Leave between kills with less food than this", default: 4, min: 1, max: 28 },
    party: { type: "number", label: "Go in together with so many players (1 = alone)", default: 1, min: 1, max: 40 },
    guests: { type: "number", label: "Others who join its party for a raid on their own, besides those: it waits at the board until they have", default: 0, min: 0, max: 7 },
    lootValue: { type: "number", label: "Least value (coins) of loot to pick up", default: 1000, min: 0 },
    restock: { type: "boolean", label: "Restock at a bank and go back; off ends after one trip", default: true },
    briefing: { type: "json", label: "Briefing from the plan", hidden: true, default: {} },
  },
  /** A raid's party holds only so many: more than that would leave the last of them outside. */
  fits({ boss, party, guests }, data) {
    const fight = data.server.bossFight(BOSSES[boss].npc);
    const most = [fight?.archive, fight?.tombs, fight?.theatre].find(Boolean)?.party.most;
    return most && party + guests > most ? `${BOSSES[boss].name} takes ${most} at most, not ${party} and ${guests} others` : null;
  },
  // The plan keeps the briefing (who is in its team) current while it plays; any other change is a new start.
  onParams: (_ctx, changed) => (changed.some((name) => name !== "briefing") ? "restart" : undefined),
  onStart(ctx) {
    const { sdk, state } = ctx;
    state.boss = bossTable(sdk.data, ctx.params.boss);
    // Started inside one of several rooms, that is the one.
    state.room = Math.max(0, state.boss.rooms?.findIndex((room) => Fight.inLair(sdk, { ...state.boss, ...room, exit: null })) ?? 0) || (state.room ?? 0);
    if (takesEachOnce(ctx) && !Fight.inLair(sdk, bossOf(ctx))) state.room = Math.max(0, roomToDo(ctx));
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
    state.waits = 0;
    state.fruitless = 0;
    state.deaths = 0;
    state.diedAt = null;
    state.deathSeen = lastDeath(sdk);
    state.belongings = regeared && bossOf(ctx).retrieval ? "discard" : null;
    state.visit = Fight.inLair(sdk, bossOf(ctx)) ? Fight.newVisit() : null;
    // Started again part way through a raid it plays on with what it has: there is no way to a bank from inside.
    state.needsRestock = !(state.visit && bossOf(ctx).lairs) && (brokenOff || food < Math.min(ctx.params.minFood, state.packedFood));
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
        const boss = bossOf(ctx);
        if (boss.moon) Moons.turn(ctx, boss, skillOf(ctx.params), Fight);
        else if (boss.colosseum) Colosseum.turn(ctx, boss, skillOf(ctx.params), Fight);
        else if (boss.delve) Delve.turn(ctx, boss, skillOf(ctx.params), Fight);
        else if (boss.horde) Waves.turn(ctx, boss, skillOf(ctx.params), Fight);
        else if (boss.coven) Coven.turn(ctx, boss, skillOf(ctx.params), Fight);
        else if (boss.dream) Dream.turn(ctx, boss, skillOf(ctx.params), Fight);
        else if (boss.pact) Pact.turn(ctx, boss, skillOf(ctx.params), Fight);
        else if (boss.theatre) Theatre.turn(ctx, boss, skillOf(ctx.params), Fight);
        else if (boss.archive) Archive.turn(ctx, boss, skillOf(ctx.params), Fight);
        else if (boss.tombs) Tombs.turn(ctx, boss, skillOf(ctx.params), Fight);
        else if (boss.chambers) Chambers.turn(ctx, boss, skillOf(ctx.params), Fight);
        else if (boss.tephra) Tephra.turn(ctx, boss, skillOf(ctx.params), Fight);
        else if (Brew.sleeperOf(ctx.sdk, boss)) Brew.turn(ctx, boss, skillOf(ctx.params), Fight);
        else {
          if (boss.brew) Brew.over(ctx.state.visit);
          Fight.turn(ctx, boss, skillOf(ctx.params));
        }
        await ctx.sdk.client.actions.waitForTicks(1);
      },
    },
    {
      name: "come out",
      when: ({ state }) => state.visit !== null,
      async run(ctx) {
        const { killedAt, won } = ctx.state.visit;
        const leaving = ctx.state.visit.leaving ?? won;
        ctx.state.visit = null;
        Fight.rest(ctx);
        // A lair with a way out is only left by it or by dying; in the open the player can also stray.
        if (!leaving && bossOf(ctx).exit) noteDeath(ctx);
        if (!leaving || ctx.state.diedAt !== null) return undefined;
        // Whoever fell in there and was up again for the end of it has nothing left to see to.
        ctx.state.deathSeen = lastDeath(ctx.sdk);
        if (killedAt > -Infinity) await takePrize(ctx, bossOf(ctx));
        if (leaving === Fight.TAKEN) ctx.state.room += 1;
        if (leaving === Fight.KILLED && takesEachOnce(ctx)) ctx.state.room = Math.max(0, roomToDo(ctx));
        if (leaving === Fight.DONE && allBeaten(ctx)) await openChest(ctx, bossOf(ctx));
        if (leaving === Fight.DONE || [Fight.CANNOT_HURT, Fight.NO_HARM, Fight.NOT_ITS_TASK].includes(leaving) || !ctx.params.restock) return "stop";
        // Its one kill made, it goes straight back in while it has the food and the thing that lets it in; wave after wave or level after level it packs all of it again.
        const { sdk, params } = ctx;
        const { item, key = item } = bossOf(ctx).entrance;
        const ready = Supplies.foodCount(sdk) >= params.minFood && (!key || sdk.client.read.getInventory().some((held) => held.name === key));
        // Wave after wave or level after level is a whole trip: what is left of it, food or not, does not last another.
        // A bank right by the way in (`coven`) is passed anyway, and what lets the player in is not had again without it.
        const { colosseum, delve, horde, coven, theatre, archive, tombs, chambers } = bossOf(ctx);
        ctx.state.needsRestock = ![Fight.KILLED, Fight.TAKEN].includes(leaving) || !ready || !!(colosseum || delve || horde || coven || theatre || archive || tombs || chambers);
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
        // What it changed out of for the last of the fight is in the bag.
        const kept = [...wornNames(sdk), ...sdk.client.read.getInventory().map(({ name }) => name)];
        // Until the respawn it still has what it is about to lose.
        if (sdk.client.read.getPlayer().hitpoints > 0 && state.worn.every((name) => kept.includes(name))) {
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
      name: "open the chest",
      when: allBeaten,
      async run(ctx) {
        if (!(await openChest(ctx, bossOf(ctx)))) return ctx.state.diedAt === null ? "stop" : undefined;
        ctx.state.room = 0;
        return undefined;
      },
    },
    {
      name: "restock",
      when: ({ state }) => state.needsRestock,
      async run(ctx) {
        const { sdk, state, log } = ctx;
        await walkTo(ctx, bankOf(ctx), 1, "the bank");
        if (state.diedAt !== null) return undefined;
        await mend(ctx);
        // What it changed into for the last of the fight goes back into the bag, to be packed again.
        for (let piece = 0; piece < state.worn.length && Supplies.wearAgain(sdk, state.worn); piece += 1) await sdk.client.actions.waitForTicks(1);
        const short = await Supplies.restock(sdk, state.packed, state.ammo);
        if (short.length) log(`The bank ran short of ${short.join(", ")}`);
        // Whoever set out with less, living on brews, goes on with as much.
        if (Supplies.foodCount(sdk) < Math.min(ctx.params.minFood, state.packedFood)) {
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
        await dressForWay(ctx, bossOf(ctx));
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

module.exports = { script: bossFighter, BOSSES, bossTable, teleportThere };
