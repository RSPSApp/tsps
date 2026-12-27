"use strict";

// Verzik Vitur. On her throne: behind a pillar for every blast, at her with the Dawnbringer and whatever cuts deepest in between. In the
// air: shot from a few tiles off, out of her urns, her exploding nylocas shot down and the red ones killed before they heal her. As a
// spider: led round the room, prayed against as she draws, on a yellow spot each for her blast and together for the green ball.

const Gear = require("../../pvp-fighter/Gear.BotScripts");
const { act, from, gap, inside, keepUp, key, rank, shareOut } = require("./Stage.BotScripts");

const BLAST_COST = 70;
const PILLAR_COST = 60;
const BODY_COST = 45;
const URN_COST = 20;
const BURST_COST = [45, 45, 18];
const CROWD_COST = 1;
const WEB_COST = 60;
const TORNADO_COST = 25;
const PURPLE_COST = 40;
/** How strongly a spot, or the one with the green ball, draws the player. */
const DRAW = 6;
/** From a thing's launch to its landing at the most. */
const FLIGHT_TICKS = 4;
const PURPLE_TICKS = 6;
const WEB_TICKS = 24;
const GREEN_TICKS = 26;
const SHOWN_TICKS = 5;
const SPECIAL_ENERGY = 35;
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
  const { room, known, npcs, tick, me, read, write, visit, fight, own } = stage;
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
    return (strikes && !safe(x, y) ? BLAST_COST : 0) + (breaking.some((pillar) => from({ x, y }, pillar) <= 1) ? PILLAR_COST : 0);
  };
  const staff = read.getInventory().find(({ id }) => id === room.dawnbringer);
  const holds = !!staff || read.getEquipment().some(({ id }) => id === room.dawnbringer);
  if (staff) Gear.equip(stage.sdk, staff.id);
  else if (holds && read.specialEnergy(read.self()) >= SPECIAL_ENERGY && !read.specialActive(read.self()) && fight.clickDue(visit, "special", tick)) write.specialAttack();
  const dropped = !holds && read.getGroundItems({ radius: 16 }).find(({ id }) => id === room.dawnbringer);
  keepUp(stage, { protect: "magic", style: "melee", target: body.id });
  if (dropped && rank(stage) === 0 && fight.clickDue(visit, "staff", tick)) {
    write.pickup(dropped.x, dropped.y, dropped.id);
    return;
  }
  stage.keeps = holds;
  act(stage, { target: body, style: holds ? own : "melee", floor: room.floor, cost });
}

/** What hangs over the floor in her second and third form: things on their way to a tile, and what walks at the player. */
function hazards({ room, npcs, projectiles, players, tick, me }, body) {
  const falling = new Map();
  const webs = new Set(npcs.filter(({ id }) => id === room.web.npc).map(({ x, y }) => key(x, y)));
  for (const { id, to, tick: at } of projectiles) {
    if (!to) continue;
    if (id === room.urn && tick - at <= FLIGHT_TICKS) falling.set(key(to.x, to.y), { cost: URN_COST, until: at + FLIGHT_TICKS });
    if (id === room.purple && tick - at <= PURPLE_TICKS) falling.set(key(to.x, to.y), { cost: PURPLE_COST, until: at + PURPLE_TICKS });
    if (id === room.web.projectile && tick - at <= WEB_TICKS && tick - at <= FLIGHT_TICKS) webs.add(key(to.x, to.y));
  }
  const bursting = npcs.filter(({ id, hitpoints }) => room.nylos[id] && hitpoints > 0);
  const tornadoes = npcs.filter(({ id }) => id === room.tornado);
  const chased = body.interactingPlayer && body.interactingIndex === me.index;
  return (ahead, x, y) => {
    const now = tick + ahead + 1;
    const fall = falling.get(key(x, y));
    let cost = (fall && now <= fall.until ? fall.cost : 0) + (webs.has(key(x, y)) ? WEB_COST : 0);
    const near = from({ x, y }, body) - (chased && body.id === room.forms.spider ? Math.min(ahead, CHASE_TICKS) / 2 : 0);
    if (near <= 1) cost += BODY_COST;
    if (ahead <= CHASE_TICKS) {
      for (const nylo of bursting) cost += BURST_COST[Math.max(0, Math.ceil(from({ x, y }, nylo) - ahead / 2))] ?? 0;
      for (const tornado of tornadoes) if (from({ x, y }, tornado) - ahead / 2 <= 0) cost += TORNADO_COST;
    }
    for (const other of players) if (gap(other, { x, y }) <= 1) cost += CROWD_COST;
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
  keepUp(stage, { protect: known.calledAt === undefined ? "ranged" : "magic", style: "ranged", target: body.id });
  const alive = npcs.filter(({ hitpoints }) => hitpoints > 0);
  const poisoned = read.getEquipment().some(({ name }) => /\(p\+*\)/.test(name));
  const red = alive.filter(({ id }) => id === room.matomenos).sort((a, b) => a.x - b.x);
  const nylo = chaser(stage);
  const target = nylo ?? red[rank(stage) % Math.max(1, red.length)] ?? (poisoned && alive.find(({ id }) => id === room.athanatos)) ?? null;
  act(stage, {
    target: target || (shielded ? null : body), style: nylo ? room.nylos[nylo.id] : "ranged", floor: room.floor, cost: hazards(stage, body),
    far: target || !shielded ? undefined : (x, y) => gap(me, { x, y }) / 2,
  });
}

function spider(stage, body) {
  const { room, known, npcs, tick, me, players, graphics, projectiles, write } = stage;
  const drawn = room.casts[body.animation];
  if (drawn) known.cast = drawn;
  keepUp(stage, { protect: known.cast ?? "magic", style: "ranged", target: body.id });
  const web = npcs.find((npc) => npc.id === room.web.npc && npc.x === me.x && npc.y === me.y);
  if (web) {
    if (me.targetIndex !== web.index) write.interactNpc(web.index, "Attack");
    return;
  }
  const cost = hazards(stage, body);
  const spots = graphics.filter(({ id, tick: at }) => id === room.safe.graphic && tick - at <= SHOWN_TICKS);
  if (body.animation === room.safe.animation && tick - body.animationTick <= room.safe.lands && spots.length) {
    const tiles = [...new Map(spots.map(({ x, y }) => [key(x, y), { x, y }])).values()].sort((a, b) => a.x - b.x || a.y - b.y);
    const spot = shareOut(me, players.filter((player) => inside(room.floor, player)), tiles);
    act(stage, { style: "ranged", floor: room.floor, cost: (ahead, x, y) => cost(ahead, x, y) / 2, far: spot ? (x, y) => gap(spot, { x, y }) * DRAW * 2 : undefined });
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
    target: nylo ?? body, style: nylo ? room.nylos[nylo.id] : "ranged", floor: room.floor, cost,
    ...(together && { far: (x, y) => gap(together, { x, y }) * DRAW }),
  });
}

function turn(stage) {
  const { room, npcs, known } = stage;
  const { forms } = room;
  const body = npcs.find(({ id }) => Object.values(forms).includes(id));
  if (!body) return;
  if (body.id === forms.throne && body.hitpoints > 0) onThrone(stage, body);
  else if (body.id === forms.first && body.hitpoints > 0) flying(stage, body);
  else if (body.id === forms.spider && body.hitpoints > 0) spider(stage, body);
  else if (body.id !== forms.waiting) {
    // Between two forms: away from the pillars, that all come down with her throne, and from where she lands.
    keepUp(stage, { protect: "ranged", style: "ranged" });
    const pillars = [...room.pillars.tiles.map((tile) => ({ ...tile, size: room.pillars.size }))];
    const cost = (ahead, x, y) => (body.id !== forms.dead && !known.calledAt && pillars.some((pillar) => from({ x, y }, pillar) <= 1) ? PILLAR_COST : 0)
      + (from({ x, y }, { ...room.landing, size: 3 }) <= 1 ? BODY_COST : 0);
    act(stage, { style: "ranged", floor: room.floor, cost });
  }
}

module.exports = { turn, sheltered };
