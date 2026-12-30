"use strict";

// The Fractured Archive (`boss.archive`): a party made at the Grouping Board, the Archive Guardian, a boss behind a door of each section of
// the Nexus, Ocellus and the chest in his vault (archive/). Whoever dies watches until the others have won the room.

const Chest = require("./raid/Chest.BotScripts");
const Cues = require("./Cues.BotScripts");
const Party = require("./raid/Party.BotScripts");
const Shop = require("./raid/Shop.BotScripts");
const Stage = require("./raid/Stage.BotScripts");
const Supplies = require("./Supplies.BotScripts");

const ROOMS = Object.freeze({
  guardian: require("./archive/Guardian.BotScripts"), ezekiel: require("./archive/Ezekiel.BotScripts"),
  dreadnoth: require("./archive/Dreadnoth.BotScripts"), xarth: require("./archive/Xarth.BotScripts"),
  ocellus: require("./archive/Ocellus.BotScripts"),
});
const { PASS_TICKS, SIGHT, answer, plain } = Party;
/** How long the one that goes first waits for the last of the party. */
const LAST_TICKS = 100;
const CHAT_LINES = 60;
const GATHER_TILES = 5;

/** From the board into the Archive with the whole party. */
const goIn = (ctx, boss, fight, lookAfter) => Party.goIn(ctx, boss, { party: boss.archive.party, says: boss.archive.yes }, fight, lookAfter);

/** Clicks what leads on: the nearest thing or person of these, wherever it shows. */
function follow({ read, write }, visit, fight, { npc, locs, loc, option, options = [option] }, tick) {
  const me = read.getPlayer();
  if (npc) {
    const who = read.getNearbyNpcs({ radius: SIGHT }).filter(({ id }) => [npc].flat().includes(id)).sort((a, b) => Stage.gap(a, me) - Stage.gap(b, me))[0];
    const says = who && options.find((name) => who.options.includes(name));
    if (says && fight.clickDue(visit, "pass", tick, PASS_TICKS)) write.interactNpc(who.index, says);
    return !!who;
  }
  const way = read.getNearbyLocs({ radius: SIGHT }).filter(({ id, name }) => (locs ? locs.includes(id) : name === loc)).sort((a, b) => Stage.gap(a, me) - Stage.gap(b, me))[0];
  // One the raid put there itself shows no options before it is clicked.
  const says = way && (way.options?.length ? options.find((name) => way.options.includes(name)) : options[0]);
  if (says && fight.clickDue(visit, "pass", tick, PASS_TICKS)) write.interactLoc(way.x, way.y, way.id, says);
  return !!way;
}

/** Whether a room the script was started in had been won before that: the last win told of is this one's, and its way on is there. */
function wasWon(sdk, { won }, { title, on }) {
  const { read } = sdk.client;
  const last = Cues.told(sdk, CHAT_LINES).filter(({ text }) => plain(text).startsWith(won)).at(-1);
  if (!last || !plain(last.text).startsWith(`${won} ${title}`)) return false;
  return on.npc ? read.getNearbyNpcs({ radius: SIGHT }).some(({ id }) => id === on.npc) : read.getNearbyLocs({ radius: SIGHT }).some(({ id }) => on.locs.includes(id));
}

/** In the vault: what the player won, all of it to the bank, then the Rift out. The raid counts once nothing is left in the chest. */
function collect(ctx, boss, fight, room, tick) {
  const { sdk, state, log } = ctx;
  const { read, write } = sdk.client;
  const { visit } = state;
  if (visit.killedAt === -Infinity) visit.killedAt = tick;
  if (answer(sdk.client, boss.archive.yes)) return;
  // The chests are out of sight from where a party arrives.
  visit.within ||= Stage.gap(read.getPlayer(), room.landing) <= GATHER_TILES;
  if (!visit.within) {
    write.walk(room.landing.x, room.landing.y);
    return;
  }
  if (read.isInterfaceOpen(room.loot.interface)) {
    Chest.empty(sdk, room.loot, visit, tick, fight, "the Archive's");
    return;
  }
  visit.emptied ||= Chest.saysEmpty(sdk, room.loot, visit.killedAt);
  if (!visit.emptied) {
    const special = Cues.told(sdk, CHAT_LINES).some((line) => line.tick >= visit.killedAt && plain(line.text).startsWith(room.special.says));
    const chest = special ? room.special.npcs : room.chests[read.getVarbit(boss.archive.mySlot) - 1];
    follow(sdk.client, visit, fight, { npc: chest, options: room.options }, tick);
    return;
  }
  if (!visit.leaving) {
    state.kills += 1;
    log(`Kill ${state.kills}: ${boss.name}`);
  }
  visit.leaving ??= ctx.params.kills > 0 && state.kills >= ctx.params.kills ? fight.DONE : fight.KILLED;
  follow(sdk.client, visit, fight, room.on, tick);
}

/** One tick inside the Archive. */
function turn(ctx, boss, skill, fight) {
  const { sdk, state, log } = ctx;
  const { read, write } = sdk.client;
  const { visit } = state;
  const { archive } = boss;
  const tick = read.tick();
  const me = read.getPlayer();
  if (me.hitpoints <= 0) return;
  // Dead is only until the others have won the room.
  state.diedAt = null;
  const slots = archive.slots.map((id) => read.getVarbit(id));
  if (slots[read.getVarbit(archive.mySlot) - 1] === archive.dead) return;
  const at = fight.mapTile(sdk);
  const name = Object.keys(archive.rooms).find((id) => at.z === archive.rooms[id].box.z && Stage.inside(archive.rooms[id].box, at));
  if (!name) return;
  const room = archive.rooms[name];
  if (name === "vault") {
    collect(ctx, boss, fight, room, tick);
    return;
  }
  const startedHere = !visit.cameIn && !visit.rooms;
  visit.rooms ??= {};
  const known = visit.rooms[name] ??= { since: tick, startedHere };
  if (name !== "nexus") visit.shop = null;
  if (name === "nexus") {
    fight.pray(sdk, state, { style: null, fighting: false }, "melee", skill);
    visit.shop ??= {};
    if (Shop.buys(ctx, archive.supplies, visit.shop, tick, () => follow(sdk.client, visit, fight, archive.supplies.seller, tick))) return;
    if (!answer(sdk.client, archive.yes)) follow(sdk.client, visit, fight, { locs: room.doors, options: room.options }, tick);
    return;
  }
  known.won ||= Cues.told(sdk, CHAT_LINES).some((line) => line.tick >= known.since && plain(line.text).startsWith(`${archive.won} ${room.title}`))
    || (known.startedHere && wasWon(sdk, archive, room));
  if (known.won) {
    if (!known.told) log(`Cleared: ${name}`);
    known.told = true;
    fight.pray(sdk, state, { style: null, fighting: false }, "melee", skill);
    if (!answer(sdk.client, archive.yes)) follow(sdk.client, visit, fight, room.on, tick);
    return;
  }
  const stage = Stage.stage(ctx, { ...room, weakens: archive.weakens }, known, { skill, fight, safeHitpoints: boss.safeHitpoints });
  const within = Stage.inside(room.floor, me);
  const idle = room.start.npc && stage.npcs.some(({ id }) => id === room.start.npc);
  if (within && !idle) {
    ROOMS[name].turn(stage);
    return;
  }
  if (answer(sdk.client, archive.yes)) return;
  const gathered = (who) => Stage.gap(who, room.landing) <= GATHER_TILES || Stage.inside(room.floor, who);
  known.gathered ||= gathered(me);
  if (!known.gathered) {
    write.walk(room.landing.x, room.landing.y);
    return;
  }
  const here = stage.players.filter(gathered).length + 1;
  if (here < slots.filter(Boolean).length && tick - known.since < LAST_TICKS) return;
  if (me.hitpoints < me.maxHitpoints * 0.75) Supplies.eat(sdk);
  if (!room.start.npc || Stage.rank(stage) === 0) follow(sdk.client, visit, fight, room.start, tick);
}

module.exports = { goIn, turn };
