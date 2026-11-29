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

const menus = [];
class OptionDialogue {
  constructor(index, action, ...options) { Object.assign(this, { action, options }); }
  setTitle(title) { this.title = title; return this; }
}
class DialogueChainBuilder {
  add(dialogue) { menus.push(dialogue); return this; }
}

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  GridCommon.init({ core: { CacheDefinitions, Skill, OptionDialogue, DialogueChainBuilder }, getPluginConfig: () => true, setWorldProfile: () => {} });
});

function character() {
  const attributes = new Map();
  const held = new Set(Object.values(GridCommon.DATA.scrolls.items).map((scroll) => CacheDefinitions.getObjId(scroll.gameval)));
  const gains = [];
  const player = {
    gains, held,
    getProfile: () => "gridmaster",
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    sendMessage: () => {},
    getPacketSender: () => ({ sendInterfaceRemoval: () => {} }),
    getDialogueManager: () => ({ startDialogues: () => {} }),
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

/** Answers the open menu with the option reading `text`, turning pages to find it. */
function choose(text) {
  for (let turn = 0; turn < 5 && !menus.at(-1).options.includes(text); turn++) menus.at(-1).action.executeOption(menus.at(-1).options.indexOf("More...") + 1);
  const menu = menus.at(-1);
  assert.ok(menu.options.includes(text), `${text} in ${menu.options}`);
  menu.action.executeOption(menu.options.indexOf(text) + 1);
}

test("every scroll names a real item and real skills", () => {
  for (const [name, scroll] of Object.entries(GridCommon.DATA.scrolls.items)) {
    assert.equal(CacheDefinitions.getItem(CacheDefinitions.getObjId(scroll.gameval))?.name, name);
    for (const skill of scroll.skills) assert.ok(Skill[skill], skill);
  }
});

test("reading picks three skills, uses the scroll up, and shares half of a gain once", () => {
  const player = character();
  Scrolls.read({ player }, "Gatherer scroll");
  for (const answer of ["Mining", "Thieving", "Slayer", "Yes."]) choose(answer);
  assert.equal(player.held.size, 2);

  Scrolls.gained({ player, skill: Skill.MINING, experience: 100 });
  assert.deepEqual(player.gains, [[Skill.THIEVING, 50, false], [Skill.SLAYER, 50, false]]);
  player.gains.length = 0;
  Scrolls.gained({ player, skill: Skill.FISHING, experience: 100 });
  assert.deepEqual(player.gains, []);
});

test("a refused or repeated pick binds nothing", () => {
  const player = character();
  Scrolls.read({ player }, "Combatant scroll");
  for (const answer of ["Attack", "Magic", "Prayer", "No."]) choose(answer);
  assert.equal(player.held.size, 3);
  assert.equal(Scrolls.bind(player, "Combatant scroll", ["ATTACK", "MAGIC", "PRAYER"]), true);
  assert.equal(Scrolls.bind(player, "Combatant scroll", ["ATTACK", "RANGED", "PRAYER"]), false);
});
