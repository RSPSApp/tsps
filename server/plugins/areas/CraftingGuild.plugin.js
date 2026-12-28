/**
 * The Crafting Guild (https://oldschool.runescape.wiki/w/Crafting_Guild):
 *
 * - The door: coming in needs 40 Crafting and a brown (or golden) apron, a Crafting cape or a
 *   max cape (or variant) worn. The Master Crafter turns the rest away, or welcomes them in,
 *   with his Wiki transcript's lines. Leaving is never stopped.
 * - The bank chest and deposit box: only for players who have done the hard Falador Diary or
 *   have 99 Crafting.
 * - The two Master Crafters without a cape: their own greetings, whenever no quest has them say something else.
 *
 * The refusals for too low a Crafting level and for the bank have no capture.
 */
const { landing } = require("../world/Landing");

const REQUIRED_LEVEL = 40;
const BANK_LEVEL = 99;
const NO_APRON_VARIANT = "when-trying-to-enter-the-guild-without-wearing-a-brown-apron-or-crafting-cape";
const WELCOME_VARIANT = "when-trying-to-enter-the-guild-whilst-wearing-a-brown-apron-or-crafting-cape";
const YOUNGEST_VARIANT = "young-capeless-master-crafter";
const MID_AGE_VARIANT = "capeless-master-crafter";
/** The guild is south of the door; its tile, under the porch, is outside. */
const OUTSIDE_FROM_Y = 3289;
const WALK_ANIMATION = 819;
const BANK_REFUSAL = "Only those who have completed the hard Falador Diary or have 99 Crafting may use this.";
const APRONS = /^(?:brown|golden) apron$/i;

let api;
let core;

function wornName(player, slot) {
  const id = player.getEquipment().getItems()[slot]?.getId?.() ?? -1;
  return id > 0 ? core.ItemDefinition.forId(id)?.getName?.() ?? "" : "";
}

function wearsCraftingCape(player) {
  const request = { player, skill: "CRAFTING", result: false };
  api.emitCustomEvent("skillcape:has-perk", request);
  return request.result === true;
}

function dressedForIt(player) {
  return APRONS.test(wornName(player, core.Equipment.BODY_SLOT)) || wearsCraftingCape(player);
}

function masterCrafterSays(player, variant) {
  api.emitCustomEvent("npc-dialogue:start", { player, npcId: core.NpcIdentifiers.MASTER_CRAFTER, variant, handled: false });
}

/** Wiki, Master Crafter: 5811 is the mid-age one and 5812 the youngest; only the eldest (5810) wears the cape the page's default talk is about. */
function capelessVariant({ npcId }) {
  const { MASTER_CRAFTER_2, MASTER_CRAFTER_3 } = core.NpcIdentifiers;
  if (npcId === MASTER_CRAFTER_2) return MID_AGE_VARIANT;
  return npcId === MASTER_CRAFTER_3 ? YOUNGEST_VARIANT : null;
}

const DOOR_BLOCKER_ID = 38848; // inviswall
const DOOR_OPEN_ID = 1539; // inactivepoordoor
const DOOR_OPEN_FACE = 0;
const DOOR_CLOSE_TICKS = 2;

/**
 * The door swap is world state (every player sees it), so its restore is keyed to the door, not to the player who
 * opened it: a player-wide TaskManager.cancelTasks(player) (logging out, a quest) can't leave it open for good.
 */
const DOOR_TASK_KEY = "crafting-guild:door";

function later(ticks, action) {
  core.TaskManager.submit(new (class extends core.Task {
    constructor() { super(ticks, DOOR_TASK_KEY, false); }
    execute() { this.stop(); action(); }
  })());
}

/** Mid-swap (inviswall on the doorway): another click, queued or another player's, waits for the door. */
function doorwayOpen(doorTile) {
  return core.ObjectManager.objectsAt(doorTile).some((object) => object.getId() === DOOR_BLOCKER_ID);
}

function crossDoor(player, door, entering) {
  if (player.getForceMovement()) return;
  const { Location, ForceMovement, ForceMovementTask } = core;
  const doorTile = door.getLocation();
  if (doorwayOpen(doorTile)) return;
  const inside = new Location(doorTile.getX(), doorTile.getY() - 1, doorTile.getZ());
  const from = entering ? doorTile : inside;
  const to = entering ? inside : doorTile;
  if (!player.getLocation().equals(from)) player.moveTo(from.clone());

  const dx = to.getX() - from.getX();
  const dy = to.getY() - from.getY();
  const direction = dy > 0 ? 0 : dx > 0 ? 1 : dy < 0 ? 2 : 3;
  // rsprox 232/03130.txt:31143-31169: for everyone, inviswall 38848 on the doorway and the open door (inactivepoordoor
  // 1539) on the tile inside, then the guild door back two ticks later.
  const { GameObject, ObjectManager } = core;
  const area = door.getPrivateArea?.() ?? null;
  const blocker = new GameObject(DOOR_BLOCKER_ID, doorTile.clone(), 0, door.getFace(), area);
  const open = new GameObject(DOOR_OPEN_ID, inside.clone(), 0, DOOR_OPEN_FACE, area);
  ObjectManager.deregister(door, true);
  ObjectManager.register(blocker, true);
  ObjectManager.register(open, true);
  core.TaskManager.submit(landing(new ForceMovementTask(player, 2,
    new ForceMovement(from.clone(), new Location(dx, dy), 0, 30, direction, WALK_ANIMATION)), player));
  later(DOOR_CLOSE_TICKS, () => {
    ObjectManager.deregister(open, true);
    ObjectManager.deregister(blocker, true);
    ObjectManager.register(door, true);
  });
}

function openDoor(event) {
  const { player } = event;
  const entering = player.getLocation().getY() >= OUTSIDE_FROM_Y;
  if (!entering) {
    crossDoor(player, event.object, false);
    return true;
  }
  if (Math.max(player.getSkillManager().getMaxLevel(core.Skill.CRAFTING), player.getSkillManager().getCurrentLevel(core.Skill.CRAFTING)) < REQUIRED_LEVEL) {
    player.sendMessage(`You need a Crafting level of ${REQUIRED_LEVEL} to enter the Crafting Guild.`);
    return true;
  }
  if (!dressedForIt(player)) {
    masterCrafterSays(player, NO_APRON_VARIANT);
    return true;
  }
  masterCrafterSays(player, WELCOME_VARIANT);
  crossDoor(player, event.object, true);
  return true;
}

function canBank(player) {
  if (player.getSkillManager().getMaxLevel(core.Skill.CRAFTING) >= BANK_LEVEL) return true;
  const request = { player, diary: "falador", tier: "hard", complete: false };
  api.emitCustomEvent("diary:is-complete", request);
  return request.complete === true;
}

function useBank(event) {
  if (canBank(event.player)) return false;
  event.player.sendMessage(BANK_REFUSAL);
  return true;
}

/** "bank:booth-closed": an item used on the chest is refused as its options are. */
function refuseItems(request) {
  if (!request.item || request.objectId !== core.CacheDefinitions.getLocId("diary_guild_bankchest") || canBank(request.player)) return;
  request.closed = true;
  request.message = BANK_REFUSAL;
}

module.exports = {
  name: "CraftingGuild",
  description: "Guards the Crafting Guild door (40 Crafting and a brown apron or cape) and limits its bank chest to the hard Falador diary or 99 Crafting.",
  _test: { openDoor, canBank, dressedForIt },
  register(pluginApi) {
    api = pluginApi;
    core = pluginApi.core;
    const { CacheDefinitions } = core;
    api.onObjectFirstClick(CacheDefinitions.getLocId("craftingguilddoor"), openDoor);
    api.onObjectFirstClick(CacheDefinitions.getLocId("diary_guild_bankchest"), useBank);
    api.onObjectSecondClick(CacheDefinitions.getLocId("diary_guild_bankchest"), useBank);
    api.onCustomEvent("bank:booth-closed", refuseItems);
    api.onObjectFirstClick(CacheDefinitions.getLocId("diary_guild_deposit_box"), useBank);
    // The first variant answered wins, so this one is added after every quest's.
    api.onCustomEvent("plugins:loaded", () => api.onNpcDialogueVariant(capelessVariant));
  },
};
