/**
 * The funeral pyres, as recorded (rsprox.com ea2716803db74e4eaff10031ee015b01 t263-t284,
 * 9e40ac5d69c94d94b0438fc9987bea4f t38-t62; shades-of-mortton.json `pyres`):
 * - pyre logs on an empty pyre (or its Build): "You put some logs on the pyre.", and it shows the
 *   wood; remains on the logs (or the pyre's Use): "You place the shade's remains on the logs.";
 * - Light: "You attempt to light the funeral pyre."; 3 ticks on the fire over the pyre's middle tile, the Prayer
 *   and Firemaking experience; 2 ticks later the Shade Spirit rises there with a sigh, facing the stand; 2 ticks
 *   after that the reward on the stone stand (private, gone after 500 ticks) with a puff of smoke, and the pyre is
 *   empty; the spirit goes 7 ticks later;
 * - Wiki: the Prayer experience by remains and wood, +50% Prayer (Morytania Hard) and +50% Firemaking
 *   (Morytania Elite), the Firemaking level each wood needs and gives, the wood each remains needs, 21% coins or
 *   else a key (the remains decide which).
 * - the client's loot tracker is told of the remains at the fire and of the reward under the same key as it comes;
 * - varbit pyre_loc holds the number of the player's pyre from the logs to the fire.
 * The quest (quests/quests/ShadesOfMortton.Quest.js) hears "shades-of-mortton:pyre-logs" and, at the fire,
 * "shades-of-mortton:burning" for its stages.
 */
const Common = require("./Common.ShadesOfMortton");
const { hold } = require("../../interface/WindowItems");
const { settleAtShutdown } = require("../../quests/QuestShutdown");

const COINS = 995;
const TINDERBOX = "tinderbox";
const EMPTY_PYRE = "temple_pyre";
/** Each pyre in use: its tile key -> the player and what is on it. */
const pyres = new Map();
/**
 * How far a burner may go from an unlit pyre (ours: Mort'ton's streets and the temple, but not the catacombs, a
 * respawn point or a teleport's end) before it is given up.
 */
const LEFT_DISTANCE = 64;
/** The cache's pyre_loc, part of varp 340. */
const VARBIT_PYRE_LOC = 10;
/** The category live gives the loot tracker for burnt remains. */
const LOOT_CATEGORY_CREMATION = 3;

const p = () => Common.data.pyres;
const tileKey = (object) => `${object.getLocation().getX()},${object.getLocation().getY()},${object.getLocation().getZ()}`;

/** Tells the client which pyre is the player's (0: none). Only the recorded pyres' numbers are known. */
function sendPyreNumber(player, key, held) {
  const number = p().numbers[key];
  if (number) player.getPacketSender().sendVarbit(VARBIT_PYRE_LOC, held ? number : 0);
}

/** wood -> { level, xp, logs, pyre, ready } from the cache's names. */
let woodTable = null;
function woods() {
  if (woodTable) return woodTable;
  woodTable = p().woods.map(([wood, level, xp]) => ({
    wood, level, xp,
    // Plain logs are "logs_pyre"; the rest "<wood>_logs_pyre".
    logs: Common.objId(wood === "logs" ? "logs_pyre" : `${wood}_logs_pyre`),
    pyre: Common.locId(`temple_pyre_${wood}`),
    ready: Common.locId(`temple_pyre_bones_${wood}`),
  }));
  return woodTable;
}

const woodByLogs = (itemId) => woods().find((w) => w.logs === itemId) ?? null;
const woodByPyre = (locId) => woods().find((w) => w.pyre === locId || w.ready === locId) ?? null;

function remainsOf(itemId) {
  for (const [name, remains] of Object.entries(p().remains)) {
    if (Common.objId(name) === itemId) return { name, ...remains, itemId };
  }
  return null;
}

/** Morytania diary tier done (Hard: Prayer +50%, Elite: Firemaking +50% from cremating; Wiki). */
function diaryDone(player, tier) {
  const request = { player, diary: "morytania", tier, complete: false };
  Common.api.emitCustomEvent("diary:is-complete", request);
  return request.complete === true;
}

function questStage(player) {
  const request = { player, key: "shades_of_mortton" };
  Common.api.emitCustomEvent("quest:get-stage", request);
  return Number(request.stage) || 0;
}

/** The quest's step "made pyre logs" comes first (70: quests/quests/ShadesOfMortton.Quest.js). */
function mayBurn(player) {
  if (questStage(player) >= 70) return true;
  player.sendMessage(Common.message("needQuest"));
  return false;
}

function swap(object, locId) {
  const { GameObject, ObjectManager } = Common.core;
  const next = new GameObject(locId, object.getLocation().clone(), object.getType(), object.getFace(), object.getPrivateArea?.() ?? null);
  ObjectManager.register(next, true);
  return next;
}

/** A recorded line of the pyres: a spam message. */
function tell(player, name) {
  player.getPacketSender().sendTypedMessage(Common.core.ChatType.SPAM, Common.message(name));
}

const play = (player, sound) => player.getPacketSender().sendSound(p().sounds[sound], 1, 0);

function busy(player, object) {
  const use = pyres.get(tileKey(object));
  if (use && use.player !== player) {
    player.sendMessage(Common.message("pyreBusy"));
    return true;
  }
  return false;
}

// ---------------------------------------------------------------- logs and remains

function putLogs(player, object, wood) {
  if (!mayBurn(player) || busy(player, object)) return;
  player.getInventory().delete(wood.logs, 1);
  player.getInventory().refreshItems?.();
  player.performAnimation?.(new Common.core.Animation(p().anims.place));
  tell(player, "logsOn");
  play(player, "logs");
  const use = { player, wood, remains: null, burning: false, object: swap(object, wood.pyre) };
  pyres.set(tileKey(object), use);
  sendPyreNumber(player, tileKey(object), true);
  watchUnlit(tileKey(object), use);
  Common.api.emitCustomEvent("shades-of-mortton:pyre-logs", { player });
}

function awayFrom(player, location) {
  if (player.isRegistered?.() === false) return true;
  const at = player.getLocation?.();
  return !at || at.getZ() !== location.getZ() || at.getDistance(location) > LEFT_DISTANCE;
}

/**
 * An unlit pyre whose burner has gone (died, teleported or walked off) is emptied for the next player, as on
 * logout (forget): its logs and remains are lost, as unlit remains despawn (Wiki: Funeral Pyre). A lit one
 * finishes its burn on its own.
 */
function watchUnlit(key, use) {
  Common.every(() => {
    if (pyres.get(key) !== use || use.burning) return false;
    if (!awayFrom(use.player, use.object.getLocation())) return true;
    pyres.delete(key);
    sendPyreNumber(use.player, key, false);
    swap(use.object, Common.locId(EMPTY_PYRE));
    return false;
  });
}

function putRemains(player, object, remains) {
  const use = pyres.get(tileKey(object));
  if (!use || use.player !== player) return void player.sendMessage(Common.message("pyreBusy"));
  if (use.wood.level < remains.minWood) return void player.sendMessage(Common.message("weakLogs"));
  player.getInventory().delete(remains.itemId, 1);
  player.getInventory().refreshItems?.();
  player.performAnimation?.(new Common.core.Animation(p().anims.place));
  tell(player, "remainsOn");
  play(player, "remains");
  use.remains = remains;
  use.object = swap(object, use.wood.ready);
}

/** Items used on a pyre: pyre logs on the empty one, remains on the logs. */
function itemOnPyre(event) {
  const { player, object, itemId } = event;
  const empty = object?.getId?.() === Common.locId(EMPTY_PYRE);
  const wood = woodByPyre(object?.getId?.());
  if (!empty && !wood) return;
  event.handled = true;
  if (empty) {
    const logs = woodByLogs(itemId);
    if (logs) putLogs(player, object, logs);
    return;
  }
  if (object.getId() === wood.ready) {
    if (itemId === Common.objId(TINDERBOX)) light({ player, object });
    return;
  }
  const remains = remainsOf(itemId);
  if (remains) putRemains(player, object, remains);
}

/** Build (2024): the best pyre logs the player carries. */
function build({ player, object }) {
  const carried = woods().filter((w) => player.getInventory().getAmount(w.logs) > 0);
  if (!carried.length) {
    player.sendMessage(Common.message("noPyreLogs"));
    return true;
  }
  putLogs(player, object, carried[carried.length - 1]);
  return true;
}

/** Use (2024): the best remains the pyre can take. */
function use({ player, object }) {
  const wood = woodByPyre(object?.getId?.());
  if (!wood || object.getId() !== wood.pyre) return false;
  const usable = Object.keys(p().remains).map((name) => remainsOf(Common.objId(name)))
    .filter((r) => r && player.getInventory().getAmount(r.itemId) > 0 && wood.level >= r.minWood);
  if (!usable.length) return true;
  putRemains(player, object, usable[usable.length - 1]);
  return true;
}

// ---------------------------------------------------------------- burning

function nearbyPlayers(location) {
  return [...(Common.core.World.getPlayers?.() ?? [])].filter((other) => other?.getLocation?.()?.getDistance?.(location) <= 15);
}

function graphicAt(graphic, location, viewers) {
  for (const viewer of viewers) viewer.getPacketSender().sendGraphic?.(graphic, location);
}

/**
 * Which way the stand lies from a pyre of each rotation (recorded for all four: 2 is rsprox.com
 * ed8f50f43012463eaa6831e80b7f2fee t6599).
 */
const stands = ["NORTH", "EAST", "SOUTH", "WEST"];

/** The pyre is 1 by 3 tiles: the fire and the spirit are on the middle one. */
function middleOf(object) {
  const at = object.getLocation();
  const alongX = (object.getFace() & 1) === 1;
  return new Common.core.Location(at.getX() + (alongX ? 1 : 0), at.getY() + (alongX ? 0 : 1), at.getZ());
}

function sigh(at) {
  const { spirit, spiritRadius } = p().sounds;
  for (const viewer of nearbyPlayers(at)) {
    viewer.getPacketSender().sendAreaSound?.(spirit, at.getX(), at.getY(), at.getZ(), 1, 0, spiritRadius);
  }
}

/** The stone stand nearest the pyre (the reward's place). */
function standNear(object) {
  const { MapObjects, Location } = Common.core;
  const at = object.getLocation();
  const stand = Common.locId(p().stand);
  const reach = p().standReach;
  for (let d = 1; d <= reach; d++) {
    for (let x = -d; x <= d; x++) {
      for (let y = -d; y <= d; y++) {
        if (Math.max(Math.abs(x), Math.abs(y)) !== d) continue;
        const tile = new Location(at.getX() + x, at.getY() + y, at.getZ());
        if (MapObjects.get?.(stand, tile, object.getPrivateArea?.() ?? null)) return tile;
      }
    }
  }
  return at;
}

/** Wiki: 21% coins, else a key from the remains' groups (equal within a group). */
function rewardFor(remains) {
  let roll = Math.random() * 100;
  for (const [chance, keys] of remains.keys) {
    if (roll < chance) return { id: Common.objId(`shadekey_${keys[Common.randomInt(0, keys.length - 1)]}`), amount: 1 };
    roll -= chance;
  }
  return { id: COINS, amount: Common.randomInt(...remains.coins) };
}

/** A key's count after "minigame:points" (content may raise it); coins stay as rolled. */
function raised(player, reward) {
  if (reward.id === COINS) return reward;
  const award = { player, minigame: "shades-of-mortton", points: reward.amount };
  Common.api.emitCustomEvent("minigame:points", award);
  return { ...reward, amount: award.points };
}

function light({ player, object }) {
  const use = pyres.get(tileKey(object));
  const wood = woodByPyre(object?.getId?.());
  if (!wood || object.getId() !== wood.ready) return false;
  if (!use || use.player !== player || !use.remains || use.burning) {
    player.sendMessage(Common.message("pyreBusy"));
    return true;
  }
  if (player.getInventory().getAmount(Common.objId(TINDERBOX)) <= 0) {
    player.sendMessage(Common.message("noTinderbox"));
    return true;
  }
  const skills = player.getSkillManager();
  if (skills.getCurrentLevel(Common.core.Skill.FIREMAKING) < wood.level) {
    player.sendMessage(Common.message("firemaking", { level: wood.level }));
    return true;
  }
  use.burning = true;
  tell(player, "lighting");
  player.performAnimation?.(new Common.core.Animation(p().anims.light));
  const at = middleOf(object);
  const litFrom = player.getLocation().clone();
  const { remains } = use;
  // Each step is this burn's own: a pyre given up on logout is no longer it.
  const key = tileKey(object);
  const current = () => pyres.get(key) === use;
  // Once, with the remains in the loot tracker: at the fire, or when the burner leaves (forget) or the server stops
  // (finishLit) before it.
  use.payExperience = () => {
    if (use.experienced) return;
    use.experienced = true;
    // The experience is added in tenths (the skill manager drops the rest).
    const prayer = remains.prayer[wood.wood] * (diaryDone(player, "hard") ? p().diaryBonus : 1);
    const firemaking = wood.xp * (diaryDone(player, "elite") ? p().diaryBonus : 1);
    skills.addExperience(Common.core.Skill.PRAYER, prayer);
    skills.addExperience(Common.core.Skill.FIREMAKING, firemaking);
    // "shades-of-mortton:burning" { player, remains, wood }: the fire has taken, the reward 4 ticks off ("...:cremated").
    Common.api.emitCustomEvent("shades-of-mortton:burning", { player, remains: remains.itemId, wood: wood.wood });
    const source = { player, objId: remains.itemId, category: LOOT_CATEGORY_CREMATION };
    Common.api.emitCustomEvent("loot-tracker:add-obj-source", source);
    use.lootKey = source.key;
  };
  // The burner stands up, at the fire or as a server stop finishes the burn before it (finishLit). One who has left or
  // is dying keeps the animation they are in.
  use.standUp = () => {
    if (player.getLocation().equals(litFrom) && !(player.getHitpoints?.() <= 0)) {
      player.performAnimation?.(Common.core.Animation.DEFAULT_RESET_ANIMATION);
    }
    sendPyreNumber(player, key, false);
  };
  Common.later(p().fireTicks, () => {
    if (!current()) return;
    graphicAt(Common.core.Graphic.delayed(p().graphics.fire, p().graphics.fireDelay), at, nearbyPlayers(at));
    use.standUp();
    play(player, "fire");
    use.payExperience();
  });
  Common.later(p().fireTicks + p().spiritTicks, () => {
    if (!current()) return;
    const spirit = Common.core.NPC.create(Common.npcId(p().spirit), at.clone());
    spirit.__skipDefaultRespawn = true;
    spirit.setFace(Common.core.Direction[stands[object.getFace() & 3]]);
    Common.core.World.getAddNPCQueue().push(spirit);
    sigh(at);
    Common.later(p().spiritLeavesTicks, () => Common.core.World.getRemoveNPCQueue().push(spirit));
  });
  Common.later(p().fireTicks + p().spiritTicks + p().rewardTicks, () => {
    if (!current()) return;
    const stand = standNear(object);
    const reward = raised(player, rewardFor(remains));
    // Cremation rewards remain private to the burner for five minutes (500 game cycles).
    Common.core.ItemOnGroundManager.registerLocation(player, new Common.core.Item(reward.id, reward.amount),
      stand, player.getPrivateArea(), { goesGlobal: false, despawnDelay: p().rewardDespawnTicks });
    graphicAt(Common.core.Graphic.atHeight(p().graphics.smoke, p().graphics.smokeHeight), stand, nearbyPlayers(stand));
    play(player, "smoke");
    trackReward(use, reward);
    pyres.delete(key);
    swap(object, Common.locId(EMPTY_PYRE));
    Common.api.emitCustomEvent("shades-of-mortton:cremated", { player, remains: remains.itemId, wood: use.wood.wood, reward });
  });
  return true;
}

/** The reward in the loot tracker, under the remains it came from (payExperience has listed them). */
function trackReward({ player, remains, lootKey }, reward) {
  Common.api.emitCustomEvent("loot-tracker:add-obj", { player, objId: remains.itemId, key: lootKey, items: [[reward.id, reward.amount]] });
}

/**
 * Finishes a burn at once, as its remains and logs are already used: the experience if not yet paid, the reward by
 * `give(item)`, and the cremation for the quest and diary.
 */
function finishBurn(key, use, give) {
  const { player } = use;
  pyres.delete(key);
  swap(use.object, Common.locId(EMPTY_PYRE));
  use.payExperience?.();
  const reward = raised(player, rewardFor(use.remains));
  give(new Common.core.Item(reward.id, reward.amount));
  trackReward(use, reward);
  Common.api.emitCustomEvent("shades-of-mortton:cremated", { player, remains: use.remains.itemId, wood: use.wood.wood, reward });
}

/**
 * A pyre its burner leaves is emptied for the next player. An unlit one's logs and remains are lost, as unlit
 * remains despawn (Wiki: Funeral Pyre). A lit one is finished, its reward into the pack (logout saves after this hook).
 */
function forget({ player }) {
  for (const [key, use] of pyres) {
    if (use.player !== player) continue;
    if (use.burning && use.remains) {
      finishBurn(key, use, (item) => player.getInventory().forceAdd(player, item));
      continue;
    }
    pyres.delete(key);
    swap(use.object, Common.locId(EMPTY_PYRE));
  }
}

/**
 * A server stop runs no logout, so a lit pyre is finished before its save. The floor goes with the server: what the pack
 * has no room for waits for the next login, or comes a tick later if the stop is called off. An unlit pyre stays as it is:
 * its logs and remains are lost with the server, as at a logout.
 */
function finishLit(player) {
  for (const [key, use] of pyres) {
    if (use.player !== player || !use.burning) continue;
    if (!use.experienced) use.standUp();
    finishBurn(key, use, (item) => hold(player, [item]));
    Common.later(1, () => Common.api.emitCustomEvent("window-items:return", { player }));
  }
}

function attachPyres(api) {
  api.onItemOnObject(itemOnPyre);
  api.onObjectInteraction("Funeral Pyre", { Build: build });
  for (const wood of p().woods) {
    const name = Common.core.CacheDefinitions.getObject(Common.locId(`temple_pyre_${wood[0]}`))?.name;
    if (name) api.onObjectInteraction(name, { Use: use, Light: light });
  }
  api.onPlayerLogout(forget);
  settleAtShutdown(api, finishLit);
}

module.exports = { attachPyres, itemOnPyre, build, use, light, rewardFor, woods, pyres };
