"use strict";

/**
 * The Sophanem Dungeon's Scarab Mages (contact_insectoid_mage, 794: the maze and the cavern below) and the spell that
 * puts a player's lights out, as rsprox recs 3015 and 3016 (rev 231) and Leagues V 101 (rev 227) play it:
 *
 * - It takes one of the mage's turns (every fifteen ticks) at the player it fights, in place of its offensive spell:
 *   contact_extinguish_light (5442) with contact_darkning (982, height 96) on the mage, synth 1463 to the player and no
 *   hit (3016 ticks 2626, 2716, 3832, 4063 and 5077; 3015 tick 5861; 101 tick 7992).
 * - The next tick: "Your lights have been magically extinguished." (a game message), the lit light in its slot unlit
 *   (the sapphire lantern 4702 -> 4701 in 3015 and 3016, the bullseye lantern 4550 -> 4548 in 101) and synth 2412. The
 *   darkness live shows then (darkness_level 3, the minimap off, darkness_dark) is the dungeon's own: Darkness's
 *   "Sophanem Dungeon" follows on its next tick.
 * - Wiki (Light sources): "Scarab mages can occasionally have all extinguishable light sources go out"; (Scarab Mage):
 *   "including bullseye lanterns", while the abyssal lantern is "a light source that they cannot extinguish". The lights
 *   that go out are LightSources' extinguishable ones and the bullseye lantern.
 *
 * Ours (not recorded): the spell is chosen at 6 in 40, its share of the 40 recorded casts at a recording player who
 * carried a lit light (3015, 3016), and only at a player with a light (no recording shows a cast at one without); every
 * other turn is the mage's ordinary cast. A player gone or dead by the next tick is left alone, and the line and synth
 * 2412 come only when a light went out (a light they cannot put out stays lit, without a word).
 */

const Darkness = require("../../world/Darkness.plugin");
const LightSources = require("../../items/LightSources.plugin");

const MAGE_NPC_ID = 794; // contact_insectoid_mage
const SPELL = {
  sequence: 5442, graphic: 982, height: 96, castSound: 1463, outSound: 2412, chance: 6 / 40,
  message: "Your lights have been magically extinguished.",
};

let core;
let random = Math.random;

/** The lit bullseye lanterns in the inventory (it can't be worn) unlit, in their slots. Returns how many. */
function putOutBullseyes(player) {
  const I = core.ItemIdentifiers;
  const inventory = player.getInventory();
  let count = 0;
  for (const item of inventory.getItems()) {
    if (item?.getId() !== I.BULLSEYE_LANTERN_3) continue;
    item.setId(I.BULLSEYE_LANTERN);
    count++;
  }
  if (count > 0) inventory.refreshItems();
  return count;
}

function putOut(player) {
  if (!player.isRegistered() || player.getHitpoints() <= 0) return;
  if (putOutBullseyes(player) + LightSources.extinguishAll(player) === 0) return;
  player.sendMessage(SPELL.message);
  player.getPacketSender().sendSound(SPELL.outSound, 255, 0);
}

function putOutNextTick(player) {
  core.TaskManager.submit(new (class extends core.Task {
    constructor() { super(1, player, false); }
    execute() {
      this.stop();
      putOut(player);
    }
  })());
}

function createMageCombat(api) {
  const { Animation, Graphic, MagicCombatMethod } = api.core;

  /** The mage's ordinary cast (its definition's), or now and then the spell that puts the player's lights out. */
  class ScarabMageSpells extends MagicCombatMethod {
    start(npc, target) {
      this.extinguishing = target.isPlayer?.() === true && random() < SPELL.chance
        && Darkness.hasLightSource(target.getAsPlayer());
      if (!this.extinguishing) {
        super.start(npc, target);
        return;
      }
      const player = target.getAsPlayer();
      npc.performAnimation(new Animation(SPELL.sequence));
      npc.performGraphic(Graphic.atHeight(SPELL.graphic, SPELL.height));
      player.getPacketSender().sendSound(SPELL.castSound, 255, 0);
      putOutNextTick(player);
    }

    playsOwnAttackSound() {
      return this.extinguishing === true || super.playsOwnAttackSound();
    }

    hits(npc, target) {
      return this.extinguishing ? [] : super.hits(npc, target);
    }
  }
  return ScarabMageSpells;
}

module.exports = function registerContactMages(api) {
  core = api.core;
  api.registerNpcCombatMethodProvider([MAGE_NPC_ID], createMageCombat(api), { singleton: false });
};

module.exports._test = {
  MAGE_NPC_ID, SPELL,
  setRandom(fn) { random = fn ?? Math.random; },
};
