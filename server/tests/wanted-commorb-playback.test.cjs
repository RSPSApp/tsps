// Run after `yarn build`: node --test tests/wanted-commorb-playback.test.cjs
// Wanted!: the CommOrb Playback dossiers play their Wiki text (Transcript:Wanted! dossier
// sections, in the plugin's own data file), and the Playback item action answers before the
// orb is earned. Real engine for the item action, as wanted-commorb-full-inventory.test.cjs.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");

let core;
let I;
let QuestRuntime;
let next = 9900;
const STAGE_COMMORB = 5;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  QuestRuntime = require("../plugins/quests/QuestRuntime");
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function actor(t) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("wanted-playback" + p.getIndex());
  p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(2980, 3345, 0)); // inside the White Knights' Castle
  p.needsPlacement = false;
  const messages = [];
  t.mock.method(p.getPacketSender(), "sendMessage", (message) => { messages.push(message); return p.getPacketSender(); });
  t.after(() => { p.setRegistered(false); core.TaskManager.cancelTasks(p); });
  const quest = QuestRuntime.questNamed("Wanted!");
  assert.ok(quest, "the Wanted! quest is registered");
  return { p, messages, quest };
}

/** The CommOrb's Playback click (clickType 4) on the orb in inventory slot 0, as ItemActionPacketListener sends it. */
function playback(p) {
  const orb = new core.Item(I.COMMORB, 1);
  p.getInventory().setItem(0, orb);
  return PM.emitItemAction({ player: p, interfaceId: 149, item: orb, itemId: I.COMMORB, slot: 0, clickType: 4, handled: false });
}

test("before the orb is earned, Playback says nothing is recorded; at the orb stage it opens", async (t) => {
  const early = actor(t);
  playback(early.p);
  assert.deepEqual(early.messages, ["There is nothing recorded on the CommOrb yet."]);

  const ready = actor(t);
  ready.quest.setStage(ready.p, STAGE_COMMORB);
  assert.equal(playback(ready.p), true, "the Playback click is handled once the orb exists");
});

const DOSSIER_VARIANTS = {
  solus: "commorb-files-playback-dossier-of-solus-dellagar",
  daquarius: "commorb-files-playback-dossier-of-lord-daquarius",
  mage: "commorb-files-playback-dossier-of-zamorakian-research-mage",
};
/** StatementDialogue.TEXT_WIDTH: the message box's text component. */
const MESBOX_TEXT_WIDTH = 479;

test("each dossier plays its Wiki text, colours and line breaks through its own dump variant", () => {
  const calls = [];
  const startTranscript = (api, player, npcId, page, variant, select) => {
    calls.push({ npcId, page, variant, steps: select() });
    return true;
  };
  const SAVANT = 4931;
  const Playback = require("../plugins/quests/wanted/Playback.Wanted")({ core }, {
    startTranscript, page: "Wanted!", savantNpcId: SAVANT, variants: DOSSIER_VARIANTS,
  });
  const player = {};
  for (const kind of ["solus", "daquarius", "mage"]) {
    assert.equal(Playback.playDossier(player, kind), true, `${kind} plays`);
    const call = calls.at(-1);
    assert.equal(call.npcId, SAVANT);
    assert.equal(call.page, "Wanted!");
    assert.equal(call.variant, DOSSIER_VARIANTS[kind]);
    assert.equal(call.steps[0].styled, "CLASSIFIED", "CLASSIFIED stands alone: a paragraph break follows it on the Wiki");
    assert.equal(call.steps.at(-1).styled, "End of Report.");
    for (const step of call.steps) {
      assert.equal(step.type, "message");
      assert.equal(step.commorbDossier, true);
      assert.ok(core.ChatTextLayout.lineCount(step.styled, MESBOX_TEXT_WIDTH) <= core.ChatTextLayout.LINES_PER_PAGE,
        `one chatbox page per box: ${step.styled}`);
    }
  }
  const [solus, daquarius, mage] = calls.map((call) => call.steps.map((step) => step.styled));
  assert.equal(solus[1], "<col=ff0000>Solus Dellagar</col>", "the Wiki's red name, alone in its paragraph");
  assert.equal(solus[2], "<col=0000ff>Age:</col><br>Unknown.<br><col=0000ff>Place of Birth:</col><br>Unknown.",
    "the Wiki's blue labels, its lines kept as drawn lines");
  assert.match(solus.join("<br>"), /'Mad Solus'<br>Stealthy Pete/);
  assert.match(solus.join("<br>"), /wilful slaughter of over 800 civilians/);
  assert.equal(daquarius[1], "<col=ff0000>Lord Daquarius</col>");
  assert.match(daquarius.join("<br>"), /Lord of the Kinshra<br>Daquarius Rennard/);
  assert.equal(mage[1], "<col=ff0000>Name Unknown</col>");
  assert.match(mage.join("<br>"), /The Zamorakian Magical Institute, a research group that/);
  assert.equal(Playback.playDossier(player, "nobody"), false, "an unknown dossier does not play");
  assert.equal(calls.length, 3);
});

/** The strings the chatbox interfaces are sent: a message box's text lands here, a bare game message does not. */
function watchChat(t, f) {
  const strings = [];
  t.mock.method(f.p.getPacketSender(), "sendString", function (text) { strings.push(String(text)); return this; });
  return strings;
}

test("a dossier plays as message boxes in the real dialogue runtime, its colours kept", (t) => {
  const f = actor(t);
  const strings = watchChat(t, f);
  const api = PM.createApi("wanted-playback-test");
  const Playback = require("../plugins/quests/wanted/Playback.Wanted")(api, {
    startTranscript: QuestRuntime.startTranscript, page: "Wanted!", savantNpcId: core.NpcIdentifiers.SAVANT, variants: DOSSIER_VARIANTS,
  });
  assert.equal(Playback.playDossier(f.p, "solus"), true);
  assert.ok(strings.includes("CLASSIFIED"), "the first box");
  f.p.getDialogueManager().advance();
  assert.ok(strings.includes("<col=ff0000>Solus Dellagar</col>"), "the red name in the next box");
});

test("Previous Assignments is the Wiki's {{mes}}: a message box, not a Savant line", (t) => {
  const f = actor(t);
  const strings = watchChat(t, f);
  const api = PM.createApi("wanted-playback-test");
  const played = QuestRuntime.startTranscript(api, f.p, core.NpcIdentifiers.SAVANT, "Wanted!", "commorb-files-playback", (steps) =>
    steps[0]?.options?.find((option) => option.text === "Previous Assignments")?.steps ?? []);
  assert.equal(played, true);
  assert.ok(strings.includes("You have no previous information recorded for playback."), "drawn in a box");
  assert.ok(!strings.includes("Savant"), "no chathead name: it is not Savant speaking");
});
