/**
 * Guardian (https://oldschool.runescape.wiki/w/Guardian_thrall), the Trailblazer Reloaded and Raging
 * Echoes relic and a Grid Master perk: the Guardian horn's Summon calls a guardian thrall for 30 minutes. It follows
 * its owner and fights the NPC they fight, never a player, in the stance the target is weakest to,
 * every 4 ticks, hitting 5-13 on an attack roll of 45,000 (Trailblazer
 * Reloaded: every 5 ticks, 6-15). In multi-combat its ranged and magic
 * attacks also hit the others within a tile of the target. Arceuus thralls may stand beside it.
 *
 * The horn is the cache's league_guardian_summon under the name it had (data/custom-items.json
 * gives the item; this cache renames it for Demonic Pacts' minion). Toggle-modes switches the
 * area attacks and the automatic summon (as live's menu and message boxes); a Dismiss stops the
 * automatic summon until the next one. Change-outfit calls a fresh guardian, as
 * recorded, though this cache holds one look a stance. Numbers, looks and lines: data
 * league-guardian.json. The following, pursuit and defence rolls are the Minion's, which live
 * built on this relic.
 */
const Common = require("./Common.LeagueRelics");
const Minion = require("./Minion.LeagueRelics");
const DATA = require("../data/league-guardian.json");

const AREA_ATTRIBUTE = "league:guardian-area";
const AUTO_ATTRIBUTE = "league:guardian-auto";
/** 1 from a Dismiss by hand until the next summon: no automatic one meanwhile. */
const DISMISSED_ATTRIBUTE = "league:guardian-dismissed";
const BESIDE = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]];

let api;
let core;
let effect;
/** Each player's guardian: { npc, ticksLeft, age, style, attackIn }. */
const guardians = new Map();

function active(player) {
  return Common.effectActive(player, effect);
}

function seq(name) {
  return core.CacheDefinitions.getSeqId(name);
}

function spotanim(name) {
  return core.CacheDefinitions.getSpotanimId(name);
}

function styleNpc(style) {
  return core.CacheDefinitions.getNpcId(DATA.styles[style].npc);
}

/** The guardian's numbers: the owner's league's own where it has them. */
function statsFor(player) {
  return { ...DATA, ...DATA.byLeague[Common.leagueOf(player)] };
}

function setStyle(guardian, style) {
  guardian.style = style;
  guardian.npc.setNpcTransformationId(styleNpc(style));
}

function sound(source, soundId, delay = 0, radius = 10) {
  const at = source.getLocation();
  core.Sounds.playAreaSound({ soundId, x: at.getX(), y: at.getY(), level: at.getZ(), delay, radius, source });
}

function after(ticks, action) {
  core.TaskManager.submit(new (class extends core.Task {
    execute() {
      this.stop();
      action();
    }
  })(ticks));
}

/** One shot of a volley at `target`: its projectile, impact and hit, landing together. */
function strike(player, guardian, target, random) {
  const look = DATA.styles[guardian.style];
  const attackStyle = core.CombatType[guardian.style.toUpperCase()];
  const npc = guardian.npc;
  if (look.projectile) {
    const shape = DATA.projectileShape;
    const from = npc.getLocation();
    const to = target.getLocation();
    const tiles = Math.max(Math.abs(to.getX() - from.getX()), Math.abs(to.getY() - from.getY()));
    const end = shape.delay + shape.perTile * tiles;
    core.Projectile.createProjectile(npc, target, spotanim(look.projectile.id), shape.delay, end, look.projectile.startHeight, look.projectile.endHeight)
      .withAngle(shape.angle).withProgress(shape.progress).sendProjectile();
    if (look.impact) target.performGraphic(core.Graphic.atHeight(spotanim(look.impact), look.impactHeight, end));
    if (look.impactSound) sound(target, look.impactSound, end);
  }
  const accurate = random() < Minion.hitChance(DATA.attackRoll, Minion.defenceRoll(target, guardian.style));
  const { minHit, maxHit } = statsFor(player);
  const damage = accurate ? minHit + Math.floor(random() * (maxHit - minHit + 1)) : 0;
  const sameFight = target.getCombat().sameFight();
  const land = () => {
    if (!sameFight() || target.getHitpoints() <= 0) return;
    const hit = new core.HitDamage(damage, damage > 0 ? core.HitMask.RED : core.HitMask.BLUE).setSource(player).setOrigin("thrall")
      .setAttackStyle(attackStyle)
      .onApplied((dealt) => target.getCombat().addDamage(player, dealt));
    target.getCombat().getHitQueue().addPendingDamage([hit]);
    target.getCombat().getLastAttack().reset();
  };
  if (look.hitDelayTicks <= 1) land();
  else after(look.hitDelayTicks - 1, land);
}

/** The target, and in multi-combat with a ranged or magic stance the others within a tile of it. */
function volley(player, guardian, target) {
  if (guardian.style === "melee" || player.getAttribute(AREA_ATTRIBUTE) !== 1 || !api.getAreaManager().inMulti(target)) return [target];
  const centre = target.getLocation();
  const near = (npc) => npc !== target && npc !== guardian.npc && npc.getHitpoints() > 0 && npc.getLocation().getZ() === centre.getZ()
    && Math.abs(npc.getLocation().getX() - centre.getX()) <= DATA.areaRadius && Math.abs(npc.getLocation().getY() - centre.getY()) <= DATA.areaRadius
    && core.CombatFactory.canAttackSecondaryTarget(player, target, npc);
  return [target, ...[...player.getLocalNpcs()].filter(near)].slice(0, DATA.areaTargets);
}

function attack(player, guardian, target, random = Math.random) {
  const look = DATA.styles[guardian.style];
  const npc = guardian.npc;
  npc.performAnimation(new core.Animation(seq(look.attacks[Math.floor(random() * look.attacks.length)])));
  if (look.graphic) npc.performGraphic(new core.Graphic(spotanim(look.graphic)));
  if (look.castSound) sound(npc, look.castSound, 0, 31);
  for (const victim of volley(player, guardian, target)) strike(player, guardian, victim, random);
}

/** A tick of the guardian's life: gone when time is up, else follow or fight. */
function tick(player, guardian) {
  if (guardians.get(player) !== guardian) return false;
  guardian.age++;
  if (!player.isRegistered?.() || --guardian.ticksLeft <= 0 || !guardian.npc.isRegistered?.()) {
    dismiss(player);
    return false;
  }
  if (guardian.attackIn > 0) guardian.attackIn--;
  const target = Minion.targetOf(player);
  if (!target) {
    Minion.follow(guardian, player);
    return true;
  }
  const style = DATA.styleAgainst[target.getDefinition().getName()] ?? Minion.weakestStyle(target);
  if (style !== guardian.style) setStyle(guardian, style);
  if (!Minion.approach(guardian, target, DATA.styles[style].reach) || guardian.attackIn > 0) return true;
  attack(player, guardian, target);
  guardian.attackIn = statsFor(player).attackTicks;
  return true;
}

function schedule(player, guardian) {
  after(1, () => {
    if (tick(player, guardian)) schedule(player, guardian);
  });
}

function sendActive(player, on) {
  player.getPacketSender().sendVarbit(core.CacheDefinitions.getVarbitId(DATA.activeVarbit), on ? 1 : 0);
}

function sendArea(player) {
  player.getPacketSender().sendVarbit(core.CacheDefinitions.getVarbitId(DATA.areaVarbit), player.getAttribute(AREA_ATTRIBUTE) === 1 ? 0 : 1);
}

/** Sends the guardian away, playing its leaving out before it goes. */
function dismiss(player) {
  const guardian = guardians.get(player);
  guardians.delete(player);
  const npc = guardian?.npc;
  if (guardian) sendActive(player, false);
  if (!npc?.isRegistered?.()) return;
  npc.performAnimation(new core.Animation(seq(DATA.despawn.animation)));
  npc.performGraphic(new core.Graphic(spotanim(DATA.despawn.graphic)));
  after(DATA.despawn.ticks, () => api.removeNpc(npc));
}

/** The Dismiss option: unlike time running out, it also stops the automatic summon. */
function dismissByHand(player) {
  if (!guardians.has(player)) {
    player.sendMessage(DATA.noGuardian);
    return;
  }
  player.setAttribute(DISMISSED_ATTRIBUTE, 1);
  dismiss(player);
}

/**
 * Content may refuse a guardian where no thrall may rise (`magic:can-resurrect-thrall`), or where
 * thralls rise but a guardian may not (`league:can-summon-guardian` { player, refused }).
 */
function refused(player) {
  const thrall = { player, refusal: null };
  api.emitCustomEvent("magic:can-resurrect-thrall", thrall);
  const guardian = { player, refused: false };
  api.emitCustomEvent("league:can-summon-guardian", guardian);
  return Boolean(thrall.refusal) || guardian.refused;
}

/** A free tile beside the player, corners too (rsprox 3365 spawns on both); their own when walled in. */
function tileBeside(player, random = Math.random) {
  const here = player.getLocation();
  const open = BESIDE.map(([x, y]) => here.transform(x, y)).filter((tile) => !core.RegionManager.blocked(tile, player.getPrivateArea()));
  return open.length > 0 ? open[Math.floor(random() * open.length)] : player.getLocation();
}

function summon(player) {
  if (refused(player)) {
    player.sendMessage(DATA.refused);
    return false;
  }
  const previous = guardians.get(player);
  if (previous && previous.age < DATA.resummonTicks) {
    player.sendMessage(DATA.tooSoon);
    return false;
  }
  const at = tileBeside(player);
  const npc = api.spawnNpc({ id: styleNpc("melee"), x: at.getX(), y: at.getY(), z: at.getZ(), owner: player, wanderRadius: 0 });
  if (!npc) return false;
  // A fresh one replaces the last at once, with no leaving (recorded on Change-outfit).
  guardians.delete(player);
  if (previous?.npc?.isRegistered?.()) api.removeNpc(previous.npc);
  // Summoned inside an instance (the Gauntlet), it is in the owner's instance.
  player.getPrivateArea()?.add(npc);
  npc.setPet(true);
  // Ours: a summon keeps passing NPCs and players, unlike a follower pet.
  npc.setFlag?.("movement:walk-through-entities");
  npc.setUntargetable(true);
  npc.setFollowing(player);
  const guardian = { npc, ticksLeft: DATA.durationTicks, age: 0, style: "melee", attackIn: 0 };
  guardians.set(player, guardian);
  player.setAttribute(DISMISSED_ATTRIBUTE, 0);
  player.performAnimation(new core.Animation(seq(DATA.summoner.animation)));
  player.performGraphic(new core.Graphic(spotanim(DATA.summoner.graphic)));
  // The client's timer restarts: off now, on two ticks later.
  sendActive(player, false);
  after(DATA.activeDelayTicks, () => {
    if (guardians.get(player) === guardian) sendActive(player, true);
  });
  npc.performAnimation(new core.Animation(seq(DATA.spawn.animation)));
  npc.performGraphic(new core.Graphic(spotanim(DATA.spawn.graphic)));
  sound(player, DATA.spawn.sound);
  player.sendMessage(Common.gridPerks(player) ? DATA.gridSummoned : DATA.summoned);
  schedule(player, guardian);
  return true;
}

function carriesHorn(player) {
  return player.getInventory().contains(DATA.hornId) || player.getEquipment().contains(DATA.hornId);
}

/** Automatic summon: the owner's hit on an NPC with no guardian out calls one. */
function autoSummon(event) {
  const player = event?.player;
  // Its own late shot (a "thrall" hit) must not call back a guardian just dismissed.
  if (!player || event.hit?.getOrigin?.() === "thrall" || !event.target?.isNpc?.() || guardians.has(player) || player.getAttribute(AUTO_ATTRIBUTE) !== 1) return;
  if (player.getAttribute(DISMISSED_ATTRIBUTE) === 1) return;
  if (!active(player) || !carriesHorn(player) || refused(player)) return;
  summon(player);
}

/** Flips a mode and says what it now does, in a message box. */
function toggle(player, attribute, key) {
  const on = player.getAttribute(attribute) !== 1;
  player.setAttribute(attribute, on ? 1 : 0);
  if (attribute === AREA_ATTRIBUTE) sendArea(player);
  const line = DATA.modeLines[`${key}${on ? "On" : "Off"}`];
  player.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(new core.StatementDialogue(0, line)));
}

function toggleModes(player) {
  const menu = DATA.toggles;
  const line = (key, attribute) => menu[key].replace("{state}", player.getAttribute(attribute) === 1 ? menu.enabled : menu.disabled);
  api.sendMultiChatboxPrompt(player, menu.title,
    line("area", AREA_ATTRIBUTE), () => toggle(player, AREA_ATTRIBUTE, "area"),
    line("auto", AUTO_ATTRIBUTE), () => toggle(player, AUTO_ATTRIBUTE, "auto"));
}

/**
 * Live's refusal of a members item, chat type 4 (rsprox 3205 t1204, another item's use); no
 * recording has the horn itself on a free world.
 */
const FREE_WORLD_REFUSAL = "To use this item please login to a members' server.";
const MEMBERS_ITEM_CHAT_TYPE = 4;

/**
 * One of the horn's options. Wiki (Guardian horn): in Free-to-Play the thrall is still summoned
 * automatically, but the item's options can't be used.
 */
function only(fn) {
  return (event) => {
    if (!active(event.player)) return false;
    event.handled = true;
    if (core.WorldDefinition.isMembersWorld()) fn(event.player);
    else event.player.getPacketSender().sendTypedMessage(MEMBERS_ITEM_CHAT_TYPE, FREE_WORLD_REFUSAL);
    return true;
  };
}

/** Wiki: the horn may be taken into the Gauntlet. */
function gauntletKit({ player, carried }) {
  if (active(player)) Common.keepInGauntlet(player, carried, (item) => core.ItemDefinition.forId(item.id)?.getName?.() === DATA.horn);
}

function logout({ player }) {
  const guardian = guardians.get(player);
  guardians.delete(player);
  if (guardian) sendActive(player, false);
  if (guardian?.npc?.isRegistered?.()) api.removeNpc(guardian.npc);
}

function login({ player }) {
  if (active(player)) sendArea(player);
}

module.exports = function attach(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
  effect = Common.data.effects.guardian;
  api.persistAttribute(AREA_ATTRIBUTE, 1);
  api.persistAttribute(AUTO_ATTRIBUTE, 1);
  api.persistAttribute(DISMISSED_ATTRIBUTE, 0);
  api.onPlayerLogin(login);
  api.onItemAction(DATA.horn, { Summon: only(summon), Dismiss: only(dismissByHand), "Toggle-modes": only(toggleModes), "Change-outfit": only(summon) });
  api.onPlayerDealtDamage(autoSummon);
  api.onPlayerLogout(logout);
  api.onCustomEvent("gauntlet:starting-kit", gauntletKit);
};

Object.assign(module.exports, { AREA_ATTRIBUTE, AUTO_ATTRIBUTE, DISMISSED_ATTRIBUTE, guardians, tick, attack, volley, summon, dismiss, autoSummon, toggleModes });
