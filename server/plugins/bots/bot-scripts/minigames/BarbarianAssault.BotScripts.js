"use strict";

// Barbarian Assault, played as a player plays it: down the Outpost's ladder with a role, then the ten waves. Each role does what its screen
// says it is told to, tells its partner what the screen says to tell, and in the last wave passes the Queen's egg on. The arena, the
// screens and what every call means are `sdk.data`'s (bossFight("Barbarian Assault")).

const Supplies = require("../boss-fighter/Supplies.BotScripts");
const { SCENE, apart, nearest } = require("./Rounds.BotScripts");

const ACTIVITY = "Barbarian Assault";
/** In the order a bot that plays any of them takes them: two defenders hold the traps better than two attackers clear the rest. */
const ROLES = ["defender", "attacker", "collector", "healer"];
/** What a defender says so that a second one takes the other trap. */
const CLAIM = "I'll take the $side trap";
const CLAIMED = /^I'll take the (west|east) trap$/;
const TRAVEL_TICKS = 3000;
const DIALOG_TICKS = 12;
const EAT_AT = 0.4;
/** A click that has come to nothing for so long is made again. */
const CLICK_AGAIN = 6;
/** The attacker fetches arrows under this many of a kind. */
const FEW_ARROWS = 20;
/** The collector goes to the hopper with this many, or with what it has when no egg is to be had. */
const HOPPER_LOAD = 5;
const PACK_SLOTS = 28;
/** Eggs its bag has no room for go in the pack: these slots stay free, for the Queen's eggs. */
const FREE_SLOTS = 3;
/** The healer goes to a teammate under this share of their health. */
const HURT = 0.6;
/** A tile with someone else's bait is left alone for so long. */
const LEFT_ALONE = 25;
/** Logs for the traps, fetched together. */
const LOGS = 2;
const SPIKES = 3;
/** A runner that comes down the middle is led on by bait this far from the trap: from there it sees the trap's own. */
const LEAD = 6;
/** The west trap's trail, from the trap: each piece in sight of the one before. */
const TRAIL = [[11, -10], [6, -5]];
/** The lead lies this far south of the launchers' row, where nothing stands in the way. */
const BAIT_ROW = 2;

const inside = ([minX, minY, maxX, maxY], { x, y }) => x >= minX && x <= maxX && y >= minY && y <= maxY;
const at = ([x, y]) => ({ x, y });
const fieldOf = ({ sdk, state }) => state.facts.fields.find(({ bounds }) => inside(bounds, sdk.client.read.getPlayer())) ?? null;
const text = ({ sdk }, screen, child) => sdk.client.read.getWidgetText((screen << 16) | child) ?? "";
const roleNow = ({ sdk, state }) => ROLES.find((role) => sdk.client.read.isInterfaceOpen(state.facts.roles[role].screen)) ?? null;
const held = ({ sdk }, id) => sdk.client.read.getInventory({ notes: false }).find((item) => item.id === id) ?? null;
const count = ({ sdk }, id) => sdk.client.read.getInventory({ notes: false }).reduce((sum, item) => sum + (item.id === id ? item.amount : 0), 0);
const npcs = ({ sdk }, ...names) => sdk.client.read.getNearbyNpcs({ radius: SCENE }).filter((npc) => names.includes(npc.name) && npc.hitpoints !== 0);
/** Its own arena's objects: the scene shows the other one's too. */
function locs(ctx, ids) {
  const bounds = fieldOf(ctx)?.bounds;
  return ctx.sdk.client.read.getNearbyLocs({ radius: SCENE }).filter((loc) => ids.includes(loc.id) && (!bounds || inside(bounds, loc)));
}

/** Whether this click is to be made now: it is a new one, or the last one has come to nothing. */
function due({ sdk, state }, key) {
  const tick = sdk.client.read.tick();
  if (state.click === key && tick - state.clickedAt < CLICK_AGAIN) return false;
  Object.assign(state, { click: key, clickedAt: tick });
  return true;
}

/** An object's option, clicked once and then only when nothing comes of it. Always true: this turn is spent. */
function useLoc(ctx, ids, option) {
  const loc = nearest(ctx.sdk.client.read.getPlayer(), locs(ctx, ids));
  if (loc && due(ctx, `${option} ${loc.id} ${loc.x} ${loc.y}`)) ctx.sdk.client.write.interactLoc(loc.x, loc.y, loc.id, option);
  return !!loc;
}

function walk(ctx, tile) {
  if (due(ctx, `walk ${tile.x} ${tile.y}`)) ctx.sdk.client.write.walk(tile.x, tile.y);
  return true;
}

/** To the middle of the arena, from where most of it is in sight. */
function toMiddle(ctx) {
  const [a, b] = fieldOf(ctx).traps.map(at);
  const middle = { x: Math.round((a.x + b.x) / 2), y: Math.min(a.y, b.y) - BAIT_ROW };
  return apart(ctx.sdk.client.read.getPlayer(), middle) > 3 && walk(ctx, middle);
}

function take(ctx, item) {
  if (due(ctx, `take ${item.id} ${item.x} ${item.y}`)) ctx.sdk.client.write.pickup(item.x, item.y, item.id);
  return true;
}

/** Everything its horn has to tell: what the screen asks for, once each time that changes. */
function call(ctx, role) {
  const { sdk, state } = ctx;
  const { roles, calls } = state.facts;
  const wanted = text(ctx, roles[role].screen, roles[role].shout);
  const horn = sdk.client.read.getInventory({ notes: false }).find(({ id }) => roles[role].horn.includes(id));
  if (!horn || !calls[wanted] || state.called === wanted) return;
  state.called = wanted;
  sdk.client.write.useItem(horn.slot, calls[wanted].tell);
}

/** A teammate with that role: one it knows to have it, else the nearest it hasn't been told otherwise about. */
function mate({ sdk, state }, role) {
  const { read } = sdk.client;
  const others = read.nearbyPlayers(read.self()).sort((a, b) => apart(read.location(a), read.getPlayer()) - apart(read.location(b), read.getPlayer()));
  return others.find((one) => state.knows.get(read.name(one)) === role) ?? others.find((one) => !state.knows.has(read.name(one)) && !state.not.has(`${read.name(one)} ${role}`));
}

/** Who has which role, as the lines about the eggs tell. */
function learn({ sdk, state }) {
  const { read } = sdk.client;
  for (const { text: line, from } of read.getNewChat()) {
    if (CLAIMED.test(line) && from && from !== read.name(read.self())) state.rival = from;
    if (/^Give the .* egg to the/.test(line) && state.offered) state.not.add(`${state.offered.name} ${state.offered.role}`);
    const given = /^You hand the .* egg to (.+)\.$/.exec(line);
    if (given && state.offered) state.knows.set(given[1], state.offered.role);
    const done = new RegExp(state.facts.complete).exec(line);
    if (done) state.waves.push({ wave: Number(done[1]), points: Number(done[2]) });
    if (line.includes(state.facts.joined)) state.queued = true;
    if (line.includes(state.facts.left)) state.queued = false;
    if (/^The cannon (is empty|needs omega eggs)/.test(line)) state.loaded = false;
    // Another defender's bait lies there, which only they can see.
    if (/^There is already bait here/.test(line) && state.dropped) state.taken.set(state.dropped, read.tick() + LEFT_ALONE);
    if (/^You collect a (red|green|blue) egg/.test(line)) state.eggs++;
    if (/^You load \d+ egg/.test(line)) Object.assign(state, { eggs: 0, loaded: true });
    if (/^You load an omega egg|^The hopper is full of omega/.test(line)) state.omega = true;
    if (/^You fire an omega egg/.test(line)) state.omega = false;
    // So it says too when the hopper is full of that colour: then some have to be shot first.
    if (/^You have no eggs to load/.test(line)) Object.assign(state, { eggs: 0, loaded: true });
  }
}

/** The Queen's egg in its hands, taken a step further. */
function passEgg(ctx, role) {
  const { sdk, state } = ctx;
  const { read, write } = sdk.client;
  // One in the hopper goes at the Queen before the next.
  if (state.omega) return useLoc(ctx, state.facts.launchers, "Shoot");
  for (const step of state.facts.chain) {
    const egg = step.role === role && held(ctx, step.egg);
    if (!egg) continue;
    if (step.to) {
      const other = mate(ctx, step.to);
      if (!other) return false;
      state.offered = { name: read.name(other), role: step.to };
      if (due(ctx, `give ${step.egg} ${state.offered.name}`)) write.useItemOnPlayer(egg.slot, read.index(other));
      return true;
    }
    if (step.with) {
      const other = held(ctx, step.with);
      if (!other) continue;
      write.useItemOnItem(other.slot, egg.slot);
      return true;
    }
    const loc = nearest(read.getPlayer(), locs(ctx, step.at));
    if (loc && due(ctx, `egg ${step.egg} ${loc.x} ${loc.y}`)) write.useItemOnLoc(egg.slot, loc.x, loc.y, loc.id);
    return !!loc;
  }
  return false;
}

/**
 * Where bait goes, in the order it is laid: a trail to the west trap from where every runner comes past on its way out, then the east trap's.
 * A piece feeds one runner and they come together, so each trap has a few, all on its far side: a runner that stops short of those stands
 * on the trap.
 */
function baitSpots(traps, side) {
  const [west, east] = traps.sort((a, b) => a.x - b.x);
  const lead = (trap, dx, dy) => ({ x: trap.x + dx, y: trap.y + dy, trap, lead: true });
  const about = (trap, out) => [{ ...trap, trap }, { x: trap.x + out, y: trap.y, trap }, { x: trap.x + out, y: trap.y - 1, trap }];
  const trail = (trap, out) => TRAIL.map(([dx, dy]) => lead(trap, -out * dx, dy));
  const second = (trap, out) => lead(trap, -out * (TRAIL[0][0] - 1), TRAIL[0][1]);
  if (side === "west") return [...trail(west, -1), ...about(west, -1), second(west, -1), lead(west, LEAD, -BAIT_ROW)];
  if (side === "east") return [...trail(east, 1), ...about(east, 1), lead(east, -LEAD, -BAIT_ROW), second(east, 1)];
  return [...trail(west, -1), ...about(west, -1), lead(east, -LEAD, -BAIT_ROW), ...about(east, 1), second(west, -1)];
}

/** Which trap is its own: it says it takes the west one, and gives way to another defender who said so and comes first by name. Null while it is alone. */
function sideOf({ sdk, state }) {
  const { read, write } = sdk.client;
  const mine = read.name(read.self());
  if (!state.claimed) {
    state.claimed = true;
    write.say(CLAIM.replace("$side", "west"));
  }
  return state.rival ? (state.rival.localeCompare(mine) < 0 ? "east" : "west") : null;
}

const PLAY = {
  /** The called arrows into the Fighters and Rangers. */
  attacker(ctx, heard) {
    const { sdk, state } = ctx;
    const { read, write } = sdk.client;
    const { calls, machines, penance, mushrooms, spikes } = state.facts;
    const arrows = Object.values(calls).map(({ arrow }) => arrow).filter(Boolean);
    const worn = read.equipment(read.self())[sdk.data.server.slots.ammunition];
    if (!heard?.arrow) return false;
    if (worn?.id !== heard.arrow) {
      const stack = held(ctx, heard.arrow);
      if (stack) return write.useItem(stack.slot, "Wield"), true;
      return useLoc(ctx, [machines.attacker], "Take-Arrows");
    }
    if (arrows.some((id) => count(ctx, id) + (worn.id === id ? worn.amount : 0) < FEW_ARROWS)) return useLoc(ctx, [machines.attacker], "Take-Arrows");
    if (count(ctx, spikes) < SPIKES && locs(ctx, mushrooms).length) return useLoc(ctx, mushrooms, "Get-Spikes");
    const foes = npcs(ctx, penance.fighter, penance.ranger, penance.spawn);
    const foe = foes.find(({ index }) => index === state.foe) ?? nearest(read.getPlayer(), foes);
    if (!foe) return false;
    state.foe = foe.index;
    if (due(ctx, `attack ${foe.index} ${worn.id}`)) write.interactNpc(foe.index, "Attack");
    return true;
  },

  /** The called eggs into the bag, then the hopper, then at the Penance. */
  collector(ctx, heard) {
    const { sdk, state } = ctx;
    const { read } = sdk.client;
    const { hoppers, launchers, yellowEgg, calls } = state.facts;
    const me = read.getPlayer();
    const lying = read.getGroundItems({ radius: SCENE });
    const queens = nearest(me, lying.filter(({ id }) => id === yellowEgg));
    if (queens) return take(ctx, queens);
    const egg = nearest(me, lying.filter(({ id }) => id === heard?.egg));
    const pack = read.getInventory();
    if (egg && state.eggs < HOPPER_LOAD && pack.length < PACK_SLOTS - FREE_SLOTS) return take(ctx, egg);
    if (state.eggs) return useLoc(ctx, hoppers, "Load");
    if (state.loaded) return useLoc(ctx, launchers, "Shoot");
    return pack.some(({ id }) => Object.values(calls).some((one) => one.egg === id)) && useLoc(ctx, hoppers, "Load");
  },

  /** The called bait in a row between the traps, and the traps kept in order. */
  defender(ctx, heard) {
    const { sdk, state } = ctx;
    const { read, write } = sdk.client;
    const { machines, brokenTrap, repair, calls, penance } = state.facts;
    const me = read.getPlayer();
    const { traps, supplies } = fieldOf(ctx);
    const lying = read.getGroundItems({ radius: SCENE });
    const baits = Object.values(calls).map(({ bait }) => bait).filter(Boolean);
    const broken = locs(ctx, [brokenTrap]);
    const ready = count(ctx, repair.logs) > 0 && held(ctx, repair.hammer);
    if (broken.length && ready) return useLoc(ctx, [brokenTrap], "Fix");
    if (!heard?.bait) return false;
    if (!held(ctx, heard.bait)) return useLoc(ctx, [machines.defender], heard.fetch);
    const fetch = !held(ctx, repair.hammer) ? repair.hammer : count(ctx, repair.logs) < 1 || (state.fetching && count(ctx, repair.logs) < LOGS) ? repair.logs : null;
    state.fetching = !!fetch;
    const spots = baitSpots(traps.map(at), sideOf(ctx));
    const bare = spots.filter((spot) => !broken.some((trap) => apart(trap, spot.trap) <= 1) && !lying.some((item) => baits.includes(item.id) && apart(item, spot) === 0) && !(state.taken.get(`${spot.x} ${spot.y}`) > read.tick()));
    // Once along the whole trail in its order; then what mends the traps, and after that what has been eaten, where a runner is coming first.
    const first = bare.find((spot) => !state.laid.has(`${spot.x} ${spot.y}`));
    if (!first && fetch) {
      const lies = nearest(me, lying.filter(({ id }) => id === fetch));
      return lies ? take(ctx, lies) : walk(ctx, at(supplies[0]));
    }
    const from = nearest(me, npcs(ctx, penance.runner)) ?? me;
    const next = first ?? nearest(from, bare.filter((spot) => !spot.lead)) ?? nearest(from, bare);
    if (!next) return false;
    if (apart(me, next) > 0) return walk(ctx, next);
    state.dropped = `${next.x} ${next.y}`;
    state.laid.add(state.dropped);
    write.dropItem(held(ctx, heard.bait).slot);
    return true;
  },

  /** The called poison into the Penance Healers, and the vial to whoever is hurt. */
  healer(ctx, heard) {
    const { sdk, state } = ctx;
    const { read, write } = sdk.client;
    const { machines, penance, vials, spring, mates, roles } = state.facts;
    const me = read.getPlayer();
    const vial = read.getInventory({ notes: false }).find(({ id }) => vials.full.includes(id));
    if (!vial && held(ctx, vials.empty)) return useLoc(ctx, [spring], "Take-from");
    const hurt = mates.map(({ name, health }) => {
      const [, now, most] = /(\d+)\/(\d+)/.exec(text(ctx, roles.healer.screen, health)) ?? [0, 1, 1];
      return { name: text(ctx, roles.healer.screen, name), share: now / most };
    }).filter(({ share }) => share > 0 && share < HURT).sort((a, b) => a.share - b.share);
    const patient = vial && hurt.length && read.nearbyPlayers(read.self()).find((one) => read.name(one) === hurt[0].name);
    if (patient) {
      if (due(ctx, `heal ${hurt[0].name} ${vial.id}`)) write.useItemOnPlayer(vial.slot, read.index(patient));
      return true;
    }
    if (!heard?.poison) return false;
    const food = held(ctx, heard.poison);
    // One kind at a time: a stock of all three leaves no room for more of the one that runs out.
    if (!food) return useLoc(ctx, [machines.healer], heard.fetch);
    const foe = nearest(me, npcs(ctx, penance.healer));
    if (!foe) return false;
    if (due(ctx, `poison ${foe.index} ${food.id} ${food.slot}`)) write.useItemOnNpc(food.slot, foe.index);
    return true;
  },
};

/** The role to ask the prompt for: its own, else the one fewest have taken. Null when it can't be had now. */
function wantedOption({ facts }, role, options) {
  const open = options.map((option, index) => {
    const [, label, taken] = /^(\w+) \((\d)\/\d\)(?!.*unavailable)/.exec(option) ?? [];
    return { index, role: ROLES.find((one) => facts.roles[one].label === label), taken: Number(taken) };
  }).filter((option) => option.role && (role === "any" || option.role === role));
  return open.sort((a, b) => a.taken - b.taken || ROLES.indexOf(a.role) - ROLES.indexOf(b.role))[0] ?? null;
}

const barbarianAssault = {
  id: "barbarian_assault",
  name: "Barbarian Assault",
  description:
    "Plays Barbarian Assault: joins a team at the Barbarian Outpost with its role, then ten waves of calls. The attacker shoots, the collector " +
    "gathers eggs, the defender baits and repairs the traps, the healer poisons and heals, and together they pass the Queen's eggs on.",
  activity: "barbarian-assault",
  params: {
    role: { type: "choice", label: "Role", choices: ["any", ...ROLES], default: "any" },
    again: { type: "boolean", label: "Join another team after a game", default: false },
  },
  onStart({ sdk, state }) {
    Object.assign(state, {
      facts: sdk.data.server.bossFight(ACTIVITY), queued: false, playing: false, waves: [], games: 0,
      click: null, clickedAt: 0, called: null, foe: null, eggs: 0, loaded: false, omega: false, laid: new Set(), taken: new Map(), dropped: null, fetching: false, offered: null, knows: new Map(), not: new Set(), claimed: false, rival: null,
    });
    sdk.client.read.getNewChat();
  },
  tasks: [
    {
      name: "eat",
      when: ({ sdk }) => {
        const { level, baseLevel } = sdk.client.read.getSkill("hitpoints");
        return level > 0 && level <= baseLevel * EAT_AT && Supplies.eat(sdk);
      },
      run: ({ sdk }) => sdk.client.actions.waitForTicks(1),
    },
    {
      name: "play",
      when: fieldOf,
      async run(ctx) {
        const { sdk, state } = ctx;
        if (!state.playing) Object.assign(state, { playing: true, queued: false, waves: [], knows: new Map(), not: new Set(), claimed: false, rival: null });
        learn(ctx);
        const role = roleNow(ctx);
        // Between two waves there is no role's screen, and nothing to do.
        if (!role) Object.assign(state, { called: null, click: null, eggs: 0, loaded: false, omega: false, laid: new Set(), taken: new Map(), dropped: null, fetching: false });
        else {
          call(ctx, role);
          // Striking back with the wrong style hurts, and only the attacker is to fight at all.
          if (sdk.client.read.autoRetaliate(sdk.client.read.self())) sdk.client.write.setAutoRetaliate(false);
          const { screen, hear } = state.facts.roles[role];
          if (!passEgg(ctx, role) && !PLAY[role](ctx, state.facts.calls[text(ctx, screen, hear)])) toMiddle(ctx);
        }
        await sdk.client.actions.waitForTicks(1);
      },
    },
    {
      name: "count the game",
      when: ({ state }) => state.playing,
      async run(ctx) {
        const { sdk, state, params, log } = ctx;
        await sdk.client.actions.waitForTicks(2);
        learn(ctx);
        const points = state.waves.reduce((sum, wave) => sum + wave.points, 0);
        state.games++;
        log(`Game ${state.games}: ${state.waves.length} waves won, ${points} Honour Points (${state.waves.map((wave) => wave.points).join(", ")})`);
        state.playing = false;
        return params.again ? undefined : "stop";
      },
    },
    {
      name: "wait for the team",
      when: (ctx) => {
        learn(ctx);
        return ctx.state.queued && inside(ctx.state.facts.foyer, ctx.sdk.client.read.getPlayer());
      },
      run: ({ sdk }) => sdk.client.actions.waitForTicks(1),
    },
    {
      name: "join a team",
      async run(ctx) {
        const { sdk, state, params } = ctx;
        const { read, write, actions } = sdk.client;
        const { ladder } = state.facts;
        const [x, y, z] = ladder.stand;
        state.queued = false;
        if (apart(read.getPlayer(), { x, y }) > 4) {
          const walked = await actions.walkTo(x, y, 2, { z, teleports: true, charters: true, timeoutTicks: TRAVEL_TICKS });
          if (!walked.success) throw new Error(`Could not reach the Barbarian Outpost: ${walked.message}`);
        }
        const loc = nearest(read.getPlayer(), locs(ctx, [ladder.object]));
        if (!loc) return void (await actions.waitForTicks(1));
        write.interactLoc(loc.x, loc.y, loc.id, ladder.option);
        await actions.waitForCondition(() => read.getDialog()?.options?.length, DIALOG_TICKS).catch(() => null);
        const options = read.getDialog()?.options ?? [];
        const choice = wantedOption(state, params.role, options);
        if (choice) write.clickDialog(choice.index);
        await actions.waitForTicks(2);
      },
    },
  ],
};

module.exports = { barbarianAssault };
