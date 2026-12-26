/**
 * The Smoke Dungeon's own rules during Desert Treasure I.
 *
 * Torches: each lit standing torch burns out 500 ticks later, with "The North-east torch burns
 * out..." (and South-east, South-west, North-west), wherever the player is by then; the burn-out
 * waits for an open chatbox or bank to close. Capture (rsprox, a full run, rev 243): the four torches
 * lit on ticks 2573, 2616, 2706 and 2744 went out on 3088 (a bank closed on 3087), 3117, and 3300
 * twice (a chat with Rasolo closed on 3300); the player was in Edgeville and Ardougne by then.
 *
 * Smoke: without a facemask, gas mask or Slayer helmet the smoke hits 20 every 20 ticks, never
 * below 1 hitpoint (Wiki, Smoke Dungeon; Desert Treasure I: "it will never damage you below 1
 * hitpoints"). The floor is applied as the hit lands (combat:damage-apply), so other damage landing
 * on the same tick can't make the smoke lethal. The Wiki quotes no message and the capture's player
 * wore a helmet, so none is sent.
 *
 * Fareed: without ice gloves or Smiths gloves (i), the player's hit on him from beside him takes
 * their weapon into the inventory, "The heat from the warrior causes you to drop your weapon."
 * (Wiki, Fareed: "attacking him in melee range" without ice gloves; Wiki, Desert Treasure I,
 * recommended items: "Ice gloves or Smiths gloves (i) (to be able to wield a weapon against
 * Fareed...)"; capture tick 2878: the weapon moves to the inventory as the player's first spell
 * lands with Fareed beside them). He takes magic damage from water spells only (Wiki, Fareed:
 * "Only water spells will damage him").
 */
module.exports = function createDesertTreasureISmokeDungeon(api, { quest, stageHunt, stageComplete, torchIds, torchVarbitFirst, torchAttribute }) {
  const { CombatType, CombatSpells, Equipment, HitDamage, HitMask, ItemIdentifiers } = api.core;
  const common = require("./Common.DesertTreasureI")(api);

  const BURN_TICKS = 500;
  /** Torch order is the plugin's TORCH_BITS: 6405, 6407, 6409, 6411. */
  const TORCH_NAMES = ["North-east", "South-east", "South-west", "North-west"];
  const SMOKE_DAMAGE = 20;
  const SMOKE_TICKS = 20;
  const SMOKE_ZONE = { minX: 3200, maxX: 3327, minY: 9340, maxY: 9407, levels: [0] };
  const BREATHING_FILTER = /gas mask|facemask|slayer helmet/i;
  const FAREED_ID = api.core.NpcIdentifiers.FAREED;
  const WATER_SPELL_KEYS = ["WATER_STRIKE", "WATER_BOLT", "WATER_BLAST", "WATER_WAVE", "WATER_SURGE"];

  const attr = (player, key) => Number(player.getAttribute(key)) || 0;

  // --- torches ---------------------------------------------------------------------------------

  /** Each player's burning torches: index -> the task that puts it out. */
  const burning = new Map();

  function torchLit(player, index) {
    let torches = burning.get(player);
    if (!torches) burning.set(player, (torches = new Map()));
    torches.get(index)?.stop();
    torches.set(index, common.later(player, BURN_TICKS, () => {
      torches.set(index, common.whenFree(player, () => {
        torches.delete(index);
        burnOut(player, index);
      }));
    }));
  }

  function burnOut(player, index) {
    const bit = 1 << index;
    const mask = attr(player, torchAttribute);
    if ((mask & bit) === 0) return;
    player.setAttribute(torchAttribute, mask & ~bit);
    player.getPacketSender().sendVarbit(torchVarbitFirst + index, 0);
    player.sendMessage(`The ${TORCH_NAMES[index]} torch burns out...`);
  }

  /** No timer survives a logout, so a torch lit before it has burnt out by the next login. */
  function forgetTorches({ player }) {
    for (const task of burning.get(player)?.values() ?? []) task.stop();
    burning.delete(player);
  }

  function torchesAtLogin({ player }) {
    if (burning.has(player)) return;
    const mask = attr(player, torchAttribute) & 0xf;
    if (!mask) return;
    player.setAttribute(torchAttribute, 0);
    torchIds.forEach((_id, index) => player.getPacketSender().sendVarbit(torchVarbitFirst + index, 0));
  }

  // --- smoke -----------------------------------------------------------------------------------

  /** Players inside the dungeon: ticks to the next smoke hit. */
  const inSmoke = new Map();

  function wearsBreathingFilter(player) {
    const head = player.getEquipment().get(Equipment.HEAD_SLOT);
    if (head && head.getId() > 0 && BREATHING_FILTER.test(api.core.CacheDefinitions.getItem(head.getId())?.name ?? "")) return true;
    const helmet = { player, worn: null }; // a league relic's helmet, unworn
    api.emitCustomEvent?.("slayer:helmet", helmet);
    return helmet.worn !== null;
  }

  /** Login: a player saved inside the dungeon is in the smoke again. */
  function followSmoke({ player }) {
    if (common.inZone(player.getLocation(), SMOKE_ZONE)) enterSmoke({ player });
  }

  /** onZoneEnter: the smoke's clock starts; smokeTick drops whoever has left. */
  function enterSmoke({ player }) {
    if (!inSmoke.has(player)) inSmoke.set(player, SMOKE_TICKS);
  }

  function smokeTick() {
    for (const [player, left] of [...inSmoke]) {
      if (player.isRegistered?.() === false || !common.inZone(player.getLocation(), SMOKE_ZONE)) {
        inSmoke.delete(player);
        continue;
      }
      if (left > 1) {
        inSmoke.set(player, left - 1);
        continue;
      }
      inSmoke.set(player, SMOKE_TICKS);
      choke(player);
    }
  }

  /** The smoke's own hits, so the floor applies to them alone as they land. */
  const smokeHits = new WeakSet();

  function choke(player) {
    if (wearsBreathingFilter(player)) return;
    const damage = Math.min(SMOKE_DAMAGE, player.getHitpoints() - 1);
    if (damage <= 0) return;
    const hit = new HitDamage(damage, HitMask.RED);
    smokeHits.add(hit);
    player.getCombat().getHitQueue().addPendingDamage([hit]);
  }

  /** combat:damage-apply: as a smoke hit lands, it leaves at least 1 hitpoint. */
  function smokeLands({ target, hit }) {
    if (!smokeHits.has(hit)) return;
    hit.capTo(Math.max(0, target.getHitpoints() - 1));
  }

  function startSmoke() {
    class SmokeTask extends api.core.Task { execute() { smokeTick(); } }
    api.core.TaskManager.submit(new SmokeTask(1));
  }

  function leaveSmoke({ player }) {
    inSmoke.delete(player);
  }

  // --- Fareed ----------------------------------------------------------------------------------

  let waterSpellIds = null;

  function isWaterSpell(hit) {
    waterSpellIds ??= new Set(WATER_SPELL_KEYS.map((key) => Number(CombatSpells[key]?.spellId?.())));
    return waterSpellIds.has(Number(common.spellOf(hit)?.spellId?.()));
  }

  /** Wiki (Fareed): of the spells only the water ones damage him, so the others pay no damage experience. */
  function fareedMagic(event) {
    if (event.combatType === CombatType.MAGIC && !isWaterSpell(event.hit)) event.immune = true;
  }

  const HEAT_GLOVES = new Set([ItemIdentifiers.ICE_GLOVES, ItemIdentifiers.SMITHS_GLOVES_I_]);

  function wearsIceGloves(player) {
    return HEAT_GLOVES.has(player.getEquipment().get(Equipment.HANDS_SLOT)?.getId?.());
  }

  /** The player's hit on Fareed from beside him, without ice gloves: the weapon goes to the inventory. */
  function fareedHeat({ attacker, target }) {
    if (!attacker?.isPlayer?.() || target?.getId?.() !== FAREED_ID) return;
    const stage = quest.getStage(attacker);
    if (stage < stageHunt || stage >= stageComplete) return;
    if (wearsIceGloves(attacker)) return;
    if (!attacker.getLocation().isWithinDistance(target.getLocation(), 1)) return;
    disarm(attacker);
  }

  function disarm(player) {
    if (!common.forceUnequip(player, Equipment.WEAPON_SLOT)) return;
    player.sendMessage("The heat from the warrior causes you to drop your weapon.");
  }

  return {
    BURN_TICKS, TORCH_NAMES, SMOKE_ZONE, FAREED_ID,
    torchLit, burnOut, forgetTorches, torchesAtLogin,
    followSmoke, enterSmoke, smokeTick, choke, wearsBreathingFilter, smokeLands, startSmoke, leaveSmoke,
    fareedMagic, fareedHeat, disarm,
  };
};
