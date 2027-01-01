// Run after `yarn build`: node --test tests/archery-competition.test.cjs
// The target clicks follow the rev 243 capture local 1003245 (Targets.ArcheryCompetition's header).
const assert = require("node:assert/strict");
const { test, beforeEach } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { PluginManager } = require("../dist/plugins/PluginManager");

const ArcheryCompetition = require("../plugins/minigames/ArcheryCompetition.plugin");
const Session = require("../plugins/minigames/archerycompetition/Session.ArcheryCompetition");
const Judge = require("../plugins/minigames/archerycompetition/Judge.ArcheryCompetition");
const Targets = require("../plugins/minigames/archerycompetition/Targets.ArcheryCompetition");

const CORE = PluginManager.getCoreApi();
const ItemIds = CORE.ItemIdentifiers;

let installedCore;
let projectileSends;
let targetRoute;
let tasks;
let sounds;

function install() {
  const core = { ...CORE };
  projectileSends = [];
  tasks = [];
  sounds = [];
  core.Projectile = class {
    constructor(...args) { this.args = args; this.extra = {}; }
    withSource() { return this; }
    withAngle(angle) { this.extra.angle = angle; return this; }
    withProgress(progress) { this.extra.progress = progress; return this; }
    sendProjectile() { projectileSends.push({ args: this.args, ...this.extra }); }
  };
  core.TaskManager = { submit: (task) => tasks.push(task) };
  core.Sounds = { sendSound: (_, sound) => sounds.push(sound.getId?.() ?? sound.id) };
  Session._test.reset();
  Session._test.init({ core, emitCustomEvent() {} });
  Judge._test.init({ core, emitCustomEvent() {} });
  Targets({ core, onObjectInteraction() {}, onObjectRoute: (handler) => { targetRoute = handler; } });
  return core;
}

/** Runs every submitted task as if its delay had passed. */
function runTasks() {
  const due = tasks.splice(0);
  for (const task of due) task.execute();
}

const IN_PEN = [2672, 3420];
const TARGET = { getLocation: () => new CORE.Location(2679, 3426, 0), getSize: () => 1 };
const fire = (p, object = TARGET) => Targets._test.fireAt({ player: p, objectId: CORE.ObjectIdentifiers.TARGET_2, object });

/** One whole shot: the arrow leaves and lands. */
const shot = (p) => (Session.useArrow(p) ? Session.scoreShotFor(p) : null);

/** Wields the judge's arrows from the inventory, as the player does before shooting. */
function wear(p) {
  const amount = p.items.get(ItemIds.BRONZE_ARROW) ?? 0;
  p.items.delete(ItemIds.BRONZE_ARROW);
  p.equipment[CORE.Equipment.AMMUNITION_SLOT] = new CORE.Item(ItemIds.BRONZE_ARROW, amount);
}

const worn = (p) => {
  const ammo = p.equipment[CORE.Equipment.AMMUNITION_SLOT];
  return ammo && ammo.getId() === ItemIds.BRONZE_ARROW ? ammo.getAmount() : 0;
};

function player({ ranged = 60, coins = 1000, arrows = 0, weapon = 841, at = IN_PEN } = {}) {
  const attributes = new Map();
  const items = new Map();
  if (coins > 0) items.set(ItemIds.COINS, coins);
  if (arrows > 0) items.set(ItemIds.BRONZE_ARROW, arrows);
  const equipment = new Array(14).fill(null);
  equipment[CORE.Equipment.WEAPON_SLOT] = weapon === null ? null : { getId: () => weapon };
  const p = {
    messages: [], spam: [], xp: 0, animationIds: [], graphics: [], items, dialogues: [], equipment,
    varps: {}, strings: {}, interfaces: [], facing: null,
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    getInventory: () => ({
      getAmount: (id) => items.get(id) ?? 0,
      contains: (id) => (items.get(id) ?? 0) > 0,
      getFreeSlots: () => 28 - items.size,
      getAddableAmount: (item) => ((items.get(item.getId()) ?? 0) > 0 || items.size < 28 ? item.getAmount() : 0),
      deleteNumber: (id, n) => items.set(id, (items.get(id) ?? 0) - n),
      addItem: (item) => items.set(item.getId(), (items.get(item.getId()) ?? 0) + item.getAmount()),
      forceAdd: (_, item) => items.set(item.getId(), (items.get(item.getId()) ?? 0) + item.getAmount()),
    }),
    getEquipment: () => ({ getItems: () => equipment, refreshItems() {} }),
    getSkillManager: () => ({
      getCurrentLevel: (skill) => (skill === CORE.Skill.RANGED ? ranged : 1),
      addExperiences: (_, xp) => { p.xp += xp; },
    }),
    getMovementQueue: () => ({ isMovementBlocked: () => false, getBlockMovementGeneration: () => 0 }),
    getPacketSender: () => ({
      sendInterfaceRemoval() {},
      sendConfig: (id, value) => { p.varps[id] = value; },
      sendString: (text, id) => { p.strings[id] = text; },
      sendInterface: (id) => p.interfaces.push(id),
      sendTypedMessage: (type, text) => p.spam.push(text),
    }),
    getDialogueManager: () => ({ startDialogues: (chain) => { p.dialogues.push(chain); } }),
    sendMessage: (message) => p.messages.push(message),
    performAnimation: (animation) => p.animationIds.push(animation.getId()),
    performGraphicInSlot: (slot, graphic) => p.graphics.push([slot, graphic.getId(), graphic.getHeight?.()]),
    setPositionToFace: (location) => { p.facing = location; },
    isRegistered: () => true,
    getLocation: () => new CORE.Location(at[0], at[1], 0),
    getSize: () => 1,
    getPrivateArea: () => null,
  };
  return p;
}

function dialogueTexts(player) {
  return player.dialogues.flatMap((chain) =>
    [...chain.getDialogues().values()].map((entry) => entry.getText?.() ?? ""));
}

function chooseOption(player, index) {
  const chain = player.dialogues.at(-1);
  const option = [...chain.getDialogues().values()].find((entry) => entry instanceof CORE.OptionDialogue);
  assert.ok(option, "an option menu is open");
  option.execute(index);
}

beforeEach(() => {
  installedCore = install();
});

test("the plugin is a members plugin and exposes the scoring seams", () => {
  assert.equal(ArcheryCompetition.name, "ArcheryCompetition");
  assert.equal(ArcheryCompetition.members, true);
  assert.equal(ArcheryCompetition._test.scoreShot, Session.scoreShot);
  assert.equal(typeof ArcheryCompetition._test.sessions?.get, "function");
});

test("wiki accuracy formula and ring chain, first failed bucket scores the ring before it", () => {
  assert.ok(Math.abs(Session.accuracy(200, 1000) - 200 / 2002) < 1e-12);
  assert.ok(Math.abs(Session.accuracy(2000, 1000) - (1 - 1002 / 4002)) < 1e-12);
  assert.ok(Math.abs(Session.accuracy(1000, 1000) - (1 - 1002 / 2002)) < 1e-12);

  const seq = (...values) => {
    let i = 0;
    return () => values[i++] ?? 1;
  };
  assert.equal(Session.scoreShot(1000, () => 0.99).score, 0, "fails black");
  assert.equal(Session.scoreShot(16000, seq(0, 0, 0.99)).score, 20, "black and blue, fails red");
  assert.equal(Session.scoreShot(16000, seq(0, 0, 0, 0.99)).score, 30, "fails yellow");
  assert.equal(Session.scoreShot(16000, () => 0).score, 100, "bullseye");
  assert.equal(Session.scoreShot(16000, () => 0).caption, "Bulls-Eye!");
});

test("score becomes XP at 1 per 2 points and tickets at 1 per 10 points", () => {
  assert.equal(Session.xpFor(50), 25);
  assert.equal(Session.xpFor(0), 0);
  assert.equal(Session.ticketsFor(0), 0);
  assert.equal(Session.ticketsFor(9), 0);
  assert.equal(Session.ticketsFor(10), 1);
  assert.equal(Session.ticketsFor(95), 9);
  assert.equal(Session.scoreMessage(0), "You haven't started yet.");
  assert.equal(Session.scoreMessage(50), "Not bad, keep going.");
  assert.equal(Session.scoreMessage(85), "Not bad, keep going.");
  assert.equal(Session.scoreMessage(90), "You're pretty good, keep it up.");
  Session._test.setAttackRoll(() => 1234);
  assert.equal(Session.attackRoll(player()), 1234);
});

test("a round costs 200 coins and 10 arrows, and under 40 Ranged is refused", () => {
  const low = player({ ranged: 39 });
  assert.equal(Session.startRound(low), false);
  assert.equal(low.items.get(ItemIds.COINS), 1000);
  assert.equal(Session.sessionOf(low), null);

  const p = player({ ranged: 40 });
  assert.equal(Session.startRound(p), true);
  assert.equal(p.items.get(ItemIds.COINS), 800);
  assert.equal(p.items.get(ItemIds.BRONZE_ARROW), 10);
  assert.deepEqual(Session.sessionOf(p), { shots: 0, fired: 0, score: 0, provided: 10, finished: false, pending: false, ticketsAwarded: false });
  assert.equal(p.varps[156], 1, "targetcount is 1 once paid (1003245 tick 130)");
  assert.equal(Session.startRound(p), false, "no restart mid-round");
  assert.equal(p.items.get(ItemIds.COINS), 800);
});

test("a round is exactly 10 shots, each scoring its ring and XP share", () => {
  Session._test.setAttackRoll(() => 16000);
  Session._test.setRandom(() => 0);
  const p = player({ ranged: 60 });
  Session.startRound(p);
  wear(p);
  for (let i = 0; i < 10; i++) assert.equal(shot(p).score, 100);
  assert.equal(shot(p), null, "11th shot is refused");
  const session = Session.sessionOf(p);
  assert.equal(session.shots, 10);
  assert.equal(session.score, 1000);
  assert.equal(session.finished, true);
  assert.equal(p.xp, 500);
  assert.equal(worn(p), 0, "all ten worn arrows used");
  assert.equal(p.varps[156], 11, "targetcount 11 after the tenth shot");
  assert.equal(p.varps[157], 1000);
});

test("tickets are floor(points / 10) and a repeated claim pays nothing more", () => {
  Session._test.setAttackRoll(() => 16000);
  Session._test.setRandom(() => 0);
  const p = player({});
  Session.startRound(p);
  wear(p);
  for (let i = 0; i < 10; i++) shot(p);
  Session.sessionOf(p).score = 95;
  assert.equal(Session.claimTickets(p), 9);
  assert.equal(Session.claimTickets(p), 0);
  assert.equal(Session.claimTickets(p), 0);
  assert.equal(p.items.get(ItemIds.ARCHERY_TICKET), 9);
});

test("a replay starts at score 0 with a fresh 10 arrows", () => {
  Session._test.setAttackRoll(() => 16000);
  Session._test.setRandom(() => 0);
  const p = player({});
  Session.startRound(p);
  wear(p);
  for (let i = 0; i < 10; i++) shot(p);
  Session.claimTickets(p);
  assert.equal(p.varps[156], 0, "the payout clears targetcount (1003245 tick 321)");
  assert.equal(p.varps[157], 0, "and targetscore");
  assert.equal(Session.startRound(p), true);
  assert.equal(p.items.get(ItemIds.COINS), 600);
  const next = Session.sessionOf(p);
  assert.equal(next.score, 0);
  assert.equal(next.shots, 0);
  assert.equal(next.finished, false);
  assert.equal(p.items.get(ItemIds.BRONZE_ARROW), 10);
});

test("logging out mid-round clears the round, takes back the arrows and owes no tickets", () => {
  const hooks = {};
  Session({
    core: installedCore,
    persistAttribute() {},
    onPlayerLogout: (fn) => { hooks.logout = fn; },
    onPlayerDisconnect: (fn) => { hooks.disconnect = fn; },
    onPlayerDeath: (fn) => { hooks.death = fn; },
  });
  Session._test.setAttackRoll(() => 16000);
  Session._test.setRandom(() => 0);
  const p = player({});
  Session.startRound(p);
  wear(p);
  shot(p);
  shot(p);
  shot(p);
  assert.equal(worn(p), 7);
  hooks.logout({ player: p });
  assert.equal(Session.sessionOf(p), null);
  assert.equal(worn(p), 0, "the judge takes back the worn arrows");
  assert.equal(p.items.get(ItemIds.ARCHERY_TICKET) ?? 0, 0);
});

test("the target needs a bow that can fire bronze arrows", () => {
  assert.equal(Session.bowEquipped(player({ weapon: 841 })), true, "shortbow");
  assert.equal(Session.bowEquipped(player({ weapon: 9185 })), false, "rune crossbow");
  assert.equal(Session.bowEquipped(player({ weapon: null })), false, "unarmed");
});

test("Fire-at from the pen shoots as captured, and the result shows three ticks later", () => {
  Session._test.setAttackRoll(() => 16000);
  Session._test.setRandom(() => 0);
  const p = player({});
  Session.startRound(p);
  wear(p);
  fire(p);
  // 1003245 tick 157: everything but the result on the click tick.
  assert.deepEqual(p.animationIds, [426], "human_bow");
  assert.deepEqual(p.graphics, [[1, 19, 96]], "bronze_arrow_launch in slot 1 at height 96");
  assert.deepEqual(sounds, [2693], "arrowlaunch2");
  assert.deepEqual(p.spam, ["You carefully aim at the target..."]);
  assert.equal(projectileSends.length, 1);
  const [from, to, , id, start, end, startHeight, endHeight] = projectileSends[0].args;
  assert.deepEqual([from.getX(), from.getY(), to.getX(), to.getY()], [2672, 3420, 2679, 3426]);
  assert.deepEqual([id, start, end, startHeight, endHeight, projectileSends[0].angle, projectileSends[0].progress],
    [10, 41, 81, 163, 146, 15, 11], "bronze_arrow_travel as captured from 7 tiles");
  assert.equal(worn(p), 9, "one worn arrow used");
  assert.equal(p.facing.getX(), 2679);
  assert.equal(Session.sessionOf(p).score, 0, "nothing scored yet");
  assert.deepEqual(p.interfaces, []);
  fire(p);
  assert.equal(worn(p), 9, "a second click while the arrow flies does nothing");
  runTasks();
  assert.equal(Session.sessionOf(p).score, 100);
  assert.equal(p.varps[156], 2, "targetcount");
  assert.equal(p.varps[157], 100, "targetscore");
  assert.equal(p.varps[158], 0, "the bulls-eye marker");
  assert.equal(p.strings[(325 << 16) | 123], "Bulls-Eye!");
  assert.deepEqual(p.interfaces, [325], "the Target View opens");
  assert.equal(p.xp, 50);
  fire(p, TARGET);
  Targets._test.fireAt({ player: p, objectId: 829, object: TARGET });
  assert.equal(p.animationIds.length, 2, "another Target object is ignored");
});

test("a miss shows Missed! with no marker and no XP", () => {
  Session._test.setAttackRoll(() => 1);
  Session._test.setRandom(() => 0.99);
  const p = player({});
  Session.startRound(p);
  wear(p);
  fire(p);
  runTasks();
  assert.equal(p.strings[(325 << 16) | 123], "Missed!");
  assert.equal(p.varps[158], 11, "no marker (1003245 tick 160)");
  assert.equal(p.xp, 0);
});

test("the refusals: no round, no bow, the judge's arrows not worn, away from the hay bales", () => {
  const none = player({});
  fire(none);
  assert.deepEqual(none.messages, ["Maybe you should ask before using those."]);

  const unarmed = player({ weapon: null });
  Session.startRound(unarmed);
  wear(unarmed);
  fire(unarmed);
  assert.ok(dialogueTexts(unarmed).includes("You need a bow to take part in the competition."));

  const otherArrows = player({});
  Session.startRound(otherArrows);
  otherArrows.equipment[CORE.Equipment.AMMUNITION_SLOT] = new CORE.Item(ItemIds.AMETHYST_ARROW, 100);
  fire(otherArrows);
  assert.ok(dialogueTexts(otherArrows).includes("I suggest you use the 10 bronze arrows I gave you."));

  const byTargets = player({ at: [2681, 3429] });
  Session.startRound(byTargets);
  wear(byTargets);
  fire(byTargets);
  assert.deepEqual(byTargets.messages, ["You should probably be behind the hay bales."]);
  for (const refused of [unarmed, otherArrows, byTargets]) assert.deepEqual(refused.animationIds, [], "nothing shot");
});

test("after the tenth shot the next Fire-at pays out with the judge's line", () => {
  Session._test.setAttackRoll(() => 16000);
  Session._test.setRandom(() => 0);
  const p = player({});
  Session.startRound(p);
  wear(p);
  for (let i = 0; i < 10; i++) { fire(p); runTasks(); }
  assert.equal(p.varps[156], 11);
  fire(p);
  assert.equal(p.items.get(ItemIds.ARCHERY_TICKET), 100);
  assert.ok(dialogueTexts(p).some((text) => text.startsWith("Well done. Your score is: 1000. For that score you will receive 100 Archery tickets.")));
  assert.equal(p.varps[156], 0);
  assert.equal(p.varps[157], 0);
});

test("Fire-at is an approach op, never a walk to the target", () => {
  const p = player({});
  for (const started of [false, true]) {
    if (started) Session.startRound(p);
    const route = { player: p, objectId: CORE.ObjectIdentifiers.TARGET_2, destination: null };
    targetRoute(route);
    assert.equal(route.destination, null);
    assert.equal(route.approachRange, 10);
  }
  const used = { player: p, objectId: CORE.ObjectIdentifiers.TARGET_2, destination: null, itemId: 882 };
  targetRoute(used);
  assert.equal(used.approachRange, undefined, "an item used on a target walks up as any loc");
});

test("the judge refuses under 40 Ranged", () => {
  const low = player({ ranged: 30 });
  Judge._test.talkTo({ player: low });
  assert.ok(dialogueTexts(low).some((text) => text.includes("Ranged level of 40")));
  assert.equal(Session.sessionOf(low), null);
});

test("the judge's finishing dialogue pays once and offers the replay", () => {
  Session._test.setAttackRoll(() => 16000);
  Session._test.setRandom(() => 0);
  const p = player({});
  Session.startRound(p);
  wear(p);
  for (let i = 0; i < 10; i++) shot(p);
  Judge._test.talkTo({ player: p });
  assert.equal(p.items.get(ItemIds.ARCHERY_TICKET), 100);
  assert.ok(dialogueTexts(p).some((text) => text.includes("Well done. Your score is: 1000.")));
  Judge._test.talkTo({ player: p });
  assert.equal(p.items.get(ItemIds.ARCHERY_TICKET), 100, "re-opening the line pays nothing more");
});

test("buying replacements reconciles the loan: a paid-out round leaves the player's own arrows untouched", () => {
  const p = player();
  assert.equal(Session.startRound(p), true);
  // Lose three of the judge's arrows, then buy the missing three back for the flat fee.
  p.getInventory().deleteNumber(ItemIds.BRONZE_ARROW, 3);
  assert.equal(Session.buyArrows(p), 3);
  assert.equal(p.items.get(ItemIds.COINS), 700);
  assert.equal(Session.sessionOf(p).provided, 10, "outstanding loan reconciled to the shots left; lost arrows written off");
  // The player's own fletched stack joins the pack, then the round is shot to completion.
  p.getInventory().addItem(new CORE.Item(ItemIds.BRONZE_ARROW, 20));
  wear(p);
  Session._test.setAttackRoll(() => 1234);
  for (let i = 0; i < 10; i++) assert.ok(shot(p), `shot ${i + 1}`);
  assert.equal(Session.sessionOf(p).finished, true);
  Session.claimTickets(p);
  Session.endRound(p);
  assert.equal(worn(p), 20, "cleanup after payout takes none of the player's own arrows");
});

test("starting without 200 coins is refused with the wiki lines", () => {
  const p = player({ coins: 0 });
  Judge._test.talkTo({ player: p });
  chooseOption(p, 1); // the one-based choice native resumes carry: "Sure, I'll give it a go."
  const texts = dialogueTexts(p);
  assert.ok(texts.includes("Oops, I don't have enough coins on me..."));
  assert.ok(texts.includes("Never mind, come back when you've got enough."));
  assert.equal(Session.sessionOf(p), null);
  assert.equal(p.items.get(ItemIds.COINS) ?? 0, 0);
});
