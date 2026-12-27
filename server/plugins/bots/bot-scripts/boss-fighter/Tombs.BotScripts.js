"use strict";

// The Tombs of Amascut (`boss.tombs`): a party made at the Grouping Obelisk, four paths off the Nexus with a puzzle and a boss each, the
// Wardens below and the chest behind them (tombs/). Whoever dies is a ghost until the others have done the room.

const Party = require("./raid/Party.BotScripts");
const Stage = require("./raid/Stage.BotScripts");
const Supplies = require("./Supplies.BotScripts");

const ROOMS = Object.freeze({
  crondis: require("./tombs/Crondis.BotScripts"),
  akkha: require("./tombs/Akkha.BotScripts"),
  baba: require("./tombs/BaBa.BotScripts"),
  kephri: require("./tombs/Kephri.BotScripts"),
  zebak: require("./tombs/Zebak.BotScripts"),
});
const { answer, follow, plain } = Party;
const CHAT_LINES = 60;
/** Between a click on the way on and the next: the screen goes dark in between. */
const FADE_TICKS = 12;
/** How long whoever goes first waits for the last of the party. */
const LAST_TICKS = 100;

/** From the obelisk into the tombs with the whole party. */
const goIn = (ctx, boss, fight, lookAfter) => Party.goIn(ctx, boss, { party: boss.tombs.party, says: boss.tombs.yes }, fight, lookAfter);

const said = ({ read }, since, words) => read.getChat({ limit: CHAT_LINES }).some((line) => line.tick >= since && plain(line.text).startsWith(words));

/** On to the next room: the first of the party goes when all are here, the others once it has gone. */
function goOn({ sdk, state }, boss, fight, way, known, tick) {
  const { read, write } = sdk.client;
  const { tombs } = boss;
  const slots = tombs.slots.map((id) => read.getVarbit(id));
  const mine = read.getVarbit(tombs.mySlot);
  known.leaves ??= tick;
  // Those on the way are here by their orb before they are.
  const together = tick - known.leaves > LAST_TICKS || (!slots.includes(tombs.elsewhere) && read.getNearbyPlayers({ radius: Party.SIGHT }).length + 1 >= slots.filter(Boolean).length);
  if (mine === 1 ? !together : slots[mine - 1] !== tombs.elsewhere) return;
  if (answer(sdk.client, tombs.yes)) return;
  if (tick - (known.clicked ?? -Infinity) < FADE_TICKS && read.getPlayer().moving === false) return;
  if (follow(sdk.client, state.visit, fight, way, tick)) known.clicked = tick;
  else if (way.tile) write.walk(way.tile.x, way.tile.y);
}

/** Between two paths: the first of the doors that is still open. */
function nexus(ctx, boss, fight, skill, known, tick) {
  const { sdk, state } = ctx;
  const { read } = sdk.client;
  const room = boss.tombs.rooms.nexus;
  fight.pray(sdk, state, { style: null, fighting: false }, "melee", skill);
  const locs = read.getNearbyLocs({ radius: Party.SIGHT });
  const open = room.doors.find(({ loc, x, y }) => locs.some((at) => at.name === loc && at.x === x && at.y === y && at.options.some((option) => room.options.includes(option))));
  goOn(ctx, boss, fight, { loc: open?.loc ?? "Entry", options: room.options, tile: open ?? room.below }, known, tick);
}

/** One tick inside the tombs. */
function turn(ctx, boss, skill, fight) {
  const { sdk, state, log } = ctx;
  const { read } = sdk.client;
  const { visit } = state;
  const { tombs } = boss;
  const tick = read.tick();
  const me = read.getPlayer();
  if (me.hitpoints <= 0) return;
  state.diedAt = null;
  const at = fight.mapTile(sdk);
  const name = Object.keys(tombs.rooms).find((id) => at.z === tombs.rooms[id].box.z && Stage.inside(tombs.rooms[id].box, at));
  if (!name) return;
  const room = tombs.rooms[name];
  if (visit.roomName !== name) Object.assign(visit, { roomName: name, room: { since: tick } });
  const known = visit.room;
  if (name === "nexus") {
    nexus(ctx, boss, fight, skill, known, tick);
    return;
  }
  // The others have done it while this one was a ghost, or not: then all of it begins again.
  if (said(sdk.client, known.since, tombs.lost)) {
    visit.room = { since: tick + 1 };
    return;
  }
  if (read.getVarbit(tombs.slots[read.getVarbit(tombs.mySlot) - 1]) === tombs.dead) return;
  known.won ||= said(sdk.client, known.since, `${tombs.won} ${room.title}`);
  if (known.won) {
    if (!known.told) log(`Cleared: ${name}`);
    known.told = true;
    fight.pray(sdk, state, { style: null, fighting: false }, "melee", skill);
    if (me.hitpoints < me.maxHitpoints * skill.eatAtRatio) Supplies.eat(sdk);
    goOn(ctx, boss, fight, room.on, known, tick);
    return;
  }
  known.began ??= read.getChat({ limit: CHAT_LINES }).find((line) => line.tick >= known.since - FADE_TICKS && plain(line.text).startsWith(tombs.began))?.tick;
  if (Stage.inside(room.floor, me)) {
    // Who still stands, by their number in the party: whoever is out of sight is still one of them.
    const orbs = tombs.slots.map((id) => read.getVarbit(id));
    const raiders = orbs.flatMap((orb, slot) => (orb > 0 && orb !== tombs.dead ? [slot] : []));
    const slot = read.getVarbit(tombs.mySlot) - 1;
    ROOMS[name].turn(Stage.stage(ctx, { ...room, weakens: tombs.weakens, raiders, slot }, known, { skill, fight, safeHitpoints: boss.safeHitpoints }));
    return;
  }
  if (known.began === undefined) goOn(ctx, boss, fight, room.start, known, tick);
  else if (!answer(sdk.client, tombs.yes)) follow(sdk.client, visit, fight, room.start, tick);
}

module.exports = { goIn, turn };
