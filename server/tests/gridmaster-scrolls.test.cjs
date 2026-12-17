// Run after `yarn build`: node --test tests/gridmaster-scrolls.test.cjs
// The Combatant, Craftsman and Gatherer scrolls: three skills bonded for good, 50% shared.
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { Skill } = require("../dist/game/model/Skill");
const GridCommon = require("../plugins/modes/gridmaster/Common.GridMaster");
const Scrolls = require("../plugins/modes/gridmaster/Scrolls.GridMaster");

const sounds = [];
const tasks = [];
class Dialogue {
  constructor(index, ...args) { this.index = index; this.args = args; }
}
class ItemStatementDialogue extends Dialogue {}
class StatementDialogue extends Dialogue {}
class ActionDialogue extends Dialogue {}
class DialogueChainBuilder {
  constructor() { this.chain = new Map(); }
  add(...dialogues) { for (const dialogue of dialogues) this.chain.set(dialogue.index, dialogue); return this; }
}
class OptionDialogue {
  constructor(index, action, ...options) { this.index = index; this.action = action; this.options = options; }
  setTitle(title) { this.title = title; return this; }
  getTitle() { return this.title; }
  execute(option) { this.action.executeOption(option); }
}
class Task { stop() {} }
class Animation { constructor(id) { this.id = id; } }
const Graphic = { atHeight: (id, height) => ({ id, height }) };
const TaskManager = { submit: (task) => tasks.push(task) };

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  GridCommon.init({ core: { CacheDefinitions, Skill, DialogueChainBuilder, ItemStatementDialogue, StatementDialogue, ActionDialogue, OptionDialogue, Task, TaskManager, Animation, Graphic }, getPluginConfig: () => true, setWorldProfile: () => {} });
});

function character() {
  const attributes = new Map();
  const held = new Set(Object.values(GridCommon.DATA.scrolls.items).map((scroll) => CacheDefinitions.getObjId(scroll.gameval)));
  const gains = [];
  const shown = [];
  const menusShown = [];
  const sender = {
    sendInterfaceRemoval: () => sender,
    sendInterface: () => sender,
    sendInterfaceFlagsRange: () => sender,
    sendClientScript: (id, title, options) => (id === 217 && menusShown.push({ title, options: options.split("|") }), sender),
    sendSoundEffect: (id) => (sounds.push(id), sender),
  };
  const player = {
    gains, held, shown, menus: menusShown,
    performAnimation(animation) { this.animation = animation.id; },
    performGraphic(graphic) { this.graphic = graphic; },
    getProfile: () => "gridmaster",
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    sendMessage: () => {},
    getPacketSender: () => sender,
    // As DialogueManager.startDialogues: it starts at index 0, so a chain with no entry there shows nothing.
    getDialogueManager: () => ({ startDialogues: (builder) => { if (builder.chain.has(0)) shown.push([...builder.chain.values()]); } }),
    getInventory: () => ({ contains: (id) => held.has(id), deleteNumber: (id) => held.delete(id), refreshItems: () => {} }),
    getSkillManager: () => ({
      addExperience: (skill, experience, multipliers) => {
        gains.push([skill, experience, multipliers]);
        Scrolls.gained({ player, skill, experience });
      },
    }),
  };
  return player;
}

/** Reads the scroll and continues its item box, opening the first menu. */
function open(player, scroll) {
  Scrolls.read({ player }, scroll);
  player.shown.at(-1)[1].args[0].execute();
}

/** Clicks the row of the open menu that reads `text`. */
function choose(player, text) {
  const index = player.menus.at(-1).options.indexOf(text);
  assert.ok(index >= 0, `${text} in ${player.menus.at(-1).options}`);
  const event = { player, buttonId: Scrolls.MENU_ROWS, slot: index, handled: false };
  Scrolls.select(event);
  return event;
}

test("every scroll names a real item and real skills", () => {
  for (const [name, scroll] of Object.entries(GridCommon.DATA.scrolls.items)) {
    assert.equal(CacheDefinitions.getItem(CacheDefinitions.getObjId(scroll.gameval))?.name, name);
    for (const skill of scroll.skills) assert.ok(Skill[skill], skill);
  }
});

test("reading picks three skills from the recorded menus, then binds with the unlock beat", () => {
  const player = character();
  open(player, "Gatherer scroll");
  assert.equal(player.shown[0][0].args[1], "Link three Gathering/Support skills together.  When you recieve XP in one, you'll also recieve 50% XP in the other two.");
  for (const answer of ["Thieving", "Slayer", "Hunter"]) assert.equal(choose(player, answer).handled, true);
  // As recorded (rsprox 3275).
  assert.deepEqual(player.menus.map((menu) => [menu.title, menu.options.join("|")]), [
    ["What's the first skill you'd like to link?", "Fishing|Hunter|Mining|Woodcutting|Agility|Slayer|Thieving"],
    ["What's the second skill you'd like to link?", "Fishing|Hunter|Mining|Woodcutting|Agility|Slayer|Choice 1 : Thieving| |Start Again"],
    ["What's the third skill you'd like to link?", "Fishing|Hunter|Mining|Woodcutting|Agility|Choice 2 : Slayer|Choice 1 : Thieving| |Start Again"],
  ]);
  // The third pick asks first (Wiki, 22 October 2025): the scroll is not bound until "Yes!".
  assert.equal(player.held.size, 3, "not bound before the confirmation");
  const confirm = player.shown.at(-1).find((dialogue) => dialogue instanceof OptionDialogue && /bind/.test(dialogue.getTitle()));
  assert.ok(confirm, "the bind confirmation is shown");
  assert.equal(confirm.getTitle(), "Are you sure you want to bind<br>Thieving, Slayer, Hunter?", "the client's skill names, not the enum's");
  confirm.execute(1);
  assert.equal(player.held.size, 2);
  assert.deepEqual(sounds, [4215, 4211, 4213, 4212]);
  assert.deepEqual([player.animation, player.graphic], [8524, { id: 3458, height: 92 }]);
  tasks.splice(0).forEach((task) => task.execute());
  assert.equal(player.shown.at(-1)[0].args[0], "You have bound together: Thieving, Slayer & Hunter.");

  Scrolls.gained({ player, skill: Skill.THIEVING, experience: 100 });
  assert.deepEqual(player.gains, [[Skill.SLAYER, 50, false], [Skill.HUNTER, 50, false]]);
  player.gains.length = 0;
  Scrolls.gained({ player, skill: Skill.FISHING, experience: 100 });
  assert.deepEqual(player.gains, []);
});

test("the third pick's \"No.\" shows the menu again with the first two picks, and binds nothing", () => {
  const player = character();
  open(player, "Combatant scroll");
  for (const answer of ["Attack", "Ranged", "Prayer"]) choose(player, answer);
  const confirm = player.shown.at(-1).find((dialogue) => dialogue instanceof OptionDialogue && /bind/.test(dialogue.getTitle()));
  confirm.execute(2);
  assert.equal(player.menus.at(-1).title, "What's the third skill you'd like to link?");
  assert.equal(player.held.size, 3, "nothing is bound");
});

test("a picked or blank row asks again, Start Again forgets, and a scroll binds once", () => {
  const player = character();
  open(player, "Combatant scroll");
  choose(player, "Attack");
  choose(player, "Choice 1 : Attack");
  choose(player, " ");
  assert.equal(player.menus.at(-1).title, "What's the second skill you'd like to link?");
  choose(player, "Start Again");
  assert.equal(player.menus.at(-1).title, "What's the first skill you'd like to link?");
  assert.equal(player.held.size, 3);
  // A closed menu stops claiming clicks: interface 187 is shared with other plugins' menus.
  const other = character();
  open(other, "Combatant scroll");
  Scrolls.closed({ player: other, interfaceId: 187 });
  const stale = { player: other, buttonId: Scrolls.MENU_ROWS, slot: 0, handled: false };
  Scrolls.select(stale);
  assert.equal(stale.handled, false, "a click on another 187 menu is not ours");
  assert.equal(other.held.size, 3);
  // A row click with no menu open binds nothing.
  assert.equal(Scrolls.select({ player: character(), buttonId: Scrolls.MENU_ROWS, slot: 0 }), undefined);
  assert.equal(Scrolls.bind(player, "Combatant scroll", ["ATTACK", "MAGIC", "PRAYER"]), true);
  assert.equal(Scrolls.bind(player, "Combatant scroll", ["ATTACK", "RANGED", "PRAYER"]), false);
});
