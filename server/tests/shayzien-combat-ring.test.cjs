// Run after `yarn build`: node --test tests/shayzien-combat-ring.test.cjs
// The Shayzien combat ring through the real Talk-to, dialogue runtime, NPC death and drops
// (rsprox 101580; docs/shayzien-combat-ring.md).
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { ItemOnGroundManager } = require("../dist/game/entity/impl/grounditem/ItemOnGroundManager");
const { CombatFactory } = require("../dist/game/content/combat/CombatFactory");

const CHALLENGE = [0, 6507, 6508, 6760, 6761, 6763];
const COMBAT = [0, 6905, 6907, 6909, 6911, 6913];
const CHALLENGE_VARBIT = 4904;
/** The five pieces of a tier: 13357-13361 for tier 1, and so on. */
const setOf = (tier) => [0, 1, 2, 3, 4].map((piece) => 13357 + (tier - 1) * 5 + piece);
const FIRST_FIGHT = ["Okay, I reckon I can take you.", "I understand. Let's fight."];
const DUPLICATES = "Let's fight again - I don't mind duplicates.";
const LOW_DEFENCE = /Get a Defence level of 20 first\.$/;
let core, api, nextIndex = 9700;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  api = PM.createApi("ShayzienCombatRingTest");
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function fixture(t, { defence = 20, at = [1543, 3623] } = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true,
    send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(nextIndex++);
  player.setUsername(`ring${nextIndex}`);
  player.setRegistered(true);
  player.needsPlacement = false;
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(...at, 0));
  const skills = player.getSkillManager();
  skills.setMaxLevel(core.Skill.DEFENCE, defence);
  skills.setMaxLevel(core.Skill.HITPOINTS, 99);
  skills.setCurrentLevel(core.Skill.HITPOINTS, 99, false);
  const connection = new ClientConnection(channel);
  connection.player = player;
  const f = { player, connection };
  t.after(() => {
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    player.closeInterruptibleInterfaces();
    player.setRegistered(false);
    core.TaskManager.cancelTasks(player.getIndex());
  });
  return f;
}

const give = (f, ids) => { for (const id of ids) f.player.getInventory().adds(id, 1); };
const varbit = (f) => (f.player.getPacketSender().getVarp(1319) >> 15) & 7;
/** A soldier who died waits in the removal queue for the world cycle, which these tests do not run. */
const removed = (npc) => !npc.isRegistered() || core.World.getRemoveNPCQueue().includes(npc);
const soldiers = (f) => [...core.World.getNpcs()].filter((npc) => npc?.getOwner?.() === f.player && !removed(npc));
const soldier = (f) => soldiers(f)[0];
const options = (f) => core.MultiChatboxPrompt.getPending(f.player)?.options ?? [];
const tick = (count = 1) => { for (let i = 0; i < count; i++) core.TaskManager.process(); };

async function resume(f, choice) {
  const group = f.player.getPacketSender().getChatboxGroupId();
  const widgetId = choice == null ? (group << 16) | ([231, 217].includes(group) ? 5 : 0) : core.OptionDialogue.OPTIONS_WIDGET_ID;
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId, childIndex: choice ?? -1 }]);
  f.connection.processTurnPackets();
}

async function readLines(f) {
  const lines = [];
  for (let i = 0; i < 15 && f.player.getDialogueManager().getCurrent() && !options(f).length; i++) {
    lines.push(f.player.getDialogueManager().getCurrent().getText?.());
    await resume(f);
  }
  return lines;
}

async function talk(f, tier) {
  const npcId = CHALLENGE[tier];
  const npc = core.NPC.create(npcId, f.player.getLocation().clone());
  PM.emitNpcInteraction({ player: f.player, npc, npcId, action: "Talk-to", clickType: 1, handled: false });
  return readLines(f);
}

async function choose(f, text) {
  const index = options(f).indexOf(text);
  assert.ok(index >= 0, `menu offers "${text}" (got ${JSON.stringify(options(f))})`);
  await resume(f, index + 1);
  return readLines(f);
}

async function challenge(f, tier, choices) {
  const lines = await talk(f, tier);
  for (const choice of choices) lines.push(...await choose(f, choice));
  return lines;
}

/** The last hit is the player's; ticks run until the soldier has gone. */
function beat(f, t) {
  const npc = soldier(f), dropped = [], said = [];
  const register = t.mock.method(ItemOnGroundManager, "registerLocation", (player, item, location) => {
    dropped.push([item.getId(), item.getAmount(), location.getX(), location.getY()]);
    assert.equal(player, f.player);
  });
  const shout = t.mock.method(npc, "forceChat", (text) => said.push(text));
  npc.getCombat().addDamage(f.player, npc.getHitpoints());
  npc.setHitpoints(0);
  tick(6);
  register.mock.restore();
  shout.mock.restore();
  return { dropped, said, at: [npc.getLocation().getX(), npc.getLocation().getY()] };
}

test("below 20 Defence every soldier refuses, whatever armour is owned", async (t) => {
  const f = fixture(t, { defence: 19 });
  give(f, setOf(4));
  for (const tier of [1, 5]) {
    const lines = await talk(f, tier);
    assert.equal(lines.length, 1);
    assert.match(lines[0], LOW_DEFENCE);
    assert.deepEqual(options(f), []);
  }
});

test("a higher tier wants the whole set below it, and only that one", async (t) => {
  const f = fixture(t);
  give(f, setOf(1).slice(1));
  assert.deepEqual(await talk(f, 2), ["If you're hoping to fight me for a piece of my armour, you've got to own a full set of the tier 1 armour first. Try fighting my subordinate."]);
  give(f, setOf(1).slice(0, 1));
  assert.match((await talk(f, 2))[0], /^Fancy a fight\?/);
  f.player.closeInterruptibleInterfaces();
  assert.match((await talk(f, 3))[0], /full set of the tier 2 armour first/);
});

test("worn, banked and armour-case pieces count towards the set", async (t) => {
  const f = fixture(t);
  const [gloves, boots, helm, greaves, body] = setOf(1);
  give(f, [gloves, boots]);
  f.player.getEquipment().setItem(core.Equipment.HEAD_SLOT, new core.Item(helm, 1));
  f.player.getBank(0).adds(greaves, 1);
  assert.match((await talk(f, 2))[0], /full set of the tier 1 armour first/);
  f.player.setAttribute("construction:house", { rooms: [[[{ furnitureByLocation: { a: { hotspotKey: "ARMOUR_CASE", storage: { [body]: 1 } } } }]]] });
  const answer = (await talk(f, 2))[0];
  assert.match(answer, /^Fancy a fight\?/);
});

test("the duel starts with \"To the arena!\": the varbit hides the soldier and his fighting form stands in the ring", async (t) => {
  const f = fixture(t);
  const hints = t.mock.method(f.player.getPacketSender(), "sendEntityHint");
  const lines = await challenge(f, 1, [FIRST_FIGHT[0]]);
  assert.equal(soldier(f), undefined, "nothing before the player agrees");
  lines.push(...await choose(f, FIRST_FIGHT[1]));
  assert.equal(lines[0], "Hello. Do you fancy a fight? It's just a bit of fun, so I can practice melee combat. I'll give you a piece of my armour if you win.");
  assert.equal(lines.at(-1), "To the arena!");
  const npc = soldier(f);
  assert.equal(npc.getId(), COMBAT[1]);
  assert.equal(varbit(f), 1);
  assert.equal(hints.mock.calls.at(-1).arguments[0], npc);
  const { x, y } = { x: npc.getLocation().getX(), y: npc.getLocation().getY() };
  assert.ok(x >= 1541 && x <= 1545 && y >= 3621 && y <= 3625, `${x},${y}`);
  assert.deepEqual(await talk(f, 3), ["Focus on your fight!"]);
  assert.equal(soldiers(f).length, 1);
});

test("five wins give the tier's five pieces, then duplicates one at a time", async (t) => {
  for (const tier of [1, 5]) {
    const f = fixture(t);
    if (tier > 1) give(f, setOf(tier - 1));
    const won = [];
    for (let win = 0; win < 5; win++) {
      const choices = win === 0 && tier === 1 ? FIRST_FIGHT : ["Sure, let's fight."];
      const lines = await challenge(f, tier, choices);
      if (win > 0) assert.match(lines[0], /^Fancy another fight\?/);
      assert.equal(varbit(f), tier);
      const { dropped, said, at } = beat(f, t);
      assert.deepEqual(said, ["You win!"]);
      assert.equal(dropped.length, 1, `one piece a win: ${JSON.stringify(dropped)}`);
      assert.deepEqual(dropped[0].slice(1), [1, ...at]);
      assert.equal(varbit(f), 0);
      assert.equal(soldier(f), undefined);
      won.push(dropped[0][0]);
      give(f, [dropped[0][0]]);
    }
    assert.deepEqual([...won].sort(), setOf(tier));
    const lines = await challenge(f, tier, [DUPLICATES]);
    assert.equal(lines[0], "Don't you already have a set of my armour?");
    const { dropped } = beat(f, t);
    assert.equal(dropped.length, 1);
    assert.ok(setOf(tier).includes(dropped[0][0]));
  }
});

test("running out of the ring ends the duel without a reward", async (t) => {
  const f = fixture(t);
  await challenge(f, 1, FIRST_FIGHT);
  const npc = soldier(f);
  f.player.setLocation(new core.Location(1549, 3622, 0));
  tick(2);
  assert.equal(soldier(f), npc, "still inside the palisade");
  f.player.setLocation(new core.Location(1550, 3622, 0));
  tick(2);
  assert.equal(soldier(f), undefined);
  assert.ok(removed(npc));
  assert.equal(varbit(f), 0);
  assert.match((await talk(f, 1))[0], /^Hello\. Do you fancy a fight\?/);
});

test("a duel accepted from outside the palisade waits for the player to step in", async (t) => {
  const f = fixture(t, { at: [1536, 3623] });
  await challenge(f, 1, FIRST_FIGHT);
  tick(5);
  assert.ok(soldier(f));
  f.player.setLocation(new core.Location(1540, 3623, 0));
  tick(2);
  f.player.setLocation(new core.Location(1536, 3623, 0));
  tick(2);
  assert.equal(soldier(f), undefined);
});

test("death and logout end the duel", async (t) => {
  for (const end of [(player) => PM.emitCustomEvent("player:died", { player, killer: null }), (player) => PM.emitPlayerLogout({ player, username: player.getUsername() })]) {
    const f = fixture(t);
    await challenge(f, 1, FIRST_FIGHT);
    const npc = soldier(f);
    end(f.player);
    assert.ok(removed(npc));
    assert.equal(varbit(f), 0);
  }
});

test("leaving while the soldier falls still drops the piece he lost", async (t) => {
  const f = fixture(t);
  await challenge(f, 1, FIRST_FIGHT);
  const npc = soldier(f), dropped = [];
  t.mock.method(ItemOnGroundManager, "registerLocation", (_player, item) => dropped.push(item.getId()));
  npc.getCombat().addDamage(f.player, 50);
  npc.setHitpoints(0);
  f.player.setLocation(new core.Location(1556, 3622, 0));
  tick(6);
  assert.equal(dropped.length, 1);
  assert.equal(varbit(f), 0);
});

test("requirements lost while the menu was open stop the duel", async (t) => {
  const f = fixture(t);
  give(f, setOf(1));
  await talk(f, 2);
  f.player.getInventory().deleteNumber(setOf(1)[0], 1);
  await choose(f, "Sure, let's fight.");
  assert.equal(soldier(f), undefined);
  assert.equal(varbit(f), 0);
});

test("only melee works on the soldier, only for his challenger", async (t) => {
  const f = fixture(t), other = fixture(t);
  await challenge(f, 1, FIRST_FIGHT);
  const npc = soldier(f);
  const { MELEE, RANGED, MAGIC } = core.CombatType;
  const decide = (type) => PM.emitCanAttackDecision(f.player, npc, { type: () => type });
  for (const type of [RANGED, MAGIC]) {
    assert.deepEqual([decide(type).allow, decide(type).message], [false, "You can only use melee in the combat ring."]);
  }
  assert.notEqual(decide(MELEE).allow, false);
  assert.equal(CombatFactory.validTarget(f.player, npc), true);
  assert.equal(CombatFactory.validTarget(other.player, npc), false);
});

test("the challenger's dwarf cannon leaves the soldier alone, and still shoots anything else", async (t) => {
  const Cannon = require("../plugins/items/dwarfcannon/Common.DwarfCannon");
  const Firing = require("../plugins/items/dwarfcannon/Firing.DwarfCannon");
  t.mock.method(Cannon, "sendVars", () => {});
  t.mock.method(Cannon, "save", () => {});
  const f = fixture(t), messages = [];
  await challenge(f, 1, FIRST_FIGHT);
  f.player.sendMessage = (message) => messages.push(message);
  const npc = soldier(f), full = npc.getHitpoints();
  const cannon = { granite: 0, steel: 1000, direction: 0, centre: new core.Location(1540, 3623, 0) };
  const fire = (target) => {
    for (let shot = 0; shot < 30; shot++) {
      if (Firing.canTarget(f.player, target)) Firing.shoot(cannon, f.player, target);
      core.World.process();
    }
  };
  fire(npc);
  assert.equal(cannon.steel, 1000, "no ball fired at him");
  assert.equal(npc.getHitpoints(), full);
  assert.equal(soldier(f), npc);
  assert.equal(varbit(f), 1);
  assert.deepEqual(messages, [], "refused quietly");
  const rat = api.spawnNpc({ id: core.NpcIdentifiers.GIANT_RAT, x: 1543, y: 3624, z: 0, owner: f.player, wanderRadius: 0 });
  fire(rat);
  assert.ok(cannon.steel < 1000, "the same cannon shoots a giant rat there");
});

test("a refused spell does not turn the next Attack into the same spell", async (t) => {
  const f = fixture(t);
  await challenge(f, 1, FIRST_FIGHT);
  const npc = soldier(f), combat = f.player.getCombat();
  f.player.setLocation(new core.Location(npc.getLocation().getX() + 1, npc.getLocation().getY(), 0));
  const messages = [];
  f.player.sendMessage = (message) => messages.push(message);
  const { CombatSpells } = require("../dist/game/content/combat/magic/CombatSpells");
  combat.castSpellOn(npc, CombatSpells.WIND_STRIKE.getSpell());
  combat.preMovementProcess();
  combat.postMovementProcess();
  assert.ok(messages.includes("You can only use melee in the combat ring."), JSON.stringify(messages));
  assert.equal(combat.getCastSpell(), null);
});
