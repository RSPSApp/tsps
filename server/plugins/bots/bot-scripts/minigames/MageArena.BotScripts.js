"use strict";

// Mage Arena I, played as a player plays it: it asks Kolodion for the duel, beats his five forms with magic behind Protect from Magic,
// steps into the pool, prays to its god for a cape and has the Chamber guardian give it the staff. Who and where they are is `sdk.data`'s
// (bossFight("Mage Arena")).

const { apart, inBox, SCENE } = require("./Rounds.BotScripts");
const Supplies = require("../boss-fighter/Supplies.BotScripts");
const Prayers = require("../pvp-fighter/Prayers.BotScripts");

const ACTIVITY = "Mage Arena";
const GODS = ["saradomin", "guthix", "zamorak"];
/** What it casts, the strongest it has the level and the runes for. */
const SPELLS = ["Fire Surge", "Fire Wave", "Fire Blast", "Fire Bolt"];
const TRAVEL_TICKS = 3000;
/** It eats below this share of its hitpoints. */
const EAT_AT = 0.6;
/** Of its hitpoints, before it calls it a day. */
const WELL = 0.8;
const CLICK_AGAIN_TICKS = 4;
const TALK_TICKS = 40;
const POOL_TICKS = 25;
const CAPE_TICKS = 12;

const tileOf = ([x, y, z]) => ({ x, y, z });
const stage = (sdk, { progress }) => sdk.client.read.getVarp(progress.varp);
const has = (sdk, name) => [...sdk.client.read.getInventory(), ...sdk.client.read.getEquipment()].some((item) => item.name === name);

/** Clicks through whatever is said, giving these answers where it is asked, until `done()`; whether that came true. */
async function talk(sdk, answers, done, ticks) {
  const { read, write, actions } = sdk.client;
  for (let waited = 0; waited < ticks; waited++) {
    if (done()) return true;
    const dialog = read.getDialog();
    if (dialog?.options?.length) write.clickDialog(Math.max(0, dialog.options.findIndex((option) => answers.includes(option))));
    else if (dialog) write.continueDialog();
    await actions.waitForTicks(1);
  }
  return done();
}

/** Walks up to someone and talks to them. */
async function ask(sdk, { npc: name, option }) {
  const seen = () => sdk.client.read.getNearbyNpcs({ radius: SCENE }).find((one) => one.name === name && one.options.includes(option));
  // Just arrived, it may not have come into view yet.
  await sdk.client.actions.waitForCondition(() => Boolean(seen()), CLICK_AGAIN_TICKS).catch(() => null);
  const npc = seen();
  if (!npc) throw new Error(`No ${name} in sight`);
  sdk.client.write.interactNpc(npc.index, option);
  await sdk.client.actions.waitForCondition(() => sdk.client.read.getDialog() !== null, TALK_TICKS).catch(() => null);
}

const mageArena = {
  id: "mage_arena",
  name: "Mage Arena",
  description: "Plays Mage Arena I: Kolodion's duel in the Wilderness, the god cape of its choice and the staff that goes with it.",
  members: true,
  params: {
    god: { type: "string", label: "God", default: "saradomin", options: GODS },
  },
  onStart({ sdk, state, params }) {
    const facts = sdk.data.server.bossFight(ACTIVITY);
    const statue = facts.statues.find(({ god }) => god === params.god) ?? facts.statues[0];
    Object.assign(state, { facts, home: tileOf(facts.host.tile), statue: { ...statue, tile: tileOf(statue.tile) }, prayers: {}, clickedAt: -Infinity, form: null });
  },
  tasks: [
    {
      name: "duel",
      when: ({ sdk, state }) => inBox(sdk.client.read.getPlayer(), state.facts.duel),
      async run({ sdk, state, log }) {
        const { read, write, actions } = sdk.client;
        const { facts } = state;
        const tick = read.tick();
        const me = read.getPlayer();
        const protect = sdk.data.server.protectingPrayer(facts.attack);
        if (sdk.client.queries.canPray(read.self(), protect)) Prayers.set(sdk, state.prayers, protect, true);
        const ate = me.hitpoints < me.maxHitpoints * EAT_AT && Supplies.eat(sdk);
        if (!ate && !Supplies.curePoison(sdk)) Supplies.restorePrayer(sdk);
        await Supplies.readySpell(sdk, SPELLS);
        const foe = read.getNearbyNpcs({ radius: SCENE }).find(({ id }) => facts.forms.includes(id));
        if (foe && foe.id !== state.form) {
          state.form = foe.id;
          log(`Form ${facts.forms.indexOf(foe.id) + 1} of ${facts.forms.length}`);
        }
        // A bite breaks off the fight, and between two forms nobody can be hit.
        if (foe && foe.hitpoints > 0 && (ate || me.targetIndex !== foe.index) && (ate || tick - state.clickedAt >= CLICK_AGAIN_TICKS)) {
          write.interactNpc(foe.index, "Attack");
          state.clickedAt = tick;
        }
        await actions.waitForTicks(1);
      },
    },
    {
      name: "done",
      when: ({ sdk, state }) => stage(sdk, state.facts) >= state.facts.progress.complete,
      async run({ sdk, log, state }) {
        // Not before it is well: the forms' poison would kill it where it stands.
        const { hitpoints, maxHitpoints } = sdk.client.read.getPlayer();
        if (Supplies.curePoison(sdk) || (hitpoints < maxHitpoints * WELL && Supplies.eat(sdk))) {
          await sdk.client.actions.waitForTicks(3);
          return undefined;
        }
        log(`Mage Arena I is done: ${state.statue.cape} and ${state.statue.staff}`);
        return "stop";
      },
    },
    {
      name: "choose a god",
      when: ({ sdk, state }) => inBox(sdk.client.read.getPlayer(), state.facts.chamber),
      async run({ sdk, state, log }) {
        const { read, write, actions } = sdk.client;
        const { statue, facts } = state;
        Prayers.allOff(sdk, state.prayers);
        if (!has(sdk, statue.cape)) {
          const { x, y } = statue.tile;
          const walked = await actions.walkTo(x, y - 2, 2, { z: 0 });
          if (!walked.success && apart(read.getPlayer(), statue.tile) > 4) throw new Error(`Could not reach the ${statue.object}: ${walked.message}`);
          const lying = () => read.getGroundItems({ radius: SCENE }).find(({ name }) => name === statue.cape);
          if (!lying()) {
            const loc = read.findNearbyLoc(statue.object, { option: statue.option });
            if (!loc) throw new Error(`No ${statue.object} in sight`);
            write.interactLoc(loc.x, loc.y, loc.id, statue.option);
            await actions.waitForCondition(() => Boolean(lying()), CAPE_TICKS).catch(() => null);
          }
          await actions.dismissBlockingUI();
          const cape = lying();
          if (cape && (await actions.pickupItem(cape)).success) log(`Took the ${statue.cape}`);
          return;
        }
        const { x, y, z } = tileOf(facts.guardian.tile);
        await actions.walkTo(x, y, 3, { z });
        await ask(sdk, facts.guardian);
        await talk(sdk, [], () => stage(sdk, facts) >= facts.progress.complete, TALK_TICKS);
        await actions.dismissBlockingUI();
      },
    },
    {
      name: "through the pool",
      when: ({ sdk, state }) => stage(sdk, state.facts) >= state.facts.progress.won,
      async run({ sdk, state }) {
        const { read, write, actions } = sdk.client;
        const { pool, chamber } = state.facts;
        await actions.dismissBlockingUI();
        if (apart(read.getPlayer(), state.home) > SCENE / 4) {
          const walked = await actions.walkTo(state.home.x, state.home.y, 3, { z: state.home.z, timeoutTicks: TRAVEL_TICKS });
          if (!walked.success) throw new Error(`Could not reach the Mage Arena bank: ${walked.message}`);
        }
        const loc = read.findNearbyLoc(pool.object, { radius: SCENE, option: pool.option });
        if (!loc) throw new Error(`No ${pool.object} in sight`);
        write.interactLoc(loc.x, loc.y, loc.id, pool.option);
        await actions.waitForTicks(2);
        await talk(sdk, [], () => inBox(read.getPlayer(), chamber), POOL_TICKS);
        await actions.waitForTicks(1);
      },
    },
    {
      name: "ask for the duel",
      async run({ sdk, state, log }) {
        const { read, actions } = sdk.client;
        const { host, skill, duel } = state.facts;
        if (read.getSkill(skill.name).level < skill.level) {
          log(`Kolodion asks for ${skill.level} ${skill.name}`);
          return "stop";
        }
        if (apart(read.getPlayer(), state.home) > 2 || read.getPlayer().z !== state.home.z) {
          const walked = await actions.walkTo(state.home.x, state.home.y, 2, { z: state.home.z, timeoutTicks: TRAVEL_TICKS });
          if (!walked.success) throw new Error(`Could not reach Kolodion: ${walked.message}`);
        }
        await Supplies.readySpell(sdk, SPELLS);
        await ask(sdk, host);
        await talk(sdk, host.answers, () => inBox(read.getPlayer(), duel), TALK_TICKS);
        return undefined;
      },
    },
  ],
};

module.exports = { mageArena, _test: { SPELLS } };
