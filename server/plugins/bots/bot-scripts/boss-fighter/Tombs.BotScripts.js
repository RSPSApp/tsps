"use strict";

// The Tombs of Amascut (`boss.tombs`): a party made at the Grouping Obelisk, four paths off the Nexus with a puzzle and a boss each, the
// Wardens below and the chest behind them (tombs/). Whoever dies is a ghost until the others have done the room.

const Cues = require("./Cues.BotScripts");
const Party = require("./raid/Party.BotScripts");
const Stage = require("./raid/Stage.BotScripts");
const Supplies = require("./Supplies.BotScripts");
const Wardens = require("./tombs/Wardens.BotScripts");

const ROOMS = Object.freeze({
  crondis: require("./tombs/Crondis.BotScripts"),
  akkha: require("./tombs/Akkha.BotScripts"),
  apmeken: require("./tombs/Apmeken.BotScripts"),
  baba: require("./tombs/BaBa.BotScripts"),
  het: require("./tombs/Het.BotScripts"),
  kephri: require("./tombs/Kephri.BotScripts"),
  scabaras: require("./tombs/Scabaras.BotScripts"),
  zebak: require("./tombs/Zebak.BotScripts"),
  wardens: Wardens,
  lastWarden: { turn: Wardens.lastTurn },
});
const { answer, follow, plain } = Party;
const CHAT_LINES = 60;
/** Between a click on the way on and the next: the screen goes dark in between. */
const FADE_TICKS = 12;
/** How long whoever goes first waits for the last of the party. */
const LAST_TICKS = 100;

/** From the obelisk into the tombs with the whole party. */
const goIn = (ctx, boss, fight, lookAfter) => Party.goIn(ctx, boss, { party: boss.tombs.party, says: boss.tombs.yes }, fight, lookAfter);

const said = (sdk, since, words) => Cues.told(sdk, CHAT_LINES).some((line) => line.tick >= since && plain(line.text).startsWith(words));

/** Of a room the script was started in: the tick it was won (`words`: `won`) or begun (`began`) before that, if that is the last the game has said of any room. */
function wasSo(sdk, { began, won, lost }, words, { title }) {
  const last = Cues.told(sdk, CHAT_LINES).findLast(({ text }) => [began, won, lost].some((start) => plain(text).startsWith(start)));
  return last && plain(last.text).startsWith(`${words} ${title}`) ? last.tick : undefined;
}

/** On to the next room: the first of the party goes when all are here, the others once it has gone. */
function goOn({ sdk, state, params }, boss, fight, way, known, tick) {
  const { read, write } = sdk.client;
  const { tombs } = boss;
  const slots = tombs.slots.map((id) => read.getVarbit(id));
  const mine = read.getVarbit(tombs.mySlot);
  known.leaves ??= tick;
  // Those on the way are here by their orb before they are.
  const together = tick - known.leaves > Party.waitOf(params, LAST_TICKS) || (!slots.includes(tombs.elsewhere) && read.getNearbyPlayers({ radius: Party.SIGHT }).length + 1 >= slots.filter(Boolean).length);
  if (!way.anyone && (mine === 1 ? !together : slots[mine - 1] !== tombs.elsewhere)) return;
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

/** In the burial chamber: the player's own chest, or the sarcophagus for whoever found what is in it. */
function collect(ctx, boss, fight, room, tick) {
  const { read } = ctx.sdk.client;
  const { sarcophagus, chests, mine } = room;
  const found = read.getVarbit(sarcophagus.varbit) === sarcophagus.mine;
  const own = chests.find(({ varbit }) => read.getVarbit(varbit) === mine);
  const way = found ? sarcophagus.locs : own && [own.loc];
  Party.collect(ctx, boss, fight, room, tick, () => (way && read.getVarbit(room.full) ? { locs: way, options: room.options } : null), boss.tombs.yes, "the Tombs'");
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
  if (visit.roomName !== name) Object.assign(visit, { roomName: name, room: { since: tick, startedHere: !visit.cameIn && !visit.roomName } });
  const known = visit.room;
  if (name === "nexus") {
    nexus(ctx, boss, fight, skill, known, tick);
    return;
  }
  if (name === "rewards") {
    collect(ctx, boss, fight, room, tick);
    return;
  }
  // The others have done it while this one was a ghost, or not: then all of it begins again.
  if (said(sdk, known.since, tombs.lost)) {
    visit.room = { since: tick + 1 };
    return;
  }
  if (read.getVarbit(tombs.slots[read.getVarbit(tombs.mySlot) - 1]) === tombs.dead) return;
  known.won ||= said(sdk, known.since, `${tombs.won} ${room.title}`) || (known.startedHere && wasSo(sdk, tombs, tombs.won, room) !== undefined);
  if (known.won) {
    if (!known.told) log(`Cleared: ${name}`);
    known.told = true;
    fight.pray(sdk, state, { style: null, fighting: false }, "melee", skill);
    if (me.hitpoints < me.maxHitpoints * skill.eatAtRatio) Supplies.eat(sdk);
    goOn(ctx, boss, fight, room.on, known, tick);
    return;
  }
  // Who still stands, by their number in the party: whoever is out of sight is still one of them.
  const orbs = tombs.slots.map((id) => read.getVarbit(id));
  const raiders = orbs.flatMap((orb, slot) => (orb > 0 && orb !== tombs.dead ? [slot] : []));
  const slot = read.getVarbit(tombs.mySlot) - 1;
  const start = room.sides ? { ...room.start, at: room.sides[Math.max(0, raiders.indexOf(slot)) % room.sides.length] } : room.start;
  known.began ??= Cues.told(sdk, CHAT_LINES).find((line) => line.tick >= known.since - FADE_TICKS && plain(line.text).startsWith(tombs.began))?.tick ?? (known.startedHere ? wasSo(sdk, tombs, tombs.began, room) : undefined);
  if (Stage.inside(room.floor, me)) {
    ROOMS[name].turn(Stage.stage(ctx, { ...room, raiders, slot }, known, { skill, fight, safeHitpoints: boss.safeHitpoints }));
    return;
  }
  // Where each raider says it is ready, nobody has to go first.
  if (known.began === undefined && !room.ready) goOn(ctx, boss, fight, start, known, tick);
  else if (!answer(sdk.client, tombs.yes)) follow(sdk.client, visit, fight, start, tick);
}

module.exports = { goIn, turn };
