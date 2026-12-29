// Run after `yarn build`: node --test tests/sorceress-s-garden.test.cjs
const assert = require("node:assert/strict");
const { test, beforeEach } = require("node:test");
const freeToAct = require("./free-to-act.cjs");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { PluginManager } = require("../dist/plugins/PluginManager");
const plugin = require("../plugins/minigames/SorceresssGarden.plugin");

const core = PluginManager.getCoreApi();
const { SEASONS } = require("../plugins/minigames/sorceressgarden/Gardens.SorceresssGarden");
plugin._test.setCore(core);

const WINTER_FRUIT = 10847;
const WINTER_JUICE = 10851;
const WINTER_TREE = 13407;
const SPRING_TREE = 13405;
const SUMMER_GATE = 11987;
const FOUNTAIN = 12941;
const PESTLE = 233;
const BEER_GLASS = 1919;

let questComplete = true;
const petRolls = [];
const picked = [];
/** Whether the follower the fake Pets plugin answers with is a one-off pet; null for no follower. */
let oneOff = null;
plugin._test.setApi({
  emitCustomEvent(name, request) {
    if (name === "quest:is-complete") request.complete = questComplete;
    if (name === "pets:current" && oneOff !== null) Object.assign(request, { pet: {}, oneOff });
    if (name === "pets:skilling-roll") petRolls.push(request);
    if (name === "sorceress-garden:picked") picked.push(request);
  },
  // The Apprentice's cast is delayed; here it lands at once.
  getTaskManager: () => ({ submit: (task) => task.execute() }),
});

beforeEach(() => {
  questComplete = true;
  picked.length = 0;
});

function player({ level = 99, items = {}, name = "tester" } = {}) {
  const attributes = new Map();
  const inventory = new Map(Object.entries(items).map(([id, amount]) => [Number(id), amount]));
  const p = {
    messages: [],
    sounds: [],
    anims: [],
    tile: new core.Location(3321, 3139, 0),
    xp: [],
    moves: [],
    builder: null,
    inventory,
    getInventory: () => ({
      getAmount: (id) => inventory.get(id) ?? 0,
      contains: (id) => (inventory.get(id) ?? 0) > 0,
      delete: (id, amount) => inventory.set(id, (inventory.get(id) ?? 0) - amount),
      adds: (id, amount) => inventory.set(id, (inventory.get(id) ?? 0) + amount),
      add: (item) => inventory.set(item.getId(), (inventory.get(item.getId()) ?? 0) + item.getAmount()),
      getAddableAmount: (item) => item.getAmount(),
      refreshItems: () => {},
    }),
    getSkillManager: () => ({
      getCurrentLevel: () => level,
      addExperiences: (skill, amount) => p.xp.push([skill, amount]),
      canGainExperience: () => !p.xpLocked,
    }),
    getDialogueManager: () => ({
      startDialogues: (builder) => {
        p.builder = builder;
      },
    }),
    getPacketSender() {
      const sender = new Proxy({ sendSoundEffect: (id) => p.sounds.push(id) }, { get: (target, key) => target[key] ?? (() => sender) });
      return sender;
    },
    sendMessage: (message) => p.messages.push(message),
    moveTo: (location) => p.moves.push(location),
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    getUsername: () => name,
    isRegistered: () => true,
    getLocation: () => p.tile,
    performAnimation: (anim) => p.anims.push(anim?.getId?.() ?? anim),
    getMovementQueue: () => ({ reset() {}, setBlockMovement() {} }),
    performGraphic: () => {},
  };
  return freeToAct(p);
}

const xpOf = (p, skill) => p.xp.filter(([id]) => id === skill).reduce((sum, [, amount]) => sum + amount, 0);
const dialogueText = (p) => [...(p.builder?.getDialogues().values() ?? [])]
  .map((entry) => entry.getText?.())
  .filter(Boolean)
  .join("\n");

test("the seasonal XP, fruit and level tables match the Wiki", () => {
  const expected = {
    winter: { farmingXp: 30, handInXp: 350, fruits: 5, level: 1, treeId: WINTER_TREE },
    spring: { farmingXp: 40, handInXp: 1350, fruits: 4, level: 25, treeId: SPRING_TREE },
    autumn: { farmingXp: 50, handInXp: 2350, fruits: 3, level: 45, treeId: 13406 },
    summer: { farmingXp: 60, handInXp: 3000, fruits: 2, level: 65, treeId: 12943 },
  };
  for (const [key, table] of Object.entries(expected)) {
    const season = plugin._test.SEASONS[key];
    assert.equal(season.farmingXp, table.farmingXp);
    assert.equal(season.handInXp, table.handInXp);
    assert.equal(season.fruits, table.fruits);
    assert.equal(season.level, table.level);
    assert.equal(plugin._test.seasonForTree(table.treeId).key, key);
  }
  assert.equal(plugin._test.seasonForGate(SUMMER_GATE).key, "summer");
});

test("a garden refuses entry below its current Thieving level", () => {
  const low = player({ level: 64 });
  assert.equal(plugin._test.entryBlocked(low, plugin._test.SEASONS.summer), true);
  assert.match(low.messages[0], /Thieving level of 65/);
  assert.deepEqual(low.moves.map((at) => [at.getX(), at.getY()]), [[2911, 5470]]);

  const boosted = player({ level: 65 });
  assert.equal(plugin._test.entryBlocked(boosted, plugin._test.SEASONS.summer), false);
  assert.equal(boosted.moves.length, 0);

  assert.equal(plugin._test.entryBlocked(player({ level: 1 }), plugin._test.SEASONS.winter), false);
});

test("an elemental sees its own tile and up to three tiles straight ahead", () => {
  const { sees } = plugin._test;
  const clear = () => true;
  const north = [0, 1];
  for (const distance of [1, 2, 3]) assert.equal(sees(10, 10, north, 10, 10 + distance, clear), true);
  assert.equal(sees(10, 10, north, 10, 14, clear), false, "four tiles off");
  assert.equal(sees(10, 10, north, 10, 9, clear), false, "behind");
  assert.equal(sees(10, 10, north, 11, 11, clear), false, "beside the line");
  assert.equal(sees(10, 10, [-1, 1], 8, 12, clear), true, "walking diagonally");
  assert.equal(sees(10, 10, north, 10, 10, () => false), true, "on its tile");
  assert.equal(sees(10, 10, north, 10, 12, () => false), false, "hedge blocks the view");
});

test("a safe pick grants exactly one sq'irk, its Farming XP and sends the player back", () => {
  const p = player();
  const { fruit: fruitTick, teleport: teleportTick } = plugin._test.PICK_TICKS;
  plugin._test.pickFruit({ player: p, objectId: WINTER_TREE });
  // rsprox 227/01863 ticks 3138-3143, counted from the pick animation: sequence 2280 and
  // synth 3407 at once (t3138), the fruit and its XP two ticks on (t3140), the
  // elemental-force line and the teleport out five ticks on (t3143).
  assert.deepEqual(p.anims, [2280]);
  assert.deepEqual(p.sounds, [3407]);
  assert.equal(p.inventory.get(WINTER_FRUIT) ?? 0, 0, "no fruit on the pick tick");
  let elapsed = 0;
  const to = (ticks) => {
    for (; elapsed < ticks; elapsed++) core.TaskManager.process();
  };
  to(fruitTick);
  assert.equal(p.inventory.get(WINTER_FRUIT), 1);
  assert.equal(xpOf(p, core.Skill.FARMING), 30);
  assert.equal(p.moves.length, 0, "not put out yet");
  assert.deepEqual(p.messages, [], "no line yet");
  to(teleportTick);
  assert.equal(xpOf(p, core.Skill.THIEVING), 0);
  assert.deepEqual(p.messages, ["An elemental force emanating from the garden teleports you away."]);
  assert.deepEqual(p.moves.map((at) => [at.getX(), at.getY()]), [[2911, 5470]]);
  // Wiki (Rocky): Sq'irk tree 10,339, rolled on picking a fruit.
  assert.deepEqual(petRolls.filter((r) => r.player === p).map((r) => [r.skill, r.petBase]), [[core.Skill.THIEVING, 10339]]);

  const low = player({ level: 24 });
  plugin._test.pickFruit({ player: low, objectId: SPRING_TREE });
  assert.equal(low.inventory.get(10844) ?? 0, 0);
  assert.equal(low.moves.length, 0);
  assert.match(low.messages[0], /Thieving level of 25/);
});

test("a pick under way is cancelled when the player leaves, is caught, logs out or dies", () => {
  const { teleport: teleportTick } = plugin._test.PICK_TICKS;
  const run = (breakPick) => {
    const p = player();
    plugin._test.pickFruit({ player: p, objectId: WINTER_TREE });
    breakPick(p);
    for (let i = 0; i < teleportTick; i++) core.TaskManager.process();
    return p;
  };
  const left = run((p) => { p.tile = new core.Location(2911, 5470, 0); });
  assert.equal(left.inventory.get(WINTER_FRUIT) ?? 0, 0, "left the tile: no fruit");
  assert.equal(xpOf(left, core.Skill.FARMING), 0);
  assert.deepEqual(left.messages, []);
  assert.equal(left.moves.length, 0);

  const caught = run((p) => { plugin._test.sessions.set(p, {}); });
  plugin._test.sessions.delete(caught);
  assert.equal(caught.inventory.get(WINTER_FRUIT) ?? 0, 0, "caught: no fruit");
  assert.deepEqual(caught.messages, []);
  assert.equal(caught.moves.length, 0);

  // Through the real hooks (registered in registerMaze), with the player looking
  // completely normal again for every later stage.
  const gone = run((p) => { plugin._test.logout({ player: p }); });
  assert.equal(gone.inventory.get(WINTER_FRUIT) ?? 0, 0, "logged out through the logout hook: no fruit");
  assert.equal(gone.moves.length, 0);

  const dead = run((p) => { plugin._test.playerDying({ player: p }); });
  assert.equal(dead.inventory.get(WINTER_FRUIT) ?? 0, 0, "died through the before-death hook: no fruit");
  assert.equal(dead.moves.length, 0);
});

test("an interrupted pick never finishes, even when things look normal again by the time it fires", () => {
  const { teleport: teleportTick } = plugin._test.PICK_TICKS;
  const advance = (from, to) => { for (let i = from; i < to; i++) core.TaskManager.process(); };
  const assertNothing = (p, label) => {
    assert.equal(p.inventory.get(WINTER_FRUIT) ?? 0, 0, `${label}: no fruit`);
    assert.equal(xpOf(p, core.Skill.FARMING), 0, `${label}: no Farming XP`);
    assert.deepEqual(p.messages, [], `${label}: no line`);
    assert.equal(p.moves.length, 0, `${label}: no teleport out`);
  };

  // Leaves the tile for a tick, then stands back on it before the fruit stage fires.
  const left = player();
  const home = left.tile;
  plugin._test.pickFruit({ player: left, objectId: WINTER_TREE });
  left.tile = new core.Location(2911, 5470, 0);
  advance(0, 1);
  left.tile = home;
  advance(1, teleportTick);
  assertNothing(left, "left and returned");

  // Caught for a tick, then the catch is gone again before the fruit stage fires.
  const caught = player();
  plugin._test.pickFruit({ player: caught, objectId: WINTER_TREE });
  plugin._test.sessions.set(caught, {});
  advance(0, 1);
  plugin._test.sessions.delete(caught);
  advance(1, teleportTick);
  assertNothing(caught, "caught and released");

  // Logged out through the real logout hook, then registered again before any stage fires.
  const gone = player();
  plugin._test.pickFruit({ player: gone, objectId: WINTER_TREE });
  gone.isRegistered = () => false;
  plugin._test.logout({ player: gone });
  gone.isRegistered = () => true;
  advance(0, teleportTick);
  assertNothing(gone, "logged out through the hook and back");

  // Death through the real before-death hook, then alive again before any stage fires.
  const died = player();
  plugin._test.pickFruit({ player: died, objectId: WINTER_TREE });
  died.getHitpoints = () => 0;
  plugin._test.playerDying({ player: died });
  died.getHitpoints = () => 99;
  advance(0, teleportTick);
  assertNothing(died, "died through the hook and alive again");

  // A second pick supersedes the first: exactly one fruit, line and put-out.
  const twice = player();
  plugin._test.pickFruit({ player: twice, objectId: WINTER_TREE });
  plugin._test.pickFruit({ player: twice, objectId: WINTER_TREE });
  advance(0, teleportTick);
  assert.equal(twice.inventory.get(WINTER_FRUIT), 1, "only the second pick lands");
  assert.deepEqual(twice.messages, ["An elemental force emanating from the garden teleports you away."]);
  assert.deepEqual(twice.moves.map((at) => [at.getX(), at.getY()]), [[2911, 5470]]);
});

test("an interruption after the commit keeps the fruit, the credit and the normal finish", () => {
  const { fruit: fruitTick, teleport: teleportTick } = plugin._test.PICK_TICKS;
  const advance = (from, to) => { for (let i = from; i < to; i++) core.TaskManager.process(); };
  const committed = (breakAfter) => {
    const p = player();
    plugin._test.pickFruit({ player: p, objectId: WINTER_TREE });
    advance(0, fruitTick);
    assert.equal(p.inventory.get(WINTER_FRUIT), 1, "committed: the fruit has landed");
    breakAfter(p);
    advance(fruitTick, teleportTick);
    return p;
  };

  // Leaves the tile after committing: line, credit and the put-out still happen.
  const left = committed((p) => { p.tile = new core.Location(2911, 5470, 0); });
  assert.deepEqual(left.messages, ["An elemental force emanating from the garden teleports you away."], "left after commit: line kept");
  assert.deepEqual(left.moves.map((at) => [at.getX(), at.getY()]), [[2911, 5470]], "left after commit: still put out");
  assert.deepEqual(picked.filter((r) => r.player === left).map((r) => r.season), ["winter"], "left after commit: credit kept");

  // Logs out after committing: fruit and credit stand; nothing moves an offline player.
  const gone = committed((p) => { p.isRegistered = () => false; plugin._test.logout({ player: p }); });
  assert.equal(gone.inventory.get(WINTER_FRUIT), 1);
  assert.deepEqual(picked.filter((r) => r.player === gone).map((r) => r.season), ["winter"], "logged out after commit: credit kept");
  assert.equal(gone.moves.length, 0, "logged out after commit: not moved");
  assert.deepEqual(gone.messages, [], "logged out after commit: no line to send");

  // Dies after committing: same as logout for the finish stage.
  const died = committed((p) => { plugin._test.playerDying({ player: p }); });
  assert.equal(died.inventory.get(WINTER_FRUIT), 1);
  assert.deepEqual(picked.filter((r) => r.player === died).map((r) => r.season), ["winter"], "died after commit: credit kept");
  assert.deepEqual(died.messages, ["An elemental force emanating from the garden teleports you away."]);
  assert.deepEqual(died.moves.map((at) => [at.getX(), at.getY()]), [[2911, 5470]], "died after commit: still put out");

  // Caught after committing: fruit and credit stand, but the catch handles the exit —
  // no pick line and no second teleport to the central garden.
  const caught = committed((p) => { plugin._test.sessions.set(p, {}); });
  plugin._test.sessions.delete(caught);
  assert.equal(caught.inventory.get(WINTER_FRUIT), 1);
  assert.deepEqual(picked.filter((r) => r.player === caught).map((r) => r.season), ["winter"], "caught after commit: credit kept");
  assert.deepEqual(caught.messages, [], "caught after commit: the catch owns the exit, no pick line");
  assert.equal(caught.moves.length, 0, "caught after commit: no pick put-out");
});

test("brewing consumes the season's fruit and a beer glass, once", () => {
  const winter = player({ items: { [WINTER_FRUIT]: 5, [BEER_GLASS]: 1 } });
  assert.equal(plugin._test.brew({ player: winter, usedItemId: PESTLE, usedWithItemId: WINTER_FRUIT }), true);
  assert.equal(winter.inventory.get(WINTER_JUICE), 1);
  assert.equal(winter.inventory.get(WINTER_FRUIT), 0);
  assert.equal(winter.inventory.get(BEER_GLASS), 0);
  assert.equal(xpOf(winter, core.Skill.COOKING), 5);

  // No fruit left: repeating the interaction cannot duplicate the glass.
  assert.equal(plugin._test.brew({ player: winter, usedItemId: WINTER_FRUIT, usedWithItemId: PESTLE }), true);
  assert.equal(winter.inventory.get(WINTER_JUICE), 1);
  assert.match(dialogueText(winter), /wait until I have enough fruit to make a full glass/);

  const spring = player({ items: { [10844]: 3, [BEER_GLASS]: 1 } });
  plugin._test.brew({ player: spring, usedItemId: PESTLE, usedWithItemId: 10844 });
  assert.equal(spring.inventory.get(10848) ?? 0, 0, "four spring sq'irks are needed");

  const summer = player({ items: { [10845]: 2, [BEER_GLASS]: 1 } });
  plugin._test.brew({ player: summer, usedItemId: 10845, usedWithItemId: PESTLE });
  assert.equal(summer.inventory.get(10849), 1);

  const noGlass = player({ items: { [10845]: 2 } });
  plugin._test.brew({ player: noGlass, usedItemId: PESTLE, usedWithItemId: 10845 });
  assert.equal(noGlass.inventory.get(10849) ?? 0, 0);
  assert.match(noGlass.messages.at(-1), /beer glass/);
});

test("Osman takes every glass carried in one hand-in for their Thieving XP", () => {
  const summer = player({ items: { [10849]: 2, [WINTER_JUICE]: 1 } });
  assert.equal(plugin._test.talkToSpymaster({ player: summer, npcId: 4286 }), true);
  assert.equal(xpOf(summer, core.Skill.THIEVING), 6350);
  assert.equal(summer.inventory.get(10849), 0);
  assert.equal(summer.inventory.get(WINTER_JUICE), 0);
  assert.match(summer.messages[0], /6350 Thieving experience points/);
  assert.equal(plugin._test.talkToSpymaster({ player: summer, npcId: 4286 }), false, "no juice falls through");

  const winter = player({ items: { [WINTER_JUICE]: 1 } });
  plugin._test.talkToSpymaster({ player: winter, npcId: 4286 });
  assert.equal(xpOf(winter, core.Skill.THIEVING), 350);
  assert.match(winter.messages[0], /350 Thieving experience points/);

  // Issue 7941: when the experience can't land, the juice stays.
  const locked = player({ items: { [10849]: 2 } });
  locked.xpLocked = true;
  assert.equal(plugin._test.talkToSpymaster({ player: locked, npcId: 4286 }), true);
  assert.equal(locked.inventory.get(10849), 2);
  assert.equal(xpOf(locked, core.Skill.THIEVING), 0);
  assert.deepEqual(locked.messages, ["You cannot gain experience in that skill right now."]);
});

function apprenticeNpc() {
  return {
    chats: [],
    forceChat(line) { this.chats.push(line); },
    setPositionToFace() {},
    performGraphic() {},
    getLocation: () => new core.Location(3321, 3140, 0),
    getSize: () => 1,
    isRegistered: () => true,
  };
}

test("the apprentice's transcript: variant by past teleports, Osman and follower conditions", () => {
  const t = plugin._test;
  const fresh = player();
  assert.match(t.selectVariant({ player: fresh, npcId: 1808 }), /has-not-been-teleported/);
  fresh.setAttribute(t.TELEPORTED_ATTRIBUTE, true);
  assert.match(t.selectVariant({ player: fresh, npcId: 1808 }), /has-been-teleported/);
  assert.equal(t.selectVariant({ player: fresh, npcId: 1 }), null, "other Apprentices keep theirs");

  questComplete = false;
  const locked = player();
  assert.equal(t.answerCondition({ player: locked, npcId: 1808, text: "If the player has not talked to Osman about the Sorceress's Garden:" }), true);
  assert.equal(t.answerCondition({ player: locked, npcId: 1808, text: "If the player has talked to Osman about the Sorceress's Garden:" }), false);
  questComplete = true;
  assert.equal(t.answerCondition({ player: locked, npcId: 1808, text: "If the player has talked to Osman about the Sorceress's Garden:" }), false,
    "quest completion alone does not count as asking Osman");
  assert.equal(t.answerCondition({ player: locked, npcId: 1808, text: "If the player has not talked to Osman about the Sorceress's Garden:" }), true);
  t.recordOsmanHelp({ player: locked });
  assert.equal(locked.getAttribute(t.OSMAN_HELPED_ATTRIBUTE), true);
  assert.equal(t.answerCondition({ player: locked, npcId: 1808, text: "If the player has talked to Osman about the Sorceress's Garden:" }), true);
  questComplete = false;
  assert.equal(t.answerCondition({ player: locked, npcId: 1808, text: "If the player has talked to Osman about the Sorceress's Garden:" }), false,
    "asking Osman does not bypass the quest requirement");

  const status = { player: locked, asked: false };
  t.osmanHelpStatus(status);
  assert.equal(status.asked, true, "Prince Ali Rescue can query the persisted ask state");

  // A cat or dog is refused; a one-off pet comes along hidden (update of 16 September 2026).
  const followed = player();
  for (const [pet, refused] of [[false, true], [true, false], [null, false]]) {
    oneOff = pet;
    assert.equal(t.answerCondition({ player: followed, npcId: 1808, text: "If the player has a pet following them" }), refused);
    assert.equal(t.answerCondition({ player: followed, npcId: 1808, text: "If the player does not have a pet following them" }), !refused);
  }
});

test("the apprentice casts after her first-visit line and for the returning teleport action", () => {
  const t = plugin._test;
  const first = player();
  const npc = apprenticeNpc();
  const line = { player: first, npc, npcId: 1808, text: "Okay, here goes! Remember, to return, just drink from the fountain." };
  t.handleLine(line);
  assert.equal(first.moves.length, 0, "nothing until the player continues");
  line.after();
  assert.deepEqual(npc.chats, ["Senventior Disthinte Molesko!"], "captured overhead, sic");
  assert.deepEqual(first.moves.map((at) => [at.getX(), at.getY()]), [[2912, 5474]]);
  assert.equal(first.getAttribute(t.TELEPORTED_ATTRIBUTE), true);

  const spell = { player: first, npcId: 1808, text: "Seventior Disthinte Molesko!", skip: false };
  t.handleLine(spell);
  assert.equal(spell.skip, true, "said overhead instead of in the chatbox");

  const again = player();
  const action = { player: again, npc: apprenticeNpc(), npcId: 1808, action: "teleport", handled: false };
  t.handleAction(action);
  assert.equal(action.handled, true);
  assert.deepEqual(again.moves.map((at) => [at.getX(), at.getY()]), [[2912, 5474]]);
});

test("the Teleport option works once she has teleported you, and the fountain goes back home", () => {
  const t = plugin._test;
  const fresh = player();
  t.teleportByApprentice({ player: fresh, npc: apprenticeNpc(), npcId: 1808 });
  assert.match(dialogueText(fresh), /far too busy sweeping/);
  assert.equal(fresh.moves.length, 0);

  const p = player();
  p.setAttribute(t.TELEPORTED_ATTRIBUTE, true);
  p.setAttribute(t.OSMAN_HELPED_ATTRIBUTE, true);
  const npc = apprenticeNpc();
  t.teleportByApprentice({ player: p, npc, npcId: 1808 });
  assert.deepEqual(npc.chats, ["Senventior Disthinte Molesko!"]);
  assert.deepEqual(p.moves.map((at) => [at.getX(), at.getY()]), [[2912, 5474]]);

  const leaver = player();
  t.drinkFromFountain({ player: leaver, objectId: FOUNTAIN });
  assert.deepEqual(leaver.moves.map((at) => [at.getX(), at.getY()]), [[3321, 3141]]);
  assert.equal(t.drinkFromFountain({ player: leaver, objectId: 12940 }), false);
});

test("an existing Apprentice teleport remains unlocked without the new Osman ask flag", () => {
  const t = plugin._test;
  const existingSave = player();
  existingSave.setAttribute(t.TELEPORTED_ATTRIBUTE, true);
  assert.equal(t.isUnlocked(existingSave), true);

  const status = { player: existingSave };
  t.osmanHelpStatus(status);
  assert.equal(status.asked, false);
  assert.equal(status.unlocked, true);

  t.teleportByApprentice({ player: existingSave, npc: apprenticeNpc(), npcId: 1808 });
  assert.deepEqual(existingSave.moves.map((at) => [at.getX(), at.getY()]), [[2912, 5474]]);
});

test("gates check the maze's level before opening", () => {
  const low = player({ level: 64 });
  plugin._test.openGate({ player: low, objectId: SUMMER_GATE });
  assert.match(low.messages[0], /Thieving level of 65/);

  const ready = player({ level: 65 });
  plugin._test.openGate({ player: ready, objectId: SUMMER_GATE });
  assert.deepEqual(ready.messages, [], "the captured entry has no open message");
  assert.equal(plugin._test.openGate({ player: ready, objectId: 12345 }), false);
});

test("the last player out clears the catch and puts the patrol back at its spawn", () => {
  const garden = plugin._test.createGarden(plugin._test.SEASONS.winter);
  const npc = {
    at: new core.Location(2894, 5470, 0),
    getId: () => 5797,
    getLocation: () => npc.at,
    getSpawnPosition: () => new core.Location(2891, 5470, 0),
    moveTo: (location) => {
      npc.at = location;
    },
    setScriptedMovement() {},
    getMovementCoordinator: () => ({ setRadius() {} }),
    getMovementQueue: () => ({ reset() {}, size: () => 0, walkStep() {} }),
  };
  plugin._test.patrolTick(garden, npc);
  assert.deepEqual([npc.at.getX(), npc.at.getY()], [2891, 5470], "taken over at its spawn");
  npc.at = new core.Location(2892, 5470, 0);
  plugin._test.patrolTick(garden, npc);
  const state = garden.patrols.get(npc);
  assert.deepEqual(state.facing, [1, 0]);

  const leaving = player();
  plugin._test.sessions.set(leaving, {});
  garden.postLeave({ isPlayer: () => true, getAsPlayer: () => leaving });

  assert.equal(plugin._test.sessions.has(leaving), false);
  assert.deepEqual([npc.at.getX(), npc.at.getY()], [2891, 5470]);
  assert.equal(state.index, 0);
});

test("a caught player hears the live line and lands outside that maze's gate", () => {
  const caught = { winter: [2905, 5470], spring: [2918, 5473], autumn: [2913, 5465], summer: [2910, 5478] };
  const { message, teleport, close } = plugin._test.CAUGHT_TICKS;
  for (const [key, landing] of Object.entries(caught)) {
    const p = player();
    const npc = {
      getLocation: () => new core.Location(3321, 3141, 0),
      getMovementQueue: () => ({ reset() {} }),
      setPositionToFace() {},
      performAnimation() {},
    };
    plugin._test.catchPlayer(p, npc, plugin._test.SEASONS[key]);
    // One tick to the cast, then the recorded ticks from it.
    let elapsed = 0;
    const to = (ticks) => {
      for (; elapsed < ticks; elapsed++) core.TaskManager.process();
    };
    to(message);
    assert.deepEqual(p.messages, [], `${key}: not yet`);
    to(1 + message);
    assert.deepEqual(p.messages, ["You've been spotted by an elemental and teleported out of its garden."]);
    to(teleport);
    assert.equal(p.moves.length, 0, `${key}: not yet`);
    to(1 + teleport);
    assert.deepEqual(p.moves.map((at) => [at.getX(), at.getY()]), [landing], key);
    to(1 + close);
  }
});
