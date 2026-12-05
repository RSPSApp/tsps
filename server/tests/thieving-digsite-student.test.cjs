// Run after `yarn build`: node --test tests/thieving-digsite-student.test.cjs
// Pickpocketing the Digsite's female student (plugins/skills/data/pickpocketing.json, target "student").
// Real engine: every plugin loaded, a real Player and NPC, the Pickpocket option through PluginManager's NPC
// interaction dispatch, tick by tick. No client ran.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { NPC } = require("../dist/game/entity/impl/npc/NPC");
const { PlayerSession } = require("../dist/net/PlayerSession");

const TEDDY = 673;
const TEDDY_VARBIT = 2559;
const TILE = [3361, 3420, 0];

let core;
let next = 9700;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

/**
 * A player beside the student, The Dig Site at `stage` (9 is complete). `log` collects, per tick, the chat lines,
 * message boxes, animations, sounds, loot tracker entries and the teddy varbit it gets.
 */
function actor(t, stage) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("digqa" + p.getIndex());
  p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  p.setAttribute("quest.the_dig_site.stage", stage);
  p.getSkillManager().setCurrentLevel(core.Skill.THIEVING, 25, false).setMaxLevels(core.Skill.THIEVING, 25, false);
  p.setLocation(new core.Location(TILE[0], TILE[1] + 1, TILE[2]));
  p.needsPlacement = false;
  for (let slot = 0; slot < 28; slot++) p.getInventory().setItem(slot, new core.Item(-1, 0));
  const f = { p, log: [], clock: 0 };
  const note = (entry) => f.log.push(`${f.clock} ${entry}`);
  const sender = p.getPacketSender();
  t.mock.method(sender, "sendMessage", (text) => { note(`game: ${text}`); return sender; });
  t.mock.method(sender, "sendTypedMessage", (type, text) => {
    note(`${type === core.ChatType.SPAM ? "spam" : type === core.ChatType.MESBOX ? "mesbox" : type}: ${text}`);
    return sender;
  });
  const varbit = sender.sendVarbit.bind(sender);
  t.mock.method(sender, "sendVarbit", (id, value) => { if (id === TEDDY_VARBIT) note(`varbit ${id} = ${value}`); return varbit(id, value); });
  const animate = p.performAnimation.bind(p);
  t.mock.method(p, "performAnimation", (animation) => { note(`anim ${animation.getId()}`); return animate(animation); });
  t.mock.method(core.Sounds, "sendSound", (player, sound) => { if (player === p) note(`sound ${sound.getId?.() ?? sound}`); });
  const emit = PM.emitCustomEvent.bind(PM);
  t.mock.method(PM, "emitCustomEvent", (name, payload) => {
    if (name === "loot-tracker:add-npc" && payload?.player === p) note("loot tracker");
    return emit(name, payload);
  });
  t.after(() => {
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.setRegistered(false);
    core.TaskManager.cancelTasks(p.getIndex());
    core.TaskManager.cancelTasks(p);
  });
  return f;
}

/**
 * Pickpocket (op 3) on the female student with Math.random at `random`, then three ticks. The player tracks her first,
 * as MovementQueue.walkToEntity does before the option runs.
 */
function pickpocket(t, f, random = 0.5) {
  t.mock.method(Math, "random", () => random);
  const npcId = CacheDefinitions.getNpcId("student2");
  const npc = new NPC(npcId, new core.Location(...TILE));
  npc.setRegistered(true);
  f.p.setMobileInteraction(npc);
  const xp = f.p.getSkillManager().getExperience(core.Skill.THIEVING);
  f.clock = 0;
  const handled = PM.emitNpcInteraction({
    player: f.p, npc, npcId, npcIndex: 1, clickType: 3, location: { x: TILE[0], y: TILE[1], z: TILE[2] }, handled: false,
  });
  for (f.clock = 1; f.clock <= 3; f.clock++) {
    core.World.processCycle++;
    core.TaskManager.process();
  }
  Math.random.mock.restore();
  return { handled, npc, xp: f.p.getSkillManager().getExperience(core.Skill.THIEVING) - xp };
}

// rsprox 3228 (revision 232) tick 2864-2865, The Dig Site complete: no attempt line; a tick later itdigsiteteddy 1, the
// success line (spam), seq 881, the teddy and sound 2581, and the player stops tracking her; no Thieving xp and no loot
// tracker (7192). Wiki (Student 15336945): level 25, 0 xp, 100/240, the Teddy always after The Dig Site.
test("after The Dig Site, the female student gives the teddy as captured: no attempt line, no xp, no loot tracker", (t) => {
  const f = actor(t, 9);
  const { handled, npc, xp } = pickpocket(t, f);
  assert.equal(handled, true);
  assert.notEqual(f.p.getInteractingMobile(), npc);
  assert.deepEqual(f.log, ["1 anim 881", "1 spam: You pick the student's pocket...", "1 varbit 2559 = 1", "1 sound 2581"]);
  assert.equal(f.p.getInventory().getAmount(TEDDY), 1);
  assert.equal(xp, 0);
  assert.equal(f.p.getAttribute("dig-site:student-teddy"), true);
});

// rsprox 3228 tick 3022-3024: clicked again with the teddy carried; a tick after arrival the message box (229) and its
// mesbox line "You already have one of those.", no animation or sound, and the player stops tracking her (face_pathingentity
// null), whatever the roll. Ours: a banked teddy refuses the same way, and so does a carried one with a full inventory.
test("with a teddy carried or banked, a message box refuses a tick after the player arrives", (t) => {
  for (const [where, random] of [["inventory", 0.5], ["inventory", 0.99], ["bank", 0.99], ["full inventory", 0.99]]) {
    const f = actor(t, 9);
    if (where === "bank") f.p.getBank(0).add(new core.Item(TEDDY, 1));
    else f.p.getInventory().adds(TEDDY, 1);
    if (where === "full inventory") {
      for (let slot = 0; slot < 28; slot++) {
        if (!(f.p.getInventory().get(slot)?.getId?.() > 0)) f.p.getInventory().setItem(slot, new core.Item(core.ItemIdentifiers.LOGS, 1));
      }
    }
    const { npc } = pickpocket(t, f, random);
    assert.deepEqual(f.log, ["1 mesbox: You already have one of those."], `${where} at ${random}`);
    assert.notEqual(f.p.getInteractingMobile(), npc, where);
    assert.equal(String(f.p.getDialogueManager().getCurrent()?.getText?.() ?? ""), "You already have one of those.", where);
    assert.equal(f.p.getInventory().getAmount(TEDDY), where === "bank" ? 0 : 1, where);
  }
});

// Ours: no source shows the student before the quest; the plugin's quest requirement line refuses at the click.
test("before The Dig Site is complete, the student refuses with the quest requirement", (t) => {
  const f = actor(t, 1);
  pickpocket(t, f);
  assert.deepEqual(f.log, ["0 game: You need to complete The Dig Site before you can do that."]);
  assert.equal(f.p.getInventory().getAmount(TEDDY), 0);
});

// The teddy flag outlives a relog, and login sends itdigsiteteddy from it (later logins in rsprox 3241 and 3873-3879
// show it at 1).
test("the student's teddy flag is saved, and login sends itdigsiteteddy from it", (t) => {
  const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
  assert.equal(PlayerSave.persistentAttributeKeys.has("dig-site:student-teddy"), true);
  for (const [flag, value] of [[true, 1], [undefined, 0]]) {
    const f = actor(t, 9);
    if (flag) f.p.setAttribute("dig-site:student-teddy", true);
    PM.emitPlayerLogin({ player: f.p, username: f.p.getUsername() });
    assert.ok(f.log.includes(`0 varbit 2559 = ${value}`), `${flag}: ${f.log.join(" | ")}`);
  }
});
