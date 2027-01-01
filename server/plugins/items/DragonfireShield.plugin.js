/**
 * The charged shields: the Dragonfire shield (https://oldschool.runescape.wiki/w/Dragonfire_shield),
 * the Dragonfire ward and the Ancient wyvern shield. Charges, Inspect, Check, Empty, Bottled
 * dragonbreath, absorbing dragonfire, the Activate / Operate blast, the +1 defence per charge and
 * the wyvern shield's fossils. Live behaviour from a rev 242 RSProx recording and a rev 227 one;
 * see docs/dragonfire-shield.md.
 */
const { DRAGONFIRE_BREATH_EVENT } = require("../combat/DragonfireProtection");

const CHARGES_META_KEY = "dragonfire-shield";
const MAX_CHARGES = 50;
// Cache gamevals: defence_stab, defence_slash, defence_crush, defence_ranged in the bonus array.
const CHARGE_DEFENCE_BONUSES = [5, 6, 7, 9];
const RECHARGE_ATTRIBUTE = "dragonfire-shield:recharge";
/** The charged id of the shield whose blast the recharge is for: it picks the buff bar's cooldown. */
const RECHARGE_SHIELD_ATTRIBUTE = "dragonfire-shield:recharge-shield";

// Cache gamevals.
const SA_ATTACK_VARP = 301; // sa_attack: 2 while the blast is armed
const RECHARGE_VARBIT = 6539; // dragonfire_shield_recharge
const WARD_RECHARGE_VARBIT = 6540; // dragonfire_ward_recharge
/**
 * The buff bar draws the wyvern shield's cooldown (struct 840) from the map_clock tick it ends on, which
 * only buff_bar_start (script 5931: the struct and the tick) sets; it has no varbit. Ours: no capture.
 */
const BUFF_BAR_START_SCRIPT = 5931;
const WYVERN_COOLDOWN_BUFF = 840;
const UNLEASH_ANIMATION = 6696; // qip_dragon_slayer_player_unleashing_fire
const UNLEASH_GRAPHIC = 1165; // qip_dragon_slayer_shield_attack_spotanim
const BLAST_PROJECTILE = 1166; // qip_dragon_slayer_player_projanim
const IMPACT_GRAPHIC = 1167; // qip_dragon_slayer_player_impact
const VENT_ANIMATION = 6700; // qip_dragon_slayer_player_releasing_charge
const VENT_GRAPHIC = 1168; // qip_dragon_slayer_player_releasing_charge
const ABSORB_ANIMATION = 6695; // qip_dragon_slayer_player_absorbing_fire
const CHARGE_GRAPHICS = [1160, 1161, 1162, 1163, 1164]; // qip_dragon_slayer_shield_charge_one .. _five
const ABSORB_DELAY = 30; // Live: animation and graphic both delay 30
const ABSORB_SOUNDS = [3750, 3740];
const WYVERN_RELEASE_ANIMATION = 7700; // fossil_wyvern_shield_release_charge
const WYVERN_RELEASE_GRAPHIC = 1401; // fossil_wyvern_player_releasing_charge
const WYVERN_ATTACK_GRAPHIC = 1402; // fossil_wyvern_shield_attack_spotanim
const WARD_RELEASE_ANIMATION = 7873; // dragonfire_ward_releasing_charge
const FOSSIL_SOUND = 3740; // Live (rev 227): synth_sound on every fossil used on the wyvern shield
const NUMULITES_PER_CHARGE = 500; // Wiki
const UNLEASH_SOUND = 3761;
const IMPACT_SOUND = 161;
const VENT_SOUND = 3760;

// Live: recharge 24 on the blast tick, falling by one every 8 ticks (Mod Ash: 192 ticks).
const RECHARGE_STEPS = 24;
const RECHARGE_STEP_TICKS = 8;
// Live at 1 tile: projectile 80 -> 85 client cycles, impact graphic and sound delayed 85,
// hit on the third tick. The per-tile flight time beyond one tile is not in the recording.
const PROJECTILE_START = 80;
const PROJECTILE_CYCLES_PER_TILE = 5;
const BLAST_HEIGHT = 120;
const BLAST_RANGE = 10; // Wiki
const BLAST_MAX_HIT = 25; // Wiki
const WYVERN_BLAST_MAX_HIT = 15; // Wiki (Ancient wyvern shield: "roughly 15")
const PROTECTED_MAX_HIT = 3; // Wiki (Mod Ash): against an anti-dragon shield
const DEFENCE_XP_PER_DAMAGE = 4; // Live: 9 damage gave 36 Defence xp on the blast tick

const COOL_DOWN_MESSAGE = "You must let the shield cool down before using it again.";
const VENT_MESSAGE = "You vent the shield's remaining charges harmlessly into the air.";
const DRAGONBREATH_MESSAGE = "You charge your shield using the bottled dragonbreath.";
const FULLY_CHARGED_MESSAGE = "Your dragonfire shield is already fully charged."; // Wiki
const GLOW_MESSAGE = "Your dragonfire shield glows more brightly.";
const WYVERN_GLOW_MESSAGE = "Your ancient wyvern shield glows more brightly."; // Live (rev 227)
// Live has charge_one at 1 charge; the other four are assumed to follow in tens (11-20 -> two...).
const CHARGES_PER_GRAPHIC = 10;

let core = null;
let blastMethod = null;
const rechargeTasks = new WeakMap();

/**
 * The three shields share the charge mechanic. `dragonbreath` and `absorbs` say how one is
 * charged (Wiki: the wyvern shield only takes fossils and numulites), `maxHit` is its blast's,
 * `proof` the monsters it can't hurt, and `releaseAnimation` / `releaseGraphic` are what Empty plays;
 * `fossils` takes fossils and numulites.
 */
const SHIELDS = [];
const shieldsById = new Map();

const COLOURS = ["Green", "Blue", "Red", "Black"];
/** Wiki (Dragon (race)): the chromatic dragons, with their babies, brutal and aggressive kinds and the three bosses among them. */
const CHROMATIC_DRAGONS = [
  ...COLOURS.flatMap((colour) => [`${colour} dragon`, `Baby ${colour.toLowerCase()} dragon`, `Brutal ${colour.toLowerCase()} dragon`]),
  "Aggressive black dragon", "Elvarg", "Elvarg (hard)", "Vorkath", "King Black Dragon",
];
const HARD_METAL_DRAGONS = ["Mithril dragon", "Adamant dragon", "Rune dragon"];
/**
 * Whom neither shield's blast hurts: both shields' pages name the chromatic dragons and skeletal wyverns, and Wiki (Dragonfire) has
 * no damage "if the opponent is both a fiery and draconic creature", which the others here are.
 */
const PROOF = [...CHROMATIC_DRAGONS, ...HARD_METAL_DRAGONS, "Frost dragon", "Lava dragon", "Galvek", "Skeletal Wyvern"];
/**
 * The shields' own pages differ on the rest: the Dragonfire shield's names every metal dragon and wyvern, the ward's says
 * "metal dragons below mithril are vulnerable to it" and names no other wyvern. The wyvern shield's page names nobody.
 */
const SHIELD_PROOF = new Set([...PROOF, "Bronze dragon", "Iron dragon", "Steel dragon", "Spitting Wyvern", "Taloned Wyvern", "Long-tailed Wyvern", "Ancient Wyvern"]);
const WARD_PROOF = new Set(PROOF);

function createShields(ItemIdentifiers) {
  SHIELDS.length = 0;
  shieldsById.clear();
  SHIELDS.push(
    {
      name: "Dragonfire shield",
      charged: ItemIdentifiers.DRAGONFIRE_SHIELD,
      uncharged: ItemIdentifiers.DRAGONFIRE_SHIELD_2,
      dragonbreath: true,
      absorbs: true,
      maxHit: BLAST_MAX_HIT,
      proof: SHIELD_PROOF,
      releaseAnimation: VENT_ANIMATION,
      releaseGraphic: VENT_GRAPHIC,
      attackGraphic: UNLEASH_GRAPHIC,
      rechargeVarbit: RECHARGE_VARBIT,
    },
    {
      name: "Dragonfire ward",
      charged: ItemIdentifiers.DRAGONFIRE_WARD,
      uncharged: ItemIdentifiers.DRAGONFIRE_WARD_2,
      dragonbreath: true,
      absorbs: true,
      maxHit: BLAST_MAX_HIT,
      proof: WARD_PROOF,
      releaseAnimation: WARD_RELEASE_ANIMATION,
      releaseGraphic: VENT_GRAPHIC,
      attackGraphic: UNLEASH_GRAPHIC,
      rechargeVarbit: WARD_RECHARGE_VARBIT,
    },
    {
      name: "Ancient wyvern shield",
      charged: ItemIdentifiers.ANCIENT_WYVERN_SHIELD,
      uncharged: ItemIdentifiers.ANCIENT_WYVERN_SHIELD_2,
      dragonbreath: false,
      absorbs: false,
      fossils: true,
      maxHit: WYVERN_BLAST_MAX_HIT,
      releaseAnimation: WYVERN_RELEASE_ANIMATION,
      releaseGraphic: WYVERN_RELEASE_GRAPHIC,
      attackGraphic: WYVERN_ATTACK_GRAPHIC,
      rechargeBuff: WYVERN_COOLDOWN_BUFF,
    }
  );
  for (const shield of SHIELDS) {
    shieldsById.set(shield.charged, shield);
    shieldsById.set(shield.uncharged, shield);
  }
}

function shieldOf(item) {
  return item ? shieldsById.get(item.getId()) ?? null : null;
}

function charges(item) {
  const shield = shieldOf(item);
  if (!shield || item.getId() !== shield.charged) return 0;
  const saved = Number(item.getMetaValue?.(CHARGES_META_KEY));
  // A charged shield with no saved count (spawned, or from before charges were tracked) is full.
  return Number.isFinite(saved) ? Math.max(0, Math.min(MAX_CHARGES, Math.floor(saved))) : MAX_CHARGES;
}

/** Stores the charges and swaps between the charged and uncharged shield to match. */
function setCharges(item, amount) {
  const shield = shieldOf(item);
  const left = Math.max(0, Math.min(MAX_CHARGES, Math.floor(amount)));
  item.setId(left > 0 ? shield.charged : shield.uncharged);
  item.setMetaValue(CHARGES_META_KEY, left > 0 && left < MAX_CHARGES ? left : undefined);
}

function refresh(player) {
  player.getInventory().refreshItems();
  player.getEquipment().refreshItems();
  core.BonusManager.update(player);
  player.getUpdateFlag().flag(core.Flag.APPEARANCE);
}

function wornShield(player) {
  const shield = player.getEquipment().getItems()[core.Equipment.SHIELD_SLOT];
  return shieldOf(shield) ? shield : null;
}

function inspect({ player, item }) {
  const left = charges(item);
  player.sendMessage(left > 0 ? `The shield has ${left} charges.` : "The shield has no charges.");
  return true;
}

function rechargeSteps(player) {
  return Math.max(0, Number(player.getAttribute(RECHARGE_ATTRIBUTE)) || 0);
}

/** The shield the running recharge is for; the Dragonfire shield when none was saved. */
function rechargeShield(player) {
  return shieldsById.get(Number(player.getAttribute(RECHARGE_SHIELD_ATTRIBUTE))) ?? SHIELDS[0];
}

/** The recharge on the buff bar: the shield's varbit in steps, or the wyvern shield's end tick (0 to clear it). */
function sendRecharge(player, steps) {
  const shield = rechargeShield(player);
  const sender = player.getPacketSender();
  if (shield.rechargeVarbit) {
    sender.sendVarbit(shield.rechargeVarbit, steps);
    return;
  }
  const endsOn = steps > 0 ? core.World.getProcessCycle() + steps * RECHARGE_STEP_TICKS : 0;
  sender.sendClientScript(BUFF_BAR_START_SCRIPT, shield.rechargeBuff, endsOn);
}

function setRechargeSteps(player, steps, shield = null) {
  const prior = rechargeSteps(player);
  player.setAttribute(RECHARGE_ATTRIBUTE, steps);
  if (shield) player.setAttribute(RECHARGE_SHIELD_ATTRIBUTE, shield.charged);
  // The wyvern shield's buff counts down by itself: it is sent when the recharge starts and ends.
  if (rechargeShield(player).rechargeVarbit || prior === 0 || steps === 0) sendRecharge(player, steps);
}

function startRecharge(player) {
  if (rechargeTasks.has(player) || rechargeSteps(player) <= 0) return;
  const { Task, TaskManager } = core;
  const task = new (class extends Task {
    constructor() {
      super(RECHARGE_STEP_TICKS, player, false);
    }

    execute() {
      const left = rechargeSteps(player) - 1;
      setRechargeSteps(player, Math.max(0, left));
      if (left <= 0 || !player.isRegistered?.()) {
        rechargeTasks.delete(player);
        this.stop();
      }
    }
  })();
  rechargeTasks.set(player, task);
  TaskManager.submit(task);
}

// sa_attack is the one state: the weapon special sets it to 1, and equipping a weapon or dying clears it, so either
// disarms the shield too, as on the live game.
function isArmed(player) {
  return player.getPacketSender().getVarp(SA_ATTACK_VARP) === 2;
}

function setArmed(player, armed) {
  player.getPacketSender().sendConfig(SA_ATTACK_VARP, armed ? 2 : 0);
}

/** Worn Activate: arms the blast for the next attack, or disarms it. */
function activate({ player, item }) {
  if (rechargeSteps(player) > 0) {
    player.sendMessage(COOL_DOWN_MESSAGE);
    return true;
  }
  if (charges(item) <= 0) {
    player.sendMessage("The shield has no charges.");
    return true;
  }
  if (player.isSpecialActivated()) {
    player.setSpecialActivated(false);
  }
  setArmed(player, !isArmed(player));
  return true;
}

function empty({ player, item }) {
  setCharges(item, 0);
  refresh(player);
  player.sendMessage(VENT_MESSAGE);
  const { releaseAnimation, releaseGraphic } = shieldOf(item);
  player.performAnimation(new core.Animation(releaseAnimation));
  player.performGraphic(new core.Graphic(releaseGraphic));
  player.getPacketSender().sendSoundEffect(VENT_SOUND, 1, 0);
  return true;
}

function chargeWithDragonbreath(event) {
  const { player } = event;
  const shield = event.usedItemId === core.ItemIdentifiers.BOTTLED_DRAGONBREATH ? event.usedWithItem : event.usedItem;
  if (charges(shield) >= MAX_CHARGES) {
    player.sendMessage(FULLY_CHARGED_MESSAGE);
    return true;
  }
  player.getInventory().deleteNumber(core.ItemIdentifiers.BOTTLED_DRAGONBREATH, 1);
  setCharges(shield, MAX_CHARGES);
  refresh(player);
  player.sendMessage(DRAGONBREATH_MESSAGE);
  return true;
}

/**
 * Any dragonfire or icy breath on a worn shield adds a charge (Wiki), the uncharged shield included. The charge graphic
 * goes in spotanim slot `slot`.
 */
function absorbDragonfire({ player, messages, slot = 0 }) {
  const shield = player ? wornShield(player) : null;
  if (!shield || !Array.isArray(messages)) return;
  const current = charges(shield);
  if (!shieldOf(shield).absorbs) return;
  if (current >= MAX_CHARGES) {
    messages.push({ text: FULLY_CHARGED_MESSAGE, spam: true });
    return;
  }
  setCharges(shield, current + 1);
  refresh(player);
  messages.push({ text: GLOW_MESSAGE, spam: true });
  const graphic = CHARGE_GRAPHICS[Math.min(CHARGE_GRAPHICS.length - 1, Math.floor(current / CHARGES_PER_GRAPHIC))];
  player.performAnimation(new core.Animation(ABSORB_ANIMATION, ABSORB_DELAY));
  player.performGraphicInSlot(slot, core.Graphic.delayed(graphic, ABSORB_DELAY));
  for (const sound of ABSORB_SOUNDS) player.getPacketSender().sendSoundEffect(sound, 1, 0);
}

function blastMaxHit(shield, target) {
  return target.isPlayer() && core.CombatEquipment.hasDragonProtectionGear(target.getAsPlayer())
    ? PROTECTED_MAX_HIT
    : shieldOf(shield).maxHit;
}

/** onNpcImmune: the worn shield's blast does nothing to the monsters its `proof` names as the player sees them, whatever an effect adds to a hit. */
function blastProof(event) {
  if (event.hit.getCombatMethod() !== blastMethod) return;
  const player = event.attacker.getAsPlayer();
  if (shieldOf(wornShield(player))?.proof?.has(event.npc.getCurrentDefinition(player)?.getName())) event.immune = true;
}

/**
 * At startup, once the cache is loaded: every type that either shield can't hurt (the ward's are among the shield's), also one that
 * players see as such a type, as Dragon Slayer I's Elvarg (816, without a name of its own).
 */
function watchBlastProof(api) {
  const { CacheDefinitions } = core;
  const named = (id) => SHIELD_PROOF.has(CacheDefinitions.getNpc(id)?.name);
  const ids = Array.from({ length: CacheDefinitions.getCounts().npcs }, (_, id) => id);
  api.onNpcImmune(ids.filter((id) => named(id) || CacheDefinitions.getNpc(id)?.transforms?.some(named)), blastProof);
}

/** Wiki (Mod Ash): the attacker's Defence against the target's Magic defence; exact formula unpublished. */
function blastAccurate(player, target) {
  const { AccuracyFormulasDpsCalc, Skill } = core;
  const attackRoll = (player.getSkillManager().getCurrentLevel(Skill.DEFENCE) + 9) * 64;
  const defenceRoll = AccuracyFormulasDpsCalc.defenseMagicRoll(target);
  return Math.random() < AccuracyFormulasDpsCalc.hitChance(attackRoll, defenceRoll);
}

function projectileEnd(player, target) {
  const distance = Math.max(1, core.CombatPosition.projectileDistance(player, target));
  return PROJECTILE_START + PROJECTILE_CYCLES_PER_TILE * distance;
}

function areaSound(entity, soundId, delay) {
  const at = entity.getLocation();
  core.Sounds.playAreaSound({ soundId, x: at.getX(), y: at.getY(), level: at.getZ(), delay, radius: BLAST_RANGE });
}

function createBlastMethod() {
  const { Animation, CombatMethod, CombatType, Graphic, PendingHit, Projectile, Skill } = core;
  return new (class DragonfireShieldBlast extends CombatMethod {
    type() {
      return CombatType.MAGIC;
    }

    attackDistance() {
      return BLAST_RANGE;
    }

    hits(character, target) {
      const player = character.getAsPlayer();
      const shield = wornShield(player);
      const damage = shield && blastAccurate(player, target) ? Math.floor(Math.random() * (blastMaxHit(shield, target) + 1)) : 0;
      const delay = Math.ceil(projectileEnd(player, target) / 30);
      const hit = new PendingHit(character, target, this, { delay, damage, rollAccuracy: false, experience: false, noWeapon: true, bypassProtectionPrayer: true });
      // The hit's own damage, not the roll: a target the blast can't hurt has made it a 0.
      const dealt = Math.min(hit.getTotalDamage(), Math.max(0, target.getHitpoints()));
      if (dealt > 0) {
        core.CombatFactory.awardCombatExperience(player, target, Skill.DEFENCE, dealt * DEFENCE_XP_PER_DAMAGE);
      }
      return [hit];
    }

    start(character, target) {
      const player = character.getAsPlayer();
      const shield = wornShield(player);
      setArmed(player, false);
      setRechargeSteps(player, RECHARGE_STEPS, shield ? shieldOf(shield) : null);
      startRecharge(player);
      if (shield) {
        setCharges(shield, charges(shield) - 1);
        refresh(player);
      }
      const end = projectileEnd(player, target);
      player.performAnimation(new Animation(UNLEASH_ANIMATION));
      player.performGraphic(new Graphic(shield ? shieldOf(shield).attackGraphic : UNLEASH_GRAPHIC));
      target.performGraphic(new Graphic(IMPACT_GRAPHIC, end, BLAST_HEIGHT));
      Projectile.createProjectile(player, target, BLAST_PROJECTILE, PROJECTILE_START, end, BLAST_HEIGHT / 4, BLAST_HEIGHT / 4)
        .sendProjectile();
      areaSound(player, UNLEASH_SOUND, 0);
      areaSound(target, IMPACT_SOUND, end);
    }
  })();
}

/** The armed blast replaces the next attack; an armed weapon special goes first. */
function resolveBlast(attacker) {
  const player = attacker.getAsPlayer();
  if (!isArmed(player) || player.isSpecialActivated()) return null;
  const shield = wornShield(player);
  if (!shield || charges(shield) <= 0 || rechargeSteps(player) > 0) {
    setArmed(player, false);
    return null;
  }
  return blastMethod;
}

/** Charges one identified or unidentified fossil gives (Wiki); the identified rare ones give none. */
function fossilCharges(item) {
  const name = item?.getDefinition?.().getName?.() ?? "";
  if (/^Unidentified .+ fossil$/.test(name) || /^Small fossilised /.test(name)) return 1;
  if (/^Medium fossilised /.test(name) || /^Fossilised (roots|stump|branch|leaf|mushroom)$/.test(name)) return 2;
  if (/^Large fossilised /.test(name)) return 3;
  return 0;
}

/**
 * Charges the item gives the wyvern shield: a fossil's (live: rev 227, Leagues world), or one for
 * every 500 numulites (Wiki), as many as still fit.
 */
function wyvernChargesFrom(item, current) {
  if (item.getId() === core.ItemIdentifiers.NUMULITE) {
    return Math.min(MAX_CHARGES - current, Math.floor(item.getAmount() / NUMULITES_PER_CHARGE));
  }
  return fossilCharges(item);
}

/** Spends the source on the shield; false when it would add nothing. */
function chargeFrom(player, shield, source) {
  const current = charges(shield);
  const added = current < MAX_CHARGES ? wyvernChargesFrom(source, current) : 0;
  if (added <= 0) return false;
  const used = source.getId() === core.ItemIdentifiers.NUMULITE ? added * NUMULITES_PER_CHARGE : 1;
  player.getInventory().deleteNumber(source.getId(), used);
  setCharges(shield, current + added);
  return true;
}

function glow(player) {
  refresh(player);
  player.getPacketSender().sendTypedMessage(core.ChatType.SPAM, WYVERN_GLOW_MESSAGE);
  player.getPacketSender().sendSoundEffect(FOSSIL_SOUND, 1, 0);
}

/** A fossil or numulites used on the shield in the inventory. */
function chargeWyvernShield(event) {
  const { player, usedItem, usedWithItem } = event;
  const shield = shieldOf(usedItem)?.fossils ? usedItem : usedWithItem;
  if (!shieldOf(shield)?.fossils) return;
  const source = shield === usedItem ? usedWithItem : usedItem;
  if (!chargeFrom(player, shield, source)) return;
  event.handled = true;
  glow(player);
}

/** Wiki: the worn Recharge uses the fossils and numulites in the inventory. */
function recharge({ player, item }) {
  let charged = false;
  for (const source of player.getInventory().getItems().slice()) {
    if (source && source.getId() > 0) charged = chargeFrom(player, item, source) || charged;
  }
  if (!charged) return false;
  glow(player);
  return true;
}

/** Wiki: every charge adds 1 to the stab, slash, crush and ranged defence bonuses (the item data holds the uncharged ones). */
function chargeDefence({ player, bonuses }) {
  const shield = wornShield(player);
  const gained = shield ? charges(shield) : 0;
  if (gained <= 0) return;
  for (const index of CHARGE_DEFENCE_BONUSES) bonuses[index] += gained;
}

function login({ player }) {
  const steps = rechargeSteps(player);
  if (steps <= 0) return;
  if (rechargeShield(player).rechargeVarbit) sendRecharge(player, steps);
  else sendRechargeNextTick(player);
  startRecharge(player);
}

/**
 * buff_bar_start finds the buff bar before it starts a buff, and login hooks run before the gameframe goes out:
 * the wyvern shield's goes a tick later, and again when the welcome screen's Play opens the gameframe.
 */
function sendRechargeNextTick(player) {
  const { Task, TaskManager } = core;
  TaskManager.submit(new (class extends Task {
    constructor() {
      super(1, player, false);
    }

    execute() {
      this.stop();
      const steps = rechargeSteps(player);
      if (steps > 0 && player.isRegistered?.()) sendRecharge(player, steps);
    }
  })());
}

function gameframeReady({ player }) {
  if (rechargeSteps(player) > 0 && !rechargeShield(player).rechargeVarbit) sendRecharge(player, rechargeSteps(player));
}

function attach(api) {
  core = api.core;
  createShields(core.ItemIdentifiers);
  blastMethod = createBlastMethod();
}

module.exports = {
  name: "DragonfireShield",
  description: "Dragonfire shield, ward and ancient wyvern shield: charges, Inspect, Check, Empty, absorbing dragonfire, the blast special and bonus defence.",
  members: true,
  register(api) {
    attach(api);
    api.persistAttribute(RECHARGE_ATTRIBUTE, 0);
    api.persistAttribute(RECHARGE_SHIELD_ATTRIBUTE);
    api.onPlayerLogin(login);
    api.onServerStartup(watchBlastProof.bind(null, api));
    api.onItemAction("Dragonfire shield", { Inspect: inspect, Check: inspect, Activate: activate, Empty: empty });
    api.onItemAction("Dragonfire ward", { Inspect: inspect, Check: inspect, Activate: activate, Empty: empty });
    api.onItemAction("Ancient wyvern shield", { Inspect: inspect, Check: inspect, Operate: activate, Recharge: recharge, Empty: empty });
    api.onItemOnItem("Bottled dragonbreath", "Dragonfire shield", chargeWithDragonbreath, { noted: false });
    api.onItemOnItem("Bottled dragonbreath", "Dragonfire ward", chargeWithDragonbreath, { noted: false });
    api.onItemOnItem(chargeWyvernShield, { noted: false });
    api.registerBonusProvider({ apply: chargeDefence });
    api.registerCombatMethodResolver({ resolve: resolveBlast, overridesWeapon: true });
    api.onCustomEvent(DRAGONFIRE_BREATH_EVENT, absorbDragonfire);
    api.onCustomEvent("gameframe:ready", gameframeReady);
  },
  _test: { login, setRechargeSteps, shieldOf, blastMaxHit, charges, chargeWyvernShield, recharge, chargeDefence, fossilCharges, setCharges, inspect, activate, empty, chargeWithDragonbreath, resolveBlast, absorbDragonfire, MAX_CHARGES },
};
