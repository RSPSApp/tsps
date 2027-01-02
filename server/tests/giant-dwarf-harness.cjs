// Shared by tests/giant-dwarf-{dromund,exits,handovers,playthrough,recorded,riki,scenes,scene-exits}.test.cjs: a player at a point of The Giant Dwarf, on the real packets,
// dialogue, inventory and movement of between-a-rock-harness.cjs.
require("./helpers/clean-hook-log.cjs");
const h = require("./between-a-rock-harness.cjs");
require("./helpers/keeps-shooting-stars.cjs");
const QuestRuntime = require("../plugins/quests/QuestRuntime");

const NPC = { BLASIDAR: 2347, RIKI: 2348, SANTIRI: 2357, VERMUNDI: 2367, LIBRARIAN: 2370, DROMUND: 2374, THURGO: 4733, SECRETARY: 5992, DIRECTOR: 5999, VELDABAN: 6045 };
const ITEM = {
  COAL: 453, TINDERBOX: 590, COINS: 995, LOGS: 1511, SAPPHIRE: 1607, PIE: 2325, IRON_BAR: 2351, LEFT_BOOT: 5062, RIGHT_BOOT: 5063,
  BOOTS: 5064, BOOK: 5065, NOTES: 5066, CLOTHES: 5067, AXE: 5056, AXE_SHARP: 5057, AXE_SAPPHIRES: 5058, AXE_RESTORED: 5059,
};
const BY = {
  blasidar: [2906, 10204, 0], vermundi: [2885, 10190, 0], ladder: [2859, 10227, 0], thurgo: [3000, 3145, 0],
  santiri: [2829, 10231, 0], consortium: [2870, 10205, 1], veldaban: [2826, 10214, 0], away: [3222, 3218, 0],
};
const CLOTHES_AGAIN = "Yes, about those special clothes again...";
const quest = (key = "giant_dwarf") => QuestRuntime.getRegisteredQuests().findLast((entry) => entry.key === key);
const stage = (f) => quest().getStage(f.player);
const count = (f, id) => f.player.getInventory().getAmount(id);
const attr = (f, key) => f.player.getAttribute(`quest.giant_dwarf.${key}`);
const held = (f) => f.player.getMovementQueue().isMovementBlocked();
const varbit = (f, id) => h.callsNamed(f, "sendVarbit").findLast(({ args }) => args[0] === id)?.args[1];
const shows = (f) => h.shown(f)?.text;

function actor(t, { at, items = [], attributes = {}, stage: at0 = 20, knightsSword = true }) {
  const f = h.actor(t, { items, at });
  for (const skill of ["CRAFTING", "FIREMAKING", "MAGIC", "THIEVING"]) {
    f.player.getSkillManager().setMaxLevel(h.core.Skill[skill], 50).setCurrentLevel(h.core.Skill[skill], 50);
  }
  if (knightsSword) quest("the_knights_sword").setStage(f.player, quest("the_knights_sword").completionValue);
  quest().setStage(f.player, at0);
  for (const [key, value] of Object.entries(attributes)) f.player.setAttribute(`quest.giant_dwarf.${key}`, value);
  h.tick(f);
  f.calls.length = 0;
  return f;
}

async function talkTo(f, id) {
  const [x, y, z] = h.xy(f.player.getLocation());
  await h.talk(f, h.spawn(f, id, [x + 1, y, z]));
}

/** Continues to the next pick, for each of `picks`, then to the end of what is up. */
async function go(f, ...picks) {
  for (const pick of picks) {
    for (let i = 0; i < 80 && h.shown(f)?.who !== "menu"; i++) h.shown(f) ? await h.continueLine(f) : h.tick(f);
    await h.choose(f, pick);
  }
  await h.finishChat(f, 80);
}

const FAR = [3222, 3218, 0], TABLET = 8007, OTHER = "Something else.";
const MAIN_MODAL = (161 << 16) | 16, CHATBOX = (162 << 16) | 568;
const BANK = 12, CREATION_MENU = 270, BOOK = 392;
const sender = (f) => f.player.getPacketSender();
const at = (f) => h.xy(f.player.getLocation());
const send = async (f, packet) => { await f.connection.dispatch([packet]); h.tick(f); };

/** All the quest keeps for the player, and all they carry except the teleport tablet used by the test. */
const kept = (f) => JSON.stringify([
  stage(f), quest().isComplete(f.player),
  ["clothes", "librarian", "machine", "boots", "axe-started", "axe-librarian", "axe-reldo", "pie", "book-given", "model", "pair", "axe-repaired", "fixed-axe",
    "company", "points", "joined", "task-item", "task-amount", "task-active"].map((key) => f.player.getAttribute(`quest.giant_dwarf.${key}`) || 0),
  f.player.getInventory().getValidItems().map((item) => `${item.getId()}x${item.getAmount()}`).filter((item) => !item.startsWith(`${TABLET}x`)).sort(),
]);

/** What takes the player out of a talk or a scene: how, and the ticks it needs. */
const LEAVES = {
  "moved far away": [(f) => f.player.moveTo(new h.core.Location(...FAR)), 1],
  "moved a tile": [(f) => f.player.moveTo(new h.core.Location(at(f)[0] + 1, at(f)[1], at(f)[2])), 1],
  "moved onto their own tile": [(f) => f.player.moveTo(f.player.getLocation().clone()), 1],
  "a teleport spell": [(f) => h.core.TeleportHandler.teleport(f.player, new h.core.Location(...FAR), h.core.TeleportType.NORMAL, false), 8],
  "a teleport tablet": [async (f) => {
    f.player.getInventory().adds(TABLET, 1);
    await f.connection.dispatch([{ type: "inventory_action", widgetId: 149 << 16, slot: f.player.getInventory().getSlotForItemId(TABLET), itemId: TABLET, option: "Break" }]);
    if (f.player.isTeleportingReturn()) return;
    f.player.getInventory().deleteNumber(TABLET, 1); // a held scene refuses the click: the engine's own teleport then
    h.core.TeleportHandler.teleport(f.player, new h.core.Location(...FAR), h.core.TeleportType.TELE_TAB ?? h.core.TeleportType.NORMAL, false);
  }, 8],
  "a forced move": [(f) => h.core.TaskManager.submit(new h.core.ForceMovementTask(f.player, 5,
    new h.core.ForceMovement(f.player.getLocation().clone(), new h.core.Location(1, 0), 0, 150, 1, 819))), 0],
  "a death": [(f) => { f.player.setHitpoints(0); f.player.appendDeath(); }, 1],
  "a logout": [(f) => { h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() }); f.player.setRegistered(false); }, 1],
};
/** What another feature opens over it, by its own call, and whether that is still up. */
const OPENS = {
  "the bank": [(f) => f.player.getBank(0).open(), (f) => f.player.getInterfaceId() === BANK],
  "a window without an interface id": [(f) => sender(f).sendSubInterface(MAIN_MODAL, BOOK, 0), (f) => sender(f).getSubInterfaceAt(MAIN_MODAL)?.groupId === BOOK],
  "an amount prompt": [(f) => { f.player.setEnteredAmountAction({ execute() {} }); sender(f).sendEnterAmountPrompt("How many?"); }, (f) => sender(f).hasInputPrompt()],
  "a text prompt": [(f) => { f.player.setEnteredSyntaxAction({ execute() {} }); sender(f).sendEnterInputPrompt("Who?"); }, (f) => sender(f).hasInputPrompt()],
  "a creation menu": [(f) => sender(f).sendCreationMenu(new h.core.CreationMenu("What would you like to make?", [ITEM.PIE], { execute() {} })),
    (f) => f.player.getCreationMenu() != null && sender(f).getSubInterfaceAt(CHATBOX)?.groupId === CREATION_MENU],
  "a lone message box": [(f) => new h.core.StatementDialogue(0, OTHER).send(f.player), (f) => sender(f).getChatboxGroupId() === 229],
  "a lone item box": [(f) => new h.core.ItemStatementDialogue(0, ITEM.PIE, OTHER).send(f.player), (f) => sender(f).getChatboxGroupId() === 193],
  "a menu": [(f) => h.PM.createApi("GiantDwarfExits").sendMultiChatboxPrompt(f.player, OTHER, "One", () => {}, "Two", () => {}), (f) => h.MultiChatboxPrompt.getPending(f.player)?.options[0] === "One"],
  "another dialogue": [(f) => f.player.getDialogueManager().startDialogues(new h.core.DialogueChainBuilder().add(new h.core.StatementDialogue(0, OTHER))), (f) => h.shown(f)?.text === OTHER],
};
/** Clicks of the player's own, which shut a chat. */
const CLICKS = {
  "a one-tile walk": (f) => ({ type: "move", worldX: at(f)[0] + 1, worldY: at(f)[1], modifierFlags: 0, run: false }),
  Escape: () => ({ type: "interface_close" }),
  "the run orb": (f) => ({ type: "varp_transmit", varpId: 173, value: f.player.isRunningReturn() ? 0 : 1 }),
  "an emote": () => ({ type: "widget_action", widgetId: (216 << 16) | 2, groupId: 216, childId: 2, buttonNum: 1, slot: 2 }),
};

module.exports = { NPC, ITEM, BY, CLOTHES_AGAIN, quest, stage, count, attr, held, varbit, shows, actor, talkTo, go, sender, send, at, kept, LEAVES, OPENS, CLICKS };
