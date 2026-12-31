"use strict";

/**
 * The Fortis Colosseum as a player can learn it (Wiki: Fortis Colosseum, Strategies), for sdk.data.server.bossFight("Sol Heredit"): the
 * way in, what each enemy attacks with, when and from how far, what the modifiers are called, and the shapes of Sol Heredit's attacks.
 * Ids, tiles and timings are the plugin's own.
 */

const Shared = require("./Shared.Colosseum");
const Waves = require("./Waves.Colosseum");
const Enemies = require("./Enemies.Colosseum");
const Hazards = require("./Hazards.Colosseum");
const Run = require("./Run.Colosseum");
const Rewards = require("./Rewards.Colosseum");
const Sol = require("./SolHeredit.Colosseum");
const Patterns = require("./SolPatterns.Colosseum");
const Effects = require("./ModifierEffects.Colosseum");
const { MODIFIERS } = require("./Modifiers.Colosseum");

/** The bank of Civitas illa Fortis nearest the Colosseum (npc-spawns.json: its bankers). */
const BANK = [1780, 3094, 0];
/** Where the lobby's tunnel into the arena is used from. */
const TUNNEL = [1809, 9507, 0];
const lower = (style) => style.toLowerCase();

function monsters() {
  const { ENEMY, SPAWN_ATTACK_DELAY: first, TRIO_STAGGER, JAVELIN, MANTICORE, MINOTAUR_HEAL } = Enemies;
  const ids = Waves.ids();
  const kind = (key, more = {}) => {
    const { anim, max, hits = 1, speed, range, style } = ENEMY[key];
    return { kind: key, first: first + (TRIO_STAGGER[key] ?? 0), every: speed, range, ...(style && { uses: lower(style) }), ...(max && { hits: max * hits }), ...(anim && { blows: [anim] }), ...more };
  };
  // The warband: each runs to its own side of the player, and misses a turn that comes while it is still moving.
  const warband = (key) => kind(key, { side: Waves.TRIO_OFFSETS[key], runs: Enemies.RUN_STEPS, skips: true, ghost: true });
  return {
    [ids.berserker]: warband("berserker"), [ids.seer]: warband("seer"), [ids.archer]: warband("archer"),
    [ids.shaman]: kind("shaman"), [ids.jaguar]: kind("jaguar"), [ids.shockwave]: kind("shockwave"),
    // `sky`: the javelin it throws up instead comes down on where the player was `aims` ticks after, `lands` ticks after the throw.
    [ids.javelin]: kind("javelin", { blows: [ENEMY.javelin.anim, JAVELIN.anim], sky: { animation: JAVELIN.anim, aims: JAVELIN.aimTicks - 1, lands: JAVELIN.impactTicks } }),
    // `volley`: it winds up so many ticks after it first sees the player, throws three orbs a tick apart so many ticks after that, and shows them over itself in their order.
    [ids.manticore]: kind("manticore", {
      uses: "magic", hits: MANTICORE.orbs.RANGED.max,
      volley: {
        charges: MANTICORE.chargeAnim, throws: MANTICORE.throwAnim, after: MANTICORE.launchAfter, apart: MANTICORE.volleyPhase,
        orbs: Object.fromEntries(Object.entries(MANTICORE.orbs).map(([style, { projectile }]) => [projectile, lower(style)])),
      },
    }),
    // `heals`: whoever is this near to it, while it is not beside the player.
    [ids.minotaur]: kind("minotaur", { heals: MINOTAUR_HEAL.range }), [ids.minotaurRouting]: kind("minotaur", { heals: MINOTAUR_HEAL.range, ghost: true }),
  };
}

const bossFight = (core) => {
  Shared.bind({ ...Shared.api(), core });
  return {
    npc: core.NpcIdentifiers.SOL_HEREDIT,
    restingStyle: "melee",
    bank: BANK,
    lair: { ...Shared.ARENA, z: 0 },
    centre: [1824, 3106, 0],
    entrance: { object: Shared.OBJECT.TUNNEL, tile: TUNNEL, options: { private: "Enter" }, confirm: "Yes, I understand the risks.", host: { npc: "Minimus", option: "Talk-to", met: Shared.VARBIT.INTRO } },
    exit: { npc: "Minimus", option: "Leave" },
    colosseum: {
      minimus: { npc: Shared.NPC.MINIMUS_ARENA, start: "Start-wave", leave: "Leave", answer: "Yes." },
      offer: {
        interface: Shared.INTERFACE.INTERMISSION, choices: Shared.COMPONENT.MOD_BUTTONS, confirm: Shared.COMPONENT.CONFIRM, varps: Run.OFFER_VARPS,
        modifiers: Object.fromEntries(MODIFIERS.map(({ key, id, varbit }) => [key, { name: id, ...(varbit && { varbit }) }])),
      },
      chest: Rewards.facts,
      monsters: monsters(),
      totem: Hazards.NPC.TOTEM,
      drifting: [Hazards.NPC.BEES, Hazards.NPC.SOLAR_FLARE],
      volatile: { furthest: 2 },
      // How many tiles each tier of Myopia takes off the player's reach.
      myopia: Effects.MYOPIA_LOSS,
      sand: Object.values(Hazards.SAND_LOC).map(({ id }) => id),
      sol: { ...Sol.facts, ...Patterns.facts },
    },
  };
};

module.exports = { bossFight };
