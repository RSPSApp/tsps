// Run after `yarn build`: node --test tests/set-skill-level.test.cjs
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { MOBILE_CLIENT_ATTRIBUTE } = require("../dist/net/protocol/ClientProtocol");
const { Skill } = require("../dist/game/model/Skill");
const Presets = require("../plugins/modes/pvp/Presets.PvpMode");

Presets.register({
  persistAttribute() {},
  registerCustomInterface() {},
  onCanBankItem() {},
  onInterfaceActionButton() {},
});

const STATS = 320;
const TOGGLE_XP = 1;
const VIEW_GUIDE = 2;
const SET_LEVEL = 3;
/** The cache's stat events (ops 1 and 2) with op 3's. */
const STAT_EVENTS = 0b1110;
const WELCOME_PLAY_BUTTON = (378 << 16) | 72;
const COMBAT_STATS = [1, 2, 3, 4, 5, 6, 9];

const hooks = { click: null, login: null, buttons: new Map(), events: new Map() };
require("../plugins/interface/SetSkillLevel.plugin").register({
  core: { CacheDefinitions, MOBILE_CLIENT_ATTRIBUTE },
  onInterfaceActionClick: (handler) => { hooks.click = handler; },
  onPlayerLogin: (handler) => { hooks.login = handler; },
  onInterfaceActionButton: (uid, handler) => hooks.buttons.set(uid, handler),
  onCustomEvent: (name, handler) => hooks.events.set(name, handler),
});

// The stats' names come from cache enum 108, as script 393 reads them.
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
});

function player({ rights = 0, gear = [], mobile = false, varbits = {} } = {}) {
  let enteredAmount = null;
  const state = { prompts: [], messages: [], levels: [], ops: new Map(), flags: new Map() };
  return {
    ...state,
    getRights: () => ({ getId: () => rights }),
    getAttribute: (key) => (key === MOBILE_CLIENT_ATTRIBUTE && mobile ? true : undefined),
    sendMessage: (message) => state.messages.push(message),
    getPacketSender: () => ({
      sendInterfaceRemoval() {},
      sendEnterAmountPrompt: (title) => state.prompts.push(title),
      sendInterfaceActions: (uid, actions) => state.ops.set(uid, actions),
      sendInterfaceFlags: (uid, flags) => state.flags.set(uid, flags),
      getVarbit: (id) => varbits[id] ?? 0,
    }),
    setEnteredAmountAction: (action) => { enteredAmount = action; },
    getEnteredAmountAction: () => enteredAmount,
    getEquipment: () => ({ getItems: () => gear }),
    getCombat: () => ({ getTarget: () => null, getAttacker: () => null }),
    getLocation: () => undefined,
    busy: () => false,
    getSkillManager: () => ({ setLevel: (skill, level) => state.levels.push([skill, level]) }),
  };
}

/** A Skills tab stat's op (Set level unless given). */
function click(account, childId, op = SET_LEVEL, groupId = STATS) {
  const event = { player: account, buttonId: (groupId << 16) | childId, groupId, childId, action: op, handled: false };
  hooks.click(event);
  return event;
}

/** Lets the login and play-button hooks' queued sends run. */
const settle = () => new Promise((resolve) => setImmediate(resolve));

const stat = (childId) => (STATS << 16) | childId;

const nonCombatSkills = [
  [7, Skill.RUNECRAFTING], [8, Skill.CONSTRUCTION], [10, Skill.AGILITY],
  [11, Skill.HERBLORE], [12, Skill.THIEVING], [13, Skill.CRAFTING],
  [14, Skill.FLETCHING], [15, Skill.SLAYER], [16, Skill.HUNTER],
  [17, Skill.MINING], [18, Skill.SMITHING], [19, Skill.FISHING],
  [20, Skill.COOKING], [21, Skill.FIREMAKING], [22, Skill.WOODCUTTING],
  [23, Skill.FARMING], [24, Skill.SAILING],
];

test("View guide stays the left click: SetSkillLevel never takes ops 1 or 2, on preset worlds too", () => {
  assert.equal(Presets.isEnabled(), true);
  for (const rights of [0, 4]) {
    for (const childId of [1, 9, 20]) {
      for (const op of [TOGGLE_XP, VIEW_GUIDE]) {
        const account = player({ rights });
        assert.equal(click(account, childId, op).handled, false);
        assert.deepEqual(account.prompts, []);
        assert.deepEqual(account.messages, []);
      }
    }
  }
});

test("a regular player gets Set level on the combat stats, after the cache's own ops", async () => {
  const regular = player();
  hooks.login({ player: regular });
  assert.equal(regular.ops.size, 0, "sent after the login's gameframe, not before");
  await settle();

  assert.deepEqual([...regular.ops.keys()].sort((a, b) => a - b), COMBAT_STATS.map(stat));
  assert.deepEqual(regular.ops.get(stat(1)),
    ["", "View <col=ff981f>Attack</col> guide", "Set <col=ff981f>Attack</col> level"]);
  assert.deepEqual(regular.ops.get(stat(9)),
    ["", "View <col=ff981f>Hitpoints</col> guide", "Set <col=ff981f>Hitpoints</col> level"]);
  for (const childId of COMBAT_STATS) assert.equal(regular.flags.get(stat(childId)), STAT_EVENTS);
});

test("a developer gets Set level on every stat, named as the cache names it", async () => {
  const developer = player({ rights: 4 });
  hooks.login({ player: developer });
  await settle();

  assert.equal(developer.ops.size, 24);
  assert.deepEqual(developer.ops.get(stat(7)),
    ["", "View <col=ff981f>Runecraft</col> guide", "Set <col=ff981f>Runecraft</col> level"]);
  assert.deepEqual(developer.ops.get(stat(24)),
    ["", "View <col=ff981f>Sailing</col> guide", "Set <col=ff981f>Sailing</col> level"]);
  assert.equal(developer.flags.get(stat(20)), STAT_EVENTS);
});

test("op 1 keeps the cache's Toggle XP where script 393 shows it: mobile, or osm_simulate", async () => {
  const osmSimulate = CacheDefinitions.getVarbitId("osm_simulate");
  assert.equal(osmSimulate, 6352);
  for (const account of [player({ mobile: true }), player({ varbits: { [osmSimulate]: 1 } })]) {
    hooks.login({ player: account });
    await settle();
    assert.deepEqual(account.ops.get(stat(2)), [
      "Toggle <col=ff981f>Strength</col> XP",
      "View <col=ff981f>Strength</col> guide",
      "Set <col=ff981f>Strength</col> level",
    ]);
  }
});

test("the option is sent again after the Welcome Screen, a remounted Skills tab and a Skills tab click", async () => {
  const regular = player();
  assert.equal(hooks.buttons.get(WELCOME_PLAY_BUTTON)({ player: regular }), false, "the play button still plays");
  await settle();
  assert.equal(regular.ops.size, COMBAT_STATS.length);

  const remounted = player();
  hooks.events.get("gameframe:tab-mounted")({ player: remounted, group: 216 });
  await settle();
  assert.equal(remounted.ops.size, 0, "another tab's remount leaves the stats alone");
  hooks.events.get("gameframe:tab-mounted")({ player: remounted, group: STATS });
  await settle();
  assert.equal(remounted.ops.size, COMBAT_STATS.length);

  // The Skills tab button on each gameframe: script 393 may have run again since.
  for (const [groupId, childId] of [[161, 60], [548, 65], [164, 53]]) {
    const opened = player();
    const event = click(opened, childId, 1, groupId);
    assert.equal(event.handled, false, "the tab still opens");
    assert.equal(opened.ops.size, COMBAT_STATS.length);
  }
});

test("Set level prompts for a regular player's combat stat", () => {
  const regular = player();
  const event = click(regular, 1);

  assert.equal(event.handled, true);
  assert.deepEqual(regular.prompts, ["Set Attack Level (1-99)"]);
  assert.deepEqual(regular.messages, []);

  regular.getEnteredAmountAction().execute(99);
  assert.deepEqual(regular.levels, [[Skill.ATTACK, 99]]);
});

test("hitpoints uses the 10-99 range", () => {
  const regular = player();
  click(regular, 9);
  assert.deepEqual(regular.prompts, ["Set Hitpoints Level (10-99)"]);

  regular.getEnteredAmountAction().execute(5);
  assert.deepEqual(regular.levels, []);
  assert.deepEqual(regular.messages, ["Invalid level. Please enter a level from 10 to 99."]);
});

test("only developers can set non-combat skills, and only with presets on", (t) => {
  for (const enabled of [true, false]) {
    t.mock.method(Presets, "isEnabled", () => enabled);
    for (const rights of [0, 1, 2, 3, 4]) {
      for (const [childId, skill] of nonCombatSkills) {
        const account = player({ rights });
        // A stale option (rank lowered since it was sent) says why; with presets off it is ignored.
        assert.equal(click(account, childId).handled, enabled);
        if (enabled && rights === 4) {
          assert.deepEqual(account.prompts, [`Set ${skill.getName()} Level (1-99)`]);
          account.getEnteredAmountAction().execute(99);
          assert.deepEqual(account.levels, [[skill, 99]]);
        } else {
          assert.deepEqual(account.prompts, []);
          assert.equal(account.getEnteredAmountAction(), null);
          assert.deepEqual(account.levels, []);
          assert.deepEqual(account.messages, enabled ? ["Only Developers can set non-combat skill levels."] : []);
        }
      }
    }
    t.mock.restoreAll();
  }
});

test("a pending skilling prompt cannot outlive developer permission", () => {
  const developer = player({ rights: 4 });
  click(developer, 8);
  developer.getRights = () => ({ getId: () => 3 });
  developer.getEnteredAmountAction().execute(99);
  assert.deepEqual(developer.levels, []);
  assert.deepEqual(developer.messages, ["Only Developers can set non-combat skill levels."]);
});

test("developer skilling levels stay within 1-99 and ignore non-skill buttons", () => {
  const developer = player({ rights: 4 });
  click(developer, 8);
  for (const level of [0, -1, 100, 1.5, NaN, Infinity]) {
    developer.getEnteredAmountAction().execute(level);
  }
  assert.deepEqual(developer.levels, []);
  developer.getEnteredAmountAction().execute(1);
  assert.deepEqual(developer.levels, [[Skill.CONSTRUCTION, 1]]);
  for (const childId of [0, 25, -1]) {
    assert.equal(click(developer, childId).handled, false);
  }
  // Component 24 is Sailing, the skills tab's 24th skill.
  assert.equal(click(developer, 24).handled, true);
  developer.getEnteredAmountAction().execute(50);
  assert.deepEqual(developer.levels.at(-1), [Skill.SAILING, 50]);
  assert.equal(click(developer, 1, SET_LEVEL, 321).handled, false, "another interface's op 3");
});

test("with presets off nothing is offered or handled, and an open prompt rechecks presets", async (t) => {
  const regular = player();
  click(regular, 1);
  t.mock.method(Presets, "isEnabled", () => false);
  regular.getEnteredAmountAction().execute(99);
  assert.deepEqual(regular.levels, []);
  assert.deepEqual(regular.messages, ["Setting skill levels requires enabled presets."]);
  for (const rights of [0, 4]) {
    const account = player({ rights });
    hooks.login({ player: account });
    await settle();
    click(account, 60, 1, 161);
    assert.equal(account.ops.size, 0);
    assert.equal(account.flags.size, 0);
    assert.equal(click(account, 1).handled, false);
    assert.deepEqual(account.prompts, []);
    assert.deepEqual(account.messages, []);
  }
});

test("gear blocks a regular player but not a developer", () => {
  const geared = player({ gear: [{ getId: () => 4151 }] });
  click(geared, 1);
  assert.deepEqual(geared.prompts, []);
  assert.deepEqual(geared.messages, ["You must remove all of your gear to set stats."]);

  const developer = player({ rights: 4, gear: [{ getId: () => 4151 }] });
  const event = click(developer, 1);
  assert.equal(event.handled, true);
  assert.deepEqual(developer.prompts, ["Set Attack Level (1-99)"]);
});
