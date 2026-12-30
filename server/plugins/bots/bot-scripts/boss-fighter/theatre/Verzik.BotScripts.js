"use strict";

// Verzik Vitur. On her throne: behind a pillar for every blast, slashed at in between. In the
// air and as a spider: slashed between two of her attacks and a step away for each, out of her urns, her exploding nylocas shot down and the red ones killed before they heal her. As a
// spider also: prayed against as she draws, on a yellow spot each for her blast and together for the green ball.

const { act, from, gap, inside, keepUp, key, rank, shareOut } = require("../raid/Stage.BotScripts");

const BLAST_COST = 70;
const PILLAR_COST = 60;
/** What comes down is a tile wider than what stood, and hurts whoever is beside that. */
const RUBBLE_REACH = 2;
const BODY_COST = 45;
const URN_COST = 20;
const BURST_COST = [45, 45, 18];
const CROWD_COST = 1;
const WEB_COST = 60;
const TORNADO_COST = 45;
const BLAST_SPOT_COST = 90;
const PURPLE_COST = 40;
/** How strongly a spot, or the one with the green ball, draws the player. */
const DRAW = 6;
/** How long she is taken to be where she was last seen: the longest she stands still for one attack. */
const UNSEEN_TICKS = 20;
/** From a thing's launch to its landing at the most. */
const FLIGHT_TICKS = 4;
const PURPLE_TICKS = 6;
const WEB_TICKS = 24;
const GREEN_TICKS = 26;
const SHOWN_TICKS = 5;
const POISONERS = 2;
/** She walks a tile a tick after whoever she is at; so far ahead that is reckoned with. */
const CHASE_TICKS = 4;

/** Whether a standing pillar is on the straight line from her middle to the tile. */
function sheltered({ size: width }, pillars, body, x, y) {
  const [fromX, fromY] = [body.x + body.size / 2, body.y + body.size / 2];
  const [toX, toY] = [x + 0.5, y + 0.5];
  const steps = Math.ceil(Math.max(Math.abs(toX - fromX), Math.abs(toY - fromY)) * 4);
  for (let step = 0; step <= steps; step++) {
    const atX = fromX + ((toX - fromX) * step) / steps;
    const atY = fromY + ((toY - fromY) * step) / steps;
    if (pillars.some((pillar) => atX >= pillar.x && atX < pillar.x + width && atY >= pillar.y && atY < pillar.y + width)) return true;
  }
  return false;
}

function onThrone(stage, body) {
  const { room, known, npcs, tick } = stage;
  const { blast } = room;
  known.throneAt ??= tick;
  const last = body.animation === blast.animation ? body.animationTick : known.blastAt;
  known.blastAt = last ?? known.throneAt + blast.first - blast.every;
  const standing = npcs.filter(({ id, hitpoints }) => id === room.pillars.npc && hitpoints > 0);
  const breaking = npcs.filter(({ id, hitpoints }) => id === room.pillars.npc && hitpoints <= 0);
  const covered = new Map();
  const safe = (x, y) => {
    const id = key(x, y);
    if (!covered.has(id)) covered.set(id, sheltered(room.pillars, standing, body, x, y));
    return covered.get(id);
  };
  const cost = (ahead, x, y) => {
    const now = tick + ahead + 1;
    const after = now - known.blastAt - blast.after;
    // Before the first one there is only her throne's own clock to go by.
    const strikes = after >= 0 && after % blast.every <= 1;
    return (strikes && !safe(x, y) ? BLAST_COST : 0) + (breaking.some((pillar) => from({ x, y }, pillar) <= RUBBLE_REACH) ? PILLAR_COST : 0);
  };
  // No blow does more than her shield lets through, however strong.
  keepUp(stage, { protect: "magic", style: "melee", target: body.id, boost: false });
  act(stage, { target: body, style: "melee", floor: room.floor, cost });
}

/** Whether she attacks on a tick, as far as her last animation tells: always, until she has shown one. */
function attacks({ known }, clock, body) {
  if (body.id !== known.clockOf) Object.assign(known, { clockOf: body.id, struck: null, health: 1 });
  known.health = Math.min(known.health, body.hitpoints / body.maxHitpoints);
  const quick = clock.faster && known.health <= clock.faster.under ? clock.faster.every : clock.every;
  const gap = clock.gaps[body.animation];
  if (gap && body.animationTick !== known.struck?.at) known.struck = { at: body.animationTick, gap: gap === clock.every ? quick : gap };
  if (!known.struck) return () => true;
  const next = known.struck.at + known.struck.gap;
  return (now) => now >= next && (now - next) % quick === 0;
}

/** The tornadoes that may be after the player: each keeps to one of the team, and has only ever stepped towards them. */
function hunters({ room, known, npcs, me }) {
  const seen = known.tornadoes ??= new Map();
  const mine = [];
  for (const { id, index, x, y } of npcs) {
    if (id !== room.tornado) continue;
    const last = seen.get(index);
    const towards = !last || last.mine && Math.sign(last.meX - last.x) === x - last.x && Math.sign(last.meY - last.y) === y - last.y;
    const still = last && last.x === x && last.y === y;
    seen.set(index, { x, y, meX: me.x, meY: me.y, mine: still ? last.mine : towards });
    if (seen.get(index).mine) mine.push({ x, y });
  }
  for (const index of seen.keys()) if (!npcs.some((npc) => npc.index === index && npc.id === room.tornado)) seen.delete(index);
  return mine;
}

/** What hangs over the floor in her second and third form: things on their way to a tile, and what walks at the player. */
function hazards(stage, body, strikes) {
  const { room, npcs, projectiles, players, tick, me } = stage;
  const falling = new Map();
  const webs = new Set(npcs.filter(({ id }) => id === room.web.npc).map(({ x, y }) => key(x, y)));
  for (const { id, to, tick: at } of projectiles) {
    if (!to) continue;
    if (id === room.urn && tick - at <= FLIGHT_TICKS) falling.set(key(to.x, to.y), { cost: URN_COST, until: at + FLIGHT_TICKS });
    if (id === room.purple && tick - at <= PURPLE_TICKS) falling.set(key(to.x, to.y), { cost: PURPLE_COST, until: at + PURPLE_TICKS });
    if (id === room.web.projectile && tick - at <= WEB_TICKS && tick - at <= FLIGHT_TICKS) webs.add(key(to.x, to.y));
  }
  const bursting = npcs.filter(({ id, hitpoints }) => room.nylos[id] && hitpoints > 0);
  const tornadoes = hunters(stage);
  // Of two that stand together one makes room: were both to, they would step onto the same tile again.
  const before = players.filter((other) => other.index < me.index);
  const chased = body.interactingPlayer && body.interactingIndex === me.index;
  return (ahead, x, y) => {
    const now = tick + ahead + 1;
    const fall = falling.get(key(x, y));
    let cost = (fall && now <= fall.until ? fall.cost : 0) + (webs.has(key(x, y)) ? WEB_COST : 0);
    const near = from({ x, y }, body) - (chased && body.id === room.forms.spider ? Math.min(ahead, CHASE_TICKS) / 2 : 0);
    if (near <= 1 && strikes(now)) cost += BODY_COST;
    if (ahead <= CHASE_TICKS) {
      for (const nylo of bursting) cost += BURST_COST[Math.max(0, Math.ceil(from({ x, y }, nylo) - ahead / 2))] ?? 0;
      for (const tornado of tornadoes) if (gap(tornado, { x, y }) <= ahead) cost += TORNADO_COST;
    }
    for (const other of before) if (gap(other, { x, y }) <= 1) cost += CROWD_COST;
    return cost;
  };
}

/** The exploding one that is after the player, if it can be shot from where it is no danger. */
const chaser = ({ npcs, me, room }) => npcs.find((npc) => ["ranged", "magic"].includes(room.nylos[npc.id]) && npc.hitpoints > 0
  && npc.interactingPlayer && npc.interactingIndex === me.index);

function flying(stage, body) {
  const { room, known, npcs, tick, me, read } = stage;
  if (body.animation === room.call.animation) known.calledAt = body.animationTick;
  const shielded = known.calledAt !== undefined && tick - known.calledAt < room.call.ticks;
  // From the first call on it is blood she throws, which magic's prayer halves.
  keepUp(stage, { protect: known.calledAt === undefined ? "ranged" : "magic", style: "melee", target: body.id });
  const alive = npcs.filter(({ hitpoints }) => hitpoints > 0);
  // One poisoned arrow turns the purple one against her: two of the team see to that.
  const poisoned = read.getEquipment().some(({ name }) => /\(p\+*\)/.test(name));
  const purple = poisoned && rank(stage) < POISONERS ? alive.find(({ id }) => id === room.athanatos) : null;
  const red = alive.filter(({ id }) => id === room.matomenos).sort((a, b) => a.x - b.x);
  const nylo = chaser(stage);
  const target = nylo ?? red[rank(stage) % Math.max(1, red.length)] ?? purple ?? null;
  const style = nylo ? room.nylos[nylo.id] : target && target === purple ? "ranged" : "melee";
  act(stage, {
    target: target || (shielded ? null : body), style, floor: room.floor, cost: hazards(stage, body, attacks(stage, room.clock.flying, body)),
    far: target || !shielded ? undefined : (x, y) => gap(me, { x, y }) / 2,
  });
}

function spider(stage, body) {
  const { room, known, npcs, tick, me, players, graphics, projectiles, write } = stage;
  const drawn = room.casts[body.animation];
  if (drawn) known.cast = drawn;
  keepUp(stage, { protect: known.cast ?? "magic", style: "melee", target: body.id, above: room.clock.spider.hits });
  const web = npcs.find((npc) => npc.id === room.web.npc && npc.x === me.x && npc.y === me.y);
  if (web) {
    if (me.targetIndex !== web.index) write.interactNpc(web.index, "Attack");
    return;
  }
  const cost = hazards(stage, body, attacks(stage, room.clock.spider, body));
  const spots = graphics.filter(({ id, tick: at }) => id === room.safe.graphic && tick - at <= SHOWN_TICKS);
  const strikesAt = body.animation === room.safe.animation ? body.animationTick + room.safe.lands : -1;
  if (strikesAt > tick) {
    if (known.spotFor !== strikesAt) Object.assign(known, { spotFor: strikesAt, spots: new Map() });
    for (const { x, y } of spots) known.spots.set(key(x, y), { x, y });
    // Not all of them are in view, nor is all of the team: whoever is nearest one has it, and that is settled again as they walk.
    const tiles = [...known.spots.values()].sort((a, b) => a.x - b.x || a.y - b.y);
    const spot = shareOut(me, players.filter((player) => inside(room.floor, player)), tiles);
    const middle = { x: Math.round((room.floor.minX + room.floor.maxX) / 2), y: Math.round((room.floor.minY + room.floor.maxY) / 2) };
    // Nothing hurts her meanwhile. It counts only who stands there as she strikes: until then a tornado can be led about.
    act(stage, {
      style: "melee", floor: room.floor, far: (x, y) => gap(spot ?? middle, { x, y }) * DRAW,
      cost: (ahead, x, y) => cost(ahead, x, y) + (spot && tick + ahead + 1 === strikesAt && (x !== spot.x || y !== spot.y) ? BLAST_SPOT_COST : 0),
    });
    return;
  }
  const ball = projectiles.filter(({ id }) => id === room.green.projectile).at(-1);
  if (ball && (known.green === undefined || ball.tick - known.green.at > GREEN_TICKS)) {
    const first = [me, ...players].find(({ index }) => ball.target?.player && index === ball.target.index);
    if (first) known.green = { at: ball.tick, x: first.x, y: first.y };
  }
  const together = known.green && ball && tick - ball.tick <= GREEN_TICKS / 3 ? known.green : null;
  const nylo = chaser(stage);
  act(stage, {
    target: nylo ?? body, style: nylo ? room.nylos[nylo.id] : "melee", floor: room.floor, cost,
    ...(together && { far: (x, y) => gap(together, { x, y }) * DRAW }),
  });
}

function turn(stage) {
  const { room, npcs, known, tick } = stage;
  const { forms } = room;
  const seen = npcs.find(({ id }) => Object.values(forms).includes(id));
  if (seen) known.body = { ...seen, seenAt: tick };
  // From the far end of the floor she is out of sight: she is where she was, and what she had begun still comes.
  const body = seen ?? (known.body && tick - known.body.seenAt <= UNSEEN_TICKS ? known.body : null);
  if (!body) return;
  if (body.id === forms.throne && body.hitpoints > 0) onThrone(stage, body);
  else if (body.id === forms.first && body.hitpoints > 0) flying(stage, body);
  else if (body.id === forms.spider && body.hitpoints > 0) spider(stage, body);
  else if (body.id !== forms.waiting) {
    // Between two forms: away from the pillars, that all come down with her throne, and from where she lands.
    keepUp(stage, { protect: "ranged", style: "melee", boost: false });
    const pillars = [...room.pillars.tiles.map((tile) => ({ ...tile, size: room.pillars.size }))];
    const cost = (ahead, x, y) => (body.id !== forms.dead && !known.calledAt && pillars.some((pillar) => from({ x, y }, pillar) <= RUBBLE_REACH) ? PILLAR_COST : 0)
      + (from({ x, y }, { ...room.landing, size: 3 }) <= 1 ? BODY_COST : 0);
    act(stage, { style: "melee", floor: room.floor, cost });
  }
}

module.exports = { turn, sheltered };
