"use strict";

// The Brimhaven Agility Arena, played as a player plays it: it pays Cap'n Izzy, climbs down, and follows the arrow from pillar to pillar the
// quickest way its Agility opens, tags the dispenser and waits for the next arrow in the middle. The grid and what lies between its pillars
// are `sdk.data`'s (bossFight("Brimhaven Agility Arena")).

const { apart, inBox, nearest, takeWay, SCENE } = require("./Rounds.BotScripts");
const Supplies = require("../boss-fighter/Supplies.BotScripts");

const ACTIVITY = "Brimhaven Agility Arena";
const TRAVEL_TICKS = 3000;
const EAT_AT = 0.5;
/** Tiles round a pillar's middle that are its platform or the end of a crossing. */
const PLATFORM = 3;
/** Standing still for so long, the last click came to nothing: longer than a player waits for the darts to pass. */
const PATIENCE = 9;
/** A walk ends where a trap carried it to: after so long standing it walks on. */
const WALK_ON = 2;
/** The minute the ladder is closed after a visit. */
const REENTRY_TICKS = 105;
const TIRED_ENERGY = 30;

const keyOf = ([x, y]) => `${x},${y}`;
const middle = ({ x, y, step, z }, [px, py]) => ({ x: x + px * step, y: y + py * step, z });

/** The pillar a tile belongs to: the nearest one. */
function pillarAt({ x, y }, grid) {
  const cell = (value, origin) => Math.min(grid.size - 1, Math.max(0, Math.round((value - origin) / grid.step)));
  return [cell(x, grid.x), cell(y, grid.y)];
}

/** The quickest way over the gaps from one pillar to another at this level: `{ gap, to }` each, or null when there is none. */
function route({ gaps }, level, from, to) {
  const open = [{ at: from, ticks: 0, way: [] }];
  const done = new Set();
  while (open.length) {
    open.sort((a, b) => a.ticks - b.ticks);
    const { at, ticks, way } = open.shift();
    if (done.has(keyOf(at))) continue;
    if (keyOf(at) === keyOf(to)) return way;
    done.add(keyOf(at));
    for (const gap of gaps) {
      if (gap.level > level) continue;
      const [x, y] = gap.from;
      const end = gap.axis === "x" ? [x + 1, y] : [x, y + 1];
      const next = keyOf(gap.from) === keyOf(at) ? end : keyOf(end) === keyOf(at) ? gap.from : null;
      if (next) open.push({ at: next, ticks: ticks + gap.ticks, way: [...way, { gap, to: next }] });
    }
  }
  return null;
}

/** The box between two pillars a gap's obstacle stands in, with the tiles beside it. */
function between(grid, { axis, from }) {
  const { x, y, z } = middle(grid, from);
  const [along, across] = [[1, grid.step - 1], [-2, 2]];
  const [dx, dy] = axis === "x" ? [along, across] : [across, along];
  return { minX: x + dx[0], maxX: x + dx[1], minY: y + dy[0], maxY: y + dy[1], z };
}

/** The loc to click for a gap: the nearest piece of it, of planks one of the lane without a broken board. */
function pieceOf(sdk, { grid, brokenPlank }, gap, me, level) {
  const box = between(grid, gap);
  const pieces = sdk.client.read.getNearbyLocs({ radius: SCENE }).filter((loc) => loc.name === gap.object && inBox({ x: loc.x, y: loc.y, z: grid.z }, box));
  const lane = (loc) => (gap.axis === "x" ? loc.y : loc.x);
  const broken = new Set(level < brokenPlank.safeLevel ? pieces.filter(({ id }) => id === brokenPlank.id).map(lane) : []);
  return nearest(me, pieces.filter((loc) => loc.options.includes(gap.option) && !broken.has(lane(loc))));
}

/** Whether to step out between the saw blades now: they are down and were up a moment ago, so they stay down for the way across. */
function sawClear(sdk, state, gap) {
  const up = sdk.client.read.getNearbyLocs({ radius: SCENE }).some(({ id, x, y }) => id === state.facts.saw.up && gap.tiles.some(([tx, ty]) => tx === x && ty === y));
  const fell = state.sawUp && !up;
  state.sawUp = up;
  return fell;
}

const tickets = (sdk, { reward }) => sdk.client.read.getInventory({ notes: false }).filter(({ name }) => name === reward.ticket).reduce((sum, { count }) => sum + count, 0);

const brimhavenAgilityArena = {
  id: "brimhaven_agility_arena",
  name: "Brimhaven Agility Arena",
  description: "Follows the arrow round the Brimhaven Agility Arena, the quickest way its Agility opens, and collects the tickets and vouchers.",
  members: true,
  params: {
    tickets: { type: "number", label: "Tickets (0 = forever)", default: 0, min: 0 },
  },
  onStart({ sdk, state }) {
    const facts = sdk.data.server.bossFight(ACTIVITY);
    Object.assign(state, { facts, before: tickets(sdk, facts), won: 0, arrows: 0, arrow: null, tagged: null, last: null, stillSince: 0, going: null, sawUp: false, back: false });
  },
  tasks: [
    {
      name: "climb back up",
      when: ({ sdk, state }) => {
        const { floor, below } = state.facts;
        return inBox(sdk.client.read.getPlayer(), { ...floor, z: below.z });
      },
      async run({ sdk, state }) {
        const { read, write, actions } = sdk.client;
        const { below } = state.facts;
        const rope = nearest(read.getPlayer(), read.getNearbyLocs({ radius: SCENE }).filter(({ name, options }) => name === below.object && options.includes(below.option)));
        if (!rope) throw new Error("No climbing rope in sight");
        write.interactLoc(rope.x, rope.y, rope.id, below.option);
        await actions.waitForCondition(() => read.getPlayer().z !== below.z, SCENE).catch(() => null);
        state.going = null;
      },
    },
    {
      name: "follow the arrow",
      when: ({ sdk, state }) => inBox(sdk.client.read.getPlayer(), state.facts.floor),
      async run({ sdk, state, params, log }) {
        const { read, write, actions } = sdk.client;
        const { facts } = state;
        const { grid } = facts;
        const tick = read.tick();
        const me = read.getPlayer();
        const wait = () => actions.waitForTicks(1);
        const won = tickets(sdk, facts) - state.before;
        if (won > state.won) {
          state.won = won;
          state.tagged = state.arrow;
          log(`Ticket ${won} at arrow ${state.arrows}`);
        }
        if (params.tickets > 0 && state.won >= params.tickets) return "stop";
        if (me.hitpoints < me.maxHitpoints * EAT_AT && Supplies.eat(sdk)) state.going = null;
        else Supplies.keepRunning(sdk, TIRED_ENERGY);

        const hint = read.getHintArrow();
        const arrow = Number.isFinite(hint?.x) ? keyOf(pillarAt(hint, grid)) : null;
        if (arrow !== state.arrow) Object.assign(state, { arrow, arrows: state.arrows + 1, tagged: null });
        if (!state.last || apart(me, state.last) > 0) state.stillSince = tick;
        state.last = { x: me.x, y: me.y };
        const still = tick - state.stillSince;
        const at = pillarAt(me, grid);
        const onPlatform = apart(me, middle(grid, at)) <= PLATFORM;
        // A crossing goes by itself: nothing is clicked before it ends, or has clearly come to nothing.
        const over = onPlatform && still >= 1 && state.going && keyOf(at) === keyOf(state.going.to);
        if (state.going && !over && still < (state.going.gap.option ? PATIENCE : WALK_ON)) return wait();
        // Between two pillars it goes on to the one it set out for.
        const underway = state.going && !over && !onPlatform ? state.going : null;
        state.going = null;

        const waiting = !arrow || state.tagged === arrow;
        const goal = waiting ? [2, 2] : arrow.split(",").map(Number);
        if (keyOf(at) === keyOf(goal) && onPlatform) {
          if (waiting) return wait();
          const { x, y } = middle(grid, at);
          const dispenser = read.getNearbyLocs({ radius: SCENE }).find((loc) => loc.x === x && loc.y === y && loc.options.includes(facts.dispenser.option));
          if (dispenser) write.interactLoc(dispenser.x, dispenser.y, dispenser.id, facts.dispenser.option);
          await actions.waitForCondition(() => tickets(sdk, facts) - state.before > state.won, 5).catch(() => null);
          return actions.dismissBlockingUI();
        }
        const level = read.getSkill(facts.skill.name).level;
        // Knocked back onto a trap's first tile there is no walking on, and only stepping onto it sets it off: back to the platform, and again.
        const here = keyOf([me.x, me.y]);
        if (underway && !underway.gap.option && underway.clickedAt === here) state.back = true;
        if (state.back && !onPlatform) {
          const { x, y } = middle(grid, at);
          if (still >= 1) write.walk(x + Math.sign(me.x - x), y + Math.sign(me.y - y));
          return wait();
        }
        state.back = false;
        const step = underway ?? route(facts, level, at, goal)?.[0];
        if (!step) {
          // Off its platform with nowhere to go: back onto it.
          const { x, y } = middle(grid, at);
          if (!onPlatform && still >= WALK_ON) write.walk(x + Math.sign(me.x - x), y + Math.sign(me.y - y));
          return wait();
        }
        const { gap, to } = step;
        // Past an obstacle that ends short of the platform (a wall, a swing) the rest is a walk; clicking it again would take it back.
        const across = underway && keyOf(at) === keyOf(to);
        if (gap.option && !across) {
          const piece = pieceOf(sdk, facts, gap, me, level);
          if (!piece) return wait();
          write.interactLoc(piece.x, piece.y, piece.id, gap.option);
        } else {
          const far = middle(grid, to);
          const near = middle(grid, keyOf(gap.from) === keyOf(to) ? [gap.from[0] + Number(gap.axis === "x"), gap.from[1] + Number(gap.axis === "y")] : gap.from);
          const sign = { x: Math.sign(far.x - near.x), y: Math.sign(far.y - near.y) };
          const past = gap.tiles?.every(([x, y]) => (me.x - x) * sign.x + (me.y - y) * sign.y > 0);
          if (gap.tiles && !past) {
            const edge = [...gap.tiles].sort((a, b) => apart(near, { x: a[0], y: a[1] }) - apart(near, { x: b[0], y: b[1] }))[0];
            const stand = { x: edge[0] - sign.x, y: edge[1] - sign.y };
            if (me.x !== stand.x || me.y !== stand.y) {
              if (still >= 1) write.walk(stand.x, stand.y);
              state.going = underway;
              return wait();
            }
            if (!sawClear(sdk, state, gap)) {
              state.going = underway;
              return wait();
            }
          }
          write.walk(far.x - sign.x, far.y - sign.y);
        }
        Object.assign(state, { going: { gap, to, clickedAt: here }, stillSince: tick });
        return wait();
      },
    },
    {
      name: "pay and climb down",
      async run({ sdk, state, log }) {
        const { read, write, actions } = sdk.client;
        const { fee, entrance, floor, refusal } = state.facts;
        const { x, y, z } = entrance.tile;
        const walked = await actions.walkTo(x, y, 2, { z, timeoutTicks: TRAVEL_TICKS });
        if (!walked.success) throw new Error(`Could not reach the arena: ${walked.message}`);
        if (read.getVarbit(fee.varbit) === 0) {
          if (read.countInventoryItems("Coins") < fee.coins) {
            log(`Cap'n Izzy asks for ${fee.coins} coins`);
            return "stop";
          }
          const izzy = () => read.getNearbyNpcs({ radius: SCENE }).find(({ name }) => name === fee.npc);
          await actions.waitForCondition(() => Boolean(izzy()), 4).catch(() => null);
          if (!izzy()) throw new Error(`No ${fee.npc} in sight`);
          write.interactNpc(izzy().index, fee.option);
          await actions.waitForCondition(() => read.getVarbit(fee.varbit) > 0, SCENE).catch(() => null);
          await actions.dismissBlockingUI();
        }
        const heard = () => String(read.getDialog()?.text ?? "").startsWith(refusal);
        const inside = await takeWay({ sdk, log: () => {} }, entrance, () => inBox(read.getPlayer(), floor) || heard());
        if (inside && heard()) {
          await actions.dismissBlockingUI();
          await actions.waitForTicks(REENTRY_TICKS);
        }
        return undefined;
      },
    },
  ],
};

module.exports = { brimhavenAgilityArena, _test: { pillarAt, route, between } };
