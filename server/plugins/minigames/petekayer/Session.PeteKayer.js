/**
 * One player in one challenge: a private copy of the arena, their own things held (belongings/Stash.Belongings) and
 * the challenge's stats in their place, and all of it undone however they leave - Quick-exit, a teleport or logging out.
 * A save made in the middle (a timed one, a restart, a crash) holds their own character, beside Pete.
 * Wiki: "No external gear or supplies can be used in the challenges, and no experience can be gained in them."
 */
const Common = require("./Common.PeteKayer");
const Talk = require("./Talk.PeteKayer");
const { createStash, closeWindows } = require("../belongings/Stash.Belongings");
const { besideInventory, hold, takeOut } = require("../../interface/WindowItems");
const { shutRemoteSupplies } = require("../../interface/RemoteSupplies");

const { data } = Common;
const STASH_KEY = "pete-kayer:stash";
const SCOREBOARD = "pvptut_scoreboard_ui";
/** Ends short of the side panel and the minimap, which the scoreboard doesn't keep clear of by itself. */
const SCOREBOARD_SLOT = "toplevel_osrs_stretch:overlay_hud";
const NO_CHALLENGE = -1;
const PETE_REACH = 5;
/** The client's own maximum for the health orb in a challenge (orbs_update_health). */
const HITPOINTS = 99;
/** The cache's worn inventory, in a row's kit; the other is the carried one. */
const WORN = 94;
/** A kit's runes are the cache's own copies ("fake_deathrune"), which only a challenge's spells take. */
const RUNES = ["fire", "water", "air", "earth", "mind", "body", "death", "nature", "chaos", "law", "cosmic", "blood", "soul", "astral", "wrath"];
const PROTECTION = { MELEE: "PROTECT_FROM_MELEE", RANGED: "PROTECT_FROM_MISSILES", MAGIC: "PROTECT_FROM_MAGIC" };
/** What a protection prayer leaves of an opponent's hit, as of a player's. */
const PROTECTED_SHARE = 0.6;
/** modified_stats' third value, as pvptut_get_modified_stat_level reads it. */
const RAISE = 0;
const LOWER = 1;
const SOUTH = 6;

const stash = createStash({ source: Common, attribute: STASH_KEY, keepEffects: true });
const sessions = new Map();
/** The opponents a player fights as if they were players. */
const opponents = new WeakSet();
let ArenaClass = null;

const sessionOf = (player) => sessions.get(player) ?? null;
/** Both fights are in a room of their own; everything else shares one arena. */
const arenaOf = (row) => (data.fights.kinds[row.name] ? data.fights.arena : data.arena);

function arenaClass() {
  if (ArenaClass) return ArenaClass;
  ArenaClass = class PeteKayersArena extends Common.core.TemplatedInstanceArea {
    constructor(player, arena) {
      const [cx, cy] = arena.chunk;
      const [w, h] = arena.size;
      super(w, h);
      this.player = player;
      this.chunk = arena.chunk;
      for (let x = 0; x < w; x++) {
        for (let y = 0; y < h; y++) this.setChunk(0, x, y, { sourceChunkX: cx + x, sourceChunkY: cy + y, sourcePlane: 0, rotation: 0 });
      }
    }

    getName() {
      return "Pete Kayer's Challenges";
    }

    /** This copy's tile for one of the template's. */
    at([x, y]) {
      const [cx, cy] = this.chunk;
      return this.tile(x - cx * 8, y - cy * 8, 0);
    }

    /** A challenge whose spells are meant to reach more than one opponent sets `multi`. */
    isMulti() {
      return this.multi === true;
    }

    allowSummonPet() {
      return false;
    }

    /** Nobody attacks by himself: the server's monster data calls every form Pete fights in aggressive, and his blows are Rival's. */
    npcAggression() {
      return false;
    }

    /** A pet waits outside: picked up in here, it would go into an inventory that is about to be replaced. */
    barsFollowers() {
      return true;
    }

    /** Quick-exit is the way out; a teleport would also leave without the Tele Block that is held with their things. */
    canTeleport() {
      return false;
    }

    /** Every way out gives the player's things back: `end` moves them itself, and anything else lands here. */
    postLeave(mobile, logout) {
      const left = mobile === this.player ? itemsOnTheGround(this.player, this) : [];
      super.postLeave(mobile, logout);
      if (mobile !== this.player) return;
      if (logout) this.player.setLocation(exitTile());
      finish(this.player, left);
    }
  };
  return ArenaClass;
}

function exitTile() {
  const [x, y] = data.exit;
  return new Common.core.Location(x, y, 0);
}

/** Near enough to Pete to start: something that moves a player away can leave his menu open. */
function besidePete(player) {
  return player.getLocation().isWithinDistance(exitTile(), PETE_REACH);
}

function sendActive(player, rowId) {
  player.getPacketSender().sendConfig(Common.core.CacheDefinitions.getVarpId(data.activeVarp), rowId);
}

/** The challenge's stats: health to 99, then each row entry raises, lowers or sets its stat. */
function giveStats(player, row) {
  const { Skill, BonusManager, CombatSpecial } = Common.core;
  const skills = player.getSkillManager();
  const levels = new Map([[Skill.HITPOINTS, HITPOINTS]]);
  for (const [stat, level, mode] of row.stats) {
    const skill = Skill.values().find((candidate) => candidate.getIndex() === stat);
    const own = skills.getMaxLevel(skill);
    levels.set(skill, mode === RAISE ? Math.max(own, level) : mode === LOWER ? Math.min(own, level) : level);
  }
  for (const [skill, level] of levels) {
    skills.setMaxLevels(skill, level, false);
    skills.setCurrentLevel(skill, level, true);
  }
  player.setSpecialPercentage(100);
  CombatSpecial.updateBar(player);
  player.setRunEnergy(100);
  BonusManager.update(player);
}

/** A kit (the row's own, or `items`), worn and carried, back in its slots. Anything there that isn't the challenge's stays put. */
function giveKit(session, items = session.row.items) {
  const { player, row } = session;
  const { BonusManager, Flag, Item, WeaponInterfaceManager } = Common.core;
  session.handsOut ??= new Set(row.items.map(([, , id]) => id));
  for (const [inventory, slot, id, amount] of items) {
    const container = inventory === WORN ? player.getEquipment() : player.getInventory();
    const held = container.getItems()[slot]?.getId() ?? -1;
    if (held <= 0 || session.handsOut.has(held)) container.setItem(slot, new Item(id, amount));
  }
  player.getEquipment().refreshItems();
  player.getInventory().refreshItems();
  WeaponInterfaceManager.assign(player);
  BonusManager.update(player);
  player.getUpdateFlag().flag(Flag.APPEARANCE);
}

/** Another kit in place of the one they have: what the challenge handed out before goes, wherever they put it. */
function swapKit(session, items) {
  const { player, handsOut } = session;
  const { Item } = Common.core;
  takeBack(player, handsOut);
  const worn = player.getEquipment();
  worn.getItems().forEach((item, slot) => {
    if (handsOut.has(item?.getId())) worn.setItem(slot, new Item(-1, 0));
  });
  giveKit(session, items);
}

/** Starts a challenge; `begin(session)` puts its opponents in. */
function start(player, row, begin) {
  if (sessionOf(player) || stash.stashed(player)) return null;
  const { PrayerHandler, CacheDefinitions } = Common.core;
  const arena = arenaOf(row);
  const area = new (arenaClass())(player, arena);
  const session = { player, row, area, npcs: new Set(), tick: 0, over: false };
  player.getCombat().reset();
  PrayerHandler.deactivatePrayers(player);
  // Before the session, which refuses the bank: a clockwork toy still walking may have to go there.
  stash.save(player);
  sessions.set(player, session);
  giveStats(player, row);
  area.enter(player);
  player.moveTo(area.at(arena.player));
  sendActive(player, row.id);
  Common.api.emitCustomEvent("prayer:sync-unlocks", { player });
  player.getPacketSender().sendSubInterface(CacheDefinitions.getComponentId(SCOREBOARD_SLOT), CacheDefinitions.getInterfaceId(SCOREBOARD), 1);
  begin(session);
  every(session);
  return session;
}

function every(session) {
  const { Task, TaskManager } = Common.core;
  TaskManager.submit(new (class extends Task {
    constructor() {
      super(1, null, false);
    }

    execute() {
      if (session.over) {
        this.stop();
        return;
      }
      session.tick++;
      Talk.closing(session);
      session.process?.(session);
    }
  })());
}

/** `tile` is one of the template's ([x, y]), or a location in this copy. */
function spawn(session, npcId, tile, face = SOUTH) {
  const at = Array.isArray(tile) ? session.area.at(tile) : tile;
  const npc = Common.api.spawnNpc({ id: npcId, x: at.getX(), y: at.getY(), z: 0, wanderRadius: 0, owner: session.player, ownerOnly: true, face });
  if (!npc) return null;
  npc.__skipDefaultRespawn = true;
  session.area.add(npc);
  session.npcs.add(npc);
  return npc;
}

/** Someone to fight, by the cache's name for him. He doesn't hit back by himself, and his prayers work as a player's. */
function opponent(session, name, tile) {
  const npc = spawn(session, Common.core.CacheDefinitions.getNpcId(name), tile);
  npc.setFlag("combat:no-retaliate", true);
  opponents.add(npc);
  return npc;
}

/** Pete: "your protection prayers will only reduce damage by 40%", and so do theirs; a monster's would block the hit. */
function asBetweenPlayers({ target, hit: dealt }) {
  if (opponents.has(target)) dealt.setProtectionShare(PROTECTED_SHARE);
}

/** Nor does one die the way a monster does, with its drops and kill counts. */
function noMonstersDeath(event) {
  if (opponents.has(event.npc)) event.preventDeath = true;
}

/** Takes an opponent's last hitpoints, whatever the blow came to: he drops, with a word if there is one. */
function fell(session, npc, text = null) {
  const { Animation, PrayerHandler } = Common.core;
  const combat = session.player.getCombat();
  if (npc.getHitpoints() > 0) npc.setHitpoints(0);
  PrayerHandler.deactivatePrayers(npc);
  npc.performAnimation(new Animation(npc.getDefinition().getDeathAnim()));
  if (text) npc.forceChat(text);
  if (combat.getTarget() === npc) combat.clearInteraction();
}

function useSpellbook(player, name) {
  const book = Common.core.MagicSpellbook[name];
  player.setSpellbook(book);
  player.getPacketSender().sendTabInterface(6, book.getInterfaceId());
}

function despawn(session, npc) {
  if (!npc || !session.npcs.delete(npc)) return;
  session.area.remove(npc);
  Common.core.World.getRemoveNPCQueue().push(npc);
}

function protectedFrom(player, style) {
  const { PrayerHandler } = Common.core;
  return PrayerHandler.isActivated(player, PrayerHandler[PROTECTION[style]]);
}

/** An opponent's hit, less what a protection prayer against its style takes off. Answers with what is left. */
function deal(player, rolled, style) {
  const { HitDamage, HitMask } = Common.core;
  const damage = protectedFrom(player, style) ? Math.floor(rolled * PROTECTED_SHARE) : rolled;
  player.getCombat().getHitQueue().addPendingDamage([new HitDamage(damage, damage ? HitMask.RED : HitMask.BLUE)]);
  return damage;
}

/** One of up to `maxHit`. True when a protection prayer was on. */
function hit(player, { maxHit, style }) {
  deal(player, Math.floor(Math.random() * (maxHit + 1)), style);
  return protectedFrom(player, style);
}

/** Hitpoints and prayer points back to full. */
function refill(player) {
  const { Skill } = Common.core;
  const skills = player.getSkillManager();
  for (const skill of [Skill.HITPOINTS, Skill.PRAYER]) {
    if (skills.getCurrentLevel(skill) < skills.getMaxLevel(skill)) skills.setCurrentLevel(skill, skills.getMaxLevel(skill), true);
  }
}

/** An opponent who is there to be practised on, not beaten: back to full hitpoints. */
function mend(npc) {
  const full = npc.getDefinition().getHitpoints();
  if (npc.getHitpoints() < full) npc.setHitpoints(full);
}

/** Whether someone at a tile of the arena can take that step. */
function free({ area }, at, dx, dy) {
  return Common.core.RegionManager.canMove(at.getX(), at.getY(), at.getX() + dx, at.getY() + dy, at.getZ(), 1, 1, area);
}

const STEPS = [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]];

/**
 * The tiles of the shortest way from there to the nearest one that is `wanted`: none when it is that one, or there is no
 * way. It goes round walls, and only over tiles that are `open`: the engine's own routes lead through whoever stands
 * there, and a step that somebody blocks stays ahead of all later ones.
 */
function wayTo(session, from, wanted, open) {
  const seen = new Set([from.toString()]);
  const reached = [{ at: from, way: [] }];
  for (const { at, way } of reached) {
    if (wanted(at)) return way;
    for (const [dx, dy] of STEPS) {
      const next = at.transform(dx, dy);
      if (seen.has(next.toString()) || !open(next) || !free(session, at, dx, dy)) continue;
      seen.add(next.toString());
      reached.push({ at: next, way: [...way, next] });
    }
  }
  return [];
}

/** One step nearer to a tile he reaches the player from, round those `isTaken` names: the tile, or null when there is no way. */
function stepTowards(session, npc, isTaken) {
  const to = session.player.getLocation();
  const from = npc.getLocation().clone();
  const [next] = wayTo(session, from, (at) => !at.equals(from) && inReach(session, at, to), (tile) => !isTaken(tile));
  if (!next) return null;
  npc.getMovementQueue().walkStep(next.getX() - from.getX(), next.getY() - from.getY());
  return next;
}

/** One step from `to`, with no wall between. */
function nextTo(session, at, to) {
  const [dx, dy] = [to.getX() - at.getX(), to.getY() - at.getY()];
  return Math.max(Math.abs(dx), Math.abs(dy)) === 1 && free(session, at, dx, dy);
}

/** Whether a blow reaches hand to hand: next to `to`, and not off a corner. The engine's own attacks have the same rule. */
function inReach(session, at, to) {
  return nextTo(session, at, to) && (at.getX() === to.getX() || at.getY() === to.getY());
}

/** Beside and not under: how close a sparring partner wants the player before they begin. */
function beside(player, npc) {
  if (!npc?.isRegistered()) return false;
  const at = player.getLocation();
  const to = npc.getLocation();
  return Math.max(Math.abs(at.getX() - to.getX()), Math.abs(at.getY() - to.getY())) === 1;
}

/** Wiki: "This is a safe PvP activity." Nobody dies in a challenge; it sees `fallen` on its next tick and starts over. */
function neverDie(event) {
  const session = sessionOf(event.player);
  if (!session) return;
  event.preventDeath = true;
  session.fallen = true;
}

/** The Items Kept on Death screen: a safe area. */
function deathNotice(notice) {
  if (sessionOf(notice.player)) notice.safe = true;
}

/**
 * Where nobody strikes the player there is nothing to start over for. But they aren't to be stuck at 0 hitpoints
 * either, where the server takes no clicks.
 */
function recover(session) {
  if (!session.fallen) return;
  session.fallen = false;
  refill(session.player);
}

/** What a fight leaves on a player, cleared before their own hitpoints come back: a reset keeps the hits still queued. */
function clearCombat(player) {
  const { TimerKey } = Common.core;
  const combat = player.getCombat();
  combat.reset();
  combat.getHitQueue().clear();
  player.setPoisonDamage(0);
  player.setVenomed(false);
  player.getTimers().cancel(TimerKey.FREEZE);
  player.getTimers().cancel(TimerKey.FREEZE_IMMUNITY);
}

/** What the player has lying in this copy of the arena, whose ground goes with it as they leave. */
function onTheGround(player, area) {
  return Common.core.ItemOnGroundManager.ownedBy(player.getUsername())
    .filter((ground) => ground.getPrivateArea() === area);
}

const itemsOnTheGround = (player, area) => onTheGround(player, area).map((ground) => ground.getItem());

/**
 * What came into the emptied inventory from outside is the player's own, so it leaves with them, also from the arena's
 * ground (`left`). What the challenge itself hands out (`session.handsOut`, item ids) does not.
 */
function gainedItems(player, handsOut, left, saving = false) {
  // Guide prices takes items out of the inventory while it is open; a logout keeps what no longer fits beside it.
  // Only a save asks what else holds the player's items: finish has closed the windows, and a quest keeps what it holds.
  const inWindows = [];
  if (saving) Common.api.emitCustomEvent("persistence:window-items", { player, items: inWindows });
  return [...player.getInventory().getItems(), ...player.getEquipment().getItems(), ...inWindows, ...besideInventory(player), ...left]
    .filter((item) => item?.getId() > 0 && item.getAmount() > 0 && !handsOut?.has(item.getId()))
    .map((item) => item.clone());
}

/** Into their own inventory. What doesn't fit goes on the ground by Pete, or as they leave the world waits for the next login. */
function handBack(player, items) {
  if (player.isLeavingWorld()) hold(player, items);
  else items.forEach((item) => player.getInventory().forceAdd(player, item));
}

/** What the challenge handed out goes first, from an open window too: closing one puts what doesn't fit on the ground. */
function takeBack(player, handsOut) {
  if (!handsOut) return;
  const discard = (id) => handsOut.has(id);
  takeOut(player.getInventory(), discard);
  Common.api.emitCustomEvent("price-checker:remove-temporary-items", { player, discard });
}

/** Undoes everything a challenge changed, once, wherever the player now is. `left`: what they had on the arena's ground. */
function finish(player, left) {
  const session = sessions.get(player);
  if (!session || session.over) return;
  session.over = true;
  sessions.delete(player);
  const { PrayerHandler } = Common.core;
  PrayerHandler.deactivatePrayers(player);
  clearCombat(player);
  takeBack(player, session.handsOut);
  closeWindows(player);
  const gained = gainedItems(player, session.handsOut, left);
  stash.restore(player);
  handBack(player, gained);
  sendActive(player, NO_CHALLENGE);
  Common.api.emitCustomEvent("prayer:sync-unlocks", { player });
  player.getPacketSender().closeSubInterface(Common.core.CacheDefinitions.getComponentId(SCOREBOARD_SLOT));
  session.area.destroy();
}

/** Leaves the challenge for Pete's side. The move comes first, so anything dropped for want of room lands there. */
function end(player) {
  const session = sessionOf(player);
  if (!session) return false;
  player.moveTo(exitTile());
  if (!session.over) session.area.leave(player, false);
  return true;
}

const leaveChallenge = ({ player }) => end(player);

/** Talk-to on the Pete in the arena: what the challenge has him say, and never the conversation he has outside. */
function talkInside({ player }) {
  const session = sessionOf(player);
  if (!session) return false;
  session.talkTo?.(session);
  return true;
}

function noExperience(event) {
  if (sessionOf(event.player)) event.allow = false;
}

/** Whatever the account has learnt: the prayer book draws them all as usable in a challenge (cs2 10157 -> 10195, param 2775's default). */
function everyPrayer(event) {
  if (sessionOf(event.player)) event.bypass = true;
}

/** By the same script, Zeal takes Piety's place, as in Last Man Standing. */
function zealReplacesPiety(event) {
  if (sessionOf(event.player)) event.replaces = true;
}

/** No shop opens in a challenge: what it hands out is not the player's to sell. */
function noShops(event) {
  if (sessionOf(event.player)) event.allow = false;
}

/** No banking in a challenge: what it lends must not be put away, and what the player brought is held with Pete. Covers every bank, deposit box and remote deposit that asks. */
function noBanking(event) {
  if (sessionOf(event.player)) event.allow = false;
}

/** No trading to or from a challenge, whoever asks: its things are lent and the player is in a copy of the arena of their own. */
function noTrading(event) {
  if (sessionOf(event.player) || sessionOf(event.target)) event.allow = false;
}

/** A spell cast in a challenge takes the kit's copies of its runes, where the kit has them. */
function kitRunes(cost) {
  const handsOut = sessionOf(cost.player)?.handsOut;
  if (!handsOut) return;
  const { CacheDefinitions, Item } = Common.core;
  const copies = new Map(RUNES.map((rune) => [CacheDefinitions.getObjId(`${rune}rune`), CacheDefinitions.getObjId(`fake_${rune}rune`)]));
  cost.items = cost.items.map((item) => (handsOut.has(copies.get(item.getId())) ? new Item(copies.get(item.getId()), item.getAmount()) : item));
}

/** What a challenge lends can be worn at any level: Gear Switching has armour that needs Defence, and leaves the player's as it is. */
function anyLevel(query) {
  if (sessionOf(query.wearer)?.handsOut?.has(query.definition.getId())) query.waived = true;
}

/** Nor to turn into coins: a league relic or perk can cast High Level Alchemy without the runes that are held outside. */
function noAlchemy(policy) {
  if (sessionOf(policy.player)) policy.allowed = false;
}

/** STASH_KEY itself is never saved: the save has nothing that only this plugin could give back. */
function snapshot({ player, save }) {
  const session = sessionOf(player);
  if (session) stash.snapshot(player, save, { exit: data.exit, gained: gainedItems(player, session.handsOut, itemsOnTheGround(player, session.area), true) });
}

function attachSession(api) {
  api.onCustomEvent("persistence:snapshot", snapshot);
  api.onCanGainExperience(noExperience);
  api.onPlayerBeforeDeath(neverDie);
  api.onPlayerDealtDamage(asBetweenPlayers);
  api.onNpcBeforeDeath(noMonstersDeath);
  api.onCustomEvent("items-kept-on-death:notice", deathNotice);
  api.onCanShop(noShops);
  api.onCanBank(noBanking);
  api.onCanBankItem(noBanking);
  api.onCanTrade(noTrading);
  api.onCustomEvent("prayer:unlocks-bypass", everyPrayer);
  api.onCustomEvent("prayer:zeal-replaces-piety", zealReplacesPiety);
  api.onCustomEvent("magic:alchemy-policy", noAlchemy);
  api.onCustomEvent("magic:spell-cost", kitRunes);
  api.onCustomEvent("equipment:skill-requirement", anyLevel);
  shutRemoteSupplies(api, (player) => sessionOf(player) !== null);
  api.onNpcInteraction("Pete Kayer", { "Quick-exit": leaveChallenge, "Talk-to": talkInside });
}

module.exports = { attachSession, besidePete, start, end, spawn, opponent, despawn,
  giveKit, giveStats, swapKit, clearCombat, onTheGround, useSpellbook, PROTECTED_SHARE, protectedFrom, deal, hit, fell, refill, recover, mend, free, wayTo, stepTowards, nextTo, inReach, beside, sessionOf, stashed: stash.stashed };
