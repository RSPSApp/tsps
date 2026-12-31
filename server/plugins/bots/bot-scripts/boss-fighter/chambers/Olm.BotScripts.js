"use strict";

// The Great Olm: the right claw by magic, the left from beside it, and in the end both of them together and then the head. What it throws is
// told by its projectile or the shadow before it lands, so every tile has its price on every tick and the player strikes from the cheapest.

const Gear = require("../../pvp-fighter/Gear.BotScripts");
const { act, gap, inside, keepUp, key, CYCLES_PER_TICK } = require("../raid/Stage.BotScripts");
const { answer, collect, plain, waitOf } = require("../raid/Party.BotScripts");
const { thrown } = require("./Room.BotScripts");

const COST = { trapped: 25, singed: 9, falling: 25, shadow: 25, near: 14, pool: 9, burning: 14, cluster: 30, bolt: 28, siphon: 30, tileApart: 5, crowd: 3 };
const PULSE_TICKS = 9;
const BOMB_HARM = 15;
const BOMB_MOST = 60;
/** In the end both claws must fall within half a minute: the right one is left with this much until the left, which is slower to bring down, has. */
const RIGHT_LOW = 0.12;
const CHAT_LINES = 60;
const SPHERE_TICKS = 3;
const RANGED_TILES = 8;
/** So long whoever leads waits for the others to go first. */
const LAST_TICKS = 200;

const within = (on, at, slack = 0) => Math.abs(on - at) <= slack;

/** What the player knows of the Olm so far: which rise this is, what is left of the claws and what it last threw. */
function watch(stage) {
  const { room, known, npcs, tick, chat, projectiles, graphics, me } = stage;
  const rising = npcs.some(({ id }) => id === room.rises);
  if (rising && !known.rising) Object.assign(known, { roseAt: tick, last: false, left: new Map() });
  known.rising = rising;
  // Only as it rises for the last time does it not say with what power.
  if (known.roseAt !== undefined && tick - known.roseAt === 3) known.last = !chat.some((line) => line.text.startsWith(room.says) && line.tick >= known.roseAt - 3);
  if (npcs.some(({ id }) => room.down.includes(id))) known.last = true;
  known.left ??= new Map();
  for (const { id, healthShown, hitpoints, maxHitpoints } of npcs) if (healthShown && maxHitpoints > 1) known.left.set(id, hitpoints / maxHitpoints);
  for (const { id } of projectiles) if (room.shots[id]) known.style = room.shots[id];
  // A bomb is thrown as a crystal falls, only without the shadow.
  known.bombs = (known.bombs ?? []).filter(({ at }) => at >= tick);
  const shadows = new Set(graphics.filter(({ id }) => id === room.shadow.graphic).map(({ x, y, tick: at }) => `${key(x, y)},${at}`));
  for (const shot of projectiles) if (shot.id === room.crystal && shot.to && !shadows.has(`${key(shot.to.x, shot.to.y)},${shot.tick}`)) {
    const at = shot.tick + room.bomb.lands;
    if (at >= tick && !known.bombs.some((bomb) => bomb.x === shot.to.x && bomb.y === shot.to.y && bomb.at === at)) known.bombs.push({ x: shot.to.x, y: shot.to.y, at });
  }
  const siphons = graphics.filter(({ id }) => id === room.siphon.graphic);
  if (siphons.length && !(known.siphon && tick - known.siphon.since <= room.siphon.lands)) {
    const fresh = siphons.filter((shown) => shown.tick >= tick - 1);
    if (fresh.length) known.siphon = { since: Math.min(...fresh.map((shown) => shown.tick)), tiles: fresh.map(({ x, y }) => ({ x, y })) };
  }
  const paired = chat.findLast((line) => line.text.startsWith(room.paired));
  if (paired && paired.tick !== known.swap?.since) known.swap = { since: paired.tick, name: paired.text.slice(room.paired.length).split("!")[0].trim(), at: { x: me.x, y: me.y } };
}

/** The bolts under way: the column and row each was last on, and which way it runs. */
function boltsOf({ room, graphics, tick }) {
  const { minY, maxY } = room.floor;
  const shown = graphics.filter(({ id, tick: at }) => id === room.bolt && at >= tick - 2);
  const newest = Math.max(...shown.map(({ tick: at }) => at));
  return shown.filter(({ tick: at }) => at === newest).map(({ x, y, tick: at }) => {
    const came = shown.find((other) => other.x === x && other.tick === at - 1);
    return { x, y, at, way: came ? Math.sign(y - came.y) : y - minY < maxY - y ? 1 : -1 };
  });
}

/** The two walls of fire on their way or up: their rows, the row between them and when they were thrown. */
function wallsOf({ room, projectiles, tick }) {
  const thrownAt = projectiles.filter(({ id, to, tick: at }) => id === room.wall.projectile && to && at + room.wall.ends >= tick);
  const rows = [...new Set(thrownAt.map(({ to }) => to.y))];
  return rows.length === 2 ? { rows, between: (rows[0] + rows[1]) / 2, at: thrownAt[0].tick } : null;
}

/** Between two walls of fire: puts out the nearest flame, which leaves a way through. True while that is what to do. */
function douse(stage) {
  const { room, known, me, npcs, locs, write, tick } = stage;
  const wall = wallsOf(stage);
  if (!wall || me.y !== wall.between) return false;
  const flames = npcs.filter(({ id }) => id === room.wall.flame);
  const nearest = flames.sort((a, b) => gap(a, me) - gap(b, me) || a.index - b.index)[0];
  const open = wall.rows.some((y) => [me.x - 1, me.x, me.x + 1].some((x) => !locs.some((at) => at.id === room.wall.fire && at.x === x && at.y === y)));
  if (!nearest || open || known.doused === tick - 1) return false;
  known.doused = tick;
  write.interactNpc(nearest.index, "Douse");
  return true;
}

/** What each tile costs on each tick, `harm(on, x, y)`. */
function harmOf(stage) {
  const { room, known, me, players, locs, graphics, projectiles, chat, tick } = stage;
  const pools = new Set(locs.filter(({ id }) => id === room.acid).map(({ x, y }) => key(x, y)));
  if (chat.some((line) => line.text.startsWith(room.dripping) && tick - line.tick <= room.drips)) pools.add(key(me.x, me.y));
  const clusters = new Set(locs.filter(({ id }) => room.clusters.includes(id)).map(({ x, y }) => key(x, y)));
  const falling = thrown(stage, { projectile: room.falling, radius: 0 });
  const shadows = graphics.filter(({ id, tick: at }) => id === room.shadow.graphic && at + room.shadow.lands > tick).map(({ x, y, tick: at }) => ({ x, y, at: at + room.shadow.lands }));
  const wall = wallsOf(stage);
  const burns = ({ graphics: shown = [] }) => shown.some(({ id, tick: at }) => id === room.burning && tick - at <= PULSE_TICKS);
  const mine = burns(me) || chat.some((line) => /burning overwhelming power/.test(line.text) && tick - line.tick <= PULSE_TICKS);
  const keepOff = mine ? players : players.filter(burns);
  // What is on one of them is soon on whoever is beside them: everyone keeps clear of those before them.
  const ahead = players.filter(({ index }) => index < me.index);
  const bolts = boltsOf(stage);
  const siphon = known.siphon && known.siphon.since + room.siphon.lands >= tick ? known.siphon : null;
  const swap = known.swap && known.swap.since + room.swap.lands >= tick ? known.swap : null;
  // Of a pair one stays about where it was and the other comes to it.
  const partner = swap && players.find(({ name }) => plain(name) === swap.name);
  const meet = partner && (partner.index < me.index ? partner : swap.at);
  return (on, x, y) => {
    const at = key(x, y);
    let sum = (pools.has(at) ? COST.pool : 0) + (clusters.has(at) ? COST.cluster : 0);
    for (const drop of falling) if (drop.x === x && drop.y === y && within(on, drop.at)) sum += COST.falling;
    for (const drop of shadows) if (within(on, drop.at)) sum += [COST.shadow, COST.near][gap(drop, { x, y })] ?? 0;
    for (const bomb of known.bombs) if (within(on, bomb.at, 1)) sum += Math.min(BOMB_MOST, BOMB_HARM * Math.max(0, room.bomb.radius + 1 - gap(bomb, { x, y })));
    // Whoever is where a wall comes up is thrown clear of it; once it stands nobody gets through but where a flame is out.
    if (wall && on >= wall.at + room.wall.stands && on <= wall.at + room.wall.ends) sum += y === wall.between ? COST.trapped : on === wall.at + room.wall.stands && wall.rows.includes(y) ? COST.singed : 0;
    for (const bolt of bolts) if (bolt.x === x && bolt.y + bolt.way * (on - bolt.at) === y) sum += COST.bolt;
    for (const other of ahead) if (gap(other, { x, y }) <= 1) sum += COST.crowd;
    for (const other of keepOff) if (gap(other, { x, y }) <= 1) sum += COST.burning;
    if (siphon && within(on, siphon.since + room.siphon.lands) && !siphon.tiles.some((tile) => tile.x === x && tile.y === y)) sum += COST.siphon;
    if (meet && within(on, swap.since + room.swap.lands, 1)) sum += COST.tileApart * gap(meet, { x, y });
    return sum;
  };
}

/** The claw is as wide as three sweeps of a scythe: whoever has one strikes it with that, whatever hits harder. */
function sweeping({ sdk, read }) {
  const scythe = ({ name }) => /scythe/i.test(name);
  return Gear.weaponsFor(sdk, "melee").some(scythe) || read.getEquipment().some(scythe) ? scythe : null;
}

/** Whom to strike now and how, or null. */
function quarry({ room, known, npcs }) {
  const body = (id) => npcs.find((one) => one.id === id) ?? null;
  const [right, left, head] = [body(room.right), body(room.left), body(room.head)];
  const share = (id) => known.left.get(id) ?? 1;
  const byMagic = right && { target: right, style: "magic" };
  const beside = left && { target: left, style: "melee" };
  if (!known.last) return byMagic || beside;
  if (right && left) return share(room.right) > RIGHT_LOW ? byMagic : beside;
  return byMagic || beside || (head && !known.rising ? { target: head, style: "ranged" } : null);
}

/** One tick in the chamber behind the barrier. */
function fightOn(stage) {
  const { room, known, me, projectiles, tick } = stage;
  watch(stage);
  const prey = quarry(stage);
  const sphere = projectiles.find(({ id, target, tick: at, speed }) => room.spheres[id] && target?.player && target.index === me.index && at + Math.ceil(speed / CYCLES_PER_TICK) > tick);
  const lands = sphere && sphere.tick + Math.ceil(sphere.speed / CYCLES_PER_TICK);
  const protect = sphere && lands - tick <= SPHERE_TICKS ? room.spheres[sphere.id] : known.style ?? "magic";
  keepUp(stage, { protect, style: prey?.style ?? "ranged", target: prey?.target.id, boost: !!prey });
  if (douse(stage)) return;
  const harm = harmOf(stage);
  const { floor } = room;
  const middle = { x: (floor.minX + floor.maxX) / 2, y: (floor.minY + floor.maxY) / 2 };
  act(stage, {
    target: prey?.target ?? null, style: prey?.style ?? "magic", wields: prey?.style === "melee" ? sweeping(stage) : null, floor, cost: (ahead, x, y) => harm(tick + ahead + 1, x, y),
    far: prey ? undefined : (x, y) => Math.max(0, gap({ x, y }, middle) - RANGED_TILES / 2),
  });
}

/** Whether the player leads the raid and has others still in it, in view or not: without a leader the game puts them out, with what is theirs still in the chest. */
function last({ read, known, tick }, { begin }, params) {
  known.goes ??= tick;
  return read.getVarbit(begin.leads) === 1 && read.getVarbit(begin.players) > 1 && tick - known.goes < waitOf(params, LAST_TICKS);
}

/** One tick at the bottom of the chambers, on either side of the barrier. */
function turn(ctx, boss, stage, { rested, fight }) {
  const { chambers } = boss;
  const { room, known, me, locs, npcs, players, visit, tick, write } = stage;
  // The chest shows over the barrier, too: whoever fell as it did still has to pass that.
  const inChamber = inside({ ...room.floor, minY: room.gate.y + 1 }, me) || me.y > room.floor.maxY;
  const chest = locs.some(({ id }) => id === room.rewards.chest);
  if (inChamber && chest) {
    fight.pray(stage.sdk, stage.state, { style: null, fighting: false }, "melee", stage.skill);
    collect(ctx, boss, fight, room.rewards, tick, () => ({ locs: [room.rewards.chest], options: room.rewards.options }), chambers.yes, "the Chambers'", () => last(stage, chambers, ctx.params));
    return;
  }
  if (inChamber) {
    known.within = true;
    fightOn(stage);
    return;
  }
  if (answer(stage.sdk.client, chambers.yes)) return;
  const begun = chest || known.within || players.some(({ y }) => y > room.gate.y) || npcs.length > 0;
  if (!begun && !rested()) return;
  const gate = locs.filter(({ id }) => id === room.gate.loc).sort((a, b) => gap(a, me) - gap(b, me))[0];
  if (!gate) write.walk(room.rewards.landing.x, room.gate.y - 2, true);
  else if (fight.clickDue(visit, "gate", tick, 5)) write.interactLoc(gate.x, gate.y, gate.id, room.gate.option);
}

module.exports = { CHAT_LINES, turn };
