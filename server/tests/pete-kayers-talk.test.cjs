// Run after `yarn build`: node --test tests/pete-kayers-talk.test.cjs
//
// What Pete Kayer and his partners say: outside in the Ferox Enclave, and in Prayer Protection and Combo Eating. Every
// plugin loaded, every conversation started and answered by client packets.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
require("./helpers/isolated-plugin-runtime.cjs")("pete-kayers-talk");
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");
const TRANSCRIPTS = require("../data/definitions/npc-dialogues.json");

const Common = require("../plugins/minigames/petekayer/Common.PeteKayer");
const Session = require("../plugins/minigames/petekayer/Session.PeteKayer");
const Prayer = require("../plugins/minigames/petekayer/Prayer.PeteKayer");
const Combo = require("../plugins/minigames/petekayer/Combo.PeteKayer");
const Conversation = require("../plugins/minigames/petekayer/Conversation.PeteKayer");

const { data } = Common;
const { prayer, combo, outside } = data;
const { variants } = TRANSCRIPTS["Pete Kayer"];
const PETE = [3139, 3630];
const BESIDE = [3139, 3631];
const BESIDE_PARTNER = [2660, 5929];
const TALK_TO = 1;
const RECLAIM = 4;
const INFORMATION = 5;
const CHALLENGES = 3;
const GUIDE_PRICES = 464;
const NPC_BOX = 231;
const PLAYER_BOX = 217;
const OPTIONS = 219;
const FULL = 99;
const PRAYERS = { MELEE: "PROTECT_FROM_MELEE", RANGED: "PROTECT_FROM_MISSILES", MAGIC: "PROTECT_FROM_MAGIC" };

let core;
let cycle = 1000;
let next = 6400;
const D = () => core.CacheDefinitions;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(...PETE);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function actor(t) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("talkqa" + p.getIndex());
  p.setRegistered(true);
  p.setLocation(new core.Location(BESIDE[0], BESIDE[1], 0));
  p.setNeedsPlacement(false);
  const c = new ClientConnection(channel);
  c.player = p;
  const messages = [];
  const { sendMessage } = p;
  p.sendMessage = (text, ...rest) => {
    messages.push(text);
    return sendMessage.call(p, text, ...rest);
  };
  t.after(() => {
    Session.end(p);
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.setRegistered(false);
    core.TaskManager.cancelTasks(p.getIndex());
  });
  return { p, c, inv: p.getInventory(), sender: p.getPacketSender(), messages };
}

function pete(t) {
  const npc = core.NPC.create(D().getNpcId(outside.npc), new core.Location(PETE[0], PETE[1], 0));
  core.World.getNpcs().add(npc);
  t.after(() => core.World.getNpcs().remove(npc));
  return npc;
}

const box = (f) => f.sender.getChatboxGroupId();
const met = (f) => Common.saved(f.p, Conversation.MET);
const menuOpen = (f) => f.sender.isSubInterfaceOpen(D().getInterfaceId("pvptut_ui")) === true;

async function send(f, packet) {
  await f.c.dispatch([packet]);
  f.c.processTurnPackets();
}

function tick(f, times = 1) {
  while (times-- > 0) {
    core.TaskManager.process();
    f.p.setNeedsPlacement(false);
    f.p.getCombat().getHitQueue().process(++cycle);
    f.p.getTimers().process();
    freeNpcSlots();
  }
}

/** The end of the server's own cycle: without it a removed NPC keeps its slot, and a long run has none left. */
function freeNpcSlots() {
  const removed = core.World.getRemoveNPCQueue();
  while (removed.length > 0) core.World.getNpcs().remove(removed.shift());
  core.World.getNpcs().releaseHeldSlots();
}

async function ask(f, npc, clickType) {
  await send(f, { type: "npc_option", index: npc.getIndex(), clickType });
  for (let i = 0; i < 6 && box(f) < 0; i++) {
    core.TaskManager.processWalkTo(f.p.getIndex());
    tick(f);
  }
}

/** Clicks through what is said, up to a choice or the end. "player" or "npc", and the words. */
async function listen(f) {
  const heard = [];
  for (let i = 0; i < 20 && [NPC_BOX, PLAYER_BOX].includes(box(f)); i++) {
    heard.push([box(f) === NPC_BOX ? "npc" : "player", f.p.getDialogueManager().getCurrent().getText()]);
    await send(f, { type: "dialogue_continue", widgetId: (box(f) << 16) | 5, childIndex: -1 });
  }
  return heard;
}

const words = (steps) => steps.flatMap((step) => ["player", "npc"].filter((who) => typeof step[who] === "string").map((who) => [who, step[who]]));
/** What of a talk goes in the chat box. The rest of it, marked in the data as on the Wiki's page, is said overhead. */
const fromPete = (lines) => lines.filter(([, , where]) => where !== "overhead").map(([, text]) => ["npc", text]);
/** The options on screen: outside they are a prompt of the conversation player's, in the arena a dialogue. */
const options = (f) => MultiChatboxPrompt.getPending(f.p)?.options ?? f.p.getDialogueManager().getCurrent().getOptions();
async function pick(f, text) {
  assert.equal(box(f), OPTIONS);
  const index = options(f).indexOf(text);
  assert.notEqual(index, -1, `${text} in ${options(f)}`);
  await send(f, { type: "dialogue_continue", widgetId: (OPTIONS << 16) | 1, childIndex: index + 1 });
}

function skilled(f) {
  for (const skill of core.Skill.values()) f.p.getSkillManager().setMaxLevels(skill, FULL, false);
}

// ---------------------------------------------------------------- outside

const INTRODUCTION = variants["standard-dialogue-initial-dialogue"];
const LATER = variants["standard-dialogue-subsequent-dialogue"];
const INFO = variants["standard-dialogue-right-click-information-option"];
const optionTexts = (steps) => steps.find((step) => step.type === "choice").options.map((option) => option.text);

test("Pete says who he is once, and after that goes straight to his options, also after a relog", async (t) => {
  const f = actor(t);
  const npc = pete(t);
  await ask(f, npc, TALK_TO);
  assert.equal(met(f), 0, "not before he has said it");
  assert.deepEqual(await listen(f), words(INTRODUCTION));
  assert.deepEqual(options(f), optionTexts(INTRODUCTION));
  assert.equal(met(f), 1);
  f.sender.sendInterfaceRemoval();
  await ask(f, npc, TALK_TO);
  assert.equal(box(f), OPTIONS);
  assert.deepEqual(options(f), optionTexts(LATER));

  const again = actor(t);
  PlayerSave.fromPlayer(f.p).applyToPlayer(again.p);
  PM.emitPlayerLogin({ player: again.p, username: again.p.getUsername() });
  assert.equal(met(again), 1);
  assert.equal(again.sender.getVarbit(D().getVarbitId(Conversation.MET)), 1);
});

test("nobody else's conversation is touched", (t) => {
  const { selectVariant, onMenu, answerCondition, onAction } = Conversation._test;
  const f = actor(t);
  const tutor = D().getNpcId(outside.npc);
  const other = D().getNpcId(data.arenaPete);
  const asked = (npcId) => ({ player: f.p, npcId, options: [{ text: "Can you teach me?" }] });
  assert.deepEqual([selectVariant(asked(other)), selectVariant(asked(tutor))], [null, "standard-dialogue-initial-dialogue"]);
  onMenu(asked(other));
  assert.equal(met(f), 0);
  onMenu(asked(tutor));
  assert.equal(met(f), 1);
  const text = "Without items held:";
  assert.deepEqual([answerCondition({ player: f.p, npcId: other, text }), answerCondition({ player: f.p, npcId: tutor, text })], [null, true]);
  const opened = (npcId) => {
    const event = { player: f.p, npcId, action: "open_interface", target: "PvP Challenges", handled: false };
    onAction(event);
    return event.handled;
  };
  assert.deepEqual([opened(other), opened(tutor)], [false, true]);
});

test("Information before he has been talked to doesn't cost the player his introduction", async (t) => {
  const f = actor(t);
  const npc = pete(t);
  await ask(f, npc, INFORMATION);
  assert.deepEqual(await listen(f), words(INFO));
  assert.equal(box(f), OPTIONS);
  f.sender.sendInterfaceRemoval();
  await ask(f, npc, TALK_TO);
  assert.deepEqual(await listen(f), words(INTRODUCTION));
});

test("asking to be taught, or for more challenges, opens his menu", async (t) => {
  const f = actor(t);
  const npc = pete(t);
  await ask(f, npc, TALK_TO);
  await listen(f);
  await pick(f, "Can you teach me?");
  assert.equal(menuOpen(f), false);
  await listen(f);
  tick(f);
  assert.equal(menuOpen(f), true);
  assert.equal(box(f), -1);
  f.sender.sendInterfaceRemoval();
  await ask(f, npc, TALK_TO);
  await pick(f, "Do you have any more challenges available?");
  await listen(f);
  tick(f);
  assert.equal(menuOpen(f), true);
  f.sender.sendInterfaceRemoval();
  await ask(f, npc, TALK_TO);
  await pick(f, "Do you have any more challenges available?");
  await listen(f);
  f.p.setLocation(new core.Location(3130, 3636, 0));
  tick(f);
  assert.equal(menuOpen(f), false, "not for a player who has walked off");
});

const bowman = () => {
  const found = [];
  core.World.getNpcs().forEach((npc) => { if (npc?.getId?.() === D().getNpcId(outside.show.npc)) found.push(npc); });
  return found;
};
function worldTick(f, npc) {
  tick(f);
  for (const victim of bowman()) {
    victim.getCombat().getHitQueue().process(cycle);
    victim.getTimers().process();
  }
  const queue = core.World.getAddNPCQueue?.();
  while (queue?.length) core.World.getNpcs().add(queue.shift());
  const gone = core.World.getRemoveNPCQueue();
  while (gone.length) core.World.getNpcs().remove(gone.shift());
}

test("he proves his skills on Bowman67, who falls and is gone, and the player asks what that was", async (t) => {
  const f = actor(t);
  const npc = pete(t);
  const strikes = [];
  const { performAnimation } = npc;
  npc.performAnimation = (animation) => {
    strikes.push(animation.getId());
    return performAnimation.call(npc, animation);
  };
  Common.saveVarbit(f.p, Conversation.MET, 1);
  await ask(f, npc, TALK_TO);
  await pick(f, "Can you prove your skills?");
  await listen(f);
  assert.equal(box(f), -1, "nothing is said while he shows it");
  worldTick(f, npc);
  assert.equal(bowman().length, 1);
  const [victim] = bowman();
  assert.equal(core.RegionManager.blocked(victim.getLocation(), null), false, "on open ground");
  assert.deepEqual([victim.ownerOnly, victim.owner === f.p], [true, true], "for this player's eyes only");
  for (let i = 0; i < outside.show.ticks && box(f) < 0; i++) worldTick(f, npc);
  assert.deepEqual(strikes, outside.show.strikes.map(({ anim }) => anim));
  assert.equal(victim.getHitpoints(), 0);
  assert.deepEqual((await listen(f))[0], ["player", "What did I just witness?"]);
  assert.deepEqual(options(f).includes("Do you have any more challenges available?") || options(f).includes("Can you teach me?"), true, `then his options again: ${options(f)}`);
  let seen = 0;
  for (let i = 0; i < 200; i++) {
    worldTick(f, npc);
    if (i > 2) seen += bowman().length;
  }
  assert.equal(seen, 0, "gone for good");
});

test("a player who walks off while he shows it is not followed by the rest", async (t) => {
  const f = actor(t);
  const npc = pete(t);
  Common.saveVarbit(f.p, Conversation.MET, 1);
  await ask(f, npc, TALK_TO);
  await pick(f, "Can you prove your skills?");
  await listen(f);
  f.p.setLocation(new core.Location(3130, 3636, 0));
  for (let i = 0; i < outside.show.ticks + 12; i++) worldTick(f, npc);
  assert.equal(box(f), -1);
  assert.equal(bowman().length, 0);
});

test("he doesn't go on over anything else the player has turned to while he shows it", async (t) => {
  const npc = pete(t);
  const turns = {
    "a step away": (f) => f.p.setLocation(new core.Location(BESIDE[0] + 1, BESIDE[1], 0)),
    "his Information": async (f) => {
      await ask(f, npc, INFORMATION);
      await listen(f);
    },
    "his menu": (f) => ask(f, npc, CHALLENGES),
    "a window": (f) => f.p.setInterfaceId(GUIDE_PRICES),
  };
  for (const [name, turn] of Object.entries(turns)) {
    const f = actor(t);
    Common.saveVarbit(f.p, Conversation.MET, 1);
    await ask(f, npc, TALK_TO);
    await pick(f, "Can you prove your skills?");
    await listen(f);
    await turn(f);
    const before = [box(f), menuOpen(f)];
    const said = [];
    for (let i = 0; i < outside.show.ticks + 3; i++) {
      worldTick(f, npc);
      if (box(f) === PLAYER_BOX) said.push(i);
    }
    assert.deepEqual([said, box(f), menuOpen(f)], [[], ...before], name);
  }
});

const noted = (name) => core.ItemDefinition.forId(D().getObjId(name)).getNoteId();
function finished(f, ...names) {
  for (const name of names) Common.saveVarbit(f.p, data.challenges[name].complete, 1);
}
async function askForRewards(f, npc) {
  await ask(f, npc, INFORMATION);
  assert.deepEqual(await listen(f), words(INFO));
  await pick(f, "How am I doing for rewards?");
}
const REFUSED = INFO.find((step) => step.type === "choice").options[1].steps[0].steps;

test("Information hands over what finished challenges left, once, and says what came", async (t) => {
  const f = actor(t);
  const npc = pete(t);
  skilled(f);
  await askForRewards(f, npc);
  assert.deepEqual(await listen(f), words(REFUSED), "nothing finished");
  finished(f, Prayer.NAME, Combo.NAME);
  f.messages.length = 0;
  await askForRewards(f, npc);
  assert.equal(box(f), -1);
  assert.deepEqual(f.messages, ["You receive 20x Blighted super restore(4).", "You receive 100x Blighted manta ray.", "You receive 50x Blighted karambwan."]);
  assert.deepEqual(["blighted_4dose2restore", "blighted_mantaray", "blighted_karambwan"].map((name) => f.inv.getAmount(noted(name))), [20, 100, 50]);
  await askForRewards(f, npc);
  assert.deepEqual(await listen(f), words(REFUSED), "nothing left");
});

test("below a total level of 750 he refuses, and without room he says so once and keeps the supplies", async (t) => {
  const f = actor(t);
  const npc = pete(t);
  finished(f, Prayer.NAME, Combo.NAME);
  await askForRewards(f, npc);
  assert.deepEqual(await listen(f), words(REFUSED));
  skilled(f);
  for (let slot = 0; slot < 27; slot++) f.inv.setItem(slot, new core.Item(core.ItemIdentifiers.SHARK, 1));
  f.messages.length = 0;
  await askForRewards(f, npc);
  assert.equal(f.inv.getAmount(noted("blighted_4dose2restore")), 20, "the first fits");
  assert.equal(f.messages.filter((text) => text === data.noRoomMessage).length, 1);
  assert.equal(f.inv.getAmount(noted("blighted_mantaray")), 0);
  f.inv.setItem(0, new core.Item(-1, 0));
  f.inv.setItem(1, new core.Item(-1, 0));
  await askForRewards(f, npc);
  assert.equal(f.inv.getAmount(noted("blighted_mantaray")), 100);
});

test("supplies that fit come even when an earlier challenge's don't", async (t) => {
  const f = actor(t);
  skilled(f);
  const [first, second] = [Combo.NAME, Prayer.NAME];
  const { challenges } = data;
  data.challenges = { [first]: challenges[first], [second]: challenges[second] };
  t.after(() => { data.challenges = challenges; });
  finished(f, first, second);
  for (let slot = 0; slot < 27; slot++) f.inv.setItem(slot, new core.Item(core.ItemIdentifiers.SHARK, 1));
  await askForRewards(f, pete(t));
  assert.deepEqual(["blighted_mantaray", "blighted_4dose2restore"].map((name) => f.inv.getAmount(noted(name))), [0, 20]);
  assert.equal(f.messages.at(-1), data.noRoomMessage);
});

test("supplies a full stack can't take stay with Pete until it can", async (t) => {
  const f = actor(t);
  const npc = pete(t);
  skilled(f);
  finished(f, Prayer.NAME, Combo.NAME);
  const MOST = 2147483647;
  const [restore, manta, karambwan] = ["blighted_4dose2restore", "blighted_mantaray", "blighted_karambwan"].map(noted);
  const held = () => [restore, manta, karambwan].map((item) => f.inv.getAmount(item));
  const claimed = () => [Prayer.NAME, Combo.NAME].map((name) => Boolean(Common.saved(f.p, data.challenges[name].claimed)));
  const have = (item, amount) => f.inv.setItem(f.inv.getSlotForItemId(item), new core.Item(item, amount));
  f.inv.setItem(0, new core.Item(restore, MOST));
  f.inv.setItem(1, new core.Item(karambwan, MOST - 49));
  for (const restores of [MOST, MOST - 19]) {
    have(restore, restores);
    f.messages.length = 0;
    await askForRewards(f, npc);
    assert.deepEqual([held(), claimed()], [[restores, 0, MOST - 49], [false, false]], "all of a challenge's supplies or none");
    assert.deepEqual(f.messages, [data.noRoomMessage]);
  }
  have(restore, MOST - 20);
  f.messages.length = 0;
  await askForRewards(f, npc);
  assert.deepEqual([held(), claimed()], [[MOST, 0, MOST - 49], [true, false]]);
  assert.deepEqual(f.messages, ["You receive 20x Blighted super restore(4).", data.noRoomMessage]);
  have(karambwan, MOST - 50);
  await askForRewards(f, npc);
  assert.deepEqual([held(), claimed()], [[MOST, 100, MOST], [true, true]]);
  await askForRewards(f, npc);
  assert.deepEqual(await listen(f), words(REFUSED), "nothing left");
});

test("Reclaim-items: he never holds anything, because a challenge gives it all back", async (t) => {
  const f = actor(t);
  await ask(f, pete(t), RECLAIM);
  assert.deepEqual(await listen(f), [["npc", "I'm not holding any of your items."]]);
});

test("he calls out to passers-by in the transcript's words, and nothing else speaks for him", (t) => {
  const f = actor(t);
  const npc = pete(t);
  f.p.setRegistered(false);
  assert.ok(core.World.getPlayers().add(f.p), "in the world");
  f.p.setRegistered(true);
  core.World.markActiveRegionsDirty();
  t.after(() => {
    core.World.getPlayers().remove(f.p);
    core.World.markActiveRegionsDirty();
  });
  const said = new Set();
  const at = [];
  let tick = 0;
  npc.forceChat = (text) => at.push(tick) && said.add(text);
  // Whole server ticks beside a player: the general chatter (NpcChatter) speaks only for NPCs near one.
  for (; tick < 4000; tick++) core.World.process();
  assert.equal(core.World.isLocationActive(npc.getLocation()), true, "control: somebody is near him to the end");
  const gaps = at.slice(1).map((called, i) => called - at[i]);
  const [least, most] = outside.callEvery;
  assert.ok(gaps.length > 100, "by himself, now and then");
  assert.ok(gaps.every((gap) => gap >= least && gap <= most), `${gaps}`);
  assert.ok(new Set(gaps).size > 5, "and never by the clock");
  const all = variants["overhead-dialogue"][0].options.map((option) => option.steps[0].npc);
  assert.deepEqual([...said].sort(), all.sort());
});

// ---------------------------------------------------------------- in the arena

function start(f, challenge) {
  const session = Session.start(f.p, Common.row(challenge.NAME), challenge.begin);
  f.p.setNeedsPlacement(false);
  return session;
}
const step = (f, session, tile = BESIDE_PARTNER) => f.p.setLocation(session.area.at(tile));
/** What is said over `npc`'s head from here on. */
function overhead(npc) {
  const said = [];
  npc.forceChat = (text) => said.push(text);
  return said;
}
async function askInside(f, session) {
  f.p.setLocation(session.pete.getLocation().transform(1, 0));
  await ask(f, session.pete, TALK_TO);
}

test("Prayer Protection: he explains it first, the partner waits, then calls the player over", async (t) => {
  const f = actor(t);
  const session = start(f, Prayer);
  const called = overhead(session.partner);
  step(f, session);
  tick(f, prayer.everyTicks * 2);
  assert.equal(session.clock, 0, "no attack while he is explaining");
  assert.deepEqual(await listen(f), fromPete(prayer.talk));
  tick(f);
  assert.equal(session.clock, 1);
  assert.deepEqual(called, [], "nobody is called over who is there already");
  step(f, session, data.arena.player);
  tick(f, data.invite.everyTicks * 2);
  assert.deepEqual(called, [data.invite.text, data.invite.text]);
  await askInside(f, session);
  assert.deepEqual(await listen(f), fromPete(prayer.talk.slice(1)));
});

function strike(f, session, name, protect) {
  session.attack = prayer.attacks.find((attack) => attack.npc === name);
  core.PrayerHandler.deactivatePrayers(f.p);
  if (protect) core.PrayerHandler.activatePrayerPrayerId(f.p, core.PrayerHandler[PRAYERS[session.attack.style]]);
  Prayer._test.strike(session);
}

test("Prayer Protection: what he says of each attack", async (t) => {
  const f = actor(t);
  const session = start(f, Prayer);
  await listen(f);
  const said = overhead(session.pete);
  const verdict = (name, protect) => {
    said.length = 0;
    session.count = 0;
    strike(f, session, name, protect);
    return [...said];
  };
  for (const { npc } of prayer.attacks) {
    const special = { pvptut_prayer_npc_voidwaker: ["Ah-ha, this one's not what it seems!", "Well spotted!"], pvptut_prayer_npc_gmaul_spec: ["Ah yes, the granite maul has a rather speedy special attack!", "Well done!"] };
    const [missed, blocked] = special[npc] ?? ["Not quite!", "Well done!"];
    assert.deepEqual([verdict(npc, false), verdict(npc, true)], [[missed], [blocked]], npc);
  }
});

test("Prayer Protection: other words the second time it is completed, and Talk-to then leads out", async (t) => {
  const f = actor(t);
  for (const wanted of [prayer.won, prayer.wonAgain]) {
    const session = start(f, Prayer);
    await listen(f);
    for (let i = 0; i < prayer.goal; i++) strike(f, session, prayer.attacks[0].npc, true);
    assert.equal(session.endless, true);
    step(f, session);
    tick(f, 3);
    assert.equal(session.clock, 0, "he speeds up once that is read");
    assert.deepEqual(await listen(f), fromPete(wanted));
    tick(f);
    assert.equal(session.clock, 1);
    await askInside(f, session);
    for (let i = 0; i < 6 && Session.sessionOf(f.p); i++) {
      core.TaskManager.processWalkTo(f.p.getIndex());
      tick(f);
    }
    assert.equal(Session.sessionOf(f.p) === null, true, "out again");
    f.p.setNeedsPlacement(false);
  }
});

/** Runs the round out with the player kept alive (or not). Every call in it, with who made it, in order. */
function playRound(f, session, alive = true) {
  const calls = [];
  const forced = core.NPC.prototype.forceChat;
  core.NPC.prototype.forceChat = function (text) {
    if (session.npcs.has(this)) calls.push([this.getId(), text]);
    return forced.call(this, text);
  };
  try {
    const { stage } = session;
    tick(f, session.rest);
    do {
      tick(f);
      if (alive) {
        f.p.getCombat().getHitQueue().clear();
        f.p.setHitpoints(FULL);
      }
    } while (session.round && session.stage === stage && !session.fallen);
    if (session.fallen) tick(f);
  } finally {
    core.NPC.prototype.forceChat = forced;
  }
  const id = (name) => D().getNpcId(name);
  const who = new Map([[id(data.arenaPete), "Pete"], [id("pvptut_combo_eating_npc_wizard"), "Walter"], [id("pvptut_combo_eating_npc_ranged_dbow_spec_2"), "O"],
    [id("pvptut_combo_eating_npc_ranged_dbow_spec_1"), "0"], [id("pvptut_combo_eating_npc_harm_orb_spec"), "Katara"]]);
  return calls.map(([npc, text]) => `${who.get(npc) ?? npc}: ${text}`);
}

const WALTER = "Walter: No more movement for you.";
/** Of each stage, and what is said overhead as the next one's talk opens. */
const CALLS = [
  [WALTER, "Pete: Eat now!", "Pete: Shark-Karam, in that order, as soon as you get hit!", "Pete: Great job."],
  [WALTER, "Pete: Eat now!", "Pete: Shark-Brew-Karam, as soon as the first attack hurts you!"],
  [WALTER, "Pete: Eat now!", "Pete: Shark-Brew-Karam, it's all about timing!", "Pete: You're doing well."],
  [WALTER, "O: Pineapple!", "0: Pineapple!", "Pete: Eat now and keep eating!", "O: Pineapple!", "0: Pineapple!", "Pete: Eat now!", "Pete: Shark-Brew-Karam, there's no time to waste!"],
];

test("Combo Eating: he explains each stage before it, and the calls in it are the transcript's, in its order", async (t) => {
  const f = actor(t);
  const session = start(f, Combo);
  for (const [index, wanted] of CALLS.entries()) {
    assert.equal(session.stage, index + 1);
    step(f, session);
    tick(f, 3);
    assert.equal(session.round === null, true, "not while he is explaining");
    assert.deepEqual(await listen(f), fromPete(combo.stages[index].talk));
    assert.deepEqual(playRound(f, session), wanted, `stage ${index + 1}`);
  }
  assert.deepEqual(await listen(f), fromPete(combo.won));
  step(f, session);
  for (let i = 0; i < 10; i++) {
    tick(f);
    assert.equal(session.round === null, true, "nothing more begins by itself");
  }
  assert.equal(session.stage, CALLS.length);
});

/** The fourth stage is just won, and Pete is saying so. */
async function toWon(f) {
  const session = start(f, Combo);
  for (let i = 0; i < combo.stages.length; i++) {
    await listen(f);
    step(f, session);
    playRound(f, session);
  }
  return session;
}

async function toExtended(f) {
  const session = await toWon(f);
  await listen(f);
  return session;
}

test("Combo Eating: 'Come talk to me.' is said over his head, once, when the chat box is closed, however that happens", async (t) => {
  for (const close of ["read", "walked away from", "asked something else"]) {
    const f = actor(t);
    const session = await toWon(f);
    const said = overhead(session.pete);
    tick(f, 3);
    assert.deepEqual(said, [], "not while the rest is still being read");
    if (close === "read") await listen(f);
    else if (close === "walked away from") f.sender.sendInterfaceRemoval();
    else {
      await askInside(f, session);
      assert.equal(box(f), OPTIONS);
      f.sender.sendInterfaceRemoval();
    }
    tick(f, 10);
    assert.deepEqual(said, close === "asked something else" ? [] : ["Come talk to me."], close);
    Session.end(f.p);
  }
});

test("Combo Eating: asked again in a stage that opened with praise, he explains it without the praise", async (t) => {
  const f = actor(t);
  const session = start(f, Combo);
  for (const [index, wanted] of [[1, "This next stage will test your timing and speed!"], [2, "Let's make sure that wasn't a fluke..."],
    [3, "Well done! Now make sure you keep eating after you survive the first attack!"]]) {
    await listen(f);
    step(f, session);
    playRound(f, session);
    await listen(f);
    assert.equal(session.stage, index + 1);
    const said = overhead(session.pete);
    await askInside(f, session);
    assert.deepEqual(await listen(f), [["npc", wanted]]);
    assert.deepEqual(said, []);
    delete session.pete.forceChat;
  }
});

test("Combo Eating: a stage begun again has its own words, and a returning player a shorter welcome", async (t) => {
  const f = actor(t);
  let session = start(f, Combo);
  const again = [null, "Pete: It's tight timing, but you'll get it down!", "Pete: Let's make sure it wasn't a fluke!", "Pete: Shark-Brew-Karam! You must try eat it in one go!"];
  for (const line of again) {
    await listen(f);
    step(f, session);
    f.messages.length = 0;
    const calls = playRound(f, session, false);
    assert.equal(calls.at(-1), line ?? calls.at(-1));
    assert.equal(calls.filter((call) => again.includes(call)).length, line ? 1 : 0);
    assert.deepEqual(f.messages.filter((text) => text === combo.stages[3].againMessage).length, line === again[3] ? 1 : 0);
    assert.equal(box(f), -1, "nothing to read before another go");
    step(f, session);
    playRound(f, session);
  }
  Session.end(f.p);
  f.p.setNeedsPlacement(false);
  session = start(f, Combo);
  assert.deepEqual(await listen(f), fromPete(combo.back));
  await askInside(f, session);
  assert.deepEqual(await listen(f), fromPete(combo.stages[0].talk.slice(1)), "asked, he explains it all the same");
});

test("Combo Eating: Blink calls over a player who keeps away", async (t) => {
  const f = actor(t);
  const session = start(f, Combo);
  const said = overhead(session.partner);
  tick(f, data.invite.everyTicks * 2);
  assert.deepEqual(said, [], "not while Pete is speaking");
  await listen(f);
  tick(f, data.invite.everyTicks * 2);
  assert.deepEqual(said, [data.invite.text, data.invite.text]);
});

test("Combo Eating: the extended challenge begins when Pete is asked, and asked for once more after a fall", async (t) => {
  const f = actor(t);
  const session = await toExtended(f);
  const ids = () => [...session.npcs].map((npc) => npc.getId());
  const katara = D().getNpcId(combo.extended.attack.npc);
  for (let go = 0; go < 2; go++) {
    await askInside(f, session);
    const said = overhead(session.pete);
    await pick(f, combo.ask.extended);
    assert.deepEqual(said, ["Keep your health high!"]);
    delete session.pete.forceChat;
    const calls = playRound(f, session, false);
    assert.equal(calls[0], WALTER);
    assert.deepEqual(calls.slice(-2), ["Pete: Eat three food in one go, or you will fall behind!", "Katara: F"]);
    assert.equal(f.p.getTimers().has(core.TimerKey.FREEZE), false);
    step(f, session);
    for (let i = 0; i <= combo.extended.staysTicks; i++) {
      assert.equal(ids().includes(katara), true, "she stays long enough to be heard");
      tick(f);
    }
    assert.equal(ids().includes(katara), false);
    tick(f, 10);
    assert.equal(session.round === null, true, "and nothing begins until he is asked");
  }
});

test("Combo Eating: a fall in the go before doesn't end the one just asked for", async (t) => {
  const f = actor(t);
  const session = await toExtended(f);
  await askInside(f, session);
  await pick(f, combo.ask.extended);
  await askInside(f, session);
  for (let i = 0; i < 100 && !session.fallen; i++) tick(f);
  assert.equal(session.fallen, true);
  const queue = f.p.getCombat().getHitQueue();
  queue.addPendingDamage([new core.HitDamage(50, core.HitMask.RED)]);
  await pick(f, combo.ask.extended);
  assert.equal(queue.hasPendingWork(), false, "no hit of the last one is left to land");
  tick(f);
  assert.equal(session.round !== null, true);
  assert.equal(session.round.tick, 1, "the new go is under way");
  assert.equal(f.p.getHitpoints(), FULL);
});

test("Combo Eating: he praises a long run, and can be asked in the middle of one, which doesn't hold it up", async (t) => {
  const f = actor(t);
  const session = await toExtended(f);
  await askInside(f, session);
  await pick(f, combo.ask.extended);
  const said = overhead(session.pete);
  const { firstAt, everyTicks, cheerEvery, cheers } = combo.extended;
  const survive = (ticks) => { for (let i = 0; i < ticks; i++) { tick(f); f.p.getCombat().getHitQueue().clear(); f.p.setHitpoints(FULL); } };
  survive(firstAt + everyTicks * (cheerEvery - 1) + 1); // an attack is survived the tick after it
  const tiles = [f.p, ...session.npcs].map((mobile) => String(mobile.getLocation()));
  assert.equal(new Set(tiles).size, tiles.length, "nobody stands on Pete or the player");
  assert.equal(session.score, cheerEvery);
  assert.equal(said.length, 1);
  assert.equal(cheers.includes(said[0]), true);
  await askInside(f, session);
  assert.equal(box(f), OPTIONS);
  survive(everyTicks * 3);
  assert.equal(session.score > cheerEvery + 1, true, "the attacks go on while he is asked");
  await pick(f, combo.ask.extended);
  assert.equal(session.score, 0, "another go counts from 0");
  assert.equal(session.npcs.size, 2, "without the last one's opponents");
  await askInside(f, session);
  await pick(f, combo.ask.leave);
  assert.equal(Session.sessionOf(f.p) === null, true);
});
