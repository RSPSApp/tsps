"use strict";

// The Warriors' Guild, played as a player plays it: it brings its armour to life and beats it for tokens, spends them among the cyclopes until
// one drops the next defender, puts that on and goes for the one after it, up to the one it was asked for. Food comes from the guild's bank.
// The rooms, sets and prices are `sdk.data`'s (bossFight("Warriors' Guild")).

const { inBox, nearest, talk, SCENE } = require("./Rounds.BotScripts");
const Supplies = require("../boss-fighter/Supplies.BotScripts");

const ACTIVITY = "Warriors' Guild";
const TRAVEL_TICKS = 3000;
const TALK_TICKS = 60;
const DOOR_TICKS = 8;
const DOOR_TRIES = 4;
/** It eats below this share of its hitpoints, and stays among the cyclopes no longer once below it without food. */
const EAT_AT = 0.5;
/** Fewer bites than this and it goes to the bank before the next fight. */
const FOOD_WANTED = 5;
const PACK_SLOTS = 28;
/** Pack slots it leaves empty: for tokens and a new defender. */
const SPARE_SLOTS = 2;
/** Ticks without a blow or a step before it clicks its foe again. */
const CLICK_AGAIN_TICKS = 6;
const PICKUP_TICKS = 10;
/** Ticks the armour takes to fall apart. */
const FALL_TICKS = 10;

const tileOf = ([x, y, z]) => ({ x, y, z });
const held = (sdk, name) => sdk.client.read.getInventory({ notes: false }).filter((item) => item.name === name).reduce((sum, { count }) => sum + count, 0);
const owns = (sdk, name) => [...sdk.client.read.getInventory({ notes: false }), ...sdk.client.read.getEquipment()].some((item) => item.name === name);
const health = (sdk) => { const { hitpoints, maxHitpoints } = sdk.client.read.getPlayer(); return hitpoints / maxHitpoints; };
const floorOf = (me, floors) => Object.keys(floors).find((name) => floors[name].areas.some((area) => inBox(me, area))) ?? null;
/** The set it can bring to life that pays most. */
const setOf = (sdk, { sets }) => [...sets].reverse().find(({ pieces }) => pieces.every((piece) => held(sdk, piece) > 0)) ?? null;
const bestOwned = (sdk, { defenders }) => defenders.findLastIndex((name) => owns(sdk, name));
/** Whether its weapon leaves a hand for a defender. */
const freeHand = (sdk) => {
  const weapon = sdk.client.read.equipment(sdk.client.read.self())[sdk.data.server.slots.weapon]?.id ?? -1;
  return weapon <= 0 || sdk.data.db.item(weapon)?.twoHanded !== true;
};
const onMe = (me, npc) => npc.interactingPlayer && npc.interactingIndex === me.index;

/** The armour that has come to life for it. */
function armourOf(sdk, { sets }) {
  const { read } = sdk.client;
  const me = read.getPlayer();
  const names = new Set(sets.map(({ foe }) => foe.toLowerCase()));
  return read.getNearbyNpcs({ radius: SCENE }).find((npc) => onMe(me, npc) && npc.hitpoints > 0 && names.has(npc.name.toLowerCase())) ?? null;
}

/** Hits a foe until something else needs doing: a click when it is not on it yet, or when nothing has come of the last one. */
function attack(sdk, state, npc) {
  const { read, write } = sdk.client;
  const me = read.getPlayer();
  const tick = read.tick();
  if (me.targetIndex === npc.index && tick - state.clickedAt < CLICK_AGAIN_TICKS * 4) return;
  if (state.clicked === npc.index && tick - state.clickedAt < CLICK_AGAIN_TICKS) return;
  Object.assign(state, { clicked: npc.index, clickedAt: tick });
  write.interactNpc(npc.index, "Attack");
}

/** Takes the nearest of these off the ground; true when there was one. */
async function gather(sdk, wanted) {
  const { read, write, actions } = sdk.client;
  const lying = nearest(read.getPlayer(), read.getGroundItems({ radius: SCENE }).filter(wanted));
  if (!lying) return false;
  const before = held(sdk, lying.name);
  write.pickup(lying.x, lying.y, lying.id);
  await actions.waitForCondition(() => held(sdk, lying.name) > before, PICKUP_TICKS).catch(() => null);
  return true;
}

/** Goes through a floor's door, hearing out its keeper as often as that takes. */
async function enter(sdk, facts, floor) {
  const { read, write, actions } = sdk.client;
  const { door, outside } = facts.floors[floor];
  const { x, y, z } = tileOf(outside);
  const walked = await actions.walkTo(x, y, 0, { z, timeoutTicks: TRAVEL_TICKS });
  if (!walked.success) throw new Error(`Could not reach the cyclopes: ${walked.message}`);
  const [doorX, doorY] = door.tile;
  for (let tries = 0; tries < DOOR_TRIES; tries++) {
    const closed = () => read.getNearbyLocs({ radius: SCENE }).find((near) => near.x === doorX && near.y === doorY && near.options.includes(door.option));
    // It may still stand open from whoever went through last.
    await actions.waitForCondition(() => Boolean(closed()), DOOR_TICKS).catch(() => null);
    const loc = closed();
    if (!loc) throw new Error("No door to the cyclopes in sight");
    write.interactLoc(loc.x, loc.y, loc.id, door.option);
    const inside = () => floorOf(read.getPlayer(), facts.floors) === floor;
    await actions.waitForCondition(() => inside() || read.getDialog() !== null, DOOR_TICKS).catch(() => null);
    if (inside()) return true;
    await talk(sdk, [], () => read.getDialog() === null, TALK_TICKS);
  }
  return false;
}

const warriorsGuild = {
  id: "warriors_guild",
  name: "Warriors' Guild",
  description: "Beats animated armour for tokens and spends them on the cyclopes of the Warriors' Guild, one defender after the other.",
  members: true,
  params: {
    until: { type: "choice", label: "Until it has", choices: ["rune", "dragon"], default: "dragon" },
    tokens: { type: "number", label: "Tokens before it goes in", default: 200, min: 100 },
  },
  onStart({ sdk, state, params }) {
    const facts = sdk.data.server.bossFight(ACTIVITY);
    // Of armour, only what it came with, and what it is fighting already: another player's may lie there too.
    const fought = armourOf(sdk, facts)?.name.toLowerCase();
    const mine = new Set(facts.sets.flatMap(({ foe, pieces }) => pieces.filter((piece) => held(sdk, piece) > 0 || foe.toLowerCase() === fought)));
    Object.assign(state, {
      wants: ({ name }) => name === facts.token || (mine.has(name) && held(sdk, name) === 0),
      facts, leave: false, outOfFood: false, clicked: null, clickedAt: -Infinity, foughtAt: -Infinity,
      goal: facts.defenders.findIndex((name) => name.toLowerCase().startsWith(params.until)),
    });
  },
  tasks: [
    {
      name: "eat",
      when: ({ sdk }) => health(sdk) < EAT_AT && Supplies.foodCount(sdk) > 0 && !sdk.client.queries.onCooldown(sdk.client.read.self(), "food"),
      async run({ sdk, state }) {
        Supplies.eat(sdk);
        state.clicked = null;
        await sdk.client.actions.waitForTicks(1);
      },
    },
    {
      name: "put the new defender on",
      when: ({ sdk, state }) => {
        const { read } = sdk.client;
        const best = state.facts.defenders[bestOwned(sdk, state.facts)];
        return Boolean(best) && read.getInventory({ notes: false }).some(({ name }) => name === best) && freeHand(sdk);
      },
      async run({ sdk, state, log }) {
        const { read, write, actions } = sdk.client;
        const best = state.facts.defenders[bestOwned(sdk, state.facts)];
        write.useItem(read.getInventory({ notes: false }).find(({ name }) => name === best).slot, 1);
        await actions.waitForTicks(2);
        log(`Wears the ${best.toLowerCase()}`);
      },
    },
    {
      name: "among the cyclopes",
      when: ({ sdk, state }) => floorOf(sdk.client.read.getPlayer(), state.facts.floors) !== null,
      async run({ sdk, state }) {
        const { read, actions } = sdk.client;
        const { facts } = state;
        const me = read.getPlayer();
        const floor = floorOf(me, facts.floors);
        const basement = floor === "basement";
        if (await gather(sdk, ({ name }) => facts.defenders.includes(name) && !owns(sdk, name))) return;
        state.leave ||= read.getNewChat().some(({ text }) => text === facts.timeUp);
        const next = basement ? facts.defenders.length - 1 : read.getVarbit(facts.nextVarbit) - 1;
        if (state.leave || bestOwned(sdk, facts) >= next || (health(sdk) < EAT_AT && Supplies.foodCount(sdk) === 0)) {
          const { x, y, z } = tileOf(facts.floors[floor].outside);
          await actions.dismissBlockingUI();
          await actions.walkTo(x, y, 0, { z });
          return;
        }
        const foes = read.getNearbyNpcs({ radius: SCENE }).filter((npc) => npc.name === facts.foe && npc.options.includes("Attack") && npc.hitpoints > 0
          && facts.floors[floor].areas.some((area) => inBox(npc, area)) && (npc.interactingIndex < 0 || onMe(me, npc)));
        const foe = foes.find(({ index }) => index === me.targetIndex) ?? foes.find((npc) => onMe(me, npc)) ?? nearest(me, foes);
        if (foe) attack(sdk, state, foe);
        await actions.waitForTicks(1);
      },
    },
    {
      name: "has what it came for",
      when: ({ sdk, state }) => bestOwned(sdk, state.facts) >= state.goal,
      run: () => "stop",
    },
    {
      name: "beat the armour",
      when: ({ sdk, state }) => armourOf(sdk, state.facts) !== null,
      async run({ sdk, state }) {
        attack(sdk, state, armourOf(sdk, state.facts));
        state.foughtAt = sdk.client.read.tick();
        await sdk.client.actions.waitForTicks(1);
      },
    },
    {
      name: "pick up tokens and armour",
      when: ({ sdk, state }) => sdk.client.read.getGroundItems({ radius: SCENE }).some((lying) => state.wants(lying)),
      run: ({ sdk, state }) => gather(sdk, state.wants).then(() => undefined),
    },
    {
      name: "wait for what the armour leaves",
      when: ({ sdk, state }) => setOf(sdk, state.facts) === null && sdk.client.read.tick() - state.foughtAt < FALL_TICKS,
      run: ({ sdk }) => sdk.client.actions.waitForTicks(1).then(() => undefined),
    },
    {
      name: "food",
      when: ({ sdk, state }) => Supplies.foodCount(sdk) < FOOD_WANTED && !state.outOfFood,
      async run({ sdk, state, log }) {
        const { read, actions } = sdk.client;
        const { bank, defenders } = state.facts;
        const walked = await actions.walkTo(bank.x, bank.y, 3, { z: bank.z, timeoutTicks: TRAVEL_TICKS });
        if (!walked.success) throw new Error(`Could not reach the guild's bank: ${walked.message}`);
        const opened = await actions.openBank();
        if (!opened.success) throw new Error(`Could not open the bank: ${opened.message}`);
        // The defenders it has outgrown stay here.
        const best = defenders[bestOwned(sdk, state.facts)];
        for (const { name } of read.getInventory({ notes: false }).filter((item) => defenders.includes(item.name) && item.name !== best)) await actions.depositItem(name, -1);
        const heal = ({ id }) => Number(sdk.data.server.foodBite(id)?.food?.heal ?? 0);
        const [food] = read.getBankItems().filter(({ id }) => sdk.data.server.isFood(id)).sort((a, b) => heal(b) - heal(a));
        const room = PACK_SLOTS - SPARE_SLOTS - read.getInventory().length;
        if (food && room > 0) await actions.withdrawItem(food.name, Math.min(room, food.count));
        await actions.closeBank();
        state.outOfFood = Supplies.foodCount(sdk) < FOOD_WANTED;
        if (state.outOfFood) log("Its bank is out of food: it goes on with what it has");
      },
    },
    {
      name: "to the cyclopes",
      when: ({ sdk, state, params }) => held(sdk, state.facts.token) >= Math.max(params.tokens, state.facts.entry),
      async run({ sdk, state, log }) {
        const { facts } = state;
        const last = facts.defenders.length - 2;
        const floor = bestOwned(sdk, facts) >= last ? "basement" : "top";
        state.leave = false;
        if (!(await enter(sdk, facts, floor))) throw new Error("Not let in to the cyclopes");
        const next = floor === "basement" ? facts.defenders.length - 1 : sdk.client.read.getVarbit(facts.nextVarbit) - 1;
        log(`Among the cyclopes for the ${facts.defenders[next].toLowerCase()}, with ${held(sdk, facts.token)} tokens`);
      },
    },
    {
      name: "bring the armour to life",
      async run({ sdk, state, log }) {
        const { read, write, actions } = sdk.client;
        const { facts } = state;
        const { attack: attackLevel, strength } = Object.fromEntries(["attack", "strength"].map((name) => [name, read.getSkill(name).level]));
        const { together, alone } = facts.levels;
        if (attackLevel + strength < together && attackLevel < alone && strength < alone) {
          log(`The guild asks for ${together} levels of attack and strength together, or ${alone} of either`);
          return "stop";
        }
        const { animator } = facts;
        const { x, y, z } = tileOf(animator.tile);
        const walked = await actions.walkTo(x, y, 0, { z, timeoutTicks: TRAVEL_TICKS });
        if (!walked.success) throw new Error(`Could not reach the animators: ${walked.message}`);
        const set = setOf(sdk, facts);
        if (!set) {
          log("It has no full helm, platebody and platelegs of one metal left");
          return "stop";
        }
        const loc = nearest(read.getPlayer(), read.getNearbyLocs({ radius: SCENE }).filter(({ name, options }) => name === animator.object && options.includes(animator.option)));
        if (!loc) throw new Error("No animator in sight");
        write.interactLoc(loc.x, loc.y, loc.id, animator.option);
        await actions.waitForCondition(() => setOf(sdk, facts) !== set, DOOR_TICKS).catch(() => null);
        await actions.waitForTicks(animator.ticks + 1);
        return undefined;
      },
    },
  ],
};

module.exports = { warriorsGuild };
