// Run after `yarn build`: node --test tests/fremennik-trials-scene-interrupts.test.cjs
//
// The scenes that hold the player (the performance, Manni's contest, Koschei's changes and the kneeling pass) on every tick: no
// click of the client does anything in them, and a real death, both teleports, a move or a logout ends them at once, with nothing of
// theirs heard, seen, given or voted wherever the player went.
require("./helpers/clean-hook-log.cjs");
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const lab = require("./helpers/fremennik-trials-interrupts.cjs");
const { h, REGIONS, LUMBRIDGE, INTERRUPTIONS, at, near, each, logout, send, equip, clicks, clicksDoNothing, startTalk, actor, trial, amount, carried, saved } = lab;

let I, N;
before(async () => {
  await h.setup(REGIONS, { definitions: true });
  I = h.core.ItemIdentifiers;
  N = h.core.NpcIdentifiers;
});
after(h.teardown);

const ON_STAGE = [2659, 3685, 0], ARENA = [2664, 10093, 2], BALCONY = [2667, 3692, 1];
/** Every packet a scene of the quest could send, from now on. */
const SCENE_PACKETS = ["sendJingle", "sendSong", "sendSound", "sendCameraShake", "sendCameraReset", "sendInterface", "sendGraphic", "sendEntityHint"];
function record(f) {
  const sent = [], sender = f.player.getPacketSender(), chat = f.player.forceChat.bind(f.player);
  for (const name of SCENE_PACKETS) {
    const original = sender[name].bind(sender);
    sender[name] = (...args) => { sent.push(name); return original(...args); };
  }
  f.player.forceChat = (text) => { sent.push(`says ${text}`); return chat(text); };
  f.sent = sent;
}
const OTHERS = /^Oh dear, you are dead|music track|gravestone|items/i;
const heard = (f, from) => f.messages.slice(from).map(({ text }) => text).filter((text) => !OTHERS.test(text));

/** What a death sends of its own: its jingle, and the camera and the player free again. */
const OF_DEATH = ["sendJingle", "sendCameraReset"];

/**
 * Interrupts and plays on: from then nothing of the scene, the player free, and in Lumbridge for good. A line already up may stay
 * after a bare move, and goes on to nothing. `may`: what the scene sends to end itself.
 */
async function leaves(f, interrupt, what, { may = [], tick = h.tick, ticks = 25, line = null } = {}) {
  record(f);
  const was = saved(f), messages = f.messages.length, animations = f.animations.length;
  interrupt(f);
  const own = f.animations.slice(animations).length;
  let away = null;
  for (let i = 0; i < ticks; i++) {
    tick(f);
    if (near(f, LUMBRIDGE)) away ??= f.tick;
    if (away !== null) {
      assert.ok(near(f, LUMBRIDGE), `${what}: pulled back to ${at(f)}`);
      if (f.tick > away) {
        assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, `${what}: held`);
        assert.equal(f.player.isUntargetable(), false, `${what}: untargetable`);
      }
    }
    const up = h.shown(f)?.text ?? null;
    assert.ok(up === null || up === line, `${what}: "${up}"`);
  }
  assert.ok(away, `${what}: still at ${at(f)}`);
  assert.deepEqual(saved(f), was, what);
  assert.deepEqual(heard(f, messages), [], what);
  const ofScene = f.sent.filter((name) => !may.includes(name) && !(interrupt === INTERRUPTIONS.death && OF_DEATH.includes(name)));
  assert.ok(f.sent.filter((name) => name === "sendJingle").length <= 1, `${what}: a jingle of the scene`);
  assert.deepEqual(ofScene.filter((name) => !/^send(Sound|Song|Graphic)$/.test(name)), [], what);
  const scene = new Set([1318, 1319, 1320, 1321, 1327, 1330, 1331, 1332]);
  assert.deepEqual(f.animations.slice(animations + own).map(({ id }) => id).filter((id) => scene.has(id)), [], what);
  if (h.shown(f)) await h.continueLine(f);
  assert.equal(h.shown(f), null, `${what}: the line went on`);
  assert.deepEqual(saved(f), was, what);
}

// ---- the performance ----

async function perform(t) {
  const f = actor(t, { at: ON_STAGE, trials: { BARD: 1 }, items: [I.ENCHANTED_LYRE] });
  equip(f);
  await send(f, { type: "inventory_action", widgetId: 149 << 16, itemId: I.ENCHANTED_LYRE, slot: f.player.getInventory().getSlotForItemId(I.ENCHANTED_LYRE), option: "Play", optionIndex: 0 });
  assert.equal(f.messages.at(-1).text, "You withdraw your lyre.");
  return f;
}
const PERFORMANCE = 18, stillHis = (f, what) => {
  assert.equal(trial(f, "BARD"), 1, `${what}: no vote`);
  assert.equal(amount(f, I.LYRE), 0, `${what}: still enchanted`);
};

test("the performance: no click of the client does anything on any tick or at Olaf's lines", async () => {
  await each(async (t) => {
    const f = await perform(t);
    for (let tick = 0; tick <= PERFORMANCE; tick++) {
      await clicksDoNothing(f, `tick ${tick}`);
      if (tick < PERFORMANCE) h.tick(f);
    }
    assert.ok(h.shown(f)?.text.startsWith("Wow! That was awesome!"));
    h.ticks(f, 30);
    await clicksDoNothing(f, "Olaf's first line, later");
    await h.continueLine(f);
    await clicksDoNothing(f, "Olaf's second line");
    assert.equal(trial(f, "BARD"), 1);
    await h.continueLine(f);
    assert.equal(trial(f, "BARD"), 2);
    assert.equal(amount(f, I.LYRE), 1);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  });
});

test("the performance broken off on any tick and at both of Olaf's lines: no vote, and the lyre stays enchanted", async () => {
  for (let tick = 0; tick <= PERFORMANCE + 1; tick++) for (const [name, interrupt] of Object.entries(INTERRUPTIONS)) await each(async (t) => {
    const f = await perform(t);
    h.ticks(f, Math.min(tick, PERFORMANCE));
    if (tick > PERFORMANCE) await h.continueLine(f);
    const line = h.shown(f)?.text ?? null, what = `${name} on tick ${tick}`, group = f.player.getPacketSender().getChatboxGroupId();
    await leaves(f, interrupt, what, { line });
    if (name !== "death") stillHis(f, what);
    assert.equal(trial(f, "BARD"), 1, what);
    if (line) await send(f, { type: "dialogue_continue", widgetId: (group << 16) | 5, childIndex: -1 });
    h.ticks(f, 2);
    assert.equal(trial(f, "BARD"), 1, what);
  });
});

test("Olaf's lines continued by the client after a teleport's cast or the killing blow: no vote", async () => {
  for (const [name, interrupt] of Object.entries(INTERRUPTIONS)) for (const lines of [0, 1]) await each(async (t) => {
    const f = await perform(t);
    h.ticks(f, PERFORMANCE);
    if (lines) await h.continueLine(f);
    interrupt(f);
    for (let i = 0; i < 3; i++) await h.continueLine(f);
    h.ticks(f, 8);
    assert.equal(trial(f, "BARD"), 1, name);
    assert.equal(amount(f, I.LYRE), 0, name);
  });
});

test("a logout in the performance: no vote, and the next one is a whole one", async () => {
  for (const tick of [0, 1, 9, PERFORMANCE]) await each(async (t) => {
    const f = await perform(t);
    h.ticks(f, tick);
    logout(f);
    h.ticks(f, 25);
    stillHis(f, `tick ${tick}`);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  });
});

// ---- Manni's contest ----

/** The contest under way, on the tick of its start. */
async function contest(t, { win = false } = {}) {
  const f = actor(t, { trials: { REVELLER: 1 }, flags: win ? 2 : 0, items: [I.KEG_OF_BEER] });
  equip(f);
  await enter(f);
  return f;
}
async function enter(f) {
  startTalk(f, N.MANNI_THE_REVELLER);
  for (let i = 0; i < 20 && h.shown(f)?.who !== "menu"; i++) await h.continueLine(f);
  await h.choose(f, "Yes");
  for (let i = 0; i < 5 && h.shown(f); i++) await h.continueLine(f);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), true);
}
/** Ticks from the start to the talk after it, and the tick the camera begins to shake. */
const LOST = 15, WON = 12, SHAKES = 9;

test("the contest, won or lost: no click of the client does anything on any tick", async () => {
  for (const win of [false, true]) await each(async (t) => {
    const f = await contest(t, { win });
    for (let tick = 0; tick < (win ? WON : LOST) - 1; tick++) {
      await clicksDoNothing(f, `tick ${tick}`);
      h.tick(f);
    }
    h.ticks(f, 3);
    assert.ok(h.shown(f), "then the talk goes on");
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  });
});

test("the contest broken off on any tick: no vote, no more drinks, and no shaking camera left behind", async () => {
  for (const win of [false, true]) for (let tick = 0; tick <= (win ? WON : LOST) + 2; tick++) for (const [name, interrupt] of Object.entries(INTERRUPTIONS)) await each(async (t) => {
    const f = await contest(t, { win }), what = `${name} on tick ${tick}, ${win ? "won" : "lost"}`;
    record(f);
    h.ticks(f, tick);
    const shaking = f.sent.includes("sendCameraShake") && !f.sent.includes("sendCameraReset"), line = h.shown(f)?.text ?? null;
    await leaves(f, interrupt, what, { may: ["sendCameraReset"], line, ticks: 22 });
    const resets = f.sent.filter((name) => name === "sendCameraReset").length;
    if (name === "death") assert.ok(resets >= 1, `${what}: the camera`);
    else assert.equal(resets, shaking ? 1 : 0, `${what}: the camera`);
    assert.equal(trial(f, "REVELLER"), 1, what);
  });
});

test("the lost talk left by a click, or for another talk: the camera is still again", async () => {
  const exits = Object.fromEntries(["a walk", "Escape", "the run orb", "a prayer", "a worn item", "an emote", "a quest list row"].map((name) => [name, (f) => send(f, clicks(f)[name])]));
  exits["another talk"] = async (f) => startTalk(f, N.BRUNDT_THE_CHIEFTAIN);
  for (const [name, leave] of Object.entries(exits)) for (let line = 0; line < 2; line++) await each(async (t) => {
    const f = await contest(t);
    record(f);
    h.ticks(f, LOST + 2);
    for (let i = 0; i < line; i++) await h.continueLine(f);
    assert.ok(f.sent.includes("sendCameraShake") && !f.sent.includes("sendCameraReset"), `${name}: shaking`);
    await leave(f);
    h.ticks(f, 3);
    assert.equal(f.sent.filter((packet) => packet === "sendCameraReset").length, 1, `${name}, line ${line}`);
  });
});

test("a logout in the contest: the next login is free, the camera still, and its contest a whole one", async () => {
  for (const win of [false, true]) for (const tick of [0, 3, 8, SHAKES, 11]) await each(async (t) => {
    const f = await contest(t, { win });
    h.ticks(f, tick);
    const kegs = amount(f, I.KEG_OF_BEER), messages = f.messages.length;
    logout(f);
    h.ticks(f, 3);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, `tick ${tick}`);
    h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
    h.ticks(f, 25);
    assert.deepEqual(heard(f, messages).filter((text) => /keg|Fremennik drinks|Congratulations/.test(text)), [], `tick ${tick}`);
    assert.equal(amount(f, I.KEG_OF_BEER), kegs, `tick ${tick}`);
    assert.equal(trial(f, "REVELLER"), 1);
    if (!kegs) f.player.getInventory().add(new h.core.Item(I.KEG_OF_BEER, 1), false);
    const second = f.messages.length;
    record(f);
    await enter(f);
    h.ticks(f, LOST + 1);
    assert.equal(f.messages.slice(second).filter(({ text }) => /Fremennik drinks/.test(text)).length, 1, "one drink of his");
    assert.equal(f.messages.slice(second).filter(({ text }) => /You drink from your keg/.test(text)).length, 1, "one of the player's");
    assert.equal(f.sent.filter((name) => name === "sendCameraShake").length, win ? 0 : 1);
    assert.ok(h.shown(f));
  });
});

// ---- Koschei ----

const FORMS = [3897, 3898, 3899, 3900];
const koschei = (f) => [...h.core.World.getNpcs()].find((npc) => npc && FORMS.includes(npc.getId()) && npc.isRegistered() && npc.getOwner?.() === f.player);
/** The world's own tick, in which Koschei fights. */
function worldTick(f) {
  f.tick++;
  h.core.World.process();
}
const worldTicks = (f, count) => { for (let i = 0; i < count; i++) worldTick(f); };

/** In the arena with Koschei on form `form`, just knocked out of the one before: its line comes in two ticks. */
async function form(t, wanted) {
  const f = actor(t, { at: ARENA, trials: { WARRIOR: 1 } });
  equip(f);
  f.player.getSession().setTurnPacketProcessor(() => f.connection.processTurnPackets());
  for (let i = 0; i < 70 && !koschei(f); i++) worldTick(f); // 24 to 65 ticks
  assert.ok(koschei(f), "Koschei comes");
  for (let now = 2; now <= wanted; now++) {
    koschei(f).setHitpoints(0);
    if (now === wanted) break;
    for (let i = 0; i < 5 && !h.shown(f); i++) worldTick(f);
    await next(f);
  }
  return f;
}
async function next(f) {
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (f.player.getPacketSender().getChatboxGroupId() << 16) | 5, childIndex: -1 }]);
  worldTick(f);
}

test("Koschei's changes: no click of the client does anything until his line is continued", async () => {
  for (const wanted of [2, 3, 4]) await each(async (t) => {
    const f = await form(t, wanted);
    worldTick(f);
    for (let tick = 0; tick < 6; tick++) {
      await clicksDoNothing(f, `form ${wanted}, tick ${tick}`);
      worldTick(f);
    }
    assert.ok(h.shown(f), "his line");
    await next(f);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
    assert.ok(koschei(f));
  });
});

test("Koschei's changes broken off: he is gone, the player free, and he says no more", async () => {
  for (const wanted of [2, 4]) for (let tick = 0; tick < 5; tick++) for (const name of ["teleport", "tablet", "move", "a forced move"]) await each(async (t) => {
    const f = await form(t, wanted);
    worldTicks(f, tick);
    const line = h.shown(f)?.text ?? null;
    await leaves(f, INTERRUPTIONS[name], `${name}, form ${wanted}, tick ${tick}`, { tick: worldTick, line, ticks: 12 });
    assert.equal(koschei(f), undefined);
    assert.equal(trial(f, "WARRIOR"), 1);
  });
});

test("Koschei's changes with the player forced a tile aside in the arena: nothing plays before the landing, then he fights on and holds nobody", async () => {
  for (const wanted of [2, 4]) for (let tick = 0; tick < 5; tick++) await each(async (t) => {
    const f = await form(t, wanted), what = `form ${wanted}, tick ${tick}`;
    worldTicks(f, tick);
    const [x, y, z] = at(f), said = f.said.length;
    lab.shove(f, [x + 1, y], 3);
    for (let i = 0; i < 12 && koschei(f).getCombat().getTarget() !== f.player; i++) {
      worldTick(f);
      if (f.player.getForceMovement()) assert.ok(koschei(f).getCombat().getTarget() !== f.player, `${what}: fights in the move`);
      assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, `${what}: held`);
    }
    assert.deepEqual(at(f), [x + 1, y, z], what);
    assert.ok(koschei(f).getCombat().getTarget() === f.player, what);
    assert.equal(koschei(f).isUntargetable(), false, what);
    assert.deepEqual(f.said.slice(said), [], what);
    assert.equal(trial(f, "WARRIOR"), 1, what);
  });
});

/** The kneeling pass, on the tick of its hit. */
async function pass(t) {
  const f = await form(t, 4);
  for (let i = 0; i < 5 && !h.shown(f); i++) worldTick(f);
  await next(f);
  f.player.getSkillManager().setCurrentLevel(h.core.Skill.HITPOINTS, 1, true);
  for (let i = 0; i < 60 && trial(f, "WARRIOR") !== 2; i++) worldTick(f);
  assert.equal(trial(f, "WARRIOR"), 2, "the pass");
  return f;
}
const KNEELING = 11;

test("the kneeling pass: no click of the client does anything on any tick, then Thorvald speaks at the balcony", async () => {
  await each(async (t) => {
    const f = await pass(t);
    for (let tick = 0; tick < KNEELING - 1; tick++) {
      await clicksDoNothing(f, `tick ${tick}`);
      worldTick(f);
    }
    worldTicks(f, 2);
    assert.deepEqual(at(f), BALCONY);
    assert.ok(h.shown(f)?.text.startsWith("Hahaha! Well fought outerlander!"));
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  });
});

test("the kneeling pass broken off on any tick: the vote kept, and nothing of it plays in Lumbridge", async () => {
  for (let tick = 0; tick < KNEELING; tick++) for (const [name, interrupt] of Object.entries(INTERRUPTIONS).filter(([name]) => name !== "death")) await each(async (t) => {
    const f = await pass(t), what = `${name} on tick ${tick}`;
    worldTicks(f, tick);
    await leaves(f, interrupt, what, { tick: worldTick, ticks: 16 });
    assert.ok(!koschei(f), what);
    assert.equal(trial(f, "WARRIOR"), 2, what);
    // Healed at the balcony only, five ticks after it (the scene's own end); the fourth form had taken the prayer.
    assert.ok(f.player.getHitpoints() >= 1 && f.player.getHitpoints() < 10, `${what}: ${f.player.getHitpoints()} HP`);
    assert.equal(f.player.getSkillManager().getCurrentLevel(h.core.Skill.PRAYER), 0, `${what}: prayer`);
  });
});

test("a killing blow in the pass kills nobody (Wiki: a safe death): it ends at the balcony, healed, with the vote", async () => {
  for (let tick = 0; tick < KNEELING - 1; tick++) await each(async (t) => {
    const f = await pass(t), what = `tick ${tick}`;
    worldTicks(f, tick);
    INTERRUPTIONS.death(f);
    worldTicks(f, KNEELING + 2 - tick);
    assert.deepEqual(at(f), BALCONY, what);
    assert.ok(f.player.getHitpoints() > 1, `${what}: ${f.player.getHitpoints()} HP`);
    assert.equal(trial(f, "WARRIOR"), 2, what);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, what);
    assert.ok(h.shown(f)?.text.startsWith("Hahaha! Well fought outerlander!"), what);
  });
});

test("a logout on any tick of the pass keeps the vote and leaves nothing to play", async () => {
  for (let tick = 0; tick < KNEELING; tick++) await each(async (t) => {
    const f = await pass(t);
    worldTicks(f, tick);
    const messages = f.messages.length;
    h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
    worldTicks(f, 14);
    assert.deepEqual(heard(f, messages), [], `tick ${tick}`);
    assert.equal(h.shown(f), null);
    assert.equal(koschei(f), undefined);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  });
});

test("only the arena and the balcony of the pass are safe: a death told and a fall anywhere else are ordinary ones", async () => {
  const safe = (f) => { const notice = { player: f.player, safe: false }; h.PM.emitCustomEvent("items-kept-on-death:notice", notice); return notice.safe; };
  const saves = (f) => { const event = { player: f.player, preventDeath: false }; h.PM.emitPlayerBeforeDeath(event); return event.preventDeath === true; };
  await each(async (t) => {
    const f = await form(t, 2);
    assert.ok(safe(f) && saves(f), "in the arena");
  });
  await each(async (t) => {
    const f = await pass(t);
    assert.ok(saves(f), "kneeling");
    worldTicks(f, 7);
    assert.deepEqual(at(f), BALCONY);
    assert.ok(saves(f) && safe(f), "on the balcony while it lasts");
    f.player.moveTo(new h.core.Location(...LUMBRIDGE, 0));
    assert.deepEqual([saves(f), safe(f)], [false, false], "in Lumbridge, on the same tick");
  });
});
