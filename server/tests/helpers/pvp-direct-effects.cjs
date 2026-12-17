// The PvP brain's effects as it made them before they were clicks: the game's handlers, called
// directly. tests/pvp-sdk-parity.test.cjs holds every click to this reference, so tests of the
// brain's decisions, which run on stub players and fake handlers that cannot take a click, may
// stand it in for the clicks (useDirectEffects).
// Loaded on first use: the effects reach the SDK, which needs the test's dist path resolver.
// A test's top-level `before` can run before its own resolver line, so install it here too.
const effects = () => {
  require("../../dist/Server").Server.installProductionPathResolver();
  return require("../../plugins/bots/bot-scripts/pvp/PvpEffects.BotScripts");
};
// The engine names spells ("Ice Barrage"); the game's handlers take the spell object.
const spellObject = (spell) => (typeof spell === "string"
  ? require("../../plugins/player-sdk/Data.PlayerSdk").combatSpellObject(spell) : spell);

const handlers = () => ({
  PrayerHandler: require("../../dist/game/content/PrayerHandler").PrayerHandler,
  ItemActionPacketListener: require("../../dist/net/packet/impl/ItemActionPacketListener").ItemActionPacketListener,
  EquipPacketListener: require("../../dist/net/packet/impl/EquipPacketListener").EquipPacketListener,
  Inventory: require("../../dist/game/model/container/impl/Inventory").Inventory,
  CombatSpecial: require("../../dist/game/content/combat/CombatSpecial").CombatSpecial,
  Autocasting: require("../../dist/game/content/combat/magic/Autocasting").Autocasting,
});

/**
 * The direct reference. `overrides` replaces any handler (a test's fake ItemActionPacketListener,
 * say); `trace`, when given, records each effect in the shape PvpEffects' trace uses.
 */
function directEffects(overrides = {}, trace = null) {
  const h = () => ({ ...handlers(), ...overrides });
  const record = (player, effect, detail) => trace?.push({ player: player?.getUsername?.(), effect, ...detail });
  return {
    prayerOn(p, id) { record(p, "prayer-on", { prayerId: id }); h().PrayerHandler.activatePrayerPrayerId(p, id); },
    prayerOff(p, id) { record(p, "prayer-off", { prayerId: id }); h().PrayerHandler.deactivatePrayer(p, id); },
    itemAction(p, itemId, slot) {
      record(p, "item", { itemId, slot });
      if (p.getInventory().get(slot)?.getId?.() !== itemId) return false;
      h().ItemActionPacketListener.handleAction(p, h().Inventory.INTERFACE_ID, itemId, slot, 1);
      return true; // clicked, as the clicks answer
    },
    equip(p, itemId, slot) {
      record(p, "equip", { itemId, slot });
      if (p.getInventory().get(slot)?.getId?.() !== itemId) return false;
      h().EquipPacketListener.equip(p, itemId, slot, h().Inventory.INTERFACE_ID);
      return true; // clicked, as the clicks answer
    },
    attack(p, target) { record(p, "attack", { target: effects().describeTarget(target) }); return p.getCombat().attack(target); },
    castOn(p, target, spell) {
      const object = spellObject(spell);
      record(p, "cast", { target: effects().describeTarget(target), spellId: object?.spellId?.() });
      return p.getCombat().castSpellOn(target, object);
    },
    setAutoRetaliate(p, on) { record(p, "auto-retaliate", { on }); return p.setAutoRetaliate(on); },
    setRunning(p, on) { record(p, "run", { on }); return p.setRunning(on); },
    specialAttack(p) { record(p, "special", {}); h().CombatSpecial.activate(p); return true; },
    autocast(p, spell) {
      const object = spell == null ? null : spellObject(spell);
      record(p, "autocast", { spellId: object?.spellId?.() ?? null });
      return h().Autocasting.setAutocast(p, object);
    },
  };
}

const EFFECTS = ["prayerOn", "prayerOff", "itemAction", "equip", "attack", "castOn", "setAutoRetaliate", "setRunning", "specialAttack", "autocast"];

/**
 * Puts the direct reference in place of PvpEffects' clicks; returns a function that puts the clicks
 * back. With a TestContext `t`, they come back when that test ends.
 */
function useDirectEffects(t, overrides = {}) {
  const direct = directEffects(overrides);
  const Effects = effects();
  const saved = EFFECTS.map((name) => [name, Effects[name]]);
  for (const name of EFFECTS) Effects[name] = direct[name];
  const restore = () => { for (const [name, fn] of saved) Effects[name] = fn; };
  t?.after(restore);
  return restore;
}

module.exports = { directEffects, useDirectEffects };
