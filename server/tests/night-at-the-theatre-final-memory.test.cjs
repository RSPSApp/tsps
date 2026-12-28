// Run after yarn build: node --test tests/night-at-the-theatre-final-memory.test.cjs
// A Night at the Theatre's final memory, left partway: the next talk starts after the memory (the Wiki's shorter
// conversation). Every plugin loaded, a real Player beside Ver Sinhaza's Mysterious Stranger, native clicks, and a save
// written and read as the server does.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { JsonPlayerPersistence } = require("../plugins/persistence/JsonPlayerPersistence.plugin");
const Runtime = require("../plugins/quests/QuestRuntime");

const STRANGER = 8325, STRANGER_TILE = [3673, 3223];
const TOBQUEST = 12276;
const CONTINUES = { 231: 5, 217: 5, 229: 4, 193: 0, 11: 4, 219: 1 };
const MEMORY_SEEN = "night-at-the-theatre:final-memory";
const ASK = "Did you manage to get any useful memories from Verzik?", SHORT = "Verzik... She died!";
const FIRST_MEMORY_LINE = "Doctor... are you still there?", LAST_MEMORY_LINE = "The rule of the vampyres is over... The rule of the nylocas has begun...";
let core, count = 0;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(...STRANGER_TILE);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

const quest = (key) => Runtime.getRegisteredQuests().findLast((entry) => entry.key === key);

/** A player in the world, from `save` when given, logged in beside the Stranger. */
function actor(t, save) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  const name = `theatre${count++}`;
  p.setUsername(name);
  p.setLongUsername(core.Misc.stringToLongBigInt(name));
  p.setAttribute("bot-skip-persistence", true);
  assert.equal(core.World.getPlayers().add(p), true);
  save?.applyToPlayer(p);
  p.moveTo(new core.Location(STRANGER_TILE[0], STRANGER_TILE[1] - 1, 0));
  p.setNeedsPlacement(false);
  const connection = new ClientConnection(channel);
  connection.player = p;
  p.getSession().setPlayer(p);
  p.getSession().setTurnPacketProcessor(() => connection.processTurnPackets());
  const npc = core.NPC.create(STRANGER, new core.Location(...STRANGER_TILE, 0));
  assert.equal(core.World.getNpcs().add(npc), true);
  t.after(() => {
    core.TaskManager.cancelTasks(p);
    core.TaskManager.cancelTasks(p.getIndex());
    core.World.getNpcs().remove(npc);
    core.World.getPlayers().remove(p);
  });
  if (save) PM.emitPlayerLogin({ player: p, username: name, isNewAccount: false });
  const resume = async (slot = -1) => {
    const group = p.getPacketSender().getChatboxGroupId();
    await connection.dispatch([{ type: "dialogue_continue", widgetId: (group << 16) | CONTINUES[group], childIndex: slot }], true);
  };
  return {
    p,
    wire: () => p.getPacketSender().getVarbit(TOBQUEST),
    async talk() {
      const option = npc.getCurrentDefinition(p).getActions().indexOf("Talk-to");
      assert.ok(option >= 0, "the Stranger can be talked to");
      await connection.dispatch([{ type: "npc_option", index: npc.getIndex(), clickType: option + 1 }]);
      for (let i = 0; i < 6 && !p.getDialogueManager().getCurrent(); i++) core.World.process();
    },
    /** Continues through the talk, answering its menus, up to the line `until` (shown, not continued) or its end. */
    async play(choices, until) {
      const said = [], queue = [...choices];
      for (let i = 0; i < 200; i++) {
        const menu = core.MultiChatboxPrompt.getPending(p);
        if (menu) {
          const slot = menu.options.indexOf(queue.shift());
          if (slot < 0) return { said, menu: menu.options };
          await resume(slot + 1);
          continue;
        }
        const text = p.getDialogueManager().getCurrent()?.getText?.();
        if (text === undefined) break;
        said.push(text);
        if (text === until) break;
        await resume();
      }
      return { said };
    },
    resume,
  };
}

/** The save file a logout writes, read back. */
function saved(p) {
  const codec = new JsonPlayerPersistence();
  const text = JSON.stringify(PlayerSave.fromPlayer(p), codec.replacer.bind(codec));
  return { text, save: () => codec.hydratePlayerSave(JSON.parse(text, codec.reviver.bind(codec))) };
}

function ready(t, stage) {
  const a = actor(t);
  quest("taste_of_hope").setStage(a.p, quest("taste_of_hope").completionValue);
  quest("a_night_at_the_theatre").setStage(a.p, stage);
  return a;
}

for (const stage of [78, 79]) {
  test(`stage ${stage}: a relog after the final memory goes on after it, and the quest ends`, async (t) => {
    const a = ready(t, stage);
    const journal = ({ p }) => quest("a_night_at_the_theatre").buildJournal(p).join(" ");
    assert.match(journal(a), /to view Verzik's memory/);
    await a.talk();
    const { said } = await a.play([ASK], LAST_MEMORY_LINE);
    assert.ok(said.includes(FIRST_MEMORY_LINE), "the memory plays the first time");
    await a.resume();
    assert.equal(a.wire(), 82);

    const b = actor(t, saved(a.p).save());
    assert.equal(b.wire(), 82, "the login sends where the talk was, not 80");
    assert.doesNotMatch(journal(b), /view Verzik's memory/, "it has been seen");
    assert.match(journal(b), /Speak to the Mysterious Stranger/);
    await b.talk();
    const again = await b.play([SHORT]);
    assert.equal(again.said.includes(FIRST_MEMORY_LINE), false, "the memory isn't played again");
    assert.ok(again.said.some((text) => /friend of Sugadinti/.test(text)), "the Master still thanks the player");
    assert.equal(quest("a_night_at_the_theatre").isComplete(b.p), true);
    assert.equal(b.wire(), 86);
  });
}

test("a relog during the memory, before its last line, plays it again", async (t) => {
  const a = ready(t, 78);
  await a.talk();
  await a.play([ASK], FIRST_MEMORY_LINE);
  const b = actor(t, saved(a.p).save());
  assert.equal(b.wire(), 78);
  await b.talk();
  const { said } = await b.play([ASK]);
  assert.ok(said.includes(FIRST_MEMORY_LINE));
  assert.equal(quest("a_night_at_the_theatre").isComplete(b.p), true);
});

test("a save from before this was kept plays the memory and completes; an untouched player saves nothing new", async (t) => {
  const old = saved(ready(t, 79).p);
  assert.equal(old.text.includes(MEMORY_SEEN), false, "the save is as it was before the attribute");
  const b = actor(t, old.save());
  assert.equal(b.wire(), 80);
  await b.talk();
  const { said } = await b.play([ASK]);
  assert.ok(said.includes(FIRST_MEMORY_LINE));
  assert.equal(quest("a_night_at_the_theatre").isComplete(b.p), true);
});

test("the saved memory is cleared when the quest completes, and a reset starts the replay from the memory", async (t) => {
  const q = quest("a_night_at_the_theatre");
  const a = ready(t, 78);
  await a.talk();
  await a.play([ASK], LAST_MEMORY_LINE);
  await a.resume();
  assert.equal(a.p.getAttribute(MEMORY_SEEN), 82);
  await a.play([SHORT]);
  assert.equal(q.isComplete(a.p), true);
  assert.equal(a.p.getAttribute(MEMORY_SEEN) ?? 0, 0, "completion clears it");
  assert.equal(saved(a.p).text.includes(MEMORY_SEEN), false, "and nothing is saved of it");

  // The quest command's reset: onReset, then stage 0. Played again, stage 78 starts with the memory.
  q.onReset(a.p);
  q.setStage(a.p, 0);
  q.setStage(a.p, 78);
  assert.equal(a.wire(), 78, "the replay is not sent as 84");
  await a.talk();
  const { said } = await a.play([ASK]);
  assert.ok(said.includes(FIRST_MEMORY_LINE), "the memory plays again");
});

test("an older save with the value and a finished quest logs in at 86, and a reset clears the value", async (t) => {
  const q = quest("a_night_at_the_theatre");
  const a = ready(t, 80);
  a.p.setAttribute(MEMORY_SEEN, 84);
  const b = actor(t, saved(a.p).save());
  assert.equal(b.wire(), 86);
  q.onReset(b.p);
  assert.equal(b.p.getAttribute(MEMORY_SEEN) ?? 0, 0);
});