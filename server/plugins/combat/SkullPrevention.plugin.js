// PK Skull Prevention (Settings > Controls): a player with the setting on cannot attack a
// player in a way that would skull them. Captured refusal (rsprox recording 4171):
// "You cannot attack this target as it would result in you getting skulled."
const SKULL_PREVENTION_VARBIT = 13131; // cache: skull_prevent_enabled
const SKULL_PREVENTION_MESSAGE = "You cannot attack this target as it would result in you getting skulled.";

let pluginApi = null;

function blockSkullAttack(event) {
  const { attacker, target } = event;
  if (!attacker?.isPlayer?.() || !target?.isPlayer?.()) return;
  if (!attacker.getPacketSender().getVarbit(SKULL_PREVENTION_VARBIT)) return;
  if (!pluginApi.core.CombatFactory.wouldSkull(attacker, target)) return;
  // `skull-prevention:waived` { player, waived }: a game mode may switch the setting off (Deadman).
  const waiver = { player: attacker, waived: false };
  pluginApi.emitCustomEvent?.("skull-prevention:waived", waiver);
  if (waiver.waived) return;
  event.allow = false;
  // The core says it on the attack the player chose, once per click as live; area-attack
  // bystander checks (canAttackSecondaryTarget) and passive checks stay silent.
  event.message = SKULL_PREVENTION_MESSAGE;
}

module.exports = {
  name: "SkullPrevention",
  description: "The PK Skull Prevention setting, which refuses attacks that would skull the player.",
  _test: { blockSkullAttack },
  register(api) {
    pluginApi = api;
    api.onCanAttack(blockSkullAttack);
  },
};
