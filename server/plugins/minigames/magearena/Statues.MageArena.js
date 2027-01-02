"use strict";

const Scenes = require("./Scenes.MageArena");

/**
 * Praying at the god statues (https://oldschool.runescape.wiki/w/Mage_Arena), as rsprox
 * captures (rev 235 and 243) show it. "You kneel and chant to <god>..." opens without
 * a continue button. The first prayer animates (645) a tick later.
 *
 * - On the next tick the choice advances varp 267 from 6 to 7 with smoke (188, height
 *   60) and sound 1930 at the statue. One tick later the first cape lands there and
 *   the result reads "...Suddenly a cape appears before you."
 * - Later prayers animate with the first box, and two ticks after it ask "How many would you like to take?" (skillmulti mode 23, opening on
 *   1, at most the free inventory slots) and put the capes straight in the pack with
 *   "...Suddenly a cape appears in your pack.", the puff one tile south of the statue.
 *
 * Cape ids: 2412 Saradomin, 2413 Guthix, 2414 Zamorak.
 */
const MageArenaI = require("./MageArenaI.MageArena");

const { CAPE_RECEIVED_ATTRIBUTE } = MageArenaI;

const STATUES = Object.freeze({
  2873: Object.freeze({ name: "Saradomin", capeId: 2412, x: 2500, y: 4720 }),
  2874: Object.freeze({ name: "Zamorak", capeId: 2414, x: 2516, y: 4720 }),
  2875: Object.freeze({ name: "Guthix", capeId: 2413, x: 2507, y: 4723 }),
});

const PRAY_ANIMATION = 645;
const SMOKE_GRAPHIC = 188;
const SMOKE_HEIGHT = 60;
const CAPE_SOUND = 1930;
// Normal worlds, rev 243: Saradomin t2503-2552 (c52b00cf), Zamorak t3580 (b6537c63).
const FIRST_CAPE_LIFETIME = 50;
const TAKE_MENU_MODE = 23;
const TAKE_MENU = 270;
const CHANTED = "You feel a rush of energy charge through your veins.";

let core;

function statueFor(objectId) {
  return STATUES[objectId] ?? null;
}

const chantLine = (statue) => `You kneel and chant to ${statue.name}...`;
const floorLine = (statue) => `${chantLine(statue)}<br>${CHANTED}<br>Suddenly a cape appears before you.`;
const packLine = (statue) => `${chantLine(statue)}<br>${CHANTED}<br>Suddenly a cape appears in your pack.`;
/** A later prayer with a full pack (Transcript:Mage Arena I). */
const noRoomLine = (statue) =>
  `${chantLine(statue)} ... but there is no response. You feel that making space in your inventory could help.`;

function smoke(player, statue, dy) {
  player.getPacketSender().sendGraphic(
    new core.Graphic(SMOKE_GRAPHIC, 0, SMOKE_HEIGHT),
    new core.Location(statue.x, statue.y + dy, 0)
  );
  player.getPacketSender().sendSoundEffect(CAPE_SOUND, 1, 0);
}

function choose(player, statue) {
  MageArenaI.recordCapeChoice(player);
  smoke(player, statue, 0);
}

function capeOnFloor(player, statue) {
  core.ItemOnGroundManager.registerLocation(
    player,
    new core.Item(statue.capeId, 1),
    new core.Location(statue.x, statue.y, 0),
    undefined,
    { goesGlobal: false, despawnDelay: FIRST_CAPE_LIFETIME }
  );
  player.setAttribute(CAPE_RECEIVED_ATTRIBUTE, true);
  core.StatementDialogue.send(player, floorLine(statue));
}

function capesToPack(player, statue, amount) {
  const count = Math.min(amount, player.getInventory().getFreeSlots());
  if (count <= 0) return;
  player.getInventory().adds(statue.capeId, count);
  smoke(player, statue, -1);
  core.StatementDialogue.send(player, packLine(statue));
}

// Keep busy through the reward box (02541b7d t5668-5671).
function finish(scene, show) {
  scene.chant = null;
  Scenes.release(scene);
  scene.player.getPacketSender().withChatboxOwner(scene, show);
  Scenes.remember(scene);
  scene.done = true;
}

function askHowMany(player, statue, scene) {
  const free = player.getInventory().getFreeSlots();
  if (free <= 0) {
    if (scene) Scenes.end(scene);
    core.StatementDialogue.send(player, noRoomLine(statue));
    return;
  }
  const menu = new core.CreationMenu(
    "How many would you like to take?",
    [statue.capeId],
    { execute(_itemId, amount) {
      if (!Scenes.takeMenu(scene)) return;
      if (!MageArenaI.canUseRewardChamber(player)) return Scenes.end(scene);
      if (player.getInventory().getFreeSlots() < 1) return Scenes.end(scene);
      finish(scene, () => capesToPack(player, statue, Math.min(free, amount)));
    } },
    { mode: TAKE_MENU_MODE, maxAmount: free, lastAmount: 1 }
  );
  const sender = player.getPacketSender();
  if (scene) {
    scene.chant = null;
    Scenes.release(scene);
    scene.menu = menu;
    // The menu takes the chant's place as the open chatbox (1a591ab3 t3012), so a click that closes a chat closes it.
    // sendCreationMenu alone would leave the chant's held box counted, or nothing.
    sender.withChatboxOwner(scene, () => sender.sendChatboxInterface(TAKE_MENU, true));
  }
  sender.sendCreationMenu(menu);
  if (scene) Scenes.remember(scene);
}

function prayAt(event) {
  const statue = statueFor(event.objectId);
  if (!statue) return;
  const { player } = event;
  if (!MageArenaI.canUseRewardChamber(player)) {
    player.sendMessage("You need to defeat Kolodion before claiming a god cape.");
    return;
  }
  if (Scenes.absent(player)) return;
  // Another click on a statue neither restarts nor delays the prayer (c52b00cf t2501, 1a591ab3 t3000 and t3011).
  if (Scenes.chanting(player)) return;
  const received = player.getAttribute(CAPE_RECEIVED_ATTRIBUTE) === true;
  const scene = Scenes.begin(player, prayer => {
    if (prayer.menu || prayer.done) return;
    if (!MageArenaI.canUseRewardChamber(player) || received !== (player.getAttribute(CAPE_RECEIVED_ATTRIBUTE) === true)) {
      return Scenes.end(prayer);
    }
    if (prayer.age === 1 && !received) pray(player);
    // Rev 243, 02541b7d t5667-5668. The choice precedes delivery. Only delivery
    // sets cape-received, so even a save between them can retry the first drop.
    if (prayer.age === 2) return received ? askHowMany(player, statue, prayer) : choose(player, statue);
    if (prayer.age === 3) finish(prayer, () => capeOnFloor(player, statue));
  });
  scene.prayer = true;
  scene.chant = statue;
  kneel(scene, statue);
  if (received) pray(player);
}

function pray(player) {
  player.performAnimation(new core.Animation(PRAY_ANIMATION, 10));
}

/** The chant's box, without a continue button. The player can't move while it is up. */
function kneel(scene, statue) {
  const { player } = scene;
  player.getPacketSender().withChatboxOwner(scene, () => core.StatementDialogue.send(player, chantLine(statue), false));
  Scenes.remember(scene);
  Scenes.hold(scene);
}

/** "mage-arena:cape-received" { player, received }: whether the statues have given this account a god cape. */
function capeReceived(query) {
  if (query?.player) query.received = query.player.getAttribute(CAPE_RECEIVED_ATTRIBUTE) === true;
}

/** Players who received a cape before the duel was implemented already unlocked the arena. */
function restoreCapeProgress({ player }) {
  if (player.getAttribute(CAPE_RECEIVED_ATTRIBUTE) === true) MageArenaI.recordCapeChoice(player);
}

module.exports = function registerStatues(pluginApi) {
  const api = pluginApi;
  core = api.core;
  api.persistAttribute(CAPE_RECEIVED_ATTRIBUTE, false);
  api.onPlayerLogin(restoreCapeProgress);
  api.onObjectInteraction("Statue of Saradomin", { "Pray-at": prayAt });
  api.onObjectInteraction("Statue of Zamorak", { "Pray-at": prayAt });
  api.onObjectInteraction("Statue of Guthix", { "Pray-at": prayAt });
  api.onCustomEvent("mage-arena:cape-received", capeReceived);
};

Object.assign(module.exports, {
  CAPE_RECEIVED_ATTRIBUTE,
  STATUES,
  _test: {
    STATUES,
    CAPE_RECEIVED_ATTRIBUTE,
    statueFor,
    floorLine,
    packLine,
    noRoomLine,
    choose,
    capeOnFloor,
    capesToPack,
    askHowMany,
    prayAt,
    setCore(value) { core = value; },
  },
});
