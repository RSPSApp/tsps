/**
 * The spirit tree network (https://oldschool.runescape.wiki/w/Spirit_tree; docs/spirit-trees.md),
 * as live OSRS plays it (rsprox capture database):
 *
 * - Travel on a tree opens the menu interface (187) through its script with "Spirit Tree
 *   Locations" and every tree in plugins/world/data/spirit-trees.json, those the player can't
 *   use greyed out. The choice comes back as a pause button on 187:3 whose sub is the slot.
 * - Choosing a tree: the menu closes, "You place your hands on the dry tough bark..." appears
 *   in the chat and in an objectbox with the spirit tree's picture and no button, the player
 *   reaches for the tree, and two ticks later they stand by the other tree. Then the line comes
 *   again, in the same box with "Click here to continue": here a tick after the landing, in most
 *   recordings two.
 * - The client keeps the last choice in spirit_tree_previous (varbit 20252): the tree's menu
 *   slot plus one, sent on each choice and on login.
 * - A greyed tree: "You cannot travel to that land at this time." The tree they're at: "You're
 *   already here." (the tree speaks both).
 * - Last-destination: straight to the last tree travelled to; the first time, the tree asks
 *   where to go and the menu opens.
 * - Talk-to: "Hello gnome friend. Where would you like to go?", then the menu.
 * - The Poison Waste tree is named "Spirit Tree", like the farming patches; it's taken only at a
 *   listed tree's tile, so the patches stay Farming's.
 * - Player-grown trees (Farming) open the same menu ("spirit-trees:open"); Farming answers
 *   which of its spirit tree patches are grown and checked ("spirit-trees:grown").
 * - "Your house" names where the player's house stands ("Your house (Yanille)") and is offered
 *   once a spirit tree is built in it (Construction's "construction:spirit-tree"). Travel there
 *   is the same bark and reach; two ticks later the house loads and the player stands beside
 *   its tree ("construction:spirit-tree-travel").
 *
 * The network needs Tree Gnome Village; leaving the Gnome Stronghold's tree needs The Grand
 * Tree. Quests this server doesn't have don't block, as elsewhere.
 */
const fs = require("fs");
const path = require("path");
const QuestRuntime = require("../quests/QuestRuntime");
const { gone } = require("./ScopedTalks");
const { maySetOff, tileOf, isThere } = require("./LastClick");

const NETWORK_QUEST = "Tree Gnome Village";
const LAST_DESTINATION_ATTRIBUTE = "spirit-trees:last-destination";
const MENU_ATTRIBUTE = "spirit-trees:menu";
const BUSY = 12393;
const MINIMAP_STATE = 6719;
const TREE_CHAT = 231;
const sessions = new Map();
const treeBoxes = new WeakSet();
const MENU = 187;
const MENU_CHOICES = 3;
const MAIN_MODAL = (161 << 16) | 16;
const CHATBOX_MODAL = (162 << 16) | 568;
const OBJECTBOX = 193;
/** spirit_tree_dummy: the picture in the travel box, at the objectbox's zoom. */
const SPIRIT_TREE_ITEM = 6063;
/** spirit_tree_previous: the last tree travelled to, as its menu slot plus one (0: none yet). */
const PREVIOUS_VARBIT = 20252;
const SCRIPT_MAINMODAL_OPEN = 2524;
const SCRIPT_MENU = 217;
/** chatdefault_restoreinput: the chatbox's input back after the menu, as the game sends it; also when other content's list in the same interface closes. */
const SCRIPT_RESTORE_INPUT = 2158;
const PAUSE_BUTTON = 1;
const MENU_SLOTS = 512;
const GREY = "<col=5f5f5f>";
const TITLE = "Spirit Tree Locations";
/** The same words as the box lays them out. */
const TRAVEL_BOX_TEXT = "You place your hands on the dry tough bark of the<br>spirit tree, and feel a surge of energy run through<br>your veins.";
const CANNOT_TRAVEL = "You cannot travel to that land at this time.";
const ALREADY_HERE = "You're already here.";
const GREETING = "Hello gnome friend. Where would you like to go?";
const FIRST_LAST_DESTINATION = "This once, you will have to tell me where you wish to go, for I do not yet know where to take you back.";
/** Reaching for the tree; the move follows two ticks later. */
const REACH_ANIMATION = 828;
const REACH_DELAY = 15;
const MOVE_TICKS = 2;
/** The box with its continue button, a tick after the landing. */
const LANDED_BOX_TICKS = 1;
/** The trees' chatheads: the ancient trees (Tree Gnome Village, the Stronghold) and the young ones. */
const ANCIENT_TREE_HEAD = 4982;
const YOUNG_TREE_HEAD = 4981;
const ANCIENT_TREE_LOCS = new Set([26259, 26260, 26261]);
/** How far from a listed tree's tile the clicked tree may stand (trees are several tiles big). */
const TREE_REACH = 6;

let core = null;
let pluginApi = null;
const trees = loadTrees();

function loadTrees() {
  const file = path.join(__dirname, "data", "spirit-trees.json");
  return JSON.parse(fs.readFileSync(file, "utf8")).trees;
}

/** The quest is complete, or (with `stage`) has reached that stage, as Poison Waste's chimed tree. */
function questComplete(player, name, stage) {
  if (!name) return true;
  const quest = QuestRuntime.getRegisteredQuests().find((entry) => entry.name === name);
  if (!quest) return true;
  return stage === undefined ? quest.isComplete(player) : quest.isComplete(player) || quest.getStage(player) >= stage;
}

function hasSkills(player, skills) {
  return Object.entries(skills ?? {}).every(([name, level]) => {
    const skill = core.Skill.values().find((candidate) => candidate.getName() === name);
    if (!skill) return true;
    const skills = player.getSkillManager();
    // Spirit tree, oldid 15402282: boost to 85 on each trip to the Guild.
    return (skill === core.Skill.FARMING ? skills.getCurrentLevel(skill) : skills.getMaxLevel(skill)) >= level;
  });
}

/** Construction's answer for "Your house": { owns, location, built }. */
function houseTree(player) {
  const request = { player, owns: false, location: null, built: false };
  pluginApi.emitCustomEvent("construction:spirit-tree", request);
  return request;
}

/** The menu's name for a tree: the house's carries where it stands. */
function label(player, tree) {
  if (!tree.house) return tree.name;
  const house = houseTree(player);
  return house.owns && house.location ? `${tree.name} (${house.location})` : tree.name;
}

const near = (tile, x, y, z, reach) => tile && tile[2] === z && Math.abs(tile[0] - x) <= reach && Math.abs(tile[1] - y) <= reach;

/** The listed permanent tree at a location, or null. */
function treeAt(location) {
  const [x, y, z] = [location.getX(), location.getY(), location.getZ()];
  return trees.find((tree) => near(tree.tree, x, y, z, TREE_REACH)) ?? null;
}

/** Farming's grown and checked spirit tree patches: [{ x, y, z }]. */
function grownPatches(player) {
  const request = { player, patches: [] };
  pluginApi.emitCustomEvent("spirit-trees:grown", request);
  return request.patches;
}

/** A known tree keeps its resolver even when the player can no longer travel there. */
function relicTarget(request) {
  if (!request?.player || !request.name) return;
  const tree = trees.find(candidate => candidate.name === request.name);
  if (tree) request.target = () => destination(request.player, tree, grownPatches(request.player));
}

/** "spirit-trees:destinations" { player, list }: the trees the player can travel to now, as { name, location } (a league relic's fairy mushroom). */
function destinationsEvent(request) {
  if (!request?.player || !Array.isArray(request.list)) return;
  const grown = grownPatches(request.player);
  for (const tree of trees) {
    const tile = destination(request.player, tree, grown);
    if (Array.isArray(tile)) request.list.push({ name: tree.name, location: new core.Location(tile[0], tile[1], tile[2] ?? 0) });
  }
}

/** Where a tree puts the player ("house" for their own house's tree), or null when they can't travel there now. */
function destination(player, tree, grown) {
  if (tree.house) return houseTree(player).built ? "house" : null;
  if (!questComplete(player, tree.requires, tree.requiresStage) || !hasSkills(player, tree.skills)) return null;
  if (tree.mooredAt && !(player.getSailing().mooredDocks ?? []).includes(tree.mooredAt)) return null;
  if (tree.grown) {
    const patch = grown.find((candidate) => near(tree.grown, candidate.x, candidate.y, candidate.z, 3));
    if (!patch) return null;
    return tree.landing ?? [patch.x - 1, patch.y, patch.z];
  }
  return tree.landing;
}

// One interaction runs from a greeting or list through the last bark box. A task belongs
// only to that interaction, including when the server cancels tasks by player.
function unavailable(player) {
  return gone(player) || player.isLeavingWorld?.() || player.isForceMoving?.() || core.Server?.isShuttingDown?.();
}

function rememberPlace(session) {
  const { player } = session;
  session.at = tileOf(player);
  session.serial = player.getTeleportSerial?.();
  session.step = player.getMovementQueue().getLastMoveCycle?.();
}

/** Chosen and held still, not yet landed: a window that opens or closes meanwhile doesn't call the trip off. */
const reaching = (session) => session.trip != null && session.trip.ticks < MOVE_TICKS;

function current(session) {
  const { player, sender, mount, menu } = session;
  const movement = player.getMovementQueue();
  // An item's click leaves a walk under way: only a tree's own list needs the player to stay beside it.
  const stay = !menu?.relic;
  if (sessions.get(player) !== session || unavailable(player) || (stay && !isThere(player, { from: session.at }))
      || session.serial !== player.getTeleportSerial?.() || (stay && session.step !== movement.getLastMoveCycle?.())
      || session.force !== player.getForceMovementGeneration?.()) return false;
  // An item that holds the player for a few ticks (a bullroarer swung, a dossier read) ends neither the list nor the trip.
  if (reaching(session)) return !player.isTeleportingReturn();
  if (menu) return player.getInterfaceId() === MENU && sender.getSubInterfaceAt(MAIN_MODAL) === mount;
  // A window or prompt opened beside the box leaves it up (server/docs/dialogue-click-close.md); another box ends it.
  return sender.getSubInterfaceAt(CHATBOX_MODAL) === mount && sender.getChatboxOwner() === session;
}

function pinBox(session) {
  const { sender } = session;
  if (sender.getChatboxOwner() !== session) return;
  session.mount = sender.getSubInterfaceAt(CHATBOX_MODAL);
  if (session.mount) treeBoxes.add(session.mount);
}

// DialogueManager also calls send on a gameframe redraw. Pin that mount before
// another queued input can replace the box, even within the same turn.
function treeLine(session, Entry, ...args) {
  return new class extends Entry {
    send(player) {
      super.send(player);
      pinBox(session);
    }
  }(0, ...args);
}

function claimBusy(session) {
  const { sender } = session;
  if (session.busy !== undefined || sender.isBusyModal() === true || sender.getVarbit(BUSY)) return;
  sender.sendVarbit(BUSY, 1);
  session.busy = sender.getBusyWrites?.();
}

function endReachAnimation(session) {
  const { player } = session;
  if (session.animation != null && player.getAnimationGeneration?.() === session.animation) {
    player.performAnimation(core.Animation.DEFAULT_RESET_ANIMATION);
  }
  session.animation = null;
}

function releaseReach(session) {
  const { player } = session;
  const movement = player.getMovementQueue();
  if (session.holding && movement.getBlockMovementGeneration?.() === session.block) movement.setBlockMovement(false);
  session.holding = false;
  endReachAnimation(session);
}

function closeMenu(session) {
  const { player, sender, mount } = session;
  session.menu = null;
  player.setAttribute(MENU_ATTRIBUTE, null);
  if (sender.getSubInterfaceAt(MAIN_MODAL) !== mount) {
    if (!sender.getSubInterfaceAt(MAIN_MODAL) && player.getInterfaceId() < 0 && sender.hasInputPrompt() !== true) {
      sender.sendInterfaceScript(SCRIPT_RESTORE_INPUT);
    }
    return;
  }
  sender.closeSubInterfaceMount(mount);
  if (player.getInterfaceId() === MENU) player.setInterfaceId(-1);
  if (sender.hasInputPrompt() !== true) sender.sendInterfaceScript(SCRIPT_RESTORE_INPUT);
}

function finish(session) {
  if (!session || sessions.get(session.player) !== session) return;
  const { player, sender } = session;
  sessions.delete(player);
  session.task.stop();
  releaseReach(session);
  if (session.menu) closeMenu(session);
  else {
    sender.closeChatboxFor(session, session.mount);
    const manager = player.getDialogueManager();
    if (manager.getOwner() === session) manager.reset();
  }
  if (session.busy !== undefined && sender.getBusyWrites?.() === session.busy
      && sender.isBusyModal() !== true && player.isRegistered()) {
    sender.sendVarbit(BUSY, 0);
  }
}

function begin(player) {
  finish(sessions.get(player));
  const sender = player.getPacketSender();
  const session = { player, sender, force: player.getForceMovementGeneration?.() };
  rememberPlace(session);
  sessions.set(player, session);
  session.task = new (class extends core.Task {
    constructor() { super(1, player, false); }
    execute() {
      if (!current(session)) return finish(session);
      if (session.menu) claimBusy(session);
      else if (session.trip) advanceTrip(session);
    }
    stop() {
      super.stop();
      if (sessions.get(player) === session) finish(session);
    }
  })();
  core.TaskManager.submit(session.task);
  return session;
}

function speak(player, head, text, then) {
  const { DialogueChainBuilder, NpcDialogue, ActionDialogue } = core;
  const session = begin(player);
  const chain = new DialogueChainBuilder().add(treeLine(session, NpcDialogue, head, text));
  chain.add(new ActionDialogue(1, { execute() {
    const proceed = current(session);
    finish(session);
    if (proceed) then?.();
  } }));
  player.getDialogueManager().startDialogues(chain, session);
}

function guardReply(input) {
  const { player, packet, clickedMount } = input;
  const session = sessions.get(player);
  if (packet.type !== "dialogue_continue" && packet.type !== "widget_action") return;
  const group = packet.type === "widget_action" ? packet.groupId : packet.widgetId >>> 16;
  if (group !== TREE_CHAT && group !== OBJECTBOX) return;
  const mount = player.getPacketSender().getSubInterfaceAt(CHATBOX_MODAL);
  if (clickedMount !== undefined && clickedMount !== mount
      && (treeBoxes.has(clickedMount) || (treeBoxes.has(mount) && mount.groupId === group))) {
    input.handled = true;
    return;
  }
  if (!session || !treeBoxes.has(mount) || session.mount !== mount || group !== mount.groupId) return;
  if (!current(session)) {
    input.handled = true;
    finish(session);
  } else if (session.trip) input.handled = true; // The first bark has no button.
}

function logout({ player }) {
  finish(sessions.get(player));
}

/** A level-up's box closes the open window, the tree's list too. It waits for the greeting, the list or the trip to be over. */
function holdLevelUp(request) {
  if (sessions.has(request.player)) request.hold = true;
}

function headOf(object) {
  return ANCIENT_TREE_LOCS.has(object?.getDefinition?.()?.getId?.() ?? object?.getId?.()) ? ANCIENT_TREE_HEAD : YOUNG_TREE_HEAD;
}

function canUseNetwork(player, from) {
  if (!questComplete(player, NETWORK_QUEST)) {
    player.sendMessage("You need to have completed Tree Gnome Village to use the spirit tree network.");
    return false;
  }
  if (from && !questComplete(player, from.leaveRequires)) {
    player.sendMessage(`You need to have completed ${from.leaveRequires} to travel from this tree.`);
    return false;
  }
  return true;
}

/**
 * Opens the menu with every tree, greying out those the player can't travel to now. With `relic` (a
 * league relic's fairy mushroom, "spirit-trees:menu"), the same menu, as live opens it from the
 * mushroom (rsprox 234/3275); a pick goes to `relic.choose({ name, to, canLand })` (`to` the tile, "house" or
 * null for a greyed tree), which teleports its own way. `at`: the tile the tree was asked on.
 */
function openMenu(player, from, head, relic = null, at = tileOf(player)) {
  if (unavailable(player)) return;
  const session = begin(player);
  const grown = grownPatches(player);
  const choices = trees.map((tree) => ({ tree, to: destination(player, tree, grown) }));
  const labels = choices.map(({ tree, to }) => (to ? label(player, tree) : `${GREY}${label(player, tree)}</col>`));
  session.menu = { from: from?.name ?? null, at, head, choices, relic };
  player.setAttribute(MENU_ATTRIBUTE, session.menu);
  const sender = player.getPacketSender();
  sender.sendInterfaceScript(SCRIPT_MAINMODAL_OPEN, [-1, -1]);
  player.setInterfaceId(MENU);
  session.mount = sender.mountSubInterface(MAIN_MODAL, MENU, 0);
  if (sender.getSubInterfaceAt(MAIN_MODAL) !== session.mount) return finish(session);
  sender.sendClientScript(SCRIPT_MENU, TITLE, [...labels, "Cancel"].join("|"), 1);
  sender.sendInterfaceFlagsRange((MENU << 16) | MENU_CHOICES, 0, MENU_SLOTS, PAUSE_BUTTON);
}

/** "spirit-trees:menu" { player, relic }: the menu for a league relic's fairy mushroom (openMenu's `relic`). */
function openRelicMenu({ player, relic }) {
  if (player && relic) openMenu(player, null, null, relic);
}

/** The last tree travelled to, for the client: its menu slot plus one. */
function sendPrevious(player) {
  const slot = trees.findIndex((tree) => tree.name === player.getAttribute(LAST_DESTINATION_ATTRIBUTE));
  if (slot >= 0) player.getPacketSender().sendVarbit(PREVIOUS_VARBIT, slot + 1);
}

function restorePrevious({ player }) {
  if (!player) return;
  sendPrevious(player);
}

/** The bark line in the chat, and in the objectbox beside the spirit tree; `button` adds "Click here to continue". */
function sendBark(session, button) {
  const { player, sender } = session;
  const { DialogueChainBuilder, ItemStatementDialogue, ActionDialogue } = core;
  if (button) {
    player.getDialogueManager().startDialogues(new DialogueChainBuilder()
      .add(treeLine(session, ItemStatementDialogue, SPIRIT_TREE_ITEM, TRAVEL_BOX_TEXT))
      .add(new ActionDialogue(1, { execute: () => finish(session) })), session);
  } else {
    sender.withChatboxOwner(session, () => ItemStatementDialogue.send(player, SPIRIT_TREE_ITEM, TRAVEL_BOX_TEXT, false));
    pinBox(session);
  }
}

/**
 * Beside one of the player's own grown trees, other than the one being travelled to, or leaving the
 * tree built in their own house (Wiki: the house tree counts when travelled from).
 */
function leftOwnTree(player, to) {
  if (!to.house && player.getPrivateArea?.()?.owner === player && houseTree(player).built) return true;
  const at = player.getLocation();
  return grownPatches(player).some((patch) => near([patch.x, patch.y, patch.z], at.getX(), at.getY(), at.getZ(), TREE_REACH)
    && !(to.grown && near(to.grown, patch.x, patch.y, patch.z, 3)));
}

/**
 * The captured travel: the bark box and the reach, the move two ticks later, then the box again
 * with its continue button. The house hands off to its loading instead, and has no second box.
 */
function travel(player, tree, to, origin, head, session = begin(player)) {
  const { sender } = session;
  const movement = player.getMovementQueue();
  try {
    session.trip = { tree, to, origin, head, ticks: 0, from: player.getLocation().clone(),
      fromInstance: player.getPrivateArea?.() != null, fromPlanted: leftOwnTree(player, tree) };
    claimBusy(session);
    player.setAttribute(LAST_DESTINATION_ATTRIBUTE, tree.name);
    sendPrevious(player);
    sendBark(session, false);
    session.camera = sender.watchCamera();
    session.minimap = sender.getMinimapStateWrites?.();
    const before = player.getAnimationGeneration?.();
    player.performAnimation(new core.Animation(REACH_ANIMATION, REACH_DELAY));
    if (before !== player.getAnimationGeneration?.()) session.animation = player.getAnimationGeneration?.();
    movement.setBlockMovement(true);
    session.holding = true;
    session.block = movement.getBlockMovementGeneration?.();
    movement.reset();
  } catch (error) {
    finish(session);
    throw error;
  }
}

function advanceTrip(session) {
  const { player, sender, trip } = session;
  const { tree, to, origin } = trip;
  if (++trip.ticks === MOVE_TICKS + LANDED_BOX_TICKS) {
    releaseReach(session);
    session.trip = null;
    sendBark(session, true);
    return;
  }
  if (trip.ticks !== MOVE_TICKS) return;
  if (!canUseNetwork(player, origin)) return finish(session);
  // A boost that ran out or a patch dug up during the reach: no recording shows it, so the tree's own refusal (not captured here).
  if (!stillAvailable(player, tree, to, origin)) return speak(player, trip.head, CANNOT_TRAVEL);
  const { from, fromInstance, fromPlanted } = trip;
  const credit = () => pluginApi.emitCustomEvent("spirit-trees:travelled", {
    player, tree: tree.name, planted: Boolean(tree.grown), fromPlanted, from, fromInstance,
  });
  if (to === "house") {
    finish(session);
    pluginApi.emitCustomEvent("construction:spirit-tree-travel", { player });
    if (player.getPrivateArea?.() != null && !player.getLocation().equals(from)) {
      credit();
      pluginApi.emitCustomEvent("teleport:landed", { player, from, fromInstance, to: player.getLocation().clone() });
    }
    return;
  }
  const destination = new core.Location(...to);
  player.moveTo(destination);
  if (!player.getLocation().equals(destination)) return finish(session);
  rememberPlace(session);
  credit();
  endReachAnimation(session);
  if (session.camera() && sender.getCameraState().mode === "follow") sender.sendCameraReset();
  if (session.minimap === sender.getMinimapStateWrites?.() && !sender.getVarbit(MINIMAP_STATE)) sender.sendVarbit(MINIMAP_STATE, 0);
  pluginApi.emitCustomEvent("teleport:landed", { player, from, fromInstance, to: destination });
  pluginApi.emitCustomEvent("spirit-trees:arrived", { player, tree: tree.name });
}

// A patch can be cleared, a house remodelled or a boost lost while the list or bark is up.
function stillAvailable(player, tree, to, origin) {
  const grown = grownPatches(player);
  if (origin?.grown && !grown.some(patch => near(origin.grown, patch.x, patch.y, patch.z, 3))) return false;
  const now = destination(player, tree, grown);
  return now === to || (Array.isArray(now) && now.every((value, i) => value === to[i]));
}

/** A choice from the menu, or Last-destination: the tree speaks when it can't take them there. */
function goTo(player, choice, menu, session) {
  if (unavailable(player)) return;
  const origin = trees.find(tree => tree.name === menu.from);
  if (!canUseNetwork(player, origin)) return;
  if (!choice.to || !stillAvailable(player, choice.tree, choice.to, origin)) {
    speak(player, menu.head, CANNOT_TRAVEL);
    return;
  }
  if (choice.tree.name === menu.from) {
    speak(player, menu.head, ALREADY_HERE);
    return;
  }
  // A league area still locked refuses with its own line before the tree takes the player (Wiki,
  // Demonic_Pacts_League/Areas: such transport needs the destination unlocked); the house is open.
  if (Array.isArray(choice.to) && !core.TeleportHandler.destinationAllowed(player, new core.Location(...choice.to))) return;
  if (menu.at && !maySetOff(player, { from: menu.at })) return;
  travel(player, choice.tree, choice.to, origin, menu.head, session);
}

function travelOption(event) {
  const { player, object } = event;
  const from = treeAt(object.getLocation());
  if (!canUseNetwork(player, from)) return;
  openMenu(player, from, headOf(object));
}

function talkToOption(event) {
  const { player, object } = event;
  const from = treeAt(object.getLocation());
  if (!canUseNetwork(player, from)) return;
  const head = headOf(object), at = tileOf(player);
  speak(player, head, GREETING, () => openMenu(player, from, head, null, at));
}

/** "Spirit Tree" is also the farming patches' name: only the listed trees (Poison Waste) are ours. */
function ownTree(handler) {
  return (event) => {
    if (!treeAt(event.object.getLocation())) return false;
    handler(event);
    return true;
  };
}

function lastDestinationOption(event) {
  const { player, object } = event;
  const from = treeAt(object.getLocation());
  if (!canUseNetwork(player, from)) return;
  const head = headOf(object);
  const last = trees.find((tree) => tree.name === player.getAttribute(LAST_DESTINATION_ATTRIBUTE));
  if (!last) {
    const at = tileOf(player);
    speak(player, head, FIRST_LAST_DESTINATION, () => openMenu(player, from, head, null, at));
    return;
  }
  goTo(player, { tree: last, to: destination(player, last, grownPatches(player)) }, { from: from?.name ?? null, head });
}

/** Travel on a grown tree (Farming): the same menu, from that patch. */
function openFromPatch({ player, x, y, z }) {
  if (!canUseNetwork(player, null)) return;
  const from = trees.find((tree) => near(tree.grown, x, y, z, TREE_REACH)) ?? null;
  openMenu(player, from, YOUNG_TREE_HEAD);
}

/** A tree away from the network's own sites (a player-owned house's): its last destination. */
function lastDestinationFrom({ player }) {
  if (!canUseNetwork(player, null)) return;
  const last = trees.find((tree) => tree.name === player.getAttribute(LAST_DESTINATION_ATTRIBUTE));
  if (!last) {
    const at = tileOf(player);
    speak(player, YOUNG_TREE_HEAD, FIRST_LAST_DESTINATION, () => openMenu(player, null, YOUNG_TREE_HEAD, null, at));
    return;
  }
  goTo(player, { tree: last, to: destination(player, last, grownPatches(player)) }, { from: null, head: YOUNG_TREE_HEAD });
}

const ownTreeTravel = ownTree(travelOption);
const ownTreeTalkTo = ownTree(talkToOption);
const ownTreeLastDestination = ownTree(lastDestinationOption);

function chooseTree(event) {
  const buttonId = Number(event.buttonId ?? 0);
  if ((event.groupId ?? (buttonId >>> 16)) !== MENU || (event.childId ?? (buttonId & 0xffff)) !== MENU_CHOICES) return;
  const { player } = event;
  const session = sessions.get(player);
  const menu = session?.menu;
  if (!menu || (event.clickedMount !== undefined && event.clickedMount !== session.mount)) return;
  if (!current(session)) return finish(session);
  event.handled = true;
  if (!Number.isInteger(event.action) || event.action < 0 || event.action > menu.choices.length) return;
  closeMenu(session);
  const choice = menu.choices[event.action];
  try {
    if (choice && menu.relic) {
      const canLand = () => !!choice.to && stillAvailable(player, choice.tree, choice.to);
      menu.relic.choose({ name: choice.tree.name, to: canLand() ? choice.to : null, canLand });
    } else if (choice) goTo(player, choice, menu, session);
  } finally {
    if (!session.trip) finish(session);
  }
}

function interfaceClosed({ player, interfaceId }) {
  const session = sessions.get(player);
  if (interfaceId === MENU) {
    const sender = player.getPacketSender(), mount = sender.getSubInterfaceAt(MAIN_MODAL);
    // A window that takes the list's place is mounted after this event, so the list may still be up here.
    const own = session?.menu && (!mount || mount === session.mount);
    if (session?.menu) finish(session);
    // Other content's list: most of those plugins leave the chat input to this one.
    if (!own) sender.sendInterfaceScript(SCRIPT_RESTORE_INPUT);
  } else if (session && !session.menu && !reaching(session) && session.mount?.groupId === interfaceId
      && session.sender.getChatboxOwner() !== session) finish(session);
}

function describeTeleports({ list }) {
  for (const tree of trees) {
    if (tree.house) continue;
    // Farming's canonical patch anchor uses the same west-side fallback as destination().
    const landing = tree.landing ?? (tree.grown && [tree.grown[0] - 1, tree.grown[1], tree.grown[2]]);
    if (landing) list.push({ path: ["Spirit trees"], key: tree.name, name: tree.name, tile: [...landing] });
  }
}

module.exports = {
  name: "SpiritTrees",
  description: "Spirit tree network: the location menu, travel, talk-to and last-destination, with trees you cannot use greyed out.",
  members: true,
  _test: { loadTrees: () => loadTrees(), destination, canUseNetwork, treeAt, openMenu, chooseTree, travelOption, talkToOption, lastDestinationOption, openFromPatch, ownTreeTravel },
  register(api) {
    core = api.core;
    pluginApi = api;
    api.onCustomEvent("adminpanel:teleport-destinations", describeTeleports);
    api.persistAttribute(LAST_DESTINATION_ATTRIBUTE);
    api.onPlayerLogin(restorePrevious);
    api.onPlayerLogout(logout);
    // No shutdown hook: no tick runs during a stop, so one that is called off leaves the list and the trip as they were.
    api.onCustomEvent("skill-level-up:hold", holdLevelUp);
    api.onCustomEvent("player:input", guardReply);
    api.onObjectInteraction("Spirit tree", { Travel: travelOption, "Talk-to": talkToOption, "Last-destination": lastDestinationOption });
    api.onObjectInteraction("Spirit Tree", { Travel: ownTreeTravel, "Talk-to": ownTreeTalkTo, "Last-destination": ownTreeLastDestination });
    api.onInterfaceActionClick(chooseTree);
    api.onCustomEvent("spirit-trees:relic-target", relicTarget);
    api.onCustomEvent("spirit-trees:open", openFromPatch);
    api.onCustomEvent("spirit-trees:last-destination", lastDestinationFrom);
    api.onCustomEvent("spirit-trees:destinations", destinationsEvent);
    api.onCustomEvent("spirit-trees:menu", openRelicMenu);
    api.onCustomEvent("interface:closed", interfaceClosed);
  },
};
