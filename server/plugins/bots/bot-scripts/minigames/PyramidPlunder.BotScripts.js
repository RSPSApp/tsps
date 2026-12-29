"use strict";

// Pyramid Plunder, played as a player plays it: it finds the panel that leads to the guardian mummy, hurries through the low rooms and
// empties the urns and the chest of the best rooms its level opens, until the five minutes are up, then banks the artefacts and goes
// again. The rooms, the traps and what the HUD tells are `sdk.data`'s (bossFight("Pyramid Plunder")).

const { apart, inBox, nearest, SCENE } = require("./Rounds.BotScripts");
const Supplies = require("../boss-fighter/Supplies.BotScripts");

const ACTIVITY = "Pyramid Plunder";
const BAG = 28;
const TRAVEL_TICKS = 3000;
/** It eats below this share of its hitpoints. */
const EAT_AT = 0.5;
const CLICK_TICKS = 12;
/** Standing still for so long after a click with nothing done, it failed or was not heard. */
const PATIENCE = { trap: 9, chest: 4, urn: 7, door: 4, leave: 4 };
/** The walk over the disarmed spears, in which no click is heard. */
const CROSSING_TICKS = 4;
/** A last search takes so long: with less time left it is not begun. */
const LAST_SEARCH = 6;
/** With less left than this it goes on to the next rich room: the deeper one gives more for the same search. */
const NEXT_ROOM = 200;
/** So does it with so little food left: that is kept for the deeper room. */
const LAST_FOOD = 1;

const until = (sdk, condition, ticks) => sdk.client.actions.waitForCondition(condition, ticks).then(() => true, () => false);
const locsOf = (sdk, { object, option }) => sdk.client.read.getNearbyLocs({ radius: SCENE }).filter((loc) => loc.name === object && loc.options.includes(option));

/** The room it stands in, by its number, or 0 outside them. */
const roomAt = (me, { chambers }) => chambers.findIndex(({ bounds }) => inBox(me, bounds)) + 1;

/** Whether it still has the spears between it and the rest of the room. */
function beforeTrap(me, { entry, trap }) {
  const axis = trap.along;
  const index = axis === "x" ? 0 : 1;
  return entry[index] < trap.tile[index] ? me[axis] <= trap.tile[index] + 1 : me[axis] >= trap.tile[index];
}

/** The rooms worth emptying: the last `count` its level opens. */
function richRooms({ chambers }, level, count) {
  const open = chambers.filter((room) => room.level <= level).length;
  return { from: Math.max(1, open - count + 1), to: open };
}

/** What to do in a room: past the trap first, then its urns and chest when it is a rich one, then on, or out from the last. */
function next({ trapAhead, room, rich, urns, chest, full, left, food = Infinity, hurt = false }) {
  if (left < LAST_SEARCH) return "wait";
  // Hurt with nothing left to eat: what follows it bites on at every search, so it goes home with what it has.
  if (hurt && food === 0) return "leave";
  if (trapAhead) return "trap";
  const onward = room < rich.to && (left < NEXT_ROOM || food <= LAST_FOOD);
  if (room >= rich.from && !full && !onward) {
    if (chest) return "chest";
    if (urns > 0) return "urn";
  }
  return room < rich.to && !full ? "door" : "leave";
}

/** The panels it has not tried since the way in last moved, the one that let it in before first. */
function panelFor(sdk, state) {
  const panels = locsOf(sdk, state.facts.entrance);
  const fresh = panels.filter(({ id }) => !state.wrong.has(id));
  if (!fresh.length) state.wrong.clear();
  return panels.find(({ id }) => id === state.right && !state.wrong.has(id)) ?? nearest(sdk.client.read.getPlayer(), fresh.length ? fresh : panels);
}

const near = (me, [x, y, z], range) => me.z === z && apart(me, { x, y }) <= range;
/** What it goes in with: its pack without the artefacts of a round before. */
const supplies = (sdk, facts) => {
  const found = new Set(loot(sdk, facts).map(({ name }) => name));
  return Supplies.packed(sdk).filter(({ name }) => !found.has(name));
};
const loot = (sdk, { artefacts, sceptre }) => sdk.client.read.getInventory({ notes: false }).filter(({ name }) => name.startsWith(sceptre) || artefacts.some((one) => one.name === name));

const pyramidPlunder = {
  id: "pyramid_plunder",
  name: "Pyramid Plunder",
  description: "Plays Pyramid Plunder round after round: straight to the best rooms its Thieving level opens, their urns and chests, and the artefacts in the bank.",
  members: true,
  params: {
    rounds: { type: "number", label: "Rounds (0 = forever)", default: 0, min: 0 },
    rooms: { type: "number", label: "Rooms to empty, the best ones its level opens", default: 2, min: 1, max: 8 },
  },
  onStart({ sdk, state }) {
    const facts = sdk.data.server.bossFight(ACTIVITY);
    Object.assign(state, { facts, pack: supplies(sdk, facts), wrong: new Set(), right: null, panel: null, rounds: 0, playing: false, best: 0, looted: 0 });
  },
  tasks: [
    {
      name: "plunder",
      when: ({ sdk, state }) => roomAt(sdk.client.read.getPlayer(), state.facts) > 0,
      async run({ sdk, state, params }) {
        const { read, write, actions } = sdk.client;
        const { facts } = state;
        const { varbits, exit } = facts;
        const me = read.getPlayer();
        const room = roomAt(me, facts);
        const { bounds, ...layout } = facts.chambers[room - 1];
        state.playing = true;
        state.best = Math.max(state.best, room);
        // A swarm or a mummy goes with the round: hitting back only costs the search it is at.
        if (read.autoRetaliate()) write.setAutoRetaliate(false);
        if (me.hitpoints < me.maxHitpoints * EAT_AT) Supplies.eat(sdk);
        else Supplies.curePoison(sdk);

        const here = (what) => locsOf(sdk, what).filter((loc) => inBox({ x: loc.x, y: loc.y, z: 0 }, bounds));
        const urns = here({ object: facts.urn.object, option: facts.urn.closed });
        const full = read.getInventory().length >= BAG;
        const does = next({
          room, full, food: Supplies.foodCount(sdk), hurt: me.hitpoints < me.maxHitpoints * EAT_AT, urns: urns.length, trapAhead: beforeTrap(me, layout), rich: richRooms(facts, read.getSkill(facts.skill.name).level, params.rooms),
          chest: read.getVarbit(varbits.chest) === 0, left: facts.ticks - read.getVarbit(varbits.elapsed),
        });
        const go = async (loc, option, done) => {
          if (!loc) {
            await actions.waitForTicks(1);
            return false;
          }
          write.interactLoc(loc.x, loc.y, loc.id, option);
          let [at, since] = [me, read.tick()];
          while (read.tick() - since < PATIENCE[does]) {
            await actions.waitForTicks(1);
            const now = read.getPlayer();
            if (roomAt(now, facts) !== room || done()) return true;
            if (apart(now, at) > 0) [at, since] = [now, read.tick()];
          }
          return false;
        };
        const hurt = () => read.getPlayer().hitpoints < me.hitpoints;

        if (does === "wait") await actions.waitForTicks(1);
        else if (does === "trap") {
          await go(nearest(me, here(facts.trap)), facts.trap.option, () => !beforeTrap(read.getPlayer(), layout) || hurt());
          if (!beforeTrap(read.getPlayer(), layout)) await actions.waitForTicks(CROSSING_TICKS);
        }
        else if (does === "chest") await go(here(facts.chest)[0], facts.chest.option, () => read.getVarbit(varbits.chest) !== 0);
        else if (does === "urn") {
          const urn = nearest(me, urns);
          await go(urn, facts.urn.option, () => !here({ object: facts.urn.object, option: facts.urn.closed }).some(({ id }) => id === urn.id) || hurt());
        } else if (does === "door") {
          const opened = (loc) => read.getVarbit(varbits.doors[facts.door.ids.indexOf(loc.id)]) > 0;
          const doors = here(facts.door);
          const door = nearest(me, doors.filter((loc) => !opened(loc)));
          // The three that lead nowhere are open: the last one left is the way.
          await go(door ?? doors[0], facts.door.option, () => Boolean(door) && opened(door));
          if (door && opened(door)) await until(sdk, () => roomAt(read.getPlayer(), facts) !== room, 4);
        } else {
          const out = nearest(me, locsOf(sdk, { object: exit.object, option: exit.options[0] }).filter((loc) => inBox({ x: loc.x, y: loc.y, z: 0 }, { ...bounds, minY: bounds.minY - 1, maxY: bounds.maxY + 1 })));
          await go(out, exit.options[0], () => false);
        }
      },
    },
    {
      name: "count the round",
      when: ({ state }) => state.playing,
      run({ sdk, state, log }) {
        Object.assign(state, { playing: false, rounds: state.rounds + 1, looted: loot(sdk, state.facts).length });
        log(`Round ${state.rounds}: ${state.looted} artefacts, as far as room ${state.best}`);
        state.best = 0;
      },
    },
    {
      name: "bank the artefacts and restock",
      when: ({ sdk, state }) => loot(sdk, state.facts).length > 0,
      async run({ sdk, state, log }) {
        const { actions } = sdk.client;
        const { bank } = state.facts;
        const walked = await actions.walkTo(bank.x, bank.y, 4, { z: bank.z, timeoutTicks: TRAVEL_TICKS });
        if (!walked.success) throw new Error(`Could not reach the bank: ${walked.message}`);
        const short = await Supplies.restock(sdk, state.pack);
        if (short.length) log(`The bank is short of ${short.join(", ")}`);
      },
    },
    {
      name: "done",
      when: ({ params, state }) => params.rounds > 0 && state.rounds >= params.rounds,
      run: () => "stop",
    },
    {
      name: "start with the guardian",
      when: ({ sdk, state }) => near(sdk.client.read.getPlayer(), state.facts.entrance.lobby, 14),
      async run({ sdk, state }) {
        const { read, write, actions } = sdk.client;
        const { guardian, skill } = state.facts;
        state.right = state.panel ?? state.right;
        const npc = read.getNearbyNpcs({ radius: SCENE }).find(({ id }) => id === guardian.npc);
        if (!npc) throw new Error("No guardian mummy in sight");
        write.interactNpc(npc.index, guardian.option);
        if (!(await until(sdk, () => roomAt(read.getPlayer(), state.facts) > 0, CLICK_TICKS * 2))) throw new Error(`The guardian lets nobody in below ${skill.level} ${skill.name}`);
        await actions.waitForTicks(1);
      },
    },
    {
      name: "out of the empty room",
      when: ({ sdk, state }) => near(sdk.client.read.getPlayer(), state.facts.entrance.empty, 20),
      async run({ sdk, state }) {
        const { read, write } = sdk.client;
        const { exit, entrance } = state.facts;
        if (state.panel) state.wrong.add(state.panel);
        const door = nearest(read.getPlayer(), locsOf(sdk, { object: exit.object, option: exit.options[1] }));
        if (!door) throw new Error("No way out of the empty room");
        write.interactLoc(door.x, door.y, door.id, exit.options[1]);
        await until(sdk, () => !near(read.getPlayer(), entrance.empty, 20), CLICK_TICKS * 2);
      },
    },
    {
      name: "find the way in",
      async run({ sdk, state, log }) {
        const { read, write, actions } = sdk.client;
        const { entrance, skill } = state.facts;
        if (read.getSkill(skill.name).level < skill.level) {
          log(`Pyramid Plunder asks for ${skill.level} ${skill.name}`);
          return "stop";
        }
        const { x, y, z } = entrance.tile;
        if (apart(read.getPlayer(), entrance.tile) > SCENE / 4 || read.getPlayer().z !== z) {
          const walked = await actions.walkTo(x, y, 2, { z, timeoutTicks: TRAVEL_TICKS });
          if (!walked.success) throw new Error(`Could not reach the pyramid: ${walked.message}`);
        }
        const panel = panelFor(sdk, state);
        if (!panel) throw new Error("No panel in sight");
        state.panel = panel.id;
        write.interactLoc(panel.x, panel.y, panel.id, entrance.option);
        await until(sdk, () => read.getPlayer().z !== z, CLICK_TICKS * 2 + entrance.ticks);
        return undefined;
      },
    },
  ],
};

module.exports = { pyramidPlunder, _test: { beforeTrap, next, richRooms } };
