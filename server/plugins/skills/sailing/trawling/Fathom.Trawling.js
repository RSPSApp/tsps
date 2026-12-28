// The fathom stone and pearl: where the shoals are (OSRS Wiki, Fathom stone 15287058 and Fathom pearl
// 15411020). Locate-shoal asks which, at the stone; Quick-locate looks for that one again, or for the
// nearest of any kind, from anywhere aboard. The pearl adds an arrow on the minimap. Both are support
// facilities, which need no Sailing level to use (update of 13 May 2026).
const common = require("./Common.Trawling");
const shoals = require("./Shoals.Trawling");
const { animateDeckLoc } = require("../SailingContent.Sailing");

const { species, mixed } = common;

const STONE = 59767;
const PEARL = 59768;
const NAMES = Object.freeze({ [STONE]: "fathom stone", [PEARL]: "fathom pearl" });
const QUICK_LOCATE = 1;
/**
 * How far they look, in tiles. Ours: no source has it. A video on a marlin shoal's own route is told that there
 * is none within range (w-AbsPku-TM 0 s, 20 July 2026), and those routes are 227 and 260 tiles across; this is
 * about half.
 */
const RANGE = 128;
/** sailing_fathom_stone_kandarin_2x5_use_01 and its twin for the player. */
const SEQ_STONE = 13438;
const SEQ_PLAYER = 13439;
/** sailing_fathom_stone_last_shoal: the kind's place in the menu plus one. */
const VARBIT_LAST_SHOAL = 19144;
const LAST_SHOAL_ATTRIBUTE = "sailing:fathom-last-shoal";
const DIRECTIONS = ["east", "north east", "north", "north west", "west", "south west", "south", "south east"];

const MENU = 187;
const MENU_CHOICES = 3;
const MAIN_MODAL = (161 << 16) | 16;
const SCRIPT_MAINMODAL_OPEN = 2524;
const SCRIPT_MENU = 217;
const SCRIPT_RESTORE_INPUT = 2158;
const PAUSE_BUTTON = 1;
/** Ours, as the menu's look: nobody filmed it. */
const TITLE = "Which shoal would you like to locate?";

const kinds = [...Object.values(species), ...Object.values(mixed)];

/** Who has the menu open: { boat, loc }. */
const menus = new Map();
/** Whose pearl points at a shoal: { boat, shoal, x, y }. */
const arrows = new Map();

/** The stone or pearl a player clicked on the boat they are on. */
function clickedStone({ player, objectId }) {
  const { BoatManager } = common.core();
  const boat = NAMES[objectId] && BoatManager.getBoatAboard(player);
  const loc = boat && (BoatManager.getSpec(boat)?.locs ?? []).find((one) => one.id === objectId);
  return loc && { boat, loc };
}

function inRange(boat, shoal) {
  return Math.hypot(shoal.boat.tileX - boat.tileX, shoal.boat.tileY - boat.tileY) <= RANGE;
}

/** The nearest shoal in range of a boat, of one kind or of any. */
function nearest(boat, kind) {
  const away = (shoal) => Math.hypot(shoal.boat.fineX - boat.fineX, shoal.boat.fineY - boat.fineY);
  return shoals.all().filter((shoal) => (!kind || shoal.kind === kind) && inRange(boat, shoal))
    .sort((a, b) => away(a) - away(b))[0];
}

function directionOf(from, to) {
  const angle = Math.atan2(to.fineY - from.fineY, to.fineX - from.fineX);
  return DIRECTIONS[(Math.round(angle / (Math.PI / 4)) + DIRECTIONS.length) % DIRECTIONS.length];
}

function hideArrow(player) {
  if (arrows.delete(player)) player.getPacketSender().clearHintArrow();
}

function pointAt(player, boat, shoal) {
  const { tileX: x, tileY: y } = shoal.boat;
  const last = arrows.get(player);
  if (last?.shoal === shoal && last.x === x && last.y === y) return;
  arrows.set(player, { boat, shoal, x, y });
  player.getPacketSender().sendPositionalHint(new (common.core().Location)(x, y, 0));
}

function remember(player, kind) {
  const value = kinds.indexOf(kind) + 1;
  player.setAttribute(LAST_SHOAL_ATTRIBUTE, value);
  player.getPacketSender().sendVarbit(VARBIT_LAST_SHOAL, value);
}

/** Says where the nearest shoal of a kind is; without a kind, of any, which is then remembered. */
function locate(player, { boat, loc }, kind) {
  const shoal = nearest(boat, kind);
  if (!shoal) {
    hideArrow(player);
    player.sendMessage(`There are no ${kind ? `${kind.name} ` : ""}shoals within range of the ${NAMES[loc.id]}.`);
    return;
  }
  const { name } = shoal.kind;
  const direction = directionOf(boat, shoal.boat);
  player.sendMessage(kind ? `The closest ${name} shoal is located to the ${direction}.`
    : `The closest shoal is a ${name} shoal. It's located to the ${direction}.`);
  if (!kind) remember(player, shoal.kind);
  if (loc.id === PEARL) pointAt(player, boat, shoal);
}

function quickLocate(event) {
  const stone = clickedStone(event);
  if (!stone) return false;
  const { player } = event;
  locate(player, stone, kinds[(player.getAttribute(LAST_SHOAL_ATTRIBUTE) ?? 0) - 1]);
  return true;
}

function openMenu(event) {
  const stone = clickedStone(event);
  if (!stone) return false;
  const { player } = event;
  menus.set(player, stone);
  const sender = player.getPacketSender();
  sender.sendInterfaceScript(SCRIPT_MAINMODAL_OPEN, [-1, -1]);
  player.setInterfaceId(MENU);
  sender.sendSubInterface(MAIN_MODAL, MENU, 0);
  const labels = kinds.map(({ name }) => `${name[0].toUpperCase()}${name.slice(1)} shoal`);
  sender.sendClientScript(SCRIPT_MENU, TITLE, [...labels, "Cancel"].join("|"), 1);
  sender.sendInterfaceFlagsRange((MENU << 16) | MENU_CHOICES, 0, kinds.length, PAUSE_BUTTON);
  return true;
}

function choose(event) {
  const { player, groupId, childId } = event;
  const stone = groupId === MENU && childId === MENU_CHOICES && menus.get(player);
  if (!stone) return;
  event.handled = true;
  menus.delete(player);
  const sender = player.getPacketSender();
  sender.closeSubInterface(MAIN_MODAL);
  sender.sendInterfaceScript(SCRIPT_RESTORE_INPUT);
  player.setInterfaceId(-1);
  const { Animation, BoatManager } = common.core();
  const kind = kinds[Number(event.action)];
  if (!kind || BoatManager.getBoatAboard(player) !== stone.boat) return;
  player.performAnimation(new Animation(SEQ_PLAYER));
  animateDeckLoc(player, stone.boat, stone.loc, SEQ_STONE);
  remember(player, kind);
  locate(player, stone, kind);
}

function menuClosed({ player, interfaceId }) {
  if (interfaceId === MENU && menus.delete(player)) player.getPacketSender().sendInterfaceScript(SCRIPT_RESTORE_INPUT);
}

function deactivate(event) {
  if (!clickedStone(event)) return false;
  hideArrow(event.player);
  return true;
}

/** Quick-locate, which is used from where the player is: at the helm, at a net or anywhere else aboard. */
function isQuickLocate({ objectId, clickType }) {
  return NAMES[objectId] !== undefined && clickType === QUICK_LOCATE;
}

function stayPut(event) {
  if (isQuickLocate(event)) event.destination = { ...event.sourceLocation };
}

/** Keeps an arrow on its shoal, for as long as that is in range. */
function follow(player, { boat, shoal }) {
  if (common.core().BoatManager.getBoatAboard(player) === boat && inRange(boat, shoal)) pointAt(player, boat, shoal);
  else hideArrow(player);
}

/** Every tick, once boats and shoals have moved. */
function tick() {
  common.eachSession("a fathom pearl's arrow", arrows, follow, hideArrow);
}

function forget({ player }) {
  menus.delete(player);
  arrows.delete(player);
}

function attach(api) {
  api.persistAttribute(LAST_SHOAL_ATTRIBUTE, 0);
  api.onObjectInteraction("Fathom stone", { "Quick-locate": quickLocate, "Locate-shoal": openMenu });
  api.onObjectInteraction("Fathom pearl", { "Quick-locate": quickLocate, "Locate-shoal": openMenu, Deactivate: deactivate });
  api.onObjectRoute(stayPut);
  api.onInterfaceActionClick(choose);
  api.onCustomEvent("interface:closed", menuClosed);
  api.onPlayerLogout(forget);
}

module.exports = { attach, tick, isQuickLocate };
