"use strict";

// The Chambers of Xeric (`boss.chambers`): a party by its chat-channel, floors of rooms in another order each time, each done before its
// passage lets anyone on, and the Great Olm below (chambers/). A room is played as it lies on the map (raid/Frame), however it was turned.

const Frame = require("./raid/Frame.BotScripts");
const { SIGHT, answer, plain, waitOf } = require("./raid/Party.BotScripts");
const Stage = require("./raid/Stage.BotScripts");
const Olm = require("./chambers/Olm.BotScripts");
const Party = require("./chambers/Party.BotScripts");
const { strides } = require("./chambers/Room.BotScripts");
const Supplies = require("./Supplies.BotScripts");

const ROOMS = Object.freeze({
  crabs: require("./chambers/Crabs.BotScripts"),
  guardians: require("./chambers/Guardians.BotScripts"),
  iceDemon: require("./chambers/IceDemon.BotScripts"),
  muttadiles: require("./chambers/Muttadiles.BotScripts"),
  mystics: require("./chambers/Mystics.BotScripts"),
  shamans: require("./chambers/Shamans.BotScripts"),
  tekton: require("./chambers/Tekton.BotScripts"),
  thieving: require("./chambers/Thieving.BotScripts"),
  tightrope: require("./chambers/Tightrope.BotScripts"),
  vanguards: require("./chambers/Vanguards.BotScripts"),
  vasa: require("./chambers/Vasa.BotScripts"),
  vespula: require("./chambers/Vespula.BotScripts"),
});
const BAG_SLOTS = 28;
/** So long after a room is done it still picks up what was left in it. */
const GATHER_TICKS = 40;
const PASS_TICKS = 5;
/** A room shows whole a few ticks after it comes into view. */
const SHOWN_TICKS = 3;
/** How long those who did a room wait in it for the rest of them, and with how much of their hitpoints and prayer they go on. */
const LAST_TICKS = 60;
const REST_TICKS = 12;
const WELL_RATIO = 0.8;
/** How near a gate the player is taken to be before it. */
const GATE_TILES = 3;
/** An NPC shows from no further than this. */
const NPC_SIGHT = 13;

const goIn = Party.goIn;

/** The room a tile of the map is in and which of its versions: `{ name, room, version, box }`, or null. */
function roomAt({ rooms, versions, size }, at) {
  const version = versions.findIndex(({ x }) => at.x >= x && at.x < x + size);
  const name = version >= 0 && Object.keys(rooms).find((key) => at.z === rooms[key].z && at.y >= rooms[key].y && at.y < rooms[key].y + size);
  if (!name) return null;
  const [minX, minY] = [versions[version].x, rooms[name].y];
  return { name, room: rooms[name], version, box: { minX, maxX: minX + size - 1, minY, maxY: minY + size - 1 } };
}

/** On to the next room: by the passage, down the hole, or on foot where nothing is in the way. */
function goOn({ sdk, state }, { chambers }, fight, { room, version, box }, tick, me) {
  const { read, write } = sdk.client;
  const { visit } = state;
  if (answer(sdk.client, chambers.yes)) return;
  const { on } = chambers.versions[version];
  const named = (name) => read.getNearbyLocs({ radius: SIGHT }).filter((loc) => loc.name === name && Stage.inside(box, loc)).sort((one, other) => Stage.gap(one, me) - Stage.gap(other, me))[0];
  const passage = named(chambers.passage);
  // The passage is a few tiles short of the edge, behind it the rest is on foot; the room with the hole has it at its way in.
  const through = !passage || (room.hole || (on.x >= 0 && on.x < chambers.size) ? me.y > passage.y : on.x < 0 ? me.x < passage.x : me.x > passage.x);
  const way = through ? room.hole && named(room.hole) : passage;
  if (way) {
    if (fight.clickDue(visit, "on", tick, PASS_TICKS)) write.interactLoc(way.x, way.y, way.id, "Enter");
    return;
  }
  if (fight.clickDue(visit, "walk", tick, 2)) write.walk(box.minX + on.x, box.minY + on.y, true);
}

/** Past what closed behind those who went in before: just inside the way in, or wherever it keeps the player from where the room is fought. True while it is at it. */
function passGate({ sdk, state }, fight, { room, version, box }, me, tick) {
  if (!room.gates) return false;
  const { read, write, queries } = sdk.client;
  const gates = read.getNearbyLocs({ radius: SIGHT }).filter((loc) => room.gates.includes(loc.id) && Stage.inside(box, loc)).sort((a, b) => Stage.gap(a, me) - Stage.gap(b, me));
  if (!gates.length) return false;
  let gate = me.y <= box.minY + GATE_TILES ? gates.find(({ y }) => y >= me.y && y <= box.minY + GATE_TILES) : null;
  if (!gate) {
    const steps = strides({ me, read, queries }, [me], box);
    const beside = (at) => [-1, 0, 1].flatMap((dx) => [-1, 0, 1].map((dy) => steps.get(Stage.key(at.x + dx, at.y + dy)) ?? Infinity)).reduce((a, b) => Math.min(a, b));
    const inner = gates.filter(({ y }) => y > box.minY + GATE_TILES);
    if (!inner.length || room.posts[version].some((post) => beside(post) < Infinity)) return false;
    gate = inner.sort((a, b) => beside(a) - beside(b))[0];
  }
  if (fight.clickDue(state.visit, "gate", tick, PASS_TICKS)) write.interactLoc(gate.x, gate.y, gate.id, gate.options.find(Boolean));
  return true;
}

/** Whether the room lets anyone on: nothing shuts its way out and nobody guards it. */
function open({ sdk }, { room, box }, name) {
  const { read } = sdk.client;
  if (room.shut && read.getNearbyLocs({ radius: SIGHT }).some((loc) => room.shut.includes(loc.id) && Stage.inside(box, loc) && !(room.gates?.includes(loc.id) && loc.y <= box.minY + GATE_TILES))) return false;
  if (!room.guards) return true;
  // Nobody guards it for sure only from where whoever does would show.
  const passage = read.getNearbyLocs({ radius: SIGHT }).find((loc) => loc.name === name && Stage.inside(box, loc));
  return !!passage && Stage.gap(passage, read.getPlayer()) <= NPC_SIGHT && !read.getNearbyNpcs({ radius: SIGHT }).some(({ id, x, y }) => room.guards.includes(id) && Stage.inside(box, { x, y }));
}

/** Between two rooms: whoever fought here waits for the others, and mends. True once it goes on. */
function rested({ sdk, params }, { chambers }, known, skill, me, tick) {
  const { read } = sdk.client;
  known.done ??= tick;
  if (!known.fought) return true;
  const waited = tick - known.done;
  const together = read.getNearbyPlayers({ radius: SIGHT }).length + 1 >= read.getVarbit(chambers.begin.players);
  if (me.hitpoints < me.maxHitpoints * skill.eatAtRatio && waited < REST_TICKS) Supplies.eat(sdk);
  Supplies.restorePrayer(sdk);
  Supplies.keepRunning(sdk);
  return waited >= waitOf(params, LAST_TICKS) || (together && (waited >= REST_TICKS || me.hitpoints >= me.maxHitpoints * WELL_RATIO));
}

/** Takes what the room left for the player that mends, while there is a slot for it; true while it is at it. */
function gather({ sdk, state }, { chambers }, fight, known, me, tick) {
  const { read, write } = sdk.client;
  if (tick - known.done > GATHER_TICKS) return false;
  if (Supplies.dropVial(sdk)) return true;
  const left = read.getGroundItems({ radius: SIGHT }).filter(({ id }) => chambers.spoils.includes(id)).sort((a, b) => Stage.gap(a, me) - Stage.gap(b, me))[0];
  if (!left || read.getInventory().length >= BAG_SLOTS) return false;
  if (fight.clickDue(state.visit, "gather", tick, PASS_TICKS)) write.pickup(left.x, left.y, left.id);
  return true;
}

/** The Olm's bolts and spheres shut prayers for a few ticks: they are tried again as soon as that. */
const PRAYER_RETRY_TICKS = 5;

/** At the bottom: what is known of the Olm outlasts a death, everything else is as in a room. */
function olm(ctx, boss, skill, fight, me, tick) {
  const { read } = ctx.sdk.client;
  ctx.state.prayerRetryTicks = PRAYER_RETRY_TICKS;
  const known = (ctx.state.visit.olm ??= { since: tick, fought: true });
  const chat = read.getChat({ types: ["game", "typed"], limit: Olm.CHAT_LINES }).map((line) => ({ ...line, text: plain(line.text) }));
  const stage = { ...Stage.stage(ctx, boss.chambers.olm, known, { skill, fight, safeHitpoints: boss.safeHitpoints }), chat };
  Olm.turn(ctx, boss, stage, { fight, rested: () => rested(ctx, boss, known, skill, me, tick) });
}

/** One tick inside the chambers. */
function turn(here, boss, skill, fight) {
  const { chambers } = boss;
  const { state, log } = here;
  const { read } = here.sdk.client;
  const { visit } = state;
  const tick = read.tick();
  if (read.getPlayer().hitpoints <= 0) return;
  state.diedAt = null;
  const frame = Frame.frameOf(here.sdk.client);
  if (!frame) return;
  const ctx = Frame.turned(here, frame);
  const { sdk } = ctx;
  const me = sdk.client.read.getPlayer();
  const at = roomAt(chambers, { x: me.x, y: me.y, z: frame.z });
  if (!at) {
    if (Stage.inside(chambers.olm.area, me)) olm(ctx, boss, skill, fight, me, tick);
    return;
  }
  if (visit.roomName !== at.name) Object.assign(visit, { roomName: at.name, room: { since: tick } });
  const known = visit.room;
  if (at.name === "start" && !Party.begun(ctx, chambers, known, tick)) return;
  if (tick - known.since < SHOWN_TICKS) return;
  if (passGate(ctx, fight, at, me, tick)) return;
  const play = ROOMS[at.name];
  const stage = () => ({ ...Stage.stage(ctx, { ...at.room, version: at.version, box: at.box }, known, { skill, fight, safeHitpoints: boss.safeHitpoints }), chambers });
  if (!open(ctx, at, chambers.passage)) {
    known.fought = true;
    if (play) play.turn(stage());
    return;
  }
  // A room may want something of the player on the way out.
  if (play?.leave?.(stage())) return;
  if (known.fought && !known.told) {
    known.told = true;
    log(`Cleared: ${at.name}`);
  }
  fight.pray(sdk, state, { style: null, fighting: false }, "melee", skill);
  const ready = rested(ctx, boss, known, skill, me, tick);
  if (known.fought && gather(ctx, boss, fight, known, me, tick)) return;
  if (ready) goOn(ctx, boss, fight, at, tick, me);
}

module.exports = { goIn, rested, turn };
