"use strict";

/**
 * NPC flat armour (Wiki: Flat armour). Every landed melee or ranged hitsplat a player deals to one
 * of these monsters loses its flat armour, or gains it when the value is negative: "if a target has
 * 4 flat armour then an attack that would usually deal 10 damage would instead deal 6". Misses stay
 * 0, and each splat of a multi-hit weapon is adjusted on its own. A positive value takes a hit down
 * to no less than 0 (Wiki: Giant rockslug, "it will not take damage from attacks that deal that much
 * or lower damage").
 *
 * Left alone (Wiki): magic from players (spells and powered staves, the Voidwaker special), thralls,
 * poison and venom, burns and recoil. The adjustment runs on the "combat:hit-finalize" event, which
 * PendingHit emits for each rolled splat of a hit, so only rolled hits reach it. This plugin skips
 * any whose attacker isn't a player (thralls and other NPCs) or whose damage type isn't melee or
 * ranged (magic). Poison and venom are queued as ready-made damage (addPendingDamage) and recoil is
 * dealt from the after-hit handler, so neither is a rolled splat and neither passes the event. A hit that does pass
 * it and is left alone says so on "flat-armour:applies" (dynamite(p), skills/firemaking/LitDynamite.Firemaking.js).
 *
 * The values are the Wiki's list of NPCs with flat armour (data/npc-flat-armour.json), one row per
 * monster page, keyed by gameval. A player's landed hit is always at least 1 (combat rolls turn a
 * successful 0 into 1), so a splat above 0 is a landed one.
 */
const DATA = require("./data/npc-flat-armour.json");

let api = null;
let core = null;
/** npc id -> flat armour; built at register from the gamevals in the data file. */
const armourById = new Map();

function load(CacheDefinitions) {
  armourById.clear();
  for (const monster of DATA.monsters) {
    for (const gameval of monster.npcs) {
      const id = CacheDefinitions.getNpcId(gameval);
      if (id == null) throw new Error(`FlatArmour: unknown npc gameval ${gameval} (${monster.wiki})`);
      armourById.set(id, monster.flatArmour);
    }
  }
}

/** The flat armour of an NPC id, 0 when it has none. */
function flatArmourOf(id) {
  return armourById.get(id) ?? 0;
}

/** Final rolled splat, before the first HP cap and XP; content hit hooks still run at impact. */
function applyFlatArmour({ attacker, target, hit, damage }) {
  if (!target?.isNpc?.()) return;
  const armour = flatArmourOf(target.getId());
  if (!armour) return;
  if (!attacker?.isPlayer?.()) return;
  const { CombatType } = core;
  // The damage type, not the method: the Voidwaker special is a melee swing that deals magic damage.
  const type = hit.getProtectionType?.() ?? hit.getCombatType();
  if (type !== CombatType.MELEE && type !== CombatType.RANGED) return;
  // "flat-armour:applies" { attacker, target, hit, applies }: asked for each hit it would change.
  const question = { attacker, target, hit, applies: true };
  api?.emitCustomEvent?.("flat-armour:applies", question);
  if (!question.applies) return;
  const rolled = damage.getDamage();
  if (rolled > 0) damage.setDamage(Math.max(0, rolled - armour));
  // The armour moves the whole damage range, so the max hit splat marks the adjusted top (issue
  // 6848): a 30 max into -4 shows it on 34, into 2 on 28. A max of armour or less can't land a hit.
  const maximum = damage.getRolledMaximum?.() ?? 0;
  if (maximum > 0) damage.setRolledMaximum(Math.max(0, maximum - armour));
}

function bindApi(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
  load(core.CacheDefinitions);
}

module.exports = {
  name: "FlatArmour",
  description: "NPC flat armour from the Wiki: each landed melee or ranged hitsplat a player deals to a listed monster loses its flat armour (to no less than 0), or gains it when the value is negative; magic, thralls and recoil are unaffected.",
  members: false,
  register(pluginApi) {
    bindApi(pluginApi);
    pluginApi.onCustomEvent("combat:hit-finalize", applyFlatArmour);
  },
  flatArmourOf,
  _test: { applyFlatArmour, armourById },
};
