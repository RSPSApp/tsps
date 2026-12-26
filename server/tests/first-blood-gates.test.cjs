// Run after `yarn build`: node --test tests/first-blood-gates.test.cjs
//
// The Blood Moon Rises, First Blood: no damage to Lowerniel until the player has dodged his sparkle combos
// (Wiki: 3-5 strikes; both rsprox 4288 attempts open after the fourth). Native fixture: real transcript actions
// begin it, hits are real PendingHits through NPC.manipulateHit, dodges are real move packets through
// ClientConnection.dispatch and the real movement queue, onto the nearer of the two sparkling tiles (map
// graphics 3834-3840) the combo's ready tick sends. Each tick runs in World's order: the NPC's area first, then
// the player. Live rolls on the jab tick, the one after the sparkles (4288 19213/19214), so the click comes in
// the tick after the mark. No client ran, and the fight sends no game message.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
// The bots rewrite their tracked object index on load, and nothing here needs them.
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { PendingHit } = require("../dist/game/content/combat/hit/PendingHit");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");
const { World } = require("../dist/game/World");
const QuestRuntime = require("../plugins/quests/QuestRuntime");

const ARENA = [2712, 7840];
const BEGIN_STEPS = ["lKvIyH", "D5qF0g", "sw9z49"];
const SPARKLES = [3834, 3835, 3836, 3837, 3838, 3839, 3840];
const DODGES_TO_UNLOCK = 4;

let core;
let next = 7000;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(...ARENA);
});
after(() => PM.emitServerShutdown({}));

function encounter(t) {
  const spawned = [];
  const spawn = PM.spawnNpc;
  t.mock.method(PM, "spawnNpc", (...args) => {
    const npc = spawn.apply(PM, args);
    if (npc) spawned.push(npc);
    return npc;
  });
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("firstblood" + p.getIndex());
  p.setRegistered(true);
  p.setLocation(new core.Location(ARENA[0], ARENA[1], 0));
  const c = new ClientConnection(channel);
  c.player = p;
  const sender = p.getPacketSender();
  const f = { p, c, messages: [], marks: [] };
  t.mock.method(sender, "sendMessage", (message) => {
    f.messages.push(message);
    return sender;
  });
  const sendGraphic = sender.sendGraphic;
  let pairTick = -1;
  t.mock.method(sender, "sendGraphic", function (graphic, location, ...rest) {
    // The nearer sparkle of each pair goes out first.
    if (SPARKLES.includes(graphic.getId()) && World.processCycle !== pairTick) {
      pairTick = World.processCycle;
      f.marks.push([location.getX(), location.getY()]);
    }
    return sendGraphic.call(this, graphic, location, ...rest);
  });
  t.after(() => {
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.setRegistered(false);
    core.TaskManager.cancelTasks(p.getIndex());
    core.TaskManager.cancelTasks(p);
  });
  const quest = QuestRuntime.getRegisteredQuests().find((entry) => entry.key === "the_blood_moon_rises");
  quest.setStage(p, 50);
  p.setAttribute("quest.the_blood_moon_rises.blood-hunt", { drawbridgeRepaired: true });
  for (const stepId of BEGIN_STEPS) PM.emitCustomEvent("npc-dialogue:action", { player: p, stepId });
  f.boss = spawned.find((npc) => npc.getId() === core.NpcIdentifiers.LOWERNIEL_DRAKAN_20);
  f.ally = spawned.find((npc) => npc.getId() === core.NpcIdentifiers.VANESCULA_DRAKAN_20);
  assert.ok(f.boss && f.ally, "the encounter began");
  return f;
}

/** Whether the gate is open, read the way a player sees it: does their hit land? */
const open = (f) => landed(f.p, f.boss, 20) === 20;

function landed(attacker, target, damage) {
  const hit = new PendingHit(attacker, target, core.CombatFactory.MELEE_COMBAT);
  hit.getHits()[0].setDamage(damage);
  return target.manipulateHit(hit).getHits()[0].getDamage();
}

/** One tick in World's order. `click` is a tile the player clicked since the last tick. */
async function tick(f, click = null) {
  // A mark goes out in the NPC phase, so the earliest answer is next tick's.
  World.processCycle++;
  AreaManager.process(f.boss);
  f.p.setNeedsPlacement(false);
  if (click) await f.c.dispatch([{ type: "move", worldX: click[0], worldY: click[1], modifierFlags: 0, run: false }]);
  f.c.processTurnPackets();
  f.p.getMovementQueue().process();
}

test("before the lunges a player's hit on Lowerniel does nothing, and nor does his on Vanescula, which is ours", (t) => {
  const f = encounter(t);
  const stranger = core.NPC.create(core.NpcIdentifiers.MAN, new core.Location(3222, 3218, 0));
  assert.equal(landed(f.p, stranger, 20), 20, "control: a hit elsewhere stands");
  assert.equal(landed(f.p, f.boss, 20), 0, "the player's hit");
  assert.equal(landed(f.boss, f.ally, 69), 0, "his hit on the ally");
});

test("rolling onto four sparkles unlocks him, and real damage lands; standing still unlocks nothing", async (t) => {
  const still = encounter(t);
  for (let i = 0; i < 120; i++) await tick(still);
  assert.ok(still.marks.length >= DODGES_TO_UNLOCK, "control: the sparkles kept coming");
  assert.equal(open(still), false, "and four ignored sparkles unlock nothing");
  assert.equal(landed(still.p, still.boss, 20), 0, "so he stays shut");

  const f = encounter(t);
  let answered = 0;
  for (let i = 0; i < 200 && !open(f); i++) {
    // A mark sent last tick is on the client now, so the click comes in this tick: the jab tick.
    const click = f.marks.length > answered ? f.marks[answered++] : null;
    await tick(f, click);
  }
  t.diagnostic(`marks ${JSON.stringify(f.marks)}; at ${f.p.getLocation().getX()},${f.p.getLocation().getY()}`);
  assert.equal(f.marks.length, DODGES_TO_UNLOCK, "he opened on the fourth dodged combo");
  assert.equal(landed(f.p, f.boss, 20), 20, "the player's hit now lands");
  assert.equal(landed(f.boss, f.ally, 69), 69, "and so does his on the ally, the gate having opened");
  assert.equal(open(f), true, "he opened");
  assert.deepEqual(f.messages, [], "the fight sends no game message");

  // A tick late is too late: live counts only the roll on the jab tick.
  const late = encounter(t);
  let lateAnswered = 0;
  const due = new Map();
  for (let i = 0; i < 120; i++) {
    if (late.marks.length > lateAnswered) due.set(lateAnswered++, 1);
    let click = null;
    for (const [mark, left] of due) {
      if (left === 0) { click = late.marks[mark]; due.delete(mark); } else due.set(mark, left - 1);
    }
    await tick(late, click);
  }
  assert.ok(late.marks.length > DODGES_TO_UNLOCK, "the late roller saw more than enough sparkles");
  assert.equal(open(late), false, "and still never opened him up");
});
