// Run after `yarn build`: node --test tests/rfd-evil-dave-rescue.test.cjs
// Recipe for Disaster (Freeing Evil Dave): the hand-in, the completion scroll between Dave's and Aris's lines
// (RFD-EvilDave capture 2026-12-16, ticks 3543-3574), and the tasting, Smell and Doris paths.
// Real engine: every plugin loaded, a real Player, DialogueManager and PacketSender, the plugin entry points.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const QuestRuntime = require("../plugins/quests/QuestRuntime");
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");

const FLAGS = "recipe-for-disaster:rescues";
const DAVE_STATE = "recipe-for-disaster:evil-dave-state";
const DAVE_STAGE = "recipe-for-disaster:evil-dave-stage";
const DAVE_RECIPE = "recipe-for-disaster:evil-dave-recipe";
const DAVE_STEW = "recipe-for-disaster:evil-dave-stew";
const RECIPE = { red: 2, yellow: 1, brown: 3, orange: 1 };
const SCROLL = 153;
const CHATBOX_MENU = 219; // MultiChatboxPrompt's chatbox group
let core, I, N;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  N = core.NpcIdentifiers;
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function quest(key) {
  return QuestRuntime.getRegisteredQuests().findLast((entry) => entry.key === key);
}

/** A stage-4 Dave player: Mountain Dwarf freed, briefed, recipe known, the stew approved unless `approved` is false. */
function player(t, { items = [], approved = true, stew = RECIPE } = {}) {
  const p = new Player(null);
  p.setIndex(9341);
  p.setUsername("davetest");
  const messages = [];
  const interfaces = [];
  t.mock.method(p, "getSession", () => ({ sendClientPacket: () => true, write: () => true }));
  t.mock.method(p, "isRegistered", () => true);
  t.mock.method(p, "sendMessage", (text) => messages.push(text));
  t.mock.method(p.getInventory(), "refreshItems", () => p.getInventory());
  const sender = p.getPacketSender();
  const sendInterface = sender.sendInterface.bind(sender);
  t.mock.method(sender, "sendInterface", (id) => { interfaces.push(id); return sendInterface(id); });
  quest("recipe_for_disaster").setStage(p, 4);
  for (const key of ["gertrudes_cat", "shadow_of_the_storm"]) quest(key).setStage(p, quest(key).completionValue);
  p.getSkillManager().setCurrentLevel(core.Skill.COOKING, 99).setMaxLevel(core.Skill.COOKING, 99);
  p.setAttribute(FLAGS, 1);
  p.setAttribute(DAVE_RECIPE, { ...RECIPE });
  p.setAttribute(DAVE_STATE, approved ? 7 : 3);
  p.setAttribute(DAVE_STAGE, approved ? 4 : 3);
  if (stew) p.setAttribute(DAVE_STEW, { doses: { ...stew } });
  items.forEach((id, slot) => p.getInventory().setItem(slot, new core.Item(id, 1)));
  return { p, messages, interfaces, slot: (slot) => p.getInventory().get(slot)?.getId?.() ?? -1 };
}

/** What the chat shows now: a line's text, or a menu's options. */
function current(p) {
  const entry = p.getDialogueManager().getCurrent();
  if (!entry) return null;
  if (typeof entry.getOptions === "function") return { options: entry.getOptions().map((o) => o.getText?.() ?? o.text ?? String(o)) };
  return { text: entry.getText?.() ?? "" };
}

/** Continue through the chat, choosing `choices` at menus, and return every line and menu shown. */
function play(p, choices = []) {
  const manager = p.getDialogueManager();
  const lines = [];
  for (let i = 0; i < 200; i++) {
    if (!manager.isActive()) {
      const menu = MultiChatboxPrompt.getPending(p);
      if (!menu) break;
      lines.push({ options: menu.options });
      const index = menu.options.findIndex((option) => choices.includes(option));
      if (index < 0) break;
      MultiChatboxPrompt.handleInterfaceActionClick({ player: p, groupId: CHATBOX_MENU,
        buttonId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, slot: index + 1 });
      continue;
    }
    const text = manager.getCurrent()?.getText?.();
    if (text) lines.push(text);
    manager.advance();
  }
  return lines;
}

function tick() {
  core.TaskManager.process();
}

/** A stand-in for the NPC an item is used on: every method answers and does nothing. */
// It stands beside the player, as the real NPC would for a click to reach it, and carries its definition.
function npcStub(id, p) {
  const at = p.getLocation();
  const location = new core.Location(at.getX() + 1, at.getY(), at.getZ());
  const definition = core.NpcDefinition.forId(id);
  const known = {
    getId: () => id, getDefinition: () => definition, getCurrentDefinition: () => definition,
    getLocation: () => location, getPosition: () => location,
    getX: () => location.getX(), getY: () => location.getY(), getZ: () => location.getZ(),
  };
  // A plugin's own mark on an NPC (`__knightWavesMerlin`) is not set on this one.
  const mark = (key) => typeof key === "string" && key.startsWith("__");
  return new Proxy(known, { get: (target, key) => target[key] ?? (mark(key) ? undefined : () => undefined) });
}

function useOnNpc(p, npcId, slot = 0) {
  const item = p.getInventory().get(slot);
  const target = npcStub(npcId, p);
  const event = { player: p, npcId, item, itemId: item.getId(), slot, target, definition: target.getDefinition(), handled: false };
  PM.emitItemOnNpc(event);
  return event;
}
function handIn(p) {
  return useOnNpc(p, N.EVIL_DAVE_3);
}
function talkTo(p, npcId) {
  const definition = core.NpcDefinition.forId(npcId);
  const event = { player: p, npcId, npc: npcStub(npcId, p), definition, clickType: definition.getActions().indexOf("Talk-to") + 1, handled: false };
  PM.emitNpcInteraction(event);
  return event;
}

function closeScroll(p) {
  PM.emitCustomEvent("interface:closed", { player: p, interfaceId: SCROLL });
}

test("the hand-in: Dave's lines, then the scroll, then Aris's count line once it is closed", (t) => {
  const { p, messages, interfaces } = player(t, { items: [I.SPICY_STEW] });
  assert.equal(handIn(p).handled, true);
  assert.equal(p.getInventory().contains(I.SPICY_STEW), false, "the stew is taken on the hand-in");
  assert.equal(Number(p.getAttribute(FLAGS)) & 16, 16, "the reward is given at once");
  assert.equal(p.getPacketSender().getVarbit(1852), 1, "the tally waits for the scroll");
  const daveLines = [];
  for (let i = 0; i < 20 && !interfaces.includes(SCROLL); i++) {
    const text = current(p)?.text;
    if (text) daveLines.push(text);
    p.getDialogueManager().advance();
  }
  assert.ok(interfaces.includes(SCROLL), "the scroll opens after Dave's lines");
  assert.ok(daveLines.length > 0 && daveLines.every((line) => !/council member/.test(line)), JSON.stringify(daveLines));
  assert.equal(p.getPacketSender().getVarbit(1852), 1, "still held while the scroll is open");
  closeScroll(p);
  assert.equal(p.getPacketSender().getVarbit(1852), 2, "the tally counts the rescue once the scroll is closed");
  const aris = play(p);
  assert.ok(aris.some((line) => /You only have 6 council members left to protect!/.test(line)), JSON.stringify(aris));
  assert.equal(messages.some((text) => /You have freed/.test(text)), false, "no game message, as live");
});

test("closing the chat during Dave's lines still opens the scroll, and Aris follows its close", (t) => {
  const { p, interfaces } = player(t, { items: [I.SPICY_STEW] });
  handIn(p);
  p.getDialogueManager().advance();
  p.getDialogueManager().reset(); // Escape, walking off or a teleport
  assert.equal(interfaces.includes(SCROLL), false);
  tick();
  assert.ok(interfaces.includes(SCROLL), "the scroll opens once the chat is gone");
  closeScroll(p);
  assert.equal(p.getPacketSender().getVarbit(1852), 2, "the tally is not left one low");
  const aris = play(p);
  assert.match(aris[0], /^Good work adventurer/, "Aris picks up where the scroll left off, without Dave's lines again");
  assert.ok(aris.some((line) => /6 council members left/.test(line)), JSON.stringify(aris));
});

test("another chat started over Dave's lines delays the scroll until it ends", (t) => {
  const { p, interfaces } = player(t, { items: [I.SPICY_STEW] });
  handIn(p);
  assert.equal(talkTo(p, N.DORIS).handled, true);
  tick();
  assert.equal(interfaces.includes(SCROLL), false, "not over another chat's lines");
  while (p.getDialogueManager().isActive()) p.getDialogueManager().advance();
  const menu = MultiChatboxPrompt.getPending(p);
  assert.ok(menu, "Doris's menu is up");
  tick();
  assert.equal(interfaces.includes(SCROLL), false, "not over another chat's menu");
  assert.deepEqual(MultiChatboxPrompt.getPending(p)?.options, menu.options, "the menu is left open");
  p.getPacketSender().sendInterfaceRemoval(); // the player walks off from it
  tick();
  assert.ok(interfaces.includes(SCROLL));
});

test("an unapproved stew plays Aris's refusal and keeps the stew", (t) => {
  const { p } = player(t, { items: [I.SPICY_STEW], approved: false });
  handIn(p);
  const lines = play(p);
  assert.ok(lines.length > 0);
  assert.equal(p.getInventory().contains(I.SPICY_STEW), true);
  assert.equal(Number(p.getAttribute(FLAGS)) & 16, 0);
});

test("a wrong stew is refused with the Wiki's message", (t) => {
  const seen = player(t, { items: [I.SPICY_STEW], stew: { red: 1 } });
  const { p } = seen;
  handIn(p);
  const lines = play(p);
  assert.ok([...lines, ...seen.messages].includes("That's not the right kind of stew."), JSON.stringify([lines, seen.messages]));
  assert.equal(Number(p.getAttribute(FLAGS)) & 16, 0);
});

test("Dave eats a wrong stew at the tasting and the bowl comes back in its slot", (t) => {
  const { p, slot } = player(t, { items: [I.COINS, I.SPICY_STEW], approved: false, stew: { red: 2 } });
  p.setAttribute(DAVE_STATE, 3);
  p.setAttribute(DAVE_STAGE, 3);
  assert.equal(useOnNpc(p, N.EVIL_DAVE, 1).handled, true);
  play(p);
  assert.equal(slot(1), I.BOWL);
  assert.equal(Number(p.getAttribute(DAVE_STAGE)), 3, "a wrong stew does not move Dave on");
});

test("Smell reads the stew's doses", (t) => {
  const { p } = player(t, { items: [I.SPICY_STEW], stew: { red: 1, brown: 3 } });
  const actions = core.CacheDefinitions.getItem(I.SPICY_STEW).actions ?? core.CacheDefinitions.getItem(I.SPICY_STEW).inventoryActions;
  const event = { player: p, item: p.getInventory().get(0), itemId: I.SPICY_STEW, slot: 0, clickType: actions.indexOf("Smell") + 1, handled: false };
  PM.emitItemAction(event);
  assert.equal(event.handled, true, JSON.stringify(actions));
  const text = current(p)?.text ?? "";
  assert.match(text, /The stew smells like it contains:/);
  assert.match(text, /A little red spice/);
  assert.match(text, /No yellow spice/);
  assert.match(text, /A lot brown spice|A lot of brown spice/);
});

test("after the approval Doris's menu is the Wiki's later one, without the cat option", (t) => {
  const { p } = player(t);
  assert.equal(talkTo(p, N.DORIS).handled, true);
  const lines = play(p, ["How did Dave come to be evil?"]);
  const menu = lines.find((line) => line?.options)?.options ?? [];
  assert.ok(menu.includes("What's it like living so close to the wilderness?"), JSON.stringify(lines));
  assert.equal(menu.includes("What's happened to my cat?"), false);
});

/** Enter the council's dining room and find this player's frozen Evil Dave as the room registers it. */
function frozenDave(t, p) {
  // The frozen room is copied from the cache's room south of the dining room.
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(1863, 5323);
  core.RegionManager.loadMapFiles(1863, 5348);
  const registered = [];
  const register = core.ObjectManager.register;
  t.mock.method(core.ObjectManager, "register", (object, update) => {
    registered.push(object);
    return register.call(core.ObjectManager, object, update);
  });
  p.setLocation(new core.Location(1862, 5348, 0));
  PM.emitCustomEvent("player:bootstrap-complete", { player: p });
  core.ObjectManager.register.mock.restore();
  return registered.find((object) => object.getId() === core.ObjectIdentifiers.EVIL_DAVE_2 && object.getOwner?.() === p) ?? null;
}
function inspect(p, object) {
  const definition = object.getDefinition?.() ?? core.ObjectDefinition.forId(object.getId());
  const event = { player: p, object, location: object.getLocation(), definition, clickType: definition.getActions().indexOf("Inspect") + 1, handled: false };
  PM.emitObjectInteraction(event);
  return event;
}

test("Inspect on the frozen Dave while holding the approved stew frees him (tick 3543)", (t) => {
  const { p, interfaces } = player(t, { items: [I.SPICY_STEW] });
  const dave = frozenDave(t, p);
  assert.ok(dave, "the frozen Dave is in the dining room");
  assert.equal(inspect(p, dave).handled, true);
  assert.equal(Number(p.getAttribute(FLAGS)) & 16, 16);
  assert.equal(p.getInventory().contains(I.SPICY_STEW), false);
  play(p);
  assert.ok(interfaces.includes(SCROLL));
});

test("Inspect without the stew: Aris's reminder before the approval, the Wiki's Saving Dave row after it", (t) => {
  const early = player(t, { approved: false });
  assert.equal(inspect(early.p, frozenDave(t, early.p)).handled, true);
  assert.match(play(early.p)[0], /^Remember, you need to make a particular stew for Evil Dave/);
  const late = player(t);
  assert.equal(inspect(late.p, frozenDave(t, late.p)).handled, true);
  play(late.p);
  assert.deepEqual(late.messages, ["You should use the stew on Dave."]);
  assert.equal(Number(late.p.getAttribute(FLAGS)) & 16, 0);
});

test("Talk-to Dave holding an unapproved spicy stew goes straight to the tasting (ticks 1346, 1491, 1595)", (t) => {
  const { p } = player(t, { items: [I.SPICY_STEW], approved: false, stew: { red: 1 } });
  assert.equal(talkTo(p, N.EVIL_DAVE).handled, true);
  const lines = play(p);
  assert.equal(lines.some((line) => line?.options), false, JSON.stringify(lines));
  assert.ok(lines.includes("Could you taste this stew please?"), JSON.stringify(lines));
});

test("a following hellcat of any stage draws Dave's evil-cat line (tick 1596)", (t) => {
  const { p } = player(t, { approved: false, stew: null });
  const original = PM.emitCustomEvent;
  for (const stage of ["hellcat", "wily_hellcat", null]) {
    t.mock.method(PM, "emitCustomEvent", (name, payload) => {
      if (name === "pets:rat-pits-cat" && stage) payload.cat = { stage };
      return original.call(PM, name, payload);
    });
    talkTo(p, N.EVIL_DAVE);
    const lines = play(p, ["See you later."]);
    PM.emitCustomEvent.mock.restore();
    p.getDialogueManager().reset();
    assert.equal(lines.includes("Woah, that's one totally evil cat! It looks way more evil than you!"), stage !== null, `${stage}: ${JSON.stringify(lines)}`);
  }
});
