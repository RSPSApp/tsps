/**
 * Whack: the option other players have while one of these fun weapons is wielded. The wielder walks up and swings; no
 * damage, no combat (OSRS Wiki: Rubber chicken, Severed leg, Golden tench, Stale baguette).
 *
 * rsprox 231/418, severed leg: slot 5 becomes "Whack" as the leg goes on (tick 311) and empties as it comes off (tick
 * 1710). Whack at tick 864 runs up to the player and swings human_blunt_pound (401) at tick 867, with no message. The swing
 * has a delay of 30, and rubber_chicken_attack (2257) plays at the wielder's tile in the same tick, with the same delay and
 * a range of 10. The other three weapons have no recorded swing: here each uses its own attack animation, with that sound.
 *
 * The cache has an attack animation of their own for the chicken and the tench, beside the stances they already use
 * (human_rubber_chicken_ready, golden_tench_ready). They attack monsters with it too. No recording shows either attack.
 *
 * Not done: the chicken's fumble, whose chance no source gives. Slot 5 is Recruit here (Clans.plugin.js), so that comes
 * back when the weapon goes, unless a snowball is taking the slot (Pelt.HolidayToys.js).
 */
const WHACK_SLOT = 5;
const WHACK_DELAY = 30;
const WHACK_SOUND = 2257; // rubber_chicken_attack, the severed leg's too
const WHACK_SOUND_RANGE = 10;
const LOGIN_TICKS = 1; // Ours: after the clans' own login has put Recruit in the slot

const whacking = new WeakSet(); // players whose slot 5 says Whack
let core = null;
let weapons = null;

function wields(player) {
  return weapons.has(player.getEquipment().get(core.Equipment.WEAPON_SLOT)?.getId?.());
}

function wieldsSnowball(player) {
  const id = core.CacheDefinitions.getObjId("gublinch_snowball");
  return id != null && player.getEquipment()?.get(core.Equipment.WEAPON_SLOT)?.getId?.() === id;
}

function showOption(player) {
  const worn = wields(player);
  if (worn === whacking.has(player)) return;
  if (worn) whacking.add(player);
  else whacking.delete(player);
  if (!worn && wieldsSnowball(player)) return;
  player.getPacketSender().sendPlayerOption(WHACK_SLOT, worn ? "Whack" : "Recruit", false);
}

function login({ player }) {
  core.TaskManager.submit(new core.CountdownTask(player, LOGIN_TICKS, () => {
    whacking.delete(player);
    showOption(player);
  }));
}

function whack(event) {
  const { player, target, option } = event;
  if (event.handled || option !== WHACK_SLOT || !wields(player)) return;
  event.handled = true;
  player.getMovementQueue().walkToEntity(target, () => {
    if (player.busy() || !wields(player)) return;
    player.setPositionToFace(target.getLocation().clone());
    player.performAnimation(new core.Animation(player.getAttackAnim(), WHACK_DELAY));
    core.Sounds.playAreaSoundAt(player, new core.Sound(WHACK_SOUND, 1, WHACK_DELAY, 1), WHACK_SOUND_RANGE);
  });
}

module.exports = {
  name: "WhackWeapons",
  description: "Whack other players with a rubber chicken, severed leg, golden tench or stale baguette; no damage.",
  register(api) {
    core = api.core;
    const { GOLDEN_TENCH, RUBBER_CHICKEN, SEVERED_LEG_2, STALE_BAGUETTE } = core.ItemIdentifiers;
    weapons = new Set([GOLDEN_TENCH, RUBBER_CHICKEN, SEVERED_LEG_2, STALE_BAGUETTE]);
    const seq = core.CacheDefinitions.getSeqId.bind(core.CacheDefinitions);
    api.registerWeaponProfile({ itemIds: [RUBBER_CHICKEN], attackAnimation: seq("human_rubber_chicken_attack") });
    api.registerWeaponProfile({ itemIds: [GOLDEN_TENCH], attackAnimation: seq("golden_tench_attack"), attackSound: core.Sound.WEAPON_FLOWERS });
    api.onCustomEvent("equipment:changed", ({ player }) => showOption(player));
    api.onCustomEvent("player:option-route", whack);
    api.onPlayerLogin(login);
  },
};
