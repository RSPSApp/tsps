// Run after `yarn build`: node --test tests/land-of-the-goblins-dream-route.test.cjs
// Land of the Goblins stages 2 to 8 in Oldak's lab, as rsprox 1694 (revision 226) records them: stage 4 on the resume
// after the player's "What was this new dream?" (tick 439), 6 on the resume after the last dream line (tick 509), the
// player's "So... What's Yu'biusk?" opening by itself 7 ticks later (tick 516), and 8 on the resume after Grubfoot's
// "Thank you. I go now, ..." (tick 552), when he is gone and Oldak's "are you ready to leave?" follows straight away.
// The Wiki's sections are "Talking to Zanik/Oldak", so Oldak's Talk-to plays them too. Real engine: every plugin
// loaded, a real Player, the transcripts through Talk-to and the client's packets through ClientConnection.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, afterEach, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");

let core;
let index = 9700;
const cleanups = [];
const OLDAK = 11384;
const ZANIK = 11260;
const GRUBFOOT = 11255;
const GRUBFOOT_FOLLOWER = 11259; // lotg_grubfoot_follower, while he follows and in the lab
const LAB = [2704, 5366, 0];
const GRUBFOOT_LAB = [2702, 5369];
const STAGE = "quest.land_of_the_goblins.stage";
const BITS = "quest.land_of_the_goblins.bits";
const MIGRATION = "land-of-the-goblins:migration";
const GRUBFOOT_LEFT = 1 << 2;
const WHY = "So why have you come to talk to Zanik?";
const DREAM = "What was this new dream?";
const LAST_DREAM_LINE = "I never see land before. I see it only in dream. But somehow I know what it is. It Yu'biusk, Land of the Goblins.";
const YUBIUSK = "So... What's Yu'biusk?";
const GOODBYE = "Thank you. I go now, but you must go to temple and find way to Yu'biusk.";
const READY = (name) => `${name}, Zanik, are you ready to leave?`;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));
afterEach(() => {
  while (cleanups.length) cleanups.pop()();
});

function actor({ stage, bits = 0, migration = 3 }) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(index++);
  p.setUsername("dream" + p.getIndex());
  p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  core.RegionManager.loadMapFiles(LAB[0], LAB[1]);
  p.setLocation(new core.Location(...LAB));
  p.needsPlacement = false;
  p.setAttribute(STAGE, stage);
  p.setAttribute(BITS, bits);
  p.setAttribute("quest.another_slice_of_ham.stage", 11);
  p.setAttribute(MIGRATION, migration);
  const connection = new ClientConnection(channel);
  connection.player = p;
  const oldak = core.NPC.create(OLDAK, new core.Location(LAB[0] + 2, LAB[1], 0));
  const lines = [];
  const sender = p.getPacketSender();
  const original = sender.sendString.bind(sender);
  sender.sendString = (text, uid) => {
    if ([(231 << 16) | 6, (217 << 16) | 6].includes(uid)) lines.push(String(text));
    return original(text, uid);
  };
  PM.emitPlayerLogin({ player: p, username: p.getUsername() });
  let loggedIn = true;
  const logout = () => {
    if (!loggedIn) return;
    loggedIn = false;
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
  };
  cleanups.push(() => {
    logout();
    p.closeInterruptibleInterfaces();
    core.TaskManager.cancelTasks(p);
    core.TaskManager.cancelTasks(p.getIndex());
    p.setRegistered(false);
  });
  const send = async (packet) => { await connection.dispatch([packet]); connection.processTurnPackets(); };
  const next = () => send({ type: "dialogue_continue", widgetId: (sender.getChatboxGroupId() << 16) | 5, childIndex: -1 });
  async function choose(text) {
    for (let n = 0; n < 40 && p.getDialogueManager().getCurrent() && !MultiChatboxPrompt.getPending(p); n++) await next();
    const prompt = MultiChatboxPrompt.getPending(p);
    assert.ok(prompt?.options.includes(text), `"${text}" offered: ${JSON.stringify(prompt?.options)} (lines ${JSON.stringify(lines)})`);
    await send({ type: "dialogue_continue", widgetId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: prompt.options.indexOf(text) + 1 });
  }
  /** Continues until `text` is the line on screen. */
  async function until(text) {
    for (let n = 0; n < 40 && lines.at(-1) !== text && p.getDialogueManager().getCurrent(); n++) await next();
    assert.equal(lines.at(-1), text, JSON.stringify(lines));
  }
  async function toMenuOrEnd() {
    for (let n = 0; n < 40 && p.getDialogueManager().getCurrent() && !MultiChatboxPrompt.getPending(p); n++) await next();
    return MultiChatboxPrompt.getPending(p)?.options ?? null;
  }
  const owned = (id) => core.NPC.ownedBy(p).find((npc) => npc.getId() === id);
  const talkTo = (who) => who === "Oldak"
    ? PM.emitNpcInteraction({ player: p, npc: oldak, npcId: OLDAK, action: "Talk-to", clickType: 1, handled: false })
    : PM.emitNpcInteraction({ player: p, npc: owned(ZANIK), npcId: ZANIK, action: "Talk-to", clickType: 1, handled: false });
  return { p, lines, next, choose, until, toMenuOrEnd, owned, talkTo, logout,
    stage: () => p.getAttribute(STAGE),
    chatOpen: () => sender.getChatboxGroupId() >= 0 || !!MultiChatboxPrompt.getPending(p) };
}

const tick = (n) => { for (let i = 0; i < n; i++) core.TaskManager.process(); };

/** From stage 2 through the question and the dream to the cutscene's end. */
async function tellDream(f, who) {
  f.talkTo(who);
  await f.choose(WHY);
  await f.choose(DREAM);
  await f.until(LAST_DREAM_LINE);
  assert.equal(f.stage(), 4);
  await f.next();
}

for (const who of ["Zanik", "Oldak"]) {
  test(`${who} at stage 2: Grubfoot joins in the lab, and stage 4 comes on the resume after "${DREAM}" (rsprox 1694 tick 439)`, async () => {
    const f = actor({ stage: 2 });
    f.talkTo(who);
    const grubfoot = f.owned(GRUBFOOT_FOLLOWER);
    assert.deepEqual([grubfoot?.getLocation().getX(), grubfoot?.getLocation().getY()], GRUBFOOT_LAB, "Grubfoot in the lab");
    assert.equal(f.lines[0], "Hello, [player name]!".replace("[player name]", f.p.getUsername()), JSON.stringify(f.lines));
    await f.choose(WHY);
    await f.choose(DREAM);
    await f.until(DREAM);
    assert.equal(f.stage(), 2, "still 2 while the question is on screen");
    await f.next();
    assert.equal(f.stage(), 4);
    assert.equal(f.lines.at(-1), "Yes, what was it?");
  });
}

test("the dream asked through \"What is the Chosen Commander?\" sets stage 4 too", async () => {
  const f = actor({ stage: 2 });
  f.talkTo("Zanik");
  await f.choose("What is the Chosen Commander?");
  await f.choose(DREAM);
  await f.until(DREAM);
  assert.equal(f.stage(), 2);
  await f.next();
  assert.equal(f.stage(), 4);
});

test("leaving the stage-2 talk before the question keeps stage 2, and the next talk starts it again", async () => {
  const f = actor({ stage: 2 });
  f.talkTo("Zanik");
  await f.choose("Why don't other goblins believe?");
  f.p.getDialogueManager().reset?.();
  f.p.closeInterruptibleInterfaces();
  assert.equal(f.stage(), 2);
  f.lines.length = 0;
  f.talkTo("Zanik");
  assert.equal(f.lines[0], `Hello, ${f.p.getUsername()}!`, JSON.stringify(f.lines));
  assert.equal(f.stage(), 2);
});

const MINE_LINE = (name) => `Hello, ${name}! Will you take me into Dorgesh-city now?`;
const FOLLOWING_LINE = "Will you take me into Dorgesh-city now?";

/** Talk-to on the player's Grubfoot; returns the first line he says, and leaves the chat open. */
function talkToGrubfoot(f) {
  f.lines.length = 0;
  const npc = f.owned(GRUBFOOT) ?? f.owned(GRUBFOOT_FOLLOWER);
  PM.emitNpcInteraction({ player: f.p, npc, npcId: npc.getId(), action: "Talk-to", clickType: 1, handled: false });
  return f.lines[0];
}

function closeChat(f) {
  f.p.getDialogueManager().reset?.();
  f.p.closeInterruptibleInterfaces();
}

for (const [name, bits, line] of [["waiting", 0, MINE_LINE], ["following", 1 << 0, () => FOLLOWING_LINE]]) {
  test(`Grubfoot at stage 2 (${name}): his own lines at the mine, his lab lines (Wiki: "In Oldak's lab") after a talk with Zanik`, async () => {
    const f = actor({ stage: 2, bits });
    assert.equal(talkToGrubfoot(f), line(f.p.getUsername()), JSON.stringify(f.lines));
    closeChat(f);
    f.talkTo("Zanik");
    closeChat(f);
    assert.equal(talkToGrubfoot(f), "Chosen Commander...", JSON.stringify(f.lines));
  });
}

test("\"Follow me.\": the follower NPC takes his place, follower_npc names him, and he joins the player after a door (rsprox 1694)", async () => {
  const f = actor({ stage: 2 });
  const varp = () => f.p.getPacketSender().getVarp(447);
  talkToGrubfoot(f);
  await f.choose("Follow me.");
  await f.toMenuOrEnd();
  assert.equal(f.owned(GRUBFOOT), undefined, "nobody is left waiting");
  const npc = f.owned(GRUBFOOT_FOLLOWER);
  assert.ok(npc.getFollowing() === f.p);
  assert.equal(varp(), (GRUBFOOT_FOLLOWER << 16) | npc.getIndex());
  f.p.setLocation(new core.Location(2747, 5374, 0));
  tick(1);
  assert.deepEqual([npc.getLocation().getX(), npc.getLocation().getY()], [2747, 5374]);
  talkToGrubfoot(f);
  await f.choose("I need to do something else.");
  await f.toMenuOrEnd();
  assert.equal(varp(), -1);
  assert.ok(f.owned(GRUBFOOT), "back at the mine");
  assert.equal(f.owned(GRUBFOOT_FOLLOWER), undefined);
});

test("Grubfoot leaves a pet's follower_npc alone, coming and going", async () => {
  const f = actor({ stage: 2 });
  const pet = (6637 << 16) | 9;
  f.p.getPacketSender().sendConfig(447, pet);
  talkToGrubfoot(f);
  await f.choose("Follow me.");
  await f.toMenuOrEnd();
  assert.ok(f.owned(GRUBFOOT_FOLLOWER));
  assert.equal(f.p.getPacketSender().getVarp(447), pet);
  tick(2);
  assert.equal(f.p.getPacketSender().getVarp(447), pet);
  talkToGrubfoot(f);
  await f.choose("I need to do something else.");
  await f.toMenuOrEnd();
  assert.equal(f.p.getPacketSender().getVarp(447), pet);
});

test("Grubfoot and Zanik are follower_npc again once a pet that had the slot is picked up", async () => {
  const pet = (6637 << 16) | 9;
  const calledAndPickedUp = (f, id) => {
    const sender = f.p.getPacketSender();
    sender.sendConfig(447, pet);
    tick(2);
    assert.equal(sender.getVarp(447), pet);
    sender.sendConfig(447, -1);
    tick(1);
    assert.equal(sender.getVarp(447), (id << 16) | f.owned(id).getIndex());
  };
  const grubfoot = actor({ stage: 2 });
  talkToGrubfoot(grubfoot);
  await grubfoot.choose("Follow me.");
  await grubfoot.toMenuOrEnd();
  calledAndPickedUp(grubfoot, GRUBFOOT_FOLLOWER);

  const zanik = actor({ stage: 10 });
  zanik.p.setLocation(new core.Location(2617, 9797, 0));
  PM.emitPlayerLogin({ player: zanik.p, username: zanik.p.getUsername() });
  calledAndPickedUp(zanik, 11261);
});

test("Grubfoot's \"I need to do something else.\" in the lab at stage 2 sends him back to the mine", async () => {
  const f = actor({ stage: 2 });
  f.talkTo("Zanik");
  closeChat(f);
  talkToGrubfoot(f);
  await f.choose("I need to do something else.");
  await f.toMenuOrEnd();
  assert.equal(f.lines.at(-1), "Okay. I go back to wait in Dorgesh-mines.");
  const at = f.owned(GRUBFOOT).getLocation();
  assert.deepEqual([at.getX(), at.getY()], [3318, 9613]);
  assert.equal(talkToGrubfoot(f), MINE_LINE(f.p.getUsername()), JSON.stringify(f.lines));
});

for (const who of ["Zanik", "Oldak"]) {
  test(`${who}: stage 6 at the cutscene's end, and "${YUBIUSK}" opens by itself 7 ticks later (rsprox 1694 ticks 509-516)`, async () => {
    const f = actor({ stage: 2 });
    await tellDream(f, who);
    assert.equal(f.stage(), 6);
    assert.equal(f.chatOpen(), false, "the chat closes with the cutscene");
    tick(6);
    assert.equal(f.chatOpen(), false, "nothing on the 6th tick");
    tick(1);
    assert.equal(f.lines.at(-1), YUBIUSK);
    assert.equal(f.chatOpen(), true);
    assert.equal(await f.toMenuOrEnd() !== null, true, "the conversation goes on to its menu");
    assert.ok(f.lines.includes("This dream not like other dream. It so real."), JSON.stringify(f.lines));
  });
}

test("talking to Zanik before the 7th tick plays the conversation once, and the timer does not restart it", async () => {
  const f = actor({ stage: 2 });
  await tellDream(f, "Zanik");
  tick(2);
  f.lines.length = 0;
  f.talkTo("Zanik");
  assert.equal(f.lines[0], YUBIUSK);
  tick(5);
  assert.deepEqual(f.lines, [YUBIUSK], "the line on screen stays");
});

test("a talk finished at stage 8 during the wait keeps the line from opening", async () => {
  const f = actor({ stage: 2 });
  await tellDream(f, "Zanik");
  f.talkTo("Zanik");
  await f.choose("I don't know.");
  await f.choose("I'm not ready.");
  assert.equal(await f.toMenuOrEnd(), null);
  assert.equal(f.stage(), 8);
  f.lines.length = 0;
  tick(8);
  assert.deepEqual(f.lines, []);
});

test("logging out during the wait opens nothing", async () => {
  const f = actor({ stage: 2 });
  await tellDream(f, "Zanik");
  f.logout();
  f.lines.length = 0;
  tick(8);
  assert.deepEqual(f.lines, []);
});

for (const who of ["Zanik", "Oldak"]) {
  test(`${who} at stage 6: Grubfoot leaves at stage 8 and Oldak's question follows straight away (rsprox 1694 tick 552)`, async () => {
    const f = actor({ stage: 6 });
    assert.ok(f.owned(GRUBFOOT_FOLLOWER), "Grubfoot waits in the lab");
    f.talkTo(who);
    assert.equal(f.lines[0], YUBIUSK);
    await f.choose("I think it must mean something.");
    await f.until(GOODBYE);
    assert.equal(f.stage(), 6);
    assert.ok(f.owned(GRUBFOOT_FOLLOWER), "still there while he says goodbye");
    await f.next();
    assert.equal(f.stage(), 8);
    assert.equal(f.owned(GRUBFOOT_FOLLOWER), undefined, "Grubfoot is gone");
    assert.equal(f.lines.at(-1), READY(f.p.getUsername()));
    assert.deepEqual(await f.toMenuOrEnd(), ["I'm ready.", "I'm not ready."]);
    assert.equal(f.lines.at(-1), "I'm ready!");
  });
}

for (const who of ["Zanik", "Oldak"]) {
  test(`${who} at stage 8: "I'm not ready." gets Zanik's "I'll wait until you are" and ends, at stage 8`, async () => {
    const f = actor({ stage: 8 });
    assert.equal(f.owned(GRUBFOOT), undefined, "no Grubfoot at stage 8");
    f.talkTo(who);
    assert.equal(f.lines[0], READY(f.p.getUsername()));
    await f.choose("I'm not ready.");
    assert.equal(await f.toMenuOrEnd(), null);
    assert.deepEqual(f.lines.slice(-2), ["I'm not ready.", `I'll wait until you are, ${f.p.getUsername()}.`]);
    assert.equal(f.chatOpen(), false);
    assert.equal(f.stage(), 8);
  });
}

for (const [name, stage, bits, migration, expected] of [
  ["a version 2 save at 6 with Grubfoot gone", 6, GRUBFOOT_LEFT, 2, 8],
  ["a version 2 save at 4 with Grubfoot gone", 4, GRUBFOOT_LEFT, 2, 8],
  ["a version 2 save at 6 with Grubfoot there", 6, 0, 2, 6],
  ["a version 2 save at 4 with Grubfoot there", 4, 0, 2, 4],
  ["a version 2 save at 10", 10, GRUBFOOT_LEFT, 2, 10],
  ["a version 2 save at 20", 20, GRUBFOOT_LEFT, 2, 20],
  ["an old save at 15 with Grubfoot gone", 15, GRUBFOOT_LEFT, 0, 8],
  ["an old save at 10", 10, 0, 0, 2],
  ["a version 3 save at 6 with the old bit", 6, GRUBFOOT_LEFT, 3, 6],
]) {
  test(`migration: ${name} logs in at ${expected}`, () => {
    const f = actor({ stage, bits, migration });
    assert.equal(f.stage(), expected);
    assert.equal(f.p.getAttribute(MIGRATION), 3);
  });
}

test("the journal at stages 2, 4, 6, and 8", () => {
  const quest = require("../plugins/quests/QuestRuntime").getRegisteredQuests().find((entry) => entry.key === "land_of_the_goblins");
  const journal = (stage) => quest.buildJournal(actor({ stage }).p, quest).at(-1);
  assert.equal(journal(2), "I should lead him to the city entrance and on to Oldak's lab.");
  assert.equal(journal(4), "I should talk to <col=800000>Zanik</col> or <col=800000>Oldak</col> about the dream.");
  assert.equal(journal(6), "I should talk to <col=800000>Zanik</col> or <col=800000>Oldak</col> about the dream.");
  assert.equal(journal(8), "I should tell <col=800000>Zanik</col> or <col=800000>Oldak</col> when I am ready to leave.");
});

test("Zanik is follower_npc (lotg_zanik_follower 11261) from the arrival in the Goblin Cave until the guards refuse (stage 10 to 12, rsprox 1694 ticks 569-636), and in Yu'biusk", () => {
  const quest = require("../plugins/quests/QuestRuntime").getRegisteredQuests().find((q) => q.key === "land_of_the_goblins");
  const f = actor({ stage: 10 });
  const varp = () => f.p.getPacketSender().getVarp(447);
  const stage = (value) => { quest.setStage(f.p, value); PM.emitPlayerLogin({ player: f.p, username: f.p.getUsername() }); };
  assert.equal(varp(), -1, "she waits while the player is outside the cave");
  f.p.setLocation(new core.Location(2617, 9797, 0));
  stage(10);
  const zanik = f.owned(11261);
  assert.equal(varp(), (11261 << 16) | zanik.getIndex(), "named on the way in");
  stage(12);
  assert.equal(varp(), -1, "cleared as the guards refuse the human");
  stage(52);
  assert.equal(varp() >>> 16, 11261, "with her in Yu'biusk");
  stage(54);
  assert.equal(varp(), -1);
});

test("the Makeover Mage's talk of goblins is his Talk-to until he has given the recipe, so a talk broken off can be had again", () => {
  const variant = (stage, npcId) => PM.emitNpcDialogueVariant({ player: actor({ stage }).p, npcId });
  const talk = { page: "Land of the Goblins", variant: "imposter-among-goblins-talking-to-the-makeover-mage" };
  for (const npcId of [1306, 1307]) {
    assert.deepEqual(variant(12, npcId), talk);
    assert.deepEqual(variant(14, npcId), talk);
    assert.notDeepEqual(variant(10, npcId), talk);
    assert.notDeepEqual(variant(16, npcId), talk);
  }
});
