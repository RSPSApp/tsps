// Soulflame horn Entice (https://oldschool.runescape.wiki/w/Soulflame_horn): the horn empowers up to
// three other players within its Radius, costing 25% energy per player affected, and the user too
// at no extra cost. An empowered player's next melee attack within 10 ticks is a successful hit (only
// the first accuracy roll of a multi-hit attack, or the second for dragon/burning claws); against a
// player it is +50% accuracy instead. With
// no one eligible nearby it costs nothing and sends "You blow your horn into the wind...". Inside
// Nightmare, Nex, the raids, Royal Titans and Yama everyone can receive it (Ironmen included);
// elsewhere a player needs Accept Aid on (Ironmen never have it). 4-tick cooldown.
//
// Configure (Wiki): "The player may configure (even while equipped) the radius and maximum number of allies affected by right
// clicking the horn", 0 to 3 tiles and 1 to 20 players. The cache's submenus: the inventory's Configure has Max Players, the worn
// horn's Radius and Max Players. Wielding the horn sends both (rec 3865 tick 418: 4 players, 2 tiles, the values nobody has
// changed) with the bit that says one has been wielded.
//
// rsprox captures (docs/soulflame-horn.md): rec 3865 ticks 428/445 (nobody near: the red message,
// seq soulflame_horn_blow_03_no_fire, no energy spent) and 474 (one ally: 1000 -> 750 energy, the
// blue message, seq soulflame_horn_blow_03, spotanim vfx_soulflame_horn_spotanim01 at height 100,
// synth sound 10236, "The Soulflame horn's effect fades away." 10 ticks later); the receiving side
// in the user's cox_cm_3man_run1 ticks 940, 3105-3115, 3300 (the "<name> encourages you" line,
// spotanim vfx_soulflame_horn_impact_spotanim01 delay 30, sound 10236, the fade 10 ticks on when
// no melee attack spent it, and no fade line when one did).
const DRAIN = 25;
/** Wiki: "up to 3 other players". Whether the Max Players of 4 that live starts with reaches a fourth isn't recorded. */
const MAX_ALLIES = 3;
const RADIUS_ATTRIBUTE = "soulflame-horn:radius";
const MAX_PLAYERS_ATTRIBUTE = "soulflame-horn:max-players";
/** What Configure sets, kept with the player: the attribute, its varbit, range and value until set, and what its prompt asks (ours). */
const SETTINGS = {
  Radius: { attribute: RADIUS_ATTRIBUTE, varbit: "yama_horn_radius", min: 0, max: 3, start: 2, asks: "Radius in tiles" },
  "Max Players": { attribute: MAX_PLAYERS_ATTRIBUTE, varbit: "yama_horn_max_players", min: 1, max: 20, start: 4, asks: "Maximum number of players" },
};
const WIELDED_VARBIT = "player_has_equipped_soulflame_horn";
const DURATION_TICKS = 10;
const COOLDOWN_TICKS = 4;
/** Wiki: "If attacking another player, the effect is replaced by a 50% accuracy increase". */
const PVP_ACCURACY_MULTIPLIER = 1.5;
const CLAW_SPECIAL_IDS = new Set(["dragon_claws", "burning_claws"]);
const SOUND = 10236;
const NO_ONE_MESSAGE = "<col=ef1020>You blow your horn into the wind. No-one nearby is able to listen.";
const USER_MESSAGE = "<col=3366ff>You encourage nearby allies, which also empowers your next melee attack!";
const FADE_MESSAGE = "<col=3366ff>The Soulflame horn's effect fades away.";
// The ally line is 3366ff in the rev 239.1 CoX recordings; rev 235's rec 3865 had 0000b2 (both chatbox_transparency 1).
const allyMessage = (name) => `<col=3366ff>${name} encourages you with their Soulflame horn, empowering your next melee attack!`;
/**
 * The areas (by class) where Wiki says everyone receives Entice: Nightmare, Nex, the raids, Royal
 * Titans and Yama. Matched by name so this file needs no require of each boss's area module.
 */
const AID_FREE_AREAS = new Set([
  "NightmareDream",
  "NexChamber", "NexInstance",
  "CoxMap", "TheatreArea", "TheatreOfBloodArea", "TombsOfAmascutArea",
  "RoyalTitansArea",
  "YamasDomain",
]);

/** A setting's value; one that isn't a whole number in its range counts as never set. */
function settingOf(player, { attribute, min, max, start }) {
  const value = player.getAttribute(attribute);
  return Number.isInteger(value) && value >= min && value <= max ? value : start;
}

module.exports = function registerSoulflameHornSpecialAttack(api) {
  const { AccuracyFormulasDpsCalc, Animation, CacheDefinitions, CombatSpecial, CombatType, Equipment, Graphic, ItemIdentifiers, MeleeCombatMethod, Task, TaskManager, World } = api.core;

  const seq = (name) => new Animation(CacheDefinitions.getSeqId(name));
  const spotanim = (name) => CacheDefinitions.getSpotanimId(name);

  const HORNS = [ItemIdentifiers.SOULFLAME_HORN, ItemIdentifiers.SOULFLAME_HORN_2, ItemIdentifiers.SOULFLAME_HORN_3];

  const sendVarbit = (player, name, value) => player.getPacketSender().sendVarbit(CacheDefinitions.getVarbitId(name), value);
  const sendSetting = (player, setting) => sendVarbit(player, setting.varbit, settingOf(player, setting));

  /** Configure's submenu, carried or worn: asks for the number, and keeps it within the setting's range. */
  function configure({ player, subOption }) {
    const setting = SETTINGS[subOption];
    if (!setting) return false;
    player.setEnteredAmountAction({
      acceptsZero: setting.min === 0,
      execute(amount) {
        if (!Number.isInteger(amount)) return;
        player.setAttribute(setting.attribute, Math.max(setting.min, Math.min(setting.max, amount)));
        sendSetting(player, setting);
      },
    });
    player.getPacketSender().sendEnterAmountPrompt(`${setting.asks} (${setting.min}-${setting.max}, now ${settingOf(player, setting)}):`);
    return true;
  }

  /** "equipment:changed" and a login, both { player }: the settings go out with a wielded horn, in live's order. */
  function sendWielded({ player }) {
    if (!HORNS.includes(player.getEquipment().getItems()[Equipment.WEAPON_SLOT]?.getId())) return;
    if (player.getPacketSender().getVarbit(CacheDefinitions.getVarbitId(WIELDED_VARBIT)) === 1) return;
    sendSetting(player, SETTINGS["Max Players"]);
    sendSetting(player, SETTINGS.Radius);
    sendVarbit(player, WIELDED_VARBIT, 1);
  }

  /** player -> the grant object of their pending Entice; a newer grant replaces (and outlives) the old. */
  const empowered = new WeakMap();
  /** player -> the cycle they last blew the horn. */
  const lastBlown = new WeakMap();
  /** attackers whose current roll against a player carries the +50%. */
  const pvpRoll = new WeakSet();

  function inAidFreeContent(player) {
    return [player.getArea?.(), player.getPrivateArea?.()].some((area) => area && AID_FREE_AREAS.has(area.constructor?.name));
  }

  function canReceive(user, other, radius) {
    if (!other || other === user || !other.isRegistered?.() || other.getHitpoints() <= 0) return false;
    if ((user.getPrivateArea?.() ?? null) !== (other.getPrivateArea?.() ?? null)) return false;
    if (!user.getLocation().isWithinDistance(other.getLocation(), radius)) return false;
    return inAidFreeContent(other) || other.getAttribute("accept-aid") !== false;
  }

  /** Eligible players nearest first. */
  function alliesOf(user) {
    const radius = settingOf(user, SETTINGS.Radius);
    const near = [...(user.getLocalPlayers?.()?.values?.() ?? [])].filter((other) => canReceive(user, other, radius));
    const here = user.getLocation();
    const distance = (other) => Math.max(Math.abs(other.getLocation().getX() - here.getX()), Math.abs(other.getLocation().getY() - here.getY()));
    return near.sort((a, b) => distance(a) - distance(b));
  }

  function empower(player) {
    const grant = {};
    empowered.set(player, grant);
    TaskManager.submit(new (class extends Task {
      constructor() {
        super(DURATION_TICKS);
      }

      execute() {
        this.stop();
        if (empowered.get(player) !== grant) return;
        empowered.delete(player);
        if (player.isRegistered?.()) player.sendMessage(FADE_MESSAGE);
      }
    })());
  }

  class SoulflameHornCombatMethod extends MeleeCombatMethod {
    hits() {
      return null;
    }

    start(character) {
      if (!character.isPlayer()) return;
      const player = character.getAsPlayer();
      const now = World.getProcessCycle();
      // Ours: a press inside the 4-tick cooldown does nothing (not captured).
      if (lastBlown.has(player) && now - lastBlown.get(player) < COOLDOWN_TICKS) return;
      lastBlown.set(player, now);

      const allies = alliesOf(player);
      if (allies.length === 0) {
        player.performAnimation(seq("soulflame_horn_blow_03_no_fire"));
        player.sendMessage(NO_ONE_MESSAGE);
        return;
      }
      // Ours: with energy for fewer allies than are eligible, the nearest that can be paid for.
      const affordable = Math.floor(player.getSpecialPercentage() / DRAIN);
      const affected = allies.slice(0, Math.max(1, Math.min(MAX_ALLIES, settingOf(player, SETTINGS["Max Players"]), affordable)));
      CombatSpecial.drain(player, DRAIN * affected.length);
      player.sendMessage(USER_MESSAGE);
      player.performAnimation(seq("soulflame_horn_blow_03"));
      player.performGraphic(Graphic.atHeight(spotanim("vfx_soulflame_horn_spotanim01"), 100));
      player.getPacketSender().sendSoundEffect(SOUND, 1, 0, 255);
      empower(player);
      const name = player.getDisplayName();
      for (const ally of affected) {
        ally.sendMessage(allyMessage(name));
        ally.performGraphic(Graphic.delayed(spotanim("vfx_soulflame_horn_impact_spotanim01"), 30));
        ally.getPacketSender().sendSoundEffect(SOUND, 1, 0, 255);
        empower(ally);
      }
    }
  }

  /** The next melee roll spends the effect: an accurate roll against an NPC, +50% against a player. */
  function onHitRoll(roll) {
    const attacker = roll.attacker;
    if (!attacker?.isPlayer?.() || roll.combatType !== CombatType.MELEE || !empowered.has(attacker)) return;
    empowered.delete(attacker);
    if (roll.target?.isPlayer?.()) {
      pvpRoll.add(attacker);
      // attackMeleeRoll caches the finished roll for the cycle: drop a roll cached without the +50%.
      AccuracyFormulasDpsCalc.clearRollCache(attacker);
    } else roll.forceAccurate = true;
  }

  /** First-successful specials spend Entice on the attack, even if its first check lands. */
  function onFirstSuccessfulAccuracy({ attacker, target, combatType, specialId, accuracyRolls }) {
    if (!attacker?.isPlayer?.() || combatType !== CombatType.MELEE || !empowered.has(attacker)) return;
    // The identity was captured with the attack's traits, before shared prepare hooks.
    const roll = accuracyRolls?.[CLAW_SPECIAL_IDS.has(specialId) ? 1 : 0];
    if (!roll) return;
    empowered.delete(attacker);
    // Wiki replaces the guarantee in PvP; applying that replacement to the same claw check
    // is inferred from the adjacent rules, rather than established by a PvP capture.
    if (target?.isPlayer?.()) roll.accuracyMultiplier = PVP_ACCURACY_MULTIPLIER;
    else roll.forceAccurate = true;
  }

  /** The roll is over once its damage is out: the +50% belongs to that one roll. */
  function endPvpRoll({ attacker }) {
    if (!attacker || !pvpRoll.delete(attacker)) return;
    // Later hits of the same attack (a dragon dagger's second stab) roll without it.
    AccuracyFormulasDpsCalc.clearRollCache(attacker);
  }

  const pvpAccuracy = (entity, attackRoll) => (pvpRoll.has(entity) ? Math.floor(attackRoll * PVP_ACCURACY_MULTIPLIER) : attackRoll);

  api.registerCombatSpecial({
    id: "soulflame_horn",
    itemIds: HORNS,
    drainAmount: DRAIN,
    strengthMultiplier: 1,
    accuracyMultiplier: 1,
    traits: { skipAttack: true },
    combatMethod: new SoulflameHornCombatMethod(),
  });
  for (const { attribute, start } of Object.values(SETTINGS)) api.persistAttribute(attribute, start);
  api.onItemAction("Soulflame horn", { Configure: configure });
  api.onCustomEvent("equipment:changed", sendWielded);
  api.onPlayerLogin(sendWielded);
  api.onCombatHitRoll(onHitRoll);
  api.onCustomEvent("combat:first-successful-accuracy", onFirstSuccessfulAccuracy);
  api.onCombatHitDamage(endPvpRoll);
  api.registerMeleeAttackAccuracyModifier(pvpAccuracy);
};

module.exports.AID_FREE_AREAS = AID_FREE_AREAS;
