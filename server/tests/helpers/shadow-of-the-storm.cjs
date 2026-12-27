// Real server, packets, definitions and ticks shared by Shadow of the Storm's interruption tests.
const assert = require("node:assert/strict");
const h = require("../quest-capture-harness.cjs");
const { HitQueue } = require("../../dist/game/content/combat/hit/HitQueue");
const { PlayerDialogue } = require("../../dist/game/model/dialogues/entries/impl/PlayerDialogue");

const LUMBRIDGE = [3222, 3218, 0], UZER = [3487, 3091, 0], ROOM = [2718, 4902, 2], DOWN = [2721, 4911, 0], AL_KHARID = [3270, 3160, 0];
const S = { STARTED: 10, INFILTRATE: 20, IN_GROUP: 30, DENATH: 40, MATTHEW: 50, GOLEM: 60, BOOK: 70, RITUAL: 80, RITUAL_DONE: 90, PREPARE: 100,
  READY: 110, SUMMONED: 120, KILLED: 124 };
const HELPERS = "quest.shadow_of_the_storm.helpers", KILN = "quest.shadow_of_the_storm.kiln";
const WORDS = "quest.shadow_of_the_storm.incantation", REWARD = "quest.shadow_of_the_storm.reward";
const BIT = { DAVE: 1 << 0, BADDEN: 1 << 1, REEN: 1 << 2, GOLEM: 1 << 3, REPROGRAMMED: 1 << 4, TANYA: 1 << 5, MATTHEW: 1 << 6, DENATH: 1 << 7,
  ARRIVED: (1 << 8) | (1 << 9) | (1 << 10) | (1 << 11), REFUSED: 1 << 12, ROCKS: 1 << 13 };
const ALL_ARRIVED = 0b11111111111111 & ~BIT.MATTHEW;
const NPC = { REEN_AK: 1984, REEN_UZER: 1985, BADDEN: 1986, DAVE_PORTAL: 1987, DAVE_PASSAGE: 913, GOLEM: 6277 };
/** The user's capture's words (its t815), and the two orders they are said in. */
const PACKED = [1, 4, 0, 3, 2].reduce((sum, word, index) => sum | (word << (index * 3)), 0);
const BOOK_ORDER = ["Nahudu", "Tarren", "Caldar", "Camerinthum", "Agrith-Naar"], DENATH_ORDER = [...BOOK_ORDER].reverse();
let core, I, N;

async function setup() {
  h.key = "shadow_of_the_storm";
  await h.setup([[3270, 3160], [3490, 3090], [3470, 3120], [2720, 4900], [3222, 3218]], { definitions: true });
  core = h.core;
  I = core.ItemIdentifiers;
  N = core.NpcIdentifiers;
  return { core, I, N };
}

// The end of a world tick (World.ts): the player's local NPCs, whom overhead lines need, and the hits that land.
const baseTick = h.tick;
h.tick = (f) => {
  baseTick(f);
  HitQueue.processAll(h.core.World.processCycle);
  const mine = [...h.core.World.getNpcs()].filter((npc) => npc?.getOwner?.() === f.player);
  h.core.World.updateLocalNpcs(f.player, mine);
  for (const npc of mine) {
    npc.setNeedsPlacement(false);
    npc.getMovementQueue().process();
  }
};
h.ticks = (f, count) => { for (let i = 0; i < count; i++) h.tick(f); };
const tick = (f, count = 1) => h.ticks(f, count);
const send = (f, packet) => f.connection.dispatch([packet]);
const at = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY(), f.player.getLocation().getZ()];
const pack = (f, id) => f.player.getInventory().getAmount(id);
const varbit = (f, id) => Number(f.player.getPacketSender().getVarbit(id)) || 0;
const own = (f, id) => [...core.World.getNpcs()].find((npc) => npc?.getRealId?.() === id && npc.getOwner?.() === f.player);

/** One actor's scope, taken out of the world after. */
async function each(play) {
  const hooks = [];
  try { return await play({ after: (hook) => hooks.push(hook) }); } finally {
    for (const hook of hooks.reverse()) hook();
    core.World.getNpcs().releaseHeldSlots();
  }
}

function actor(t, { stage = 0, at: tile = UZER, items = () => [], worn = () => [], helpers = 0, attributes = {} } = {}) {
  const f = h.actor(t, { stage, at: tile, items: [I.TINDERBOX, ...items()], done: ["the_golem", "demon_slayer"],
    attributes: { [HELPERS]: helpers, [WORDS]: PACKED, "account:onboarded": true, ...attributes } });
  worn().forEach(([slot, id]) => f.player.getEquipment().setItem(core.Equipment[slot], new core.Item(id, 1)));
  f.view = { hidden: false, moved: false };
  f.boxes = [];
  const sender = f.player.getPacketSender();
  const spy = (name, note) => {
    const real = sender[name];
    assert.equal(typeof real, "function", name);
    sender[name] = function (...args) { note(...args); return real.apply(this, args); };
  };
  spy("sendHideNpcOps", (on) => { f.view.hidden = on; });
  spy("sendCameraMoveTo", () => { f.view.moved = true; });
  spy("sendCameraReset", () => { f.view.moved = false; });
  spy("sendChatboxInterface", (id) => f.boxes.push(id));
  for (const name of ["sendInterfaceAnimation", "sendSong"]) spy(name, (...args) => f.calls.push({ tick: f.tick, name, args }));
  tick(f, 3);
  return f;
}

/** Talks to `id`: the room's own, or one spawned beside the player. */
const talkTo = (id) => async (f) => {
  const npcId = N[id] ?? id, [x, y, z] = at(f);
  await h.talk(f, own(f, npcId) ?? h.spawn(f, npcId, [x, y + 1, z]));
};
async function itemOption(f, itemId, option) {
  const slot = f.player.getInventory().getItems().findIndex((item) => item?.getId() === itemId);
  await send(f, { type: "inventory_action", slot, itemId, widgetId: 3214, option });
  tick(f);
}
async function useOn(f, itemId, target) {
  const slotOf = (id) => f.player.getInventory().getItems().findIndex((item) => item?.getId() === id);
  await send(f, typeof target === "number"
    ? { type: "inventory_use_on", slot: slotOf(itemId), itemId, target: { kind: "inventory", slot: slotOf(target), id: target } }
    : { type: "item_on_npc", targetIndex: target.getIndex(), itemId, slot: slotOf(itemId), widgetId: 149 << 16 });
  for (let i = 0; i < 10 && !h.shown(f); i++) tick(f);
}

/** Everything the quest changes on a player. */
const state = (f) => ({
  stage: h.stage(f), ...Object.fromEntries([HELPERS, KILN, WORDS, REWARD].map((key) => [key, Number(f.player.getAttribute(key)) || 0])),
  items: [I.SILVERLIGHT, I.SILVERLIGHT_2, I.DARKLIGHT, I.DEMONIC_SIGIL, I.DEMONIC_SIGIL_MOULD, I.DEMONIC_TOME, I.STRANGE_IMPLEMENT, I.DESERT_ROBE,
    I.BLACK_DESERT_ROBE, I.BLACK_DYE].map((id) => pack(f, id)),
});

const widget = (groupId, childId, extra) => ({ type: "widget_action", widgetId: (groupId << 16) | childId, groupId, childId, buttonNum: 1, itemId: -1, ...extra });
const teleport = (type) => (f) => core.TeleportHandler.teleport(f.player, new core.Location(...LUMBRIDGE), core.TeleportType[type], false);
/** These take the player away. */
const AWAY = {
  "a death": (f) => { f.player.setHitpoints(0); f.player.appendDeath(); },
  "a spell": teleport("NORMAL"),
  "a teleport tab": teleport("TELE_TAB"),
  "a move by the server": (f) => { f.player.moveTo(new core.Location(...LUMBRIDGE)); },
};
/** These are the player's own clicks: outside a held scene they close the chat. */
const CLICKS = {
  "a one-tile walk": (f) => send(f, { type: "move", worldX: at(f)[0], worldY: at(f)[1] - 1, modifierFlags: 0, run: false }),
  "a longer walk": (f) => send(f, { type: "move", worldX: at(f)[0] - 3, worldY: at(f)[1] - 2, modifierFlags: 0, run: true }),
  Escape: (f) => send(f, { type: "interface_close" }),
  "the run orb": (f) => send(f, { type: "varp_transmit", varpId: 173, value: f.player.isRunningReturn() ? 0 : 1 }),
  "an emote": (f) => send(f, widget(216, 2, { slot: 0 })),
  "a side tab": (f) => send(f, widget(149, 0, { buttonNum: 2, slot: 0, itemId: I.TINDERBOX })),
};
/** As the world logs a player out. */
function logout(f) {
  const area = f.player.getArea();
  if (area) h.PM.callArea(area, "leave", f.player, true);
  f.player.onLogout();
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  f.player.setRegistered(false);
}

const OTHER = "Something else has your attention.", COINS = 995;
const continueOn = (group, child) => ({ widgetId: (group << 16) | child, childIndex: -1 });
/** The kinds of chat something else can open over a talk: how, on which interface, and its Continue or first option. */
const chats = () => ({
  "another dialogue": [(f) => f.player.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(new core.StatementDialogue(0, OTHER))),
    229, continueOn(229, 4)],
  "a lone message box": [(f) => core.StatementDialogue.send(f.player, OTHER), 229, continueOn(229, 4)],
  "a lone item box": [(f) => core.ItemStatementDialogue.send(f.player, COINS, OTHER), 193, continueOn(193, 0)],
  "a menu": [(f) => core.MultiChatboxPrompt.showPrompt("ShadowTest", f.player, OTHER, ["One", () => { f.picked = true; }, "Two", () => {}]), 219,
    { widgetId: core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: 1 }],
  "a player line": [(f) => PlayerDialogue.send(f.player, OTHER, 588), 217, continueOn(217, 5)],
  "an NPC line": [(f) => new core.NpcDialogue(0, N.HANS, OTHER, "Hans", 588).send(f.player), 231, continueOn(231, 5)],
});
const KINDS = ["another dialogue", "a lone message box", "a lone item box", "a menu", "a player line", "an NPC line"];
function replaceTalk(f, kind) {
  const [open, group, answer] = chats()[kind];
  open(f);
  assert.equal(f.player.getPacketSender().getChatboxGroupId(), group, kind);
  return { kind, group, answer, boxes: f.boxes.length };
}

const MAIN = (161 << 16) | 16;
/** Windows something else can open over a talk: how, and whether it is still up. */
const WINDOWS = {
  "a bank": [(f) => f.player.getBank(0).open(), (f) => f.player.getInterfaceId() === 12],
  "a modal": [(f) => f.player.getPacketSender().sendSubInterface(MAIN, 134, 0), (f) => f.player.getPacketSender().getSubInterfaceAt(MAIN)?.groupId === 134],
  "a make menu": [(f) => {
    f.menu = new core.CreationMenu("How many?", [I.BRONZE_DAGGER], { execute() {} });
    f.player.getPacketSender().sendCreationMenu(f.menu);
  }, (f) => f.player.getCreationMenu() === f.menu && f.player.getPacketSender().isSubInterfaceOpen(270)],
  "an amount prompt": [(f) => {
    f.player.setEnteredAmountAction(f.input = { execute() {} });
    f.player.getPacketSender().sendEnterAmountPrompt("How many?");
  }, (f) => f.player.getEnteredAmountAction() === f.input],
};

/** Nothing of the quest is left on a player who is elsewhere. */
function free(f, what) {
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, `${what}: held`);
  assert.equal(f.player.isUntargetable(), false, `${what}: untargetable`);
  assert.deepEqual({ minimap: varbit(f, 6719), cutscene: varbit(f, 542), ...f.view }, { minimap: 0, cutscene: 0, hidden: false, moved: false }, what);
  assert.equal(f.player.getDialogueManager().isActive(), false, `${what}: a talk`);
  assert.equal(h.shown(f), null, what);
  assert.equal(f.player.getPacketSender().getChatboxGroupId(), -1, `${what}: a chatbox`);
}

const packetFor = (f) => {
  const group = f.player.getPacketSender().getChatboxGroupId();
  return { type: "dialogue_continue", widgetId: (group << 16) | ([231, 217].includes(group) ? 5 : [11, 229].includes(group) ? 4 : 0), childIndex: -1 };
};
const speaks = (f) => { const line = h.shown(f); return line && line.who !== "ActionDialogue" && line.text ? line : null; };

function force(f) {
  const move = new core.ForceMovement(f.player.getLocation().clone(), new core.Location(0, 2, 0), 0, 60, 0, 0xffff);
  core.TaskManager.submit(new core.ForceMovementTask(f.player, 2, move));
}

module.exports = { h, S, BIT, ALL_ARRIVED, NPC, LUMBRIDGE, UZER, ROOM, DOWN, AL_KHARID, HELPERS, KILN, WORDS, REWARD, PACKED, BOOK_ORDER, DENATH_ORDER,
  setup, tick, send, at, pack, varbit, own, each, actor, talkTo, itemOption, useOn, state, AWAY, CLICKS, WINDOWS, KINDS, replaceTalk, logout, free,
  packetFor, speaks, force };
