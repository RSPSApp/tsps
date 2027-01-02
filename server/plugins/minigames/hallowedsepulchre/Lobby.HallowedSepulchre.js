/**
 * The lobby under Darkmeyer: the Mausoleum Door in and the stairs back out, the stairs down (the Stranger's warning before his tutorial, the
 * recorded entry box and its "don't ask again"), the Mysterious Stranger's tutorial with the five
 * crystal shards, the crystal shards and the Hallowed token, and the obelisks at each floor's end.
 */
const Common = require("./Common.HallowedSepulchre");
const Run = require("./Run.HallowedSepulchre");
const PlayerHitSounds = require("../../combat/PlayerHitSounds.plugin");

const STRANGER_IDS = [9806, 9639, 9640];
const SHARDS_GIVEN = 5;
/** Recorded (3299 T25323 to T25326): a shard's teleport lands 3 ticks after the click, and is heard 5 tiles round. */
const SHARD_TICKS = 3;
const SHARD_SOUND_RANGE = 5;
/** A shard works up to this Wilderness level, as other teleports do. */
const SHARD_WILDERNESS_LEVEL = 20;

function flag(player, name) {
  return player.getAttribute(Common.data.attributes[name]) === true;
}

function setFlag(player, name, varbitName) {
  player.setAttribute(Common.data.attributes[name], true);
  Common.varbit(player, varbitName, 1);
}

/** The Wiki: no way in without Sins of the Father. */
function questDone(player) {
  const request = { player, key: Common.data.quest, complete: null };
  Common.api.emitCustomEvent("quest:is-complete", request);
  return request.complete === true;
}

/** Climb-down on the lobby stairs. */
function climbDown({ player }) {
  if (Run.runOf(player)) return true;
  if (!questDone(player)) {
    player.sendMessage(Common.message("needQuest"));
    return true;
  }
  if (!flag(player, "tutorial")) {
    // Recorded (1862 T18955): before his tutorial the Stranger stops you going down.
    Common.npcChat(player, 9639, Common.message("strangerWait"));
    return true;
  }
  const { agility } = Common.data.floors[0];
  if (Common.agilityRequired() && Common.level(player, "AGILITY") < agility) {
    player.sendMessage(Common.message("agilityLevelEnter", { level: agility }));
    return true;
  }
  if (flag(player, "entryCheck")) {
    Run.start(player);
    return true;
  }
  Common.box(player, Common.message("entryWarning"), () => {
    Common.menu(player, Common.message("entryQuestion"), [
      [Common.message("entryYes"), () => { Common.closeChat(player); Run.start(player, 0); }],
      [Common.message("entryAlways"), () => {
        Common.closeChat(player);
        setFlag(player, "entryCheck", "hallowed_entry_check");
        Run.start(player, 0);
      }],
      [Common.message("entryNo"), () => Common.closeChat(player)],
    ]);
  });
  return true;
}

/** The Stranger's tutorial; the first time it ends with five crystal shards. */
function talkTo({ player }) {
  const npc = 9639;
  const lines = Common.message("strangerTalk");
  Common.npcChat(player, npc, lines, () => {
    if (!flag(player, "tutorial")) setFlag(player, "tutorial", "hallowed_tutorial");
    if (flag(player, "shards")) return;
    // Live keeps "received" apart from the tutorial (varbits 10445 and 10408). Ours: with no room for them they stay
    // to be claimed, and the next talk gives them.
    const shards = new Common.core.Item(Common.data.items.shard, SHARDS_GIVEN);
    if (player.getInventory().getAddableAmount(shards) < SHARDS_GIVEN) {
      player.sendMessage(Common.message("noSpace"));
      return;
    }
    setFlag(player, "shards", "hallowed_teleports_received");
    player.getInventory().add(shards);
    Common.itemBox(player, Common.data.items.shard, Common.message("strangerShards"));
  });
  return true;
}

let shardType = null;

/** The recorded teleport: the cast and its graphic and sound on the click, and the animation ended on landing. */
function shardTeleport() {
  const { Animation, Graphic, Priority, Sound, TeleportType } = Common.core;
  shardType ??= new TeleportType(SHARD_TICKS, new Animation(Common.seq("castTeleport"), Priority.HIGH), null, Animation.DEFAULT_RESET_ANIMATION,
    new Graphic(Common.data.spotanims.teleportCasting, 0, 92), null, null,
    { sound: new Sound(Common.data.sounds.shardTeleport, 1, 0, 0), areaSoundRange: SHARD_SOUND_RANGE });
  return shardType;
}

/** Activate on a crystal shard: back to the lobby by the server's own teleport, whose landing ends a run. Outside one its checks apply. */
function activateShard({ player }) {
  const { TeleportHandler } = Common.core;
  const { shard } = Common.data.items;
  const run = Run.runOf(player);
  if (!run && !questDone(player)) {
    player.sendMessage(Common.message("needQuest"));
    return true;
  }
  const destination = Common.toLocation(Common.data.lobby.shardTile);
  if (!run && !TeleportHandler.checkReqs(player, destination, SHARD_WILDERNESS_LEVEL)) return true;
  TeleportHandler.confirm(player, destination, () => {
    player.getInventory().delete(shard, 1);
    TeleportHandler.teleport(player, destination, shardTeleport(), false, () => Common.song(player, "lobby"));
  }, SHARD_WILDERNESS_LEVEL, { item: shard });
  return true;
}

/** Activate on a Hallowed token (Wiki): one more minute, inside and before the timer runs out. */
function activateToken({ player }) {
  const run = Run.runOf(player);
  if (!run) {
    player.sendMessage(Common.message("tokenOutside"));
    return true;
  }
  if (run.expired || run.remaining <= 1) {
    player.sendMessage(Common.message("tokenExpired"));
    return true;
  }
  player.getInventory().delete(Common.data.items.token, 1);
  run.addTime(Common.data.timer.token);
  player.sendMessage(Common.message("tokenUsed"));
  return true;
}

// ------------------------------------------------------------------ obelisks

/** The gods whose worn items the obelisk answers, and what a rival's take (Wiki, Magical Obelisk): run energy in percent, and hitpoints. */
const RIVALS = [["zamorak", { energy: 100, hitpoints: 3 }], ["armadyl", { energy: 25, hitpoints: 1 }], ["bandos", { energy: 25, hitpoints: 1 }], ["guthix", { energy: 25, hitpoints: 1 }]];
/**
 * Guthix has no army in the God Wars Dungeon, whose lists give the other gods' items. His are the ones
 * the Wiki's Guthix page lists as recognised by Juna; the druids' robes and the Mask of Balance aren't.
 */
const GUTHIX = /\bguthix\b|^(elite )?void (knight|mage|ranger|melee|top|robe|seal)|^(book of balance|peaceful blessing|staff of balance)/i;

/** Whether a worn item is the god's: on the Wiki's list of his affiliated items. */
function isOf(god, item) {
  const { CacheDefinitions } = Common.core;
  if (Common.data.obeliskItems[god]?.includes(item.getId())) return true;
  if (god === "guthix") return GUTHIX.test(CacheDefinitions.getItem(item.getId())?.name ?? "");
  const query = { player: { getEquipment: () => ({ getItems: () => [item] }) }, god, count: 0 };
  Common.api.emitCustomEvent("godwars:god-items", query);
  return query.count > 0;
}

/** "godwars:god-items" for Guthix, who has no table in the God Wars Dungeon: how many worn items are his. */
function guthixItemsQuery(request) {
  if (request?.god !== "guthix" || !request.player) return;
  request.count = request.player.getEquipment().getItems().filter((item) => item?.getId() > 0 && isOf("guthix", item)).length;
}

/**
 * What the player's worn items are to the obelisk: a rival's penalty, "loyal", or null with no god's item on.
 * A rival's item counts whatever else is worn. Ours: an item of Saradomin's and a rival's too (the Staff of Light) is his.
 * Zaros' have no effect (Wiki).
 */
function faith(player) {
  const worn = (player.getEquipment().getItems() ?? []).filter((item) => item?.getId() > 0);
  const others = worn.filter((item) => !isOf("saradomin", item));
  const rival = RIVALS.find(([god]) => others.some((item) => isOf(god, item)));
  return rival?.[1] ?? (others.length < worn.length ? "loyal" : null);
}

function restoreEnergy(player) {
  player.setRunEnergy?.(100);
  // The tick only sends energy while it is below full, so the full orb is sent here.
  player.getPacketSender().sendRunEnergy?.();
}

/** The energy a rival's item costs, with its sound: on Activate and on the way out alike. */
function takeEnergy(player, { energy }) {
  Common.sound(player, "obeliskRival");
  player.setRunEnergy(Math.max(0, player.getRunEnergy() - energy));
  player.getPacketSender().sendRunEnergy?.();
}

/** Players at prayer: clicked again meanwhile, the obelisk answers once. */
const praying = new WeakSet();

/**
 * Activate: +1 pray, +3 the answer to what is worn then. Recorded: the restore with an item of
 * Saradomin's on, only the refusal's line with no god's item on (3299 T28397-T28409: an infernal
 * cape and flippers), and with Guthix's on the rival's line, graphic, sound and hit (a maintainer's
 * recording, local 1000598, Leagues V: T20706 the prayer, T20708 the answer). Inferred: the other
 * rivals' answer is the same. What each takes is the Wiki's.
 */
function activateObelisk({ player }) {
  const run = Run.runOf(player);
  if (!run) return false;
  // On the way out the arrival answers. Not `transitioning`, which the stairs down set too: there Activate still answers.
  if (run.leaving || praying.has(player)) return true;
  praying.add(player);
  Common.later(1, () => Common.animate(player, "pray"));
  Common.later(3, () => {
    praying.delete(player);
    const worn = faith(player);
    if (worn === null) {
      player.sendMessage(Common.message("obeliskFaithless"));
      return;
    }
    if (worn !== "loyal") {
      // Not once they have left: a teleport away takes nothing from them, so nothing says it does.
      if (!Run.runOf(player)) return;
      const { HitDamage, HitMask } = Common.core;
      player.sendMessage(Common.message("obeliskRival"));
      Common.graphic(player, "obeliskRival", 128);
      takeEnergy(player, worn);
      const hit = player.decrementHealth(new HitDamage(worn.hitpoints, HitMask.RED));
      player.addTickHit(hit);
      // In the same recording, one of 518 to 521 at delay 20 with each of its ten hits: the player's own hurt voice.
      if (hit.getHealthLost() > 0) PlayerHitSounds.playOwnHurtSound(player);
      return;
    }
    Common.graphic(player, "obelisk", 92);
    Common.sound(player, "obelisk");
    restoreEnergy(player);
    player.sendMessage(Common.message("obeliskLoyal"));
  });
  return true;
}

/**
 * Out by the obelisk, crediting a finished floor, or back up the stairs at the floor's start, doing neither.
 * The obelisk also answers what is worn on arrival: an item of Saradomin's restores the energy (Wiki, Strategies), a
 * rival's takes it, with the sound but no hit, line or graphic (local 1000598, Guthix's only: T21897, T23225, T24703).
 * Two sounds come with the arrival, both at delay 0: the obelisk's 2655, also with no god's item on, or a rival's 1659 in
 * its place; then 200 (1862 T20049, T20952, T22382; 3299 T28450; local 1000598 as above). All three are special worlds.
 * The player faces north there (1862 and 3299, the same ticks). The stairs get neither: no recording uses them.
 */
function leave(run, byObelisk) {
  const { player } = run;
  run.leave(byObelisk && run.paused, () => {
    if (!byObelisk) return;
    Common.face(player, "north");
    const worn = faith(player);
    if (worn !== null && worn !== "loyal") takeEnergy(player, worn);
    else {
      Common.sound(player, "obelisk");
      if (worn === "loyal") restoreEnergy(player);
    }
    Common.sound(player, "lobbyArrival");
  });
}

/** Exit: "Are you sure you wish to leave?", then the floor credited if it was finished. */
function exit({ player }, byObelisk = true) {
  const run = Run.runOf(player);
  if (!run) return false;
  if (run.transitioning) return true;
  Common.menu(player, Common.message("exitQuestion"), [
    [Common.message("exitYes"), () => {
      Common.closeChat(player);
      if (Run.runOf(player) === run && !run.transitioning) leave(run, byObelisk);
    }],
    [Common.message("exitNo"), () => Common.closeChat(player)],
  ]);
  return true;
}

/** Quick-exit: recorded with no menu, a tick later than Exit's Yes. */
function quickExit({ player }, byObelisk = true) {
  const run = Run.runOf(player);
  if (!run) return false;
  if (run.transitioning) return true;
  run.transitioning = true;
  run.leaving = true;
  Common.later(1, () => {
    if (Run.runOf(player) !== run) return;
    run.transitioning = false;
    leave(run, byObelisk);
  });
  return true;
}

// ------------------------------------------------------------------ the way in and out

/** Players between the Mausoleum Door and the lobby (or back), so a second click does nothing. */
const passing = new WeakMap();

/** Within a tile of `from` on its plane: not teleported away meanwhile. */
function near(player, at, from, range = 1) {
  return at.getZ() === from.getZ() && Math.max(Math.abs(at.getX() - from.getX()), Math.abs(at.getY() - from.getY())) <= range;
}

/** The most a walk or run covers in one tick: further, or another plane, is a teleport. */
const RUN_STEP = 2;

/**
 * The Mausoleum Door in Darkmeyer (Enter) and the lobby's stairs up (Climb-up), as live
 * (rsprox.net 3050): +2 the fade out, +4 the move (facing north into the lobby, south out of the
 * mausoleum), the fade in 1 tick later going down and 2 going up, the fade closed 2 ticks after
 * that. The music is the area's. No quest check here: the lobby stairs down check Sins of the
 * Father.
 *
 * One task keyed to the player owns the passage, so logging out cancels it. It is checked every
 * tick. It holds movement until its own move and releases it only then (or when it is cancelled where it
 * started). It closes only the fade it opened, so a later fade or overlay stays.
 * Ours: dying, or being moved away by anything else (a teleport, a command) before the move,
 * abandons it there. The hold is given back only while MovementQueue's block generation is still
 * the one it took. A death, TeleportHandler or a cutscene's controls set the lock themselves, and
 * that newer hold stays.
 */
function pass(player, tile, fadeInAt, face) {
  if (passing.has(player)) return true;
  const steps = Common.data.mausoleum;
  const { Task, TaskManager } = Common.core;
  const queue = player.getMovementQueue();
  const from = player.getLocation();
  const landing = Common.toLocation(tile);
  const sender = () => player.getPacketSender();
  const end = fadeInAt + steps.fadeCloseAfter;
  let mount = null;
  let moved = false;
  let locked = true;
  let done = false;

  /** Ours to close only while it is still the one mounted. */
  const closeOwn = () => {
    if (mount) sender().closeSubInterfaceMount(mount);
    mount = null;
  };
  let generation;
  /** The hold is still ours only if nothing has set or cleared it since we took it. */
  const unlock = () => {
    if (locked && queue.getBlockMovementGeneration?.() === generation) queue.setBlockMovement?.(false);
    locked = false;
  };
  const alive = () => player.isRegistered?.() !== false && player.isDyingReturn?.() !== true;
  /**
   * Before the move: still by the door (movement is held). After it the player may walk off as the
   * fade in plays, so only a jump further than a run step in one tick (a teleport) counts.
   */
  let last = null;
  const inPlace = () => {
    const at = player.getLocation();
    const ok = moved ? near(player, at, last, RUN_STEP) : near(player, at, from);
    if (moved) last = at;
    return ok;
  };
  const ownFade = () => mount !== null && sender().getSubInterfaceAt?.(mount.targetUid) === mount;

  const task = new (class extends Task {
    constructor() {
      super(1, player, false);
      this.elapsed = 0;
    }
    execute() {
      this.elapsed++;
      if (!alive() || !inPlace()) {
        // Displaced or dying: not moved; our hold goes only if nothing else has taken it since.
        if (player.isRegistered?.() !== false) {
          if (player.isDyingReturn?.() !== true) unlock();
          closeOwn();
        }
        locked = false;
        return this.stop();
      }
      if (this.elapsed === steps.fadeOutAt) mount = Common.fade(player, true);
      if (this.elapsed === steps.moveAt) {
        player.moveTo(landing);
        player.setPositionToFace?.(Common.toLocation([tile[0], tile[1] + face, tile[2]]));
        moved = true;
        last = landing;
        unlock();
        passing.delete(player);
      }
      if (this.elapsed === fadeInAt) {
        // A fade or overlay opened over ours since is not overwritten.
        if (!ownFade()) return this.stop();
        mount = Common.fade(player, false);
      }
      if (this.elapsed >= end) {
        closeOwn();
        this.stop();
      }
    }
    stop() {
      super.stop();
      if (done) return;
      done = true;
      if (passing.get(player) === token) passing.delete(player);
      // Cancelled (a logout) before the move: give back the hold if it is still ours.
      if (!moved && alive()) unlock();
    }
  })();
  const token = task;
  passing.set(player, token);
  queue.reset();
  queue.setBlockMovement?.(true);
  generation = queue.getBlockMovementGeneration?.();
  TaskManager.submit(task);
  return true;
}

/** Enter on the Mausoleum Door: down to the lobby. */
function enterMausoleum({ player }) {
  const { lobbyTile, doorFadeInAt } = Common.data.mausoleum;
  return pass(player, lobbyTile, doorFadeInAt, 1);
}

/** Climb-up on the lobby's stairs: back out into Darkmeyer. */
function climbToDarkmeyer({ player }) {
  if (Run.runOf(player)) return false;
  const { darkmeyerTile, stairsFadeInAt } = Common.data.mausoleum;
  return pass(player, darkmeyerTile, stairsFadeInAt, -1);
}

/** The lobby varbits the client needs from login: the Stranger's ops, the entry box, the PBs. */
function restoreVarbits({ player }) {
  if (flag(player, "tutorial")) Common.varbit(player, "hallowed_tutorial", 1);
  if (flag(player, "entryCheck")) Common.varbit(player, "hallowed_entry_check", 1);
  if (flag(player, "shards")) Common.varbit(player, "hallowed_teleports_received", 1);
  const pbs = Common.record(player, "pbs");
  for (const [floor, varbit] of Object.entries(Common.data.pbVarbits)) {
    if (pbs[floor] != null) player.getPacketSender().sendVarbit(varbit, pbs[floor]);
  }
  const chests = player.getAttribute(Common.data.attributes.chests);
  if (chests) Common.varbit(player, "hallowed_normal_chest_count", chests);
  const grandChests = player.getAttribute(Common.data.attributes.grandChests);
  if (grandChests) Common.varbit(player, "hallowed_final_chest_count", grandChests);
}

function attachLobby(api) {
  api.onObjectClick(Common.data.lobby.stairs, 1, climbDown);
  api.onObjectClick(Common.data.mausoleum.door, 1, enterMausoleum);
  api.onObjectClick(Common.data.mausoleum.stairs, 1, climbToDarkmeyer);
  api.onNpcClick(STRANGER_IDS, 1, talkTo);
  api.onItemAction("Hallowed crystal shard", { Activate: activateShard });
  api.onItemAction("Hallowed token", { Activate: activateToken });
  api.onObjectClick(Common.data.obelisk, 1, activateObelisk);
  api.onObjectClick(Common.data.obelisk, 2, (event) => exit(event));
  api.onObjectClick(Common.data.obelisk, 3, (event) => quickExit(event));
  // The stairs back up at each floor's start (hallowed_stairs_return, not recorded): the same
  // way out, crediting nothing.
  api.onObjectClick(Common.data.returnStairs, 1, (event) => exit(event, false));
  api.onObjectClick(Common.data.returnStairs, 2, (event) => quickExit(event, false));
  api.onPlayerLogin(restoreVarbits);
  api.onCustomEvent("godwars:god-items", guthixItemsQuery);
}

module.exports = { attachLobby };
