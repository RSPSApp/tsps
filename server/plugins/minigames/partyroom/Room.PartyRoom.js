"use strict";

/**
 * The Falador Party Room (Wiki: Party Room, Party chest, Party balloon): donate items to the chest,
 * pull the lever for 1,000 coins and 200 balloons float down; popping one may give an item from the
 * chest. Nothing else comes out, but Party Pete throws out what is worth next to nothing.
 *
 * The offer screen is the one Clan Halls use (interface/partychest); this file is the chest's rules
 * (Store.PartyRoom.js is its file). Evidence: the cache (chest locs 26193 shut and 2418 open,
 * levers 2421 and 26194, balloons 115-122, screens 265 and 266, invs 91 and 92) and RSProx archives
 * 4001, 349 and 3237 (the open chest at 3054,3376,0), and 101126, one player's drop: the chest
 * opening, the lever, its two prompts, balloons falling over some 70 ticks, and a balloon bursting.
 * Ours: the odds, one drop at a time, shutting the chest, and the dance's prompt.
 * See server/docs/party-room.md.
 */
const crypto = require("crypto");
const path = require("path");
const PartyChest = require("../../interface/partychest/Offer.PartyChest");
const Store = require("./Store.PartyRoom");
const Knights = require("./Knights.PartyRoom");

const CLOSED_CHEST = 26193; // Open
const OPEN_CHEST = 2418; // Deposit, Shut
const CHEST_TILE = { x: 3054, y: 3376, z: 0 }; // RSProx 4001, 349, 3237
const LEVERS = [2421, 26194];
const FIRST_BALLOON = 115; // 115-122 have Burst in the cache
const BALLOON_COLOURS = 8;
const POPPED_OFFSET = 8; // balloon 115 bursts as 123 (balloon_yellow_pop), and so on
// Animations and sounds as RSProx 101126 sends them.
const CHEST_OPEN_ANIM = 536; // human_openchest
const CHEST_SHUT_ANIM = 535; // human_closechest (cache name; shutting wasn't captured)
const CHEST_OPEN_SOUND = 52;
const LEVER_TOUCH_ANIM = 6933; // falador_partyroom_wall_lever
const LEVER_TOUCH_LOC_ANIM = 6934; // falador_party_room_lever
const LEVER_TOUCH_SOUND = 2400;
const LEVER_PULL_ANIM = 798; // human_boxlever
const LEVER_PULL_LOC_ANIM = 450; // balloondrop_lever
const BURST_ANIM = 794; // human_stamp
const BURST_SOUND = 3252;
const BURST_SOUND_RADIUS = 12;
const MAIN_GROUP = 265;
const OFFER_LIST = 16;
const CONFIRM = 17;
const CHEST_INV = 91; // partyroom_dropinv
const ATTRIBUTE = "partyroom:chest-offer";
const LEVER_COST = 1000; // Wiki: Party chest
const BALLOONS = 200; // Wiki: Party chest
const FIRST_WAVE = 4; // 101126: four a tick at first, then none to four
const BALLOON_TICKS = 200; // Wiki: Party balloon, two minutes on the ground
const MAX_ODDS = 0.5; // ours: the chance of one balloon at a full chest; the Wiki gives none
/** Balloons land on tiles a player can walk to from the chest, inside this box (RSProx 101126, 105691). */
const ROOM = { minX: 3037, maxX: 3054, minY: 3372, maxY: 3384 };
/** Party Pete's clearing of cheap items (Wiki: Party chest). Ours: the Wiki gives neither the value nor how often. */
const JUNK_VALUE = 100; // coins, for all there is of an item
const JUNK_TICKS = 1000;
const LEAGUE_TASK = "use-the-falador-party-room";
const NO_DONATIONS = "The chest can't take donations right now.";
const MIN_FREE_PLAYTIME = 20 * 60 * 60 * 1000;
const MEMBERSHIP_ATTRIBUTE = "bond-membership-expiry";
const QUEST_POINTS_ATTRIBUTE = "quest.points";

let api = null;
let core = null;
let screen = null;
const balloons = new Map();
let drop = null; // the balloons still to fall
let chest = null; // { shut, open } while the chest stands open

function ironman(player) {
  const query = { player, mode: "none" };
  api.emitCustomEvent("ironman:mode", query);
  return query.mode ?? "none";
}

const accountOf = (player) => player.getUsername().toLowerCase();

/** Chosen on first use: the world's profile isn't set until the league plugin has registered. */
function profileFile() {
  const profile = core.GameConstants.WORLD_PROFILE;
  const name = !profile || profile === "main" ? "party-room.json" : `party-room.${profile}.json`;
  return path.join(process.env.TSPS_PARTY_ROOM_DIR || path.join(process.cwd(), "data", "saves"), name);
}

function canOpen(player) {
  if (ironman(player) !== "none") {
    player.sendMessage("As an Ironman, you stand alone.");
    return false;
  }
  // A save that is never written can't be the guard that keeps an offer from being lost or doubled.
  if (player.getAttribute?.("bot-skip-persistence") === true || !Store.available()) {
    player.sendMessage(NO_DONATIONS);
    return false;
  }
  return true;
}

/** New free accounts need the trade requirements, unless they have redeemed membership. */
function canDeposit(player) {
  if (!canOpen(player)) return false;
  if (core.WorldDefinition.isMembersWorld()) return true;
  const expiry = Number(player.getAttribute(MEMBERSHIP_ATTRIBUTE));
  if (Number.isFinite(expiry) && expiry > 0) return true;
  const time = { player, milliseconds: null };
  api.emitCustomEvent("account:play-time", time);
  if (Number.isFinite(time.milliseconds) && time.milliseconds > MIN_FREE_PLAYTIME &&
      Number(player.getAttribute(QUEST_POINTS_ATTRIBUTE)) >= 10 &&
      player.getSkillManager().getTotalLevel() >= 100) return true;
  player.sendMessage("Your account is not yet eligible to donate to the party chest.");
  return false;
}

/** What a login does with a saved offer, by the chest's own record of it. */
function settleRestore(player, raw) {
  const items = Array.isArray(raw?.items) ? raw.items : [];
  if (items.length === 0) return [];
  if (!Store.available()) {
    console.error(`[party-room] Keeping ${player.getUsername()}'s saved offer: the chest file can't be read`, Store.error());
    return PartyChest.HOLD;
  }
  // The chest took it and the save never learned: the items are in the chest, not here.
  if (raw.id && Store.confirmedId(accountOf(player)) === raw.id) return [];
  return items;
}

/**
 * After a login settled a saved offer and cleared it in the player: the chest's record of it can go
 * once the cleared save is on the disk, not before (a crash in between would return the items again).
 */
function restored(player, raw) {
  const account = accountOf(player);
  if (!raw?.id || Store.confirmedId(account) !== raw.id) return;
  forgetOnceSaved(player, raw.id);
}

function forgetOnceSaved(player, confirmId) {
  const persistence = core.GameConstants.PLAYER_PERSISTENCE;
  try {
    persistence.requestSave(player, "party-chest");
    persistence.flush(player).then(() => Store.forget(accountOf(player), confirmId)).catch(() => undefined);
  } catch {
    // The record stays: a later login finds the same answer.
  }
}

/**
 * Confirm: the save that holds the offer and its id reaches the disk first, then, in one step with
 * nothing awaited, the offer is checked again and the chest file written. The save is what a crash or
 * a rollback is judged by, so the chest never takes what the save doesn't also know of.
 */
async function confirm(player, state, tools) {
  if (!tools.beginPending(player, state)) return;
  const confirmId = state.confirmId;
  const snapshot = state.items.map(({ id, amount }) => ({ id, amount }));
  try {
    const persistence = core.GameConstants.PLAYER_PERSISTENCE;
    let saved = false;
    try {
      persistence.requestSave(player, "party-chest");
      await persistence.flush(player);
      saved = true;
    } catch (error) {
      console.error(`[party-room] Not taking ${player.getUsername()}'s offer: their save failed`, error);
    }
    if (!saved) {
      player.sendMessage(NO_DONATIONS);
      return;
    }
    if (!tools.isCurrent(player, state, confirmId, snapshot) || !canDeposit(player)) return;
    const result = Store.deposit(accountOf(player), confirmId, snapshot);
    if (!result.ok) {
      player.sendMessage(result.reason === "full" ? "The chest is full." : NO_DONATIONS);
      if (result.reason === "write") console.error("[party-room] Could not write the chest file", result.cause);
      return;
    }
    tools.settle(player, state, true);
    api.emitCustomEvent("league:complete-task", { player, id: LEAGUE_TASK });
    forgetOnceSaved(player, confirmId);
  } catch (error) {
    console.error("[party-room] A confirm failed", error);
    player.sendMessage(NO_DONATIONS);
  } finally {
    // Whatever happened, the offer is not left pending: settled already if the chest took it.
    if (state.pending) tools.settle(player, state, false);
  }
}

function schedule(ticks, action) {
  core.TaskManager.submit(
    new (class extends core.Task {
      constructor() {
        super(ticks, false);
      }
      execute() {
        this.stop();
        action();
      }
    })(),
  );
}

// ---------------------------------------------------------------- the chest

const animate = (player, id) => player.performAnimation(new core.Animation(id));
const playSound = (player, id) => player.getPacketSender().sendSoundEffect(id, 1, 0, 255);

function swapToOpen(shut) {
  if (chest) return;
  const open = new core.GameObject(OPEN_CHEST, shut.getLocation().clone(), shut.getType(), shut.getFace(), null);
  core.ObjectManager.replaceInPlace(shut, open);
  chest = { shut, open };
}

function swapToShut() {
  if (!chest) return;
  core.ObjectManager.replaceInPlace(chest.open, chest.shut);
  chest = null;
}

/** Open on the shut chest: the lid lifts the next tick and the screen follows the tick after. */
function openShutChest({ player, object }) {
  // A refused player moves nothing; the screen checks again when it mounts.
  if (!canOpen(player)) return true;
  const at = player.getLocation().clone();
  animate(player, CHEST_OPEN_ANIM);
  playSound(player, CHEST_OPEN_SOUND);
  schedule(1, () => {
    swapToOpen(object);
    schedule(1, () => {
      if (player.isRegistered() && player.getLocation().equals(at)) screen.open(player, {});
    });
  });
  return true;
}

function depositAtChest({ player }) {
  screen.open(player, {});
  return true;
}

function shutChest({ player }) {
  animate(player, CHEST_SHUT_ANIM);
  swapToShut();
  player.sendMessage("You shut the chest.");
  return true;
}

// ---------------------------------------------------------------- the lever and balloons

/** Tiles in the room box a player can walk to from beside the chest, wall edges included. */
function landingTiles() {
  const key = (x, y) => `${x},${y}`;
  const inBox = (x, y) => x >= ROOM.minX && x <= ROOM.maxX && y >= ROOM.minY && y <= ROOM.maxY;
  const { x: cx, y: cy, z } = CHEST_TILE;
  const start = [[-1, 0], [0, 1], [0, -1], [1, 0]]
    .map(([dx, dy]) => [cx + dx, cy + dy])
    .find(([x, y]) => inBox(x, y) && !core.RegionManager.blocked(new core.Location(x, y, z), null));
  if (!start) return [];
  const seen = new Set([key(start[0], start[1])]);
  const queue = [start];
  for (let at = 0; at < queue.length; at++) {
    const [x, y] = queue[at];
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx;
      const ny = y + dy;
      if (!inBox(nx, ny) || seen.has(key(nx, ny))) continue;
      if (core.RegionManager.blocked(new core.Location(nx, ny, z), null)) continue;
      if (!core.RegionManager.canMove(x, y, nx, ny, z, 1, 1, null)) continue;
      seen.add(key(nx, ny));
      queue.push([nx, ny]);
    }
  }
  return queue;
}

function removeBalloon(balloon) {
  if (balloons.get(balloon.key) !== balloon) return false;
  balloons.delete(balloon.key);
  core.ObjectManager.deregister(balloon.object, true);
  return true;
}

function placeBalloon(key, tile, colour = Math.floor(Math.random() * BALLOON_COLOURS)) {
  const object = new core.GameObject(FIRST_BALLOON + colour, tile, 10, Math.floor(Math.random() * 4), null);
  const balloon = { key, object, popping: false };
  balloons.set(key, balloon);
  core.ObjectManager.register(object, true);
  schedule(BALLOON_TICKS, () => {
    if (!balloon.popping) removeBalloon(balloon);
  });
  return balloon;
}

/** The landing tiles with nothing on them: no balloon and no other spawned loc. */
function freeTiles(tiles) {
  return tiles.filter(([x, y]) => !balloons.has(`${x},${y}`) &&
    core.ObjectManager.objectsAt(new core.Location(x, y, CHEST_TILE.z)).length === 0);
}

/** Drops up to `count` of the balloons still to fall, on random free tiles; how many landed. */
function dropWave(falling, count) {
  const free = freeTiles(falling.tiles);
  let placed = 0;
  while (placed < count && falling.left > 0 && free.length > 0) {
    const [[x, y]] = free.splice(Math.floor(Math.random() * free.length), 1);
    placeBalloon(`${x},${y}`, new core.Location(x, y, CHEST_TILE.z));
    falling.left--;
    placed++;
  }
  return placed;
}

/**
 * Starts BALLOONS falling, a few a tick, the first of them at once; false when none could land. The
 * drop ends when they have all fallen or the room has no free tile left.
 */
function releaseBalloons() {
  const falling = { tiles: landingTiles(), left: BALLOONS };
  if (dropWave(falling, FIRST_WAVE) === 0) return false;
  drop = falling;
  core.TaskManager.submit(
    new (class extends core.Task {
      constructor() {
        super(1, false);
      }
      execute() {
        if (drop !== falling) return this.stop();
        dropWave(falling, Math.floor(Math.random() * (FIRST_WAVE + 1)));
        if (falling.left > 0 && freeTiles(falling.tiles).length > 0) return;
        drop = null;
        this.stop();
      }
    })(),
  );
  return true;
}

/** Pays for a drop and starts it. `lever` is the loc to move, when it was pulled at one. */
function pullLever({ player, lever }) {
  // Ours: one drop at a time, and nothing to drop for an empty chest.
  if (dropping()) {
    player.sendMessage("The balloons are still falling.");
    return false;
  }
  if (!Store.available()) {
    player.sendMessage(NO_DONATIONS);
    return false;
  }
  if (Store.chest().length === 0) {
    player.sendMessage("The chest is empty.");
    return false;
  }
  const { COINS } = core.ItemIdentifiers;
  if (player.getInventory().getAmount(COINS) < LEVER_COST) {
    player.sendMessage(`You need ${LEVER_COST.toLocaleString("en-GB")} coins to pull the lever.`);
    return false;
  }
  // The coins are taken once balloons are down, so a lever that drops none costs nothing.
  if (!releaseBalloons()) {
    player.sendMessage("Nothing happens.");
    return false;
  }
  player.getInventory().delete(COINS, LEVER_COST);
  animate(player, LEVER_PULL_ANIM);
  lever?.performAnimation(new core.Animation(LEVER_PULL_LOC_ANIM));
  return true;
}

function confirmCost(player, title, action) {
  api.sendMultiChatboxPrompt(player, title, "Confirm", action, "Cancel", () => {});
}

/** The lever offers balloons or a knight dance; opening or cancelling costs nothing. */
function leverMenu({ player, location, object }) {
  if (location.x < ROOM.minX || location.x > ROOM.maxX || location.y < ROOM.minY || location.y > ROOM.maxY || location.z !== 0) return false;
  animate(player, LEVER_TOUCH_ANIM);
  object?.performAnimation(new core.Animation(LEVER_TOUCH_LOC_ANIM));
  playSound(player, LEVER_TOUCH_SOUND);
  api.sendMultiChatboxPrompt(player, "Select an option",
    "Balloon Bonanza.", () => confirmCost(player, "Balloon Bonanza costs 1,000 coins.",
      () => pullLever({ player, lever: object })),
    // Not captured: worded after the Balloon Bonanza prompt.
    "Nightly Dance.", () => confirmCost(player, "Nightly Dance costs 500 coins.", () => Knights.start(player)),
    "No action.", () => {});
  return true;
}

/** One balloon in `used` items of 216 pays with this chance: a full chest is MAX_ODDS, one item is rare. */
function oddsOf(used) {
  return (MAX_ODDS * used) / Store.CAPACITY;
}

/** What a burst balloon leaves, decided as it bursts. */
function payOut(player, location) {
  if (ironman(player) !== "none") {
    player.sendMessage("As an Ironman, you cannot receive items from the balloons.");
    return;
  }
  if (!Store.available() || Math.random() >= oddsOf(Store.used())) return;
  const stack = Store.take();
  if (!stack) return;
  // Owned by who popped it and seen by everyone: the Wiki's Ironman page bars receiving balloon items,
  // and Loot.Ironman turns away an Ironman from anything another player owns.
  const item = new core.ItemOnGround(
    core.GroundItemState.SEEN_BY_EVERYONE, player.getUsername(),
    new core.Location(location.x, location.y, location.z ?? 0), new core.Item(stack.id, stack.amount),
    false, -1, null,
  );
  core.ItemOnGroundManager.register(item);
  screen.refreshViewers(Store.chest());
}

/** The tick after the stamp the balloon shows its burst form, and the tick after that it is gone. */
function showBurst(player, location, balloon) {
  if (balloons.get(balloon.key) !== balloon) return;
  const whole = balloon.object;
  const popped = new core.GameObject(
    whole.getId() + POPPED_OFFSET, whole.getLocation().clone(), whole.getType(), whole.getFace(), null,
  );
  core.ObjectManager.replaceInPlace(whole, popped);
  balloon.object = popped;
  core.Sounds.playAreaSound({
    soundId: BURST_SOUND, x: location.x, y: location.y, level: location.z ?? 0,
    radius: BURST_SOUND_RADIUS, source: player,
  });
  schedule(1, () => removeBalloon(balloon));
  payOut(player, location);
}

function burst({ player, location }) {
  const balloon = balloons.get(`${location.x},${location.y}`);
  if (!balloon) return false;
  // Claimed at once, so a second player on the same tick finds nothing.
  if (balloon.popping) return true;
  balloon.popping = true;
  animate(player, BURST_ANIM);
  schedule(1, () => showBurst(player, location, balloon));
  return true;
}

/**
 * "party-room:fill-chest" { objectId, items, handled, result }: items straight into the chest when
 * `objectId` is the party chest (the Rotten potato's colour hats). `result` is Store.add's answer.
 */
function fillChest(request) {
  if (request?.objectId !== CLOSED_CHEST && request?.objectId !== OPEN_CHEST) return;
  request.handled = true;
  request.result = Store.add(request.items ?? []);
  if (request.result.ok) screen.refreshViewers(Store.chest());
}

/** The items of which all the chest holds, noted and plain together, is worth next to nothing. One with no known price is no junk. */
function junk() {
  const amounts = new Map();
  for (const { id, amount } of Store.chest()) {
    const plain = core.ItemDefinition.unnotedId(id);
    amounts.set(plain, (amounts.get(plain) ?? 0) + amount);
  }
  return new Set([...amounts].filter(([id, amount]) => {
    const definition = core.ItemDefinition.forId(id);
    return !!definition?.hasGuidePrice() && definition.getGuidePrice() * amount < JUNK_VALUE;
  }).map(([id]) => id));
}

/** Party Pete throws the junk out, but not from under a drop that has been paid for. A chest file that can't be read is left alone. */
function clearJunk() {
  if (dropping() || !Store.available()) return;
  const cheap = junk();
  if (Store.discard(({ id }) => cheap.has(core.ItemDefinition.unnotedId(id)))) screen.refreshViewers(Store.chest());
}

function startClearing() {
  core.TaskManager.submit(new (class PartyRoomJunkTask extends core.Task {
    constructor() {
      super(JUNK_TICKS, false);
    }
    execute() {
      clearJunk();
    }
  })());
}

function reset() {
  Knights.reset();
  drop = null;
  for (const balloon of [...balloons.values()]) removeBalloon(balloon);
  swapToShut();
  screen?.reset();
  Store.reset();
}

function attach(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
  Knights.init(pluginApi);
  Store.configure({ file: profileFile, isStackable: (id) => new core.Item(id, 1).getDefinition().isStackable() });
  screen = PartyChest.create({
    mainGroup: MAIN_GROUP,
    offerList: OFFER_LIST,
    confirmComponent: CONFIRM,
    chestInv: CHEST_INV,
    chestSize: Store.CAPACITY,
    offerAttribute: ATTRIBUTE,
    chestOf: () => Store.chest(),
    welcome: "Whatever you put in stays there until a balloon takes it, but Party Pete clears out cheap items.", // ours
    canOpen,
    canDeposit,
    confirm,
    newConfirmId: () => crypto.randomUUID(),
    serialize: (state) => (state.items.length === 0 ? null : { id: state.confirmId ?? null, items: state.items }),
    settleRestore,
    restored,
  });
  screen.init(pluginApi, core);
  api.onObjectFirstClick([CLOSED_CHEST], openShutChest);
  api.onObjectSecondClick([OPEN_CHEST], depositAtChest);
  api.onObjectThirdClick([OPEN_CHEST], shutChest);
  api.onObjectFirstClick(LEVERS, leverMenu);
  api.onCustomEvent("party-room:fill-chest", fillChest);
  api.onServerStartup(startClearing);
  api.onObjectFirstClick(Array.from({ length: BALLOON_COLOURS }, (_, index) => FIRST_BALLOON + index), burst);
  api.onCustomEvent("player:bootstrap-complete", ({ player }) => screen.restoreOffer(player));
  api.onPlayerLogout(({ player }) => screen.playerGone(player));
  api.onInterfaceActionClick(screen.click);
  api.onCustomEvent("player:varp-transmit", screen.varpTransmitted);
  api.onCustomEvent("interface:closed", screen.interfaceClosed);
  api.onCustomEvent("interface:opened", screen.interfaceOpened);
}

/** Whether a pulled lever's balloons are still falling or lying about. */
const dropping = () => drop !== null || balloons.size > 0;

/** What the tests use: the balloons by tile, and the chest screen. */
const balloonCount = () => balloons.size;
const expireBalloon = (key) => {
  const balloon = balloons.get(key);
  return balloon ? removeBalloon(balloon) : false;
};
const balloonKeys = () => [...balloons.keys()];

module.exports = {
  attach, balloonCount, balloonKeys, burst, confirm, dropping, expireBalloon, landingTiles, oddsOf, openShutChest, placeBalloon,
  leverMenu, pullLever, releaseBalloons, reset, screenOf: () => screen,
};
