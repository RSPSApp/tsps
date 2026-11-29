"use strict";

const { api, ActionDialogue, Animation, Appearance, CacheDefinitions, CountdownTask, DialogueChainBuilder, Location, PlayerDialogue, RegionManager, TaskManager } = require("./Core.Construction");
const Ids = require("./Ids.Construction");
const Instance = require("./Instance.Construction");

// Bedroom shaving stands and dressers (rsprox.net rec 2610, rev 229, building mode on; see
// docs/construction.md, "Bedroom mirrors"). Haircut and Shave open the makeover interface on hair
// and facial hair, through Makeover.plugin.js (`makeover:open`), which owns the booth anim, the hat
// refusal and restore-on-close. Preen on the oak stand or a dresser poses (poh_pose_at_dresser)
// with one of five held player lines, then after three ticks offers "Change hair", "Change facial
// hair" or "Finish"; on the plain shaving stand it is only "Looking good!".
const MIRRORS = new Set(["OAK_SHAVING_STAND", "OAK_DRESSER", "TEAK_DRESSER", "FANCY_TEAK_DRESSER", "MAHOGANY_DRESSER", "GILDED_DRESSER"]);
const PLAIN_STAND = "SHAVING_STAND";
const POSE = Ids.seq("poh_pose_at_dresser");
// Each line with the chathead anim it always came with (rec 2610, 20 Preens: 567, 575, 554, 588, 592).
const PREEN_LINES = [
  ["Looking good!", Ids.seq("chathap1")],
  ["Do I look okay?", Ids.seq("chatcon1")],
  ["How about this?", Ids.seq("chatquiz1")],
  ["Hmm, how do I look?", Ids.seq("chatneu1")],
  ["Hmm...", Ids.seq("chatshifty1")],
];
const PLAIN_LINE = PREEN_LINES[0];
const MENU_TICKS = 3;
const MENU_TITLE = "Select an option";

function mirrorAt(event) {
  const house = event.player.getPrivateArea();
  if (!(house instanceof Instance.PlayerHouseInstance)) return null;
  return house.getFurnitureAt(event.location, event.objectId, event.object?.getType() ?? 10)?.buildableKey ?? null;
}

function openMakeover(player, category) {
  const event = { player, category, handled: false };
  api.emitCustomEvent("makeover:open", event);
  return event.handled;
}

function preenMenu(player) {
  api.sendMultiChatboxPrompt(player, MENU_TITLE,
    "Change hair", () => openMakeover(player, "HAIR"),
    "Change facial hair", () => openMakeover(player, "FACIAL_HAIR"),
    "Finish", () => {});
}

function preen(player) {
  const [text, head] = PREEN_LINES[Math.floor(Math.random() * PREEN_LINES.length)];
  const manager = player.getDialogueManager();
  player.performAnimation(new Animation(POSE));
  // The line holds its continue back; the menu replaces it unless something else took the chatbox.
  const line = new ActionDialogue(0, { execute: () => {
    new PlayerDialogue(0, text, head).sendHeld(player);
    // The wait holds the player: world clicks made in it are dropped, not replayed after it (rec
    // 2610: a second Preen at t7389 got no response, and the menu came at t7390, three ticks after
    // the first). Walking is dropped with them (ours: no walk-off is recorded). The countdown has
    // its own key, so nothing that cancels the player's tasks can leave the stall held.
    player.getCombat().holdFullStall(false);
    TaskManager.submit(new CountdownTask({}, MENU_TICKS, () => {
      player.getCombat().releaseFullStall();
      if (manager.getCurrent?.() === line) preenMenu(player);
    }));
  } }, true);
  manager.startDialogues(new DialogueChainBuilder().add(line));
}

/** Preen, Haircut or Shave on a bedroom shaving stand or dresser. */
function useHouseMirror(event, action) {
  const key = mirrorAt(event);
  const { player } = event;
  if (key === PLAIN_STAND && action === "preen") {
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new PlayerDialogue(0, PLAIN_LINE[0], PLAIN_LINE[1])));
    return true;
  }
  if (!MIRRORS.has(key)) return false;
  if (action === "preen") return preen(player), true;
  if (action === "haircut") return openMakeover(player, "HAIR");
  if (action === "shave") return openMakeover(player, "FACIAL_HAIR");
  return false;
}

// Bedroom wardrobe space: the shoe box, drawers and wardrobes (rsprox.net rec 2610, rev 229, the
// look read from player_info; see docs/construction.md, "Bedroom wardrobes"). Change-clothes opens
// the furniture (player seq, loc anim, synth 96); next tick the player steps one tile back, the
// camera turns on them and "Select an option" offers the tier's changes. Each change applies at
// once, is kept, and re-sends the menu. Finish, or walking off (any world click), resets the camera.
const OPEN_SOUND = 96;
const CHANGE_SOUND = 942;
const CAMERA = { height: 300, lookHeight: 250, rates: { rate: 232, rate2: 232 } };
const CHEST = Ids.seq("human_openheavychest");
const CUPBOARD = Ids.seq("human_openhighcupboard");

// Kits step forward in id order through the character designer's kits for that body part, without
// the newest batch (ids 248 and up) apart from the three of it the recording steps through. So
// sleeves go 26-32, 84-88, 260, 263, 264, then 26; legwear 38-41, 100-104, then 36; hands 33/34;
// shoes 42/43 (male; rec 2610 has no female player).
const NEWEST_KITS = 248;
const RECORDED_NEW_KITS = new Set([260, 263, 264]);
// Body parts in IdkType order (male; female is +7), with the look slot each one fills.
const PARTS = {
  TORSO: { part: 2, slot: Appearance.CHEST },
  ARMS: { part: 3, slot: Appearance.ARMS },
  HANDS: { part: 4, slot: Appearance.HANDS },
  LEGS: { part: 5, slot: Appearance.LEGS },
  FEET: { part: 6, slot: Appearance.FEET },
};
// The makeover's colour lists: torso 789 and legs 791 (29 each), shoes 5290 (6).
const COLOURS = {
  TORSO: { enumId: 789, slot: Appearance.TORSO_COLOUR },
  LEGS: { enumId: 791, slot: Appearance.LEG_COLOUR },
  FEET: { enumId: 5290, slot: Appearance.FEET_COLOUR },
};

let kitLists = null;
function kitsFor(player, key) {
  if (!kitLists) {
    kitLists = new Map();
    CacheDefinitions.getIdentKits().forEach((kit, id) => {
      if (!kit || kit.nonSelectable || (id >= NEWEST_KITS && !RECORDED_NEW_KITS.has(id))) return;
      if (!kitLists.has(kit.bodyPartId)) kitLists.set(kit.bodyPartId, []);
      kitLists.get(kit.bodyPartId).push(id);
    });
  }
  return kitLists.get(PARTS[key].part + (player.getAppearance().isMale() ? 0 : 7)) ?? [];
}

/** The next kit up from the worn one, wrapping to the first (a kit off the list steps to the next listed). */
function stepKit(player, key) {
  const kits = kitsFor(player, key);
  if (kits.length === 0) return;
  const { slot } = PARTS[key];
  const current = player.getAppearance().getLook()[slot];
  player.getAppearance().setLook(slot, kits.find((kit) => kit > current) ?? kits[0]);
}

function colourCount(key) {
  return CacheDefinitions.getEnumValues(COLOURS[key].enumId)?.size ?? 0;
}

function stepColour(player, key) {
  const count = colourCount(key);
  if (count === 0) return;
  const { slot } = COLOURS[key];
  player.getAppearance().setLook(slot, (player.getAppearance().getLook()[slot] + 1) % count);
}

// What each option does. Change top colour answers a tick later and silently (t17108-17114).
const CHANGES = {
  "Change shoes": (player) => {
    stepKit(player, "FEET");
    player.getAppearance().setLook(COLOURS.FEET.slot, Math.floor(Math.random() * colourCount("FEET")));
  },
  "Change hands": (player) => stepKit(player, "HANDS"),
  "Change sleeves": (player) => stepKit(player, "ARMS"),
  "Change torso style": (player) => stepKit(player, "TORSO"),
  "Change legwear style": (player) => stepKit(player, "LEGS"),
  "Change legwear colour": (player) => stepColour(player, "LEGS"),
  "Change top colour": Object.assign((player) => stepColour(player, "TORSO"), { delayed: true }),
};
const TOP = ["Change top", ["Change torso style", "Change sleeves", "Change top colour", "Change hands"]];
const LEGWEAR = ["Change legwear", ["Change legwear style", "Change legwear colour", "Change shoes"]];
const WARDROBES = {
  SHOE_BOX: { seq: CHEST, locSeq: Ids.seq("poh_wardrobe_wooden_open"), menu: ["Change shoes"] },
  OAK_DRAWERS: { seq: CHEST, locSeq: Ids.seq("poh_drawers_open"), menu: ["Change shoes", "Change hands"] },
  OAK_WARDROBE: { seq: CUPBOARD, locSeq: Ids.seq("poh_wardrobe_open"), menu: ["Change shoes", "Change hands", "Change sleeves"] },
  TEAK_DRAWERS: { seq: CHEST, locSeq: Ids.seq("poh_drawers_open"), menu: ["Change shoes", "Change hands", "Change torso style", "Change sleeves"] },
  TEAK_WARDROBE: { seq: CUPBOARD, locSeq: Ids.seq("poh_wardrobe_open"), menu: [TOP, "Change shoes"] },
  MAHOGANY_WARDROBE: { seq: CUPBOARD, locSeq: Ids.seq("poh_wardrobe_open"), menu: [TOP, "Change legwear style", "Change shoes"] },
  GILDED_WARDROBE: { seq: CUPBOARD, locSeq: Ids.seq("poh_wardrobe_open"), menu: [TOP, LEGWEAR] },
};

// Player -> the wardrobe session: its house, how many menus it has sent, and whether a delayed
// change (Change top colour) is still to send the next one. Any way out of the menu ends it and
// resets the camera, as live's walk-offs do on the tick the menu closes (t12005, 12053, 12928).
const dressing = new WeakMap();

function endDressing(player) {
  if (dressing.delete(player)) player.getPacketSender().sendCameraReset();
}

/**
 * `interface:closed`: the chatbox menu also closes on its way to being sent again after each
 * change, so check once the task pass has run whether a wardrobe menu followed (or a delayed
 * change is still to send one); if not, the player left it some other way (a teleport, Leave
 * House, Escape, another dialogue).
 */
function wardrobeMenuClosed({ player }) {
  const session = dressing.get(player);
  if (!session) return;
  const sent = session.menus;
  TaskManager.submit(new CountdownTask({}, 0, () => {
    if (dressing.get(player) === session && session.menus === sent && !session.changing) endDressing(player);
  }));
}

/** A wardrobe menu: `entries` are option names or [name, submenu] pairs; `parent` is Back's menu. */
function wardrobeMenu(player, entries, parent = null) {
  const session = dressing.get(player);
  if (!session) return;
  session.menus++;
  const pairs = [];
  for (const entry of entries) {
    if (Array.isArray(entry)) {
      const [name, submenu] = entry;
      pairs.push(name, () => wardrobeMenu(player, submenu, entries));
      continue;
    }
    const change = CHANGES[entry];
    pairs.push(entry, () => {
      const apply = () => {
        const session = dressing.get(player);
        if (!session) return;
        session.changing = false;
        if (player.getPrivateArea() !== session.house) return endDressing(player);
        change(player);
        if (!change.delayed) player.getPacketSender().sendSound(CHANGE_SOUND, 0, 0);
        wardrobeMenu(player, entries, parent);
      };
      if (!change.delayed) return apply();
      // Its own key, so nothing that cancels the player's tasks can leave the session waiting.
      dressing.get(player).changing = true;
      TaskManager.submit(new CountdownTask({}, 1, apply));
    });
  }
  if (parent) pairs.push("Back", () => wardrobeMenu(player, parent));
  else pairs.push("Finish", () => endDressing(player));
  api.sendMultiChatboxPrompt(player, MENU_TITLE, ...pairs);
}

/**
 * One tile further from the furniture, then the camera two tiles to the left of that step, looking
 * at the player (rec 2610: furniture rotation 0 at t11014 and rotation 1 at t11863). A blocked tile
 * behind keeps the player where they are (ours).
 */
function stepBack(player, house, furniture) {
  const at = player.getLocation();
  const dx = Math.sign(at.getX() - furniture.x);
  const dy = Math.sign(at.getY() - furniture.y);
  const back = new Location(at.getX() + dx, at.getY() + dy, at.getZ());
  if ((dx !== 0 || dy !== 0) && !RegionManager.blocked(back, house)) player.moveTo(back);
  const stand = player.getLocation();
  const sender = player.getPacketSender();
  sender.sendCameraMoveTo(furniture.x + 2 * dy, furniture.y - 2 * dx, CAMERA.height, CAMERA.rates);
  sender.sendCameraLookAt(stand.getX(), stand.getY(), CAMERA.lookHeight, CAMERA.rates);
}

/** Change-clothes on a shoe box, drawers or wardrobe built in a house. */
function useHouseWardrobe(event) {
  const { player } = event;
  const house = player.getPrivateArea();
  if (!(house instanceof Instance.PlayerHouseInstance)) return false;
  const furniture = house.getFurnitureAt(event.location, event.objectId, event.object?.getType() ?? 10);
  const wardrobe = WARDROBES[furniture?.buildableKey];
  if (!wardrobe) return false;
  player.performAnimation(new Animation(wardrobe.seq));
  const drawn = house.furnitureObjects.find(object => house.getFurnitureAt(
    { x: object.getLocation().getX(), y: object.getLocation().getY(), z: object.getLocation().getZ() }, object.getId(), object.getType()) === furniture);
  if (drawn) for (const occupant of house.getPlayers()) occupant.getPacketSender().sendObjectAnimation(drawn, new Animation(wardrobe.locSeq));
  player.getPacketSender().sendSound(OPEN_SOUND, 0, 0);
  const at = { x: event.location.x, y: event.location.y };
  TaskManager.submit(new CountdownTask(player.getIndex(), 1, () => {
    if (player.getPrivateArea() !== house) return;
    stepBack(player, house, at);
    dressing.set(player, { house, menus: 0, changing: false });
    wardrobeMenu(player, wardrobe.menu);
  }));
  return true;
}

/** `player:world-input`: walking or clicking away closes the wardrobe menu and resets the camera (t12005). */
function leaveWardrobe(input) {
  endDressing(input.player);
}

function attachBedroom(api) {
  api.onCustomEvent("player:world-input", leaveWardrobe);
  api.onCustomEvent("interface:closed", wardrobeMenuClosed);
}

Object.assign(module.exports, { attachBedroom, useHouseMirror, useHouseWardrobe });
