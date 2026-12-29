// Run after `yarn build`: node --test tests/fremennik-trials-scene-chats.test.cjs
//
// Each scene of the quest and each talk that comes by itself has its own chat. Another one that opens on any tick (a talk, a message
// box, a menu, an item box; over the scene's own line or after it was closed) ends the scene: nothing of it advances, whatever it
// started is stopped, and the new chat stays as it is. Ours: no public recording shows one opening in these scenes.
require("./helpers/clean-hook-log.cjs");
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const lab = require("./helpers/fremennik-trials-interrupts.cjs");
const { h, KEY, TRIAL, REGIONS, bits, each, send, equip, clickObject, startTalk, OVERLAYS, layOver, actor, trial, amount, saved } = lab;

let I, N;
before(async () => {
  await h.setup(REGIONS, { definitions: true });
  I = h.core.ItemIdentifiers;
  N = h.core.NpcIdentifiers;
});
after(h.teardown);

const LOOP = 1321, BUSY = 12393;
const sender = (f) => f.player.getPacketSender(), manager = (f) => f.player.getDialogueManager();
/** What another plugin can open, at once. */
const CHATS = {
  "a talk": (f) => h.PM.emitCustomEvent("npc-dialogue:start", { player: f.player, npcId: N.BRUNDT_THE_CHIEFTAIN }),
  "a message box": (f) => sender(f).sendChatboxInterface(229).sendString("Another box.", (229 << 16) | 1),
  "a menu": (f) => { f.picked = 0; h.MultiChatboxPrompt.showPrompt("test", f.player, "Another menu", ["One", () => f.picked++, "Two", () => f.picked++]); },
  "an item box": (f) => h.core.ItemStatementDialogue.send(f.player, I.LOBSTER, "Another item."),
};
const WAYS = { "over its line": () => {}, "after a close": (f) => sender(f).sendInterfaceRemoval() };
const GROUPS = { "a message box": 229, "a menu": 219, "an item box": 193 };
const LONE_BOXES = new Set(["a message box", "an item box"]), LEVEL_UP = 233;

function record(f) {
  f.sent = [];
  for (const name of ["sendCameraShake", "sendCameraReset"]) {
    const out = sender(f), original = out[name].bind(out);
    out[name] = (...args) => { f.sent.push(name); return original(...args); };
  }
  const out = sender(f), sendVarbit = out.sendVarbit.bind(out);
  out.sendVarbit = (id, value) => { if (id === BUSY) f.busy = value; return sendVarbit(id, value); };
}
const screen = (f) => ({ group: sender(f).getChatboxGroupId(), owner: sender(f).getChatboxOwner(), line: h.shown(f)?.text ?? null, talk: manager(f).getOwner?.() ?? null });
const held = (f) => f.player.getMovementQueue().isMovementBlocked() || f.player.isUntargetable();
const heard = (f, from) => f.messages.slice(from).map(({ text }) => text).filter((text) => !/music track|Another/.test(text));

/** Opens `chat` in `way` and plays on: the player free by the next tick, and nothing of the scene ever after. */
async function broken(f, chat, way, what, { tick = h.tick, after: later = null } = {}) {
  WAYS[way](f);
  const was = saved(f), pack = lab.carried(f);
  CHATS[chat](f);
  const messages = f.messages.length, up = screen(f), animations = f.animations.length;
  if (GROUPS[chat]) assert.equal(up.group, GROUPS[chat], what);
  tick(f);
  assert.equal(held(f), false, `${what}: held`);
  for (let i = 0; i < 25; i++) {
    tick(f);
    const now = screen(f);
    assert.equal(now.group, up.group, `${what}: the chat, ${i} ticks later`);
    assert.equal(now.owner, up.owner, `${what}: whose chat, ${i} ticks later`);
    assert.equal(now.line, up.line, `${what}: its line, ${i} ticks later`);
  }
  assert.equal(held(f), false, `${what}: held`);
  assert.deepEqual(saved(f), was, what);
  assert.deepEqual(lab.carried(f), pack, what);
  assert.deepEqual(heard(f, messages), [], what);
  assert.deepEqual(f.animations.slice(animations).map(({ id }) => id).filter((id) => id !== -1 && id !== 65535), [], what);
  if (later) return later(f, up);
  // Its own continue goes on with nothing of the scene.
  if (chat === "a menu") {
    await h.choose(f, "One");
    assert.equal(f.picked, 1, what);
  } else await h.continueLine(f);
  if (chat !== "a talk") assert.equal(h.shown(f), null, `${what}: "${h.shown(f)?.text}" came after it`);
  assert.deepEqual(saved(f), was, `${what}, continued`);
}

/** Every chat in every way on each of `ticks`: `play(f, tick)` brings the scene there. */
async function sweep(start, ticks, play, check = () => {}, options = {}) {
  for (const tick of ticks) for (const chat of Object.keys(CHATS)) for (const way of Object.keys(WAYS)) await each(async (t) => {
    const f = await start(t), what = `${chat} ${way} on tick ${tick}`;
    record(f);
    await play(f, tick);
    await broken(f, chat, way, what, options);
    check(f, what);
  });
}
const upTo = (last) => Array.from({ length: last + 1 }, (_, tick) => tick);

// ---- the lyre ----

const ON_STAGE = [2659, 3685, 0], ELSEWHERE = [2662, 3670, 0], PERFORMANCE = 18;
const playLyre = (f) => send(f, { type: "inventory_action", widgetId: 149 << 16, itemId: I.ENCHANTED_LYRE, slot: f.player.getInventory().getSlotForItemId(I.ENCHANTED_LYRE), option: "Play", optionIndex: 0 });
const withLyre = (at) => async (t) => {
  const f = actor(t, { at, trials: { BARD: 1 }, items: [I.ENCHANTED_LYRE] });
  await playLyre(f);
  assert.equal(f.messages.at(-1).text, "You withdraw your lyre.");
  return f;
};
/** The lyre is a looping animation: it has to be stopped, not left. */
const lyreStopped = (f, what) => {
  const lyre = f.animations.map(({ id }) => id).filter((id) => id >= 1318 && id <= 1321 || id === -1);
  if (lyre.includes(LOOP) || lyre.includes(1320)) assert.equal(lyre.at(-1), -1, `${what}: the lyre plays on, ${lyre}`);
  assert.equal(trial(f, "BARD"), 1, `${what}: no vote`);
  assert.deepEqual([amount(f, I.ENCHANTED_LYRE), amount(f, I.LYRE)], [1, 0], `${what}: still enchanted`);
};

test("the performance ends when any other chat opens on any tick or over either of Olaf's lines", async () => {
  await sweep(withLyre(ON_STAGE), upTo(PERFORMANCE + 1), async (f, tick) => {
    h.ticks(f, Math.min(tick, PERFORMANCE));
    if (tick >= PERFORMANCE) assert.ok(h.shown(f), "Olaf speaks");
    if (tick > PERFORMANCE) await h.continueLine(f);
  }, lyreStopped);
});

test("tuning the lyre ends when any other chat opens", async () => {
  await sweep(withLyre(ELSEWHERE), upTo(6), (f, tick) => h.ticks(f, tick), lyreStopped);
});

test("the lyre is not played while another chat is open, on the stage or off it", async () => {
  for (const at of [ON_STAGE, ELSEWHERE]) for (const [name, open] of Object.entries(CHATS)) await each(async (t) => {
    const f = actor(t, { at, trials: { BARD: 1 }, items: [I.ENCHANTED_LYRE] });
    open(f);
    const up = screen(f);
    h.PM.emitItemAction({ player: f.player, itemId: I.ENCHANTED_LYRE, slot: f.player.getInventory().getSlotForItemId(I.ENCHANTED_LYRE), clickType: 1, option: "Play", handled: false });
    assert.equal(held(f), false, name);
    h.ticks(f, 25);
    assert.equal(screen(f).group, up.group, name);
    assert.equal(trial(f, "BARD"), 1);
  });
});

test("Olaf's lines closed by the client give no vote, and a second performance does", async () => {
  await each(async (t) => {
    const f = await withLyre(ON_STAGE)(t);
    h.ticks(f, PERFORMANCE);
    sender(f).sendInterfaceRemoval();
    h.ticks(f, 3);
    lyreStopped(f, "closed");
    assert.equal(held(f), false);
    await playLyre(f);
    h.ticks(f, PERFORMANCE);
    await h.continueLine(f);
    await h.continueLine(f);
    assert.equal(trial(f, "BARD"), 2);
  });
});

// ---- Manni's contest ----

const LOST = 15, WON = 12;
const contest = (win) => async (t) => {
  const f = actor(t, { trials: { REVELLER: 1 }, flags: win ? 2 : 0, items: [I.KEG_OF_BEER] });
  startTalk(f, N.MANNI_THE_REVELLER);
  for (let i = 0; i < 20 && h.shown(f)?.who !== "menu"; i++) await h.continueLine(f);
  await h.choose(f, "Yes");
  for (let i = 0; i < 5 && h.shown(f); i++) await h.continueLine(f);
  assert.equal(held(f), true);
  return f;
};
const cameraStill = (f, what) => {
  assert.equal(f.sent.filter((name) => name === "sendCameraReset").length, f.sent.includes("sendCameraShake") ? 1 : 0, `${what}: the camera`);
  assert.equal(trial(f, "REVELLER"), 1, `${what}: no vote`);
};
for (const win of [true, false]) test(`the contest ${win ? "won" : "lost"} ends when any other chat opens on any tick or over its first three lines`, async () => {
  const talk = win ? WON : LOST;
  await sweep(contest(win), upTo(talk + 2), async (f, tick) => {
    h.ticks(f, Math.min(tick, talk));
    for (let line = talk; line < tick; line++) { assert.ok(h.shown(f)); await h.continueLine(f); }
  }, cameraStill);
});

// ---- Koschei ----

const FORMS = [3897, 3898, 3899, 3900], ARENA = [2664, 10093, 2], BALCONY = [2667, 3692, 1], KNEELING = 11;
const koschei = (f) => [...h.core.World.getNpcs()].find((npc) => npc && FORMS.includes(npc.getId()) && npc.isRegistered() && npc.getOwner?.() === f.player);
function worldTick(f) { f.tick++; h.core.World.process(); }
const worldTicks = (f, count) => { for (let i = 0; i < count; i++) worldTick(f); };
async function next(f) {
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (sender(f).getChatboxGroupId() << 16) | 5, childIndex: -1 }]);
  worldTick(f);
}
/** Koschei just knocked out of the form before `wanted`. */
const form = (wanted) => async (t) => {
  const f = actor(t, { at: ARENA, trials: { WARRIOR: 1 } });
  f.player.getSession().setTurnPacketProcessor(() => f.connection.processTurnPackets());
  for (let i = 0; i < 70 && !koschei(f); i++) worldTick(f);
  assert.ok(koschei(f), "Koschei comes");
  for (let now = 2; now <= wanted; now++) {
    koschei(f).setHitpoints(0);
    if (now === wanted) break;
    for (let i = 0; i < 5 && !h.shown(f); i++) worldTick(f);
    await next(f);
  }
  return f;
};

const formOf = (npc) => FORMS.indexOf(npc.getNpcTransformationId?.() > 0 ? npc.getNpcTransformationId() : npc.getId()) + 1;
const fighting = (f) => koschei(f)?.getCombat().getTarget() === f.player;
/** The change goes on with `up` on screen: the player free, no line of his, and he attacks within `ticks`. The chat is his blow's to close (CombatFactory), not the change's. */
function goesOnBehind(f, up, wanted, what, ticks = 6) {
  const said = f.said.length;
  for (let i = 0; i < ticks && !fighting(f); i++) {
    assert.deepEqual(screen(f), up, `${what}, ${i} ticks later`);
    worldTick(f);
    assert.equal(held(f), false, `${what}: held`);
  }
  assert.ok(fighting(f), `${what}: he fights on`);
  assert.equal(formOf(koschei(f)), wanted, what);
  assert.equal(koschei(f).isUntargetable(), false, what);
  assert.deepEqual(f.said.slice(said).filter(({ who }) => who !== "menu").map(({ text }) => text), [], what);
}

test("Koschei's change lets the player go when any other chat opens, and goes on behind it", async () => {
  for (const wanted of [2, 4]) for (const tick of upTo(4)) for (const [chat, open] of Object.entries(CHATS)) for (const way of Object.keys(WAYS)) await each(async (t) => {
    const f = await form(wanted)(t), what = `form ${wanted}, ${chat} ${way} on tick ${tick}`;
    record(f);
    worldTicks(f, tick);
    WAYS[way](f);
    open(f);
    goesOnBehind(f, screen(f), wanted, what);
    assert.ok(!f.busy, `${what}: 12393`);
    assert.equal(trial(f, "WARRIOR"), 1, what);
    if (wanted === 4) assert.equal(f.player.getSkillManager().getCurrentLevel(h.core.Skill.PRAYER), 0, `${what}: prayer`);
  });
});

/** In the arena with Koschei in his first form. */
async function arena(t) {
  const f = actor(t, { at: ARENA, trials: { WARRIOR: 1 } });
  f.player.getSession().setTurnPacketProcessor(() => f.connection.processTurnPackets());
  for (let i = 0; i < 70 && !koschei(f); i++) worldTick(f);
  worldTicks(f, 3);
  return f;
}

test("Koschei knocked out with another chat already open changes behind it and fights on", async () => {
  for (const [chat, open] of Object.entries(CHATS)) await each(async (t) => {
    const f = await arena(t);
    koschei(f).getCombat().reset();
    open(f);
    koschei(f).setHitpoints(0);
    goesOnBehind(f, screen(f), 2, chat);
  });
});

test("no chat kept open keeps Koschei waiting: in his third form he still leaves after ten minutes", async () => {
  const { Skill } = h.core;
  for (const [chat, open] of Object.entries({ "a level-up": levelUpsDuring, "a message box": CHATS["a message box"] })) await each(async (t) => {
    const f = await form(2)(t);
    for (let i = 0; i < 5 && !h.shown(f); i++) worldTick(f);
    await next(f);
    const npc = koschei(f);
    open(f);
    assert.ok(sender(f).getChatboxGroupId() >= 0, chat);
    npc.setHitpoints(0);
    let ticks = 0;
    for (; ticks < 1050 && koschei(f) === npc; ticks++) {
      if (sender(f).getChatboxGroupId() < 0) CHATS["a message box"](f);
      f.player.getSkillManager().setCurrentLevel(Skill.HITPOINTS, 60, true);
      if (ticks > 3) npc.setHitpoints(npc.getMaxHitpoints());
      worldTick(f);
    }
    assert.ok(ticks > 990 && ticks < 1010, `${chat}: ${ticks} ticks`);
    assert.ok(f.messages.some(({ text }) => /He has left in disgust/.test(text)), chat);
  });
});

/** Hitpoints and prayer come back at the end of the pass, on the balcony, and not for one cut short. The player keeps 1 HP at least. */
function notHealed(f, what) {
  const hitpoints = f.player.getHitpoints();
  assert.ok(hitpoints >= 1 && hitpoints < 10, `${what}: ${hitpoints} HP`);
  assert.equal(f.player.getSkillManager().getCurrentLevel(h.core.Skill.PRAYER), 0, `${what}: prayer`);
}

test("the kneeling pass ends when any other chat opens on any tick: the vote kept, and the player free", async () => {
  const kneel = async (t) => {
    const f = await form(4)(t);
    for (let i = 0; i < 5 && !h.shown(f); i++) worldTick(f);
    await next(f);
    f.player.getSkillManager().setCurrentLevel(h.core.Skill.HITPOINTS, 1, true);
    for (let i = 0; i < 60 && trial(f, "WARRIOR") !== 2; i++) worldTick(f);
    assert.equal(trial(f, "WARRIOR"), 2, "the pass");
    return f;
  };
  await sweep(kneel, upTo(KNEELING - 1), (f, tick) => worldTicks(f, tick), (f, what) => {
    assert.ok(!koschei(f), what);
    assert.equal(f.busy, 0, `${what}: 12393`);
    assert.equal(trial(f, "WARRIOR"), 2, what);
    notHealed(f, what);
  }, { tick: worldTick });
});

/** Levels of `skill` gained as a blow's experience gives them. */
const gain = (f, skill, levels) => {
  const skills = f.player.getSkillManager(), level = skills.getMaxLevel(skill);
  skills.addExperiences(skill, h.core.SkillManager.getExperienceForLevel(level + levels) - skills.getExperience(skill));
};
/** Strength, Attack and the combat level with them: three pop-ups, one after another. */
const levelUpsDuring = (f) => { for (const skill of [h.core.Skill.STRENGTH, h.core.Skill.ATTACK]) gain(f, skill, 4); };
function levelUps(f) {
  levelUpsDuring(f);
  assert.equal(sender(f).getChatboxGroupId(), LEVEL_UP);
}
/** Continues each of them, the scene waiting all the while; the titles shown. */
async function readLevelUps(f, waiting) {
  const titles = [], out = sender(f), sendString = out.sendString;
  out.sendString = (text, id) => { if (id === ((LEVEL_UP << 16) | 1)) titles.push(text); return sendString.call(out, text, id); };
  for (let i = 0; i < 6; i++) { worldTick(f); waiting(); }
  while (sender(f).getChatboxGroupId() === LEVEL_UP) {
    waiting();
    await f.connection.dispatch([{ type: "widget_action", widgetId: (LEVEL_UP << 16) | 3, groupId: LEVEL_UP, childId: 3, buttonNum: 1 }]);
    await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (LEVEL_UP << 16) | 3, childIndex: -1 }]);
    if (sender(f).getChatboxGroupId() === LEVEL_UP) worldTick(f);
    assert.ok(titles.length < 9, `${titles}`);
  }
  return titles;
}
const POPUPS = [/an Attack level/, /combat level/];

test("Koschei's change leaves the last blow's level-up pop-ups to be read, and does not wait for them", async () => {
  for (const wanted of [2, 3, 4]) await each(async (t) => {
    const f = wanted === 2 ? await arena(t) : await form(wanted - 1)(t);
    if (wanted > 2) {
      for (let i = 0; i < 5 && !h.shown(f); i++) worldTick(f);
      await next(f);
    }
    koschei(f).getCombat().reset();
    levelUps(f);
    koschei(f).setHitpoints(0);
    goesOnBehind(f, screen(f), wanted, `form ${wanted}`);
  });
});

/** In his fourth form, about to be beaten. */
async function beaten(t) {
  const f = await form(4)(t);
  for (let i = 0; i < 5 && !h.shown(f); i++) worldTick(f);
  await next(f);
  return f;
}

test("the pass counts at once and kneels after every level-up pop-up", async () => {
  await each(async (t) => {
    const f = await beaten(t);
    levelUps(f);
    lab.die(f); // no blow of his, which closes a pop-up as any blow does (CombatFactory)
    worldTick(f);
    assert.equal(trial(f, "WARRIOR"), 2, "the vote");
    const from = f.animations.length;
    const titles = await readLevelUps(f, () => {
      assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, "not held yet");
      assert.deepEqual([f.player.getLocation().getX(), f.player.getLocation().getY()], ARENA.slice(0, 2));
      assert.ok(koschei(f)?.isUntargetable(), "Koschei is done");
      assert.deepEqual(f.animations.slice(from).map(({ id }) => id), [], "not on their knees yet");
    });
    assert.equal(titles.length, POPUPS.length, `${titles}`);
    POPUPS.forEach((title, index) => assert.match(titles[index], title));
    worldTicks(f, KNEELING + 3);
    assert.deepEqual([f.player.getLocation().getX(), f.player.getLocation().getY(), f.player.getLocation().getZ()], BALCONY);
    assert.ok(h.shown(f), "Thorvald speaks");
    assert.equal(held(f), false);
  });
});

test("a pass still waiting behind a level-up leaves the player free, on 1 HP at least: moved, logged out, or at the ladder", async () => {
  const LADDER = [4188, 2672, 10099], BY_LADDER = [2671, 10098, 2];
  for (const [name, leave] of Object.entries({ "a move": lab.INTERRUPTIONS.move, "a forced move": lab.INTERRUPTIONS["a forced move"], "a logout": lab.logout, "the ladder": (f) => clickObject(f, LADDER) })) await each(async (t) => {
    const f = await beaten(t);
    f.player.moveTo(new h.core.Location(...BY_LADDER));
    worldTick(f);
    levelUps(f);
    lab.die(f); // no blow of his, which closes a pop-up as any blow does (CombatFactory)
    worldTick(f);
    worldTicks(f, 2);
    assert.equal(sender(f).getChatboxGroupId(), LEVEL_UP, `${name}: still waiting`);
    assert.ok(f.player.getHitpoints() >= 1, `${name}: alive on 0 HP`);
    await leave(f);
    // A click on the ladder closes the pop-ups, so the pass goes on.
    if (name !== "a logout") worldTicks(f, name === "the ladder" ? 20 : 6);
    assert.ok(!koschei(f), name);
    assert.equal(trial(f, "WARRIOR"), 2, name);
    assert.equal(held(f), false, name);
    if (name === "the ladder") assert.ok(f.player.getHitpoints() > 1, `${name}: healed on the balcony`);
    else notHealed(f, name);
  });
});

// ---- another's box over a line, continued on the same tick ----

/** Each talk or scene with something to lose, brought to its first line; `lines`: how many it has to the end, a menu or a window. */
const SIGMUND = { trials: { MERCHANT: 1 }, chain: 14, items: null };
const LINES = {
  "Sigmund given his flower, by Talk-to": [async (t) => {
    const f = actor(t, { ...SIGMUND, items: [I.EXOTIC_FLOWER] });
    await h.talk(f, h.spawn(f, N.SIGMUND_THE_MERCHANT, [2660, 3669, 0]));
    return f;
  }, 3],
  "Manni beaten": [async (t) => { const f = await contest(true)(t); h.ticks(f, WON); return f; }, 3],
  "Olaf after the performance": [async (t) => { const f = await withLyre(ON_STAGE)(t); h.ticks(f, PERFORMANCE); return f; }, 2],
  "Koschei's second form": [async (t) => { const f = await form(2)(t); for (let i = 0; i < 6 && !h.shown(f); i++) worldTick(f); return f; }, 1],
  "Peer's plaque": [async (t) => {
    const f = actor(t, { at: [2631, 3667, 0], trials: { SEER: 1, MERCHANT: 2 } });
    await clickObject(f, [4165, 2631, 3667]);
    h.tick(f);
    return f;
  }, 1],
  "the way out of Peer's house": [async (t) => {
    const f = actor(t, { at: [2631, 3666, 0], trials: { SEER: 1, MERCHANT: 2 }, flags: 1 << 9, items: [I.EMPTY_JUG] });
    await clickObject(f, [4165, 2631, 3667]);
    h.tick(f);
    return f;
  }, 1],
  "the unicorn's head": [async (t) => {
    const f = actor(t, { at: [2632, 3661, 2], trials: { SEER: 1, MERCHANT: 2 }, flags: 1 << 9 });
    await clickObject(f, [4181, 2632, 3660]);
    for (let i = 0; i < 8 && !h.shown(f); i++) h.tick(f);
    return f;
  }, 2],
  "the bull's head": [async (t) => {
    const f = actor(t, { at: [2634, 3661, 2], trials: { SEER: 1, MERCHANT: 2 }, flags: 1 << 9 });
    await clickObject(f, [4182, 2634, 3660]);
    for (let i = 0; i < 8 && !h.shown(f); i++) h.tick(f);
    return f;
  }, 2],
};
for (const [name, make] of Object.entries(LINES)) test(`${name}: another's box laid over any line and continued at once goes on with nothing, and stays`, async () => {
  const [start, lines] = make;
  await each(async (t) => {
    const f = await start(t);
    for (let i = 0; i < lines; i++) { assert.ok(h.shown(f) && h.shown(f).who !== "menu", `line ${i + 1}`); await h.continueLine(f); }
    assert.ok(!h.shown(f) || h.shown(f).who === "menu", `no line ${lines + 1}`);
  });
  for (let line = 0; line < lines; line++) for (const [kind, group] of Object.entries(OVERLAYS)) await each(async (t) => {
    const f = await start(t), what = `${kind} over line ${line + 1}`;
    for (let i = 0; i < line; i++) await h.continueLine(f);
    assert.ok(h.shown(f), what);
    assert.notEqual(sender(f).getChatboxOwner(), undefined, `${what}: the talk has its owner`);
    const was = saved(f), pack = lab.carried(f), place = lab.at(f), said = f.said.length;
    const under = await layOver(f, group);
    h.ticks(f, 3);
    assert.deepEqual([saved(f), lab.carried(f), lab.at(f)], [was, pack, place], what);
    assert.deepEqual([sender(f).getChatboxGroupId(), sender(f).getChatboxOwner(), manager(f).isActive()], [under ? group : -1, undefined, false], what);
    if (group !== 219) assert.deepEqual(f.said.slice(said), [], what);
    assert.ok(!(f.player.getInterfaceId() > 0), `${what}: an interface`);
  });
});

test("a talk that ends under another's box leaves a bank open", async () => {
  const BANK = 12;
  for (const [kind, group] of Object.entries(OVERLAYS)) await each(async (t) => {
    const f = actor(t, { ...SIGMUND, items: [I.EXOTIC_FLOWER] });
    startTalk(f, N.SIGMUND_THE_MERCHANT);
    assert.ok(h.shown(f));
    sender(f).sendInterface(BANK);
    assert.equal(manager(f).isActive(), true, "the talk is still under it");
    await layOver(f, group);
    h.ticks(f, 3);
    assert.deepEqual([f.player.getInterfaceId(), sender(f).getChatboxGroupId(), trial(f, "MERCHANT")], [BANK, group, 1], kind);
  });
});

test("what follows an overhead line still comes: it has no chatbox to be laid over", async () => {
  const RECENTLY = "after-the-fremennik-trials-interacting-with-him-after-stealing-from-his-fish-stalls-recently-";
  const after = { stage: 8, trials: { BARD: 2 }, attributes: { [`${KEY}name`]: "Baldar" } };
  for (const [who, variant, setup, words, message] of [
    ["FISH_MONGER", `${RECENTLY}talk-to-option`, after, [/the thief!$/, /^Guards guards!$/]],
    ["FISH_MONGER", `${RECENTLY}trade-option`, after, [/^You're the one who stole/, /^Guards guards!$/]],
    ["INGA", "before-the-fremennik-trials-attempting-to-pickpocket-inga", {}, [/^You stay away from me outerlander!$/], /^They are too suspicious of you/],
    ["AGNAR", "before-the-fremennik-trials-attempting-to-pickpocket-agnar", {}, [/^You stay away from me outerlander!$/], /^They are too suspicious of you/],
  ]) await each(async (t) => {
    const f = actor(t, setup), npc = h.spawn(f, N[who], [2660, 3669, 0]);
    h.PM.emitCustomEvent("npc-dialogue:start", { player: f.player, npc, npcId: N[who], variant, exact: true });
    h.ticks(f, 8);
    // Out of the player's sight, as here, the words go to the chat.
    const said = f.messages.map(({ text }) => /^(?:Fish monger|Inga|Agnar): (.*)/.exec(text)?.[1]).filter(Boolean);
    assert.equal(said.length, words.length, `${who}: ${said}`);
    words.forEach((word, index) => assert.match(said[index], word));
    if (message) assert.ok(f.messages.some(({ text }) => message.test(text)), `${who}: ${f.messages.map(({ text }) => text)}`);
  });
});

// ---- the talks that come by themselves ----

/** Talk -> [its player, what starts it, the ticks before it comes]. A chat open by then stays, and the talk does
 * not come; but a menu ends with a climb that lands after it opened. */
const DELAYED = {
  "the bouncer's welcome": () => [{ trials: { BARD: 1 }, items: [I.ENCHANTED_LYRE], at: [2667, 3683, 0] }, (f) => clickObject(f, [4148, 2667, 3683]), 1],
  "Peer at his exit": () => [{ trials: { SEER: 1, MERCHANT: 2 }, flags: 1 << 9, items: [I.SEERS_KEY], at: [2636, 3666, 0] }, (f) => clickObject(f, [4166, 2636, 3667]), 3],
  "Swensen's thanks": () => [{ trials: { NAVIGATOR: 1 }, at: [2665, 10038, 0] }, (f) => clickObject(f, [4160, 2665, 10037]), 3],
  "Swensen's rope lines": () => [{ trials: { NAVIGATOR: 1 }, at: [2654, 10026, 0] }, (f) => clickObject(f, [4161, 2655, 10027]), 3],
};
for (const [name, make] of Object.entries(DELAYED)) test(`${name}: not over a chat that opened on the way`, async () => {
  await each(async (t) => {
    const [setup, start] = make(), f = actor(t, setup);
    await start(f);
    for (let i = 0; i < 8 && !h.shown(f); i++) h.tick(f);
    assert.ok(h.shown(f), "left alone, it comes");
  });
  for (let tick = 0; tick <= make()[2]; tick++) for (const [chat, open] of Object.entries(CHATS)) await each(async (t) => {
    const [setup, start] = make(), f = actor(t, setup), what = `${chat} on tick ${tick}`;
    await start(f);
    h.ticks(f, tick);
    if (h.shown(f)) return; // it came first: an ordinary talk, replaced like any other
    open(f);
    const up = screen(f), serial = f.player.getTeleportSerial();
    h.ticks(f, 10);
    if (up.group === 219 && f.player.getTeleportSerial() !== serial) assert.notEqual(screen(f).group, 219, what);
    else assert.deepEqual(screen(f), up, what);
  });
});

test("Brundt names the player once the scroll and any box over it are closed, but not over a chat that opens as they close", async () => {
  const scroll = async (t) => {
    const f = actor(t, { stage: 7 });
    f.player.setAttribute(`${KEY}trials`, bits(Object.fromEntries(Object.keys(TRIAL).map((name) => [name, 2]))));
    await h.talk(f, h.spawn(f, N.BRUNDT_THE_CHIEFTAIN, [2660, 3669, 0]));
    for (let i = 0; i < 12 && h.stage(f) !== 8; i++) await h.continueLine(f);
    assert.equal(h.stage(f), 8);
    h.ticks(f, 2);
    return f;
  };
  for (const [chat, open] of Object.entries({ none: null, ...CHATS })) await each(async (t) => {
    const f = await scroll(t);
    open?.(f);
    await send(f, { type: "interface_close" }); // Escape closes what is in the chatbox too
    h.tick(f);
    assert.match(h.shown(f)?.text ?? "", /^From this day onward/, chat);
  });
  for (const [chat, open] of Object.entries(CHATS)) await each(async (t) => {
    const f = await scroll(t);
    let up = null;
    sender(f).afterInterfaceRemoval(() => { open(f); up = screen(f); });
    await send(f, { type: "interface_close" });
    h.ticks(f, 10);
    assert.ok(up?.group >= 0, chat);
    // No talk, so the reward's level-up takes a box's place, as it does everywhere (SkillLevelUp.plugin.js).
    if (LONE_BOXES.has(chat)) assert.ok([up.group, LEVEL_UP].includes(screen(f).group) && screen(f).talk === null, chat);
    else assert.deepEqual(screen(f), up, chat);
    sender(f).sendInterfaceRemoval();
    manager(f).reset();
    h.tick(f);
    const request = { player: f.player, hold: false };
    h.PM.emitCustomEvent("skill-level-up:hold", request);
    assert.equal(request.hold, false, `${chat}: held`);
  });
});

test("a level-up waits for the end of a scene", async () => {
  const asks = (f) => { const request = { player: f.player, hold: false }; h.PM.emitCustomEvent("skill-level-up:hold", request); return request.hold; };
  await each(async (t) => {
    const f = await withLyre(ON_STAGE)(t);
    h.ticks(f, 5);
    assert.equal(asks(f), true, "the performance");
    CHATS["a message box"](f);
    h.tick(f);
    assert.equal(asks(f), false, "after it");
  });
  await each(async (t) => {
    const f = await contest(true)(t);
    assert.equal(asks(f), true, "the contest");
  });
  await each(async (t) => {
    const f = await form(2)(t);
    worldTick(f);
    assert.equal(asks(f), true, "Koschei's change");
  });
  await each(async (t) => {
    const f = await beaten(t);
    lab.die(f);
    worldTick(f);
    assert.equal(asks(f), true, "the pass");
    levelUpsDuring(f);
    assert.equal(sender(f).getChatboxGroupId(), -1);
    worldTicks(f, KNEELING + 2);
    while (manager(f).isActive()) await next(f);
    worldTicks(f, 2);
    assert.equal(sender(f).getChatboxGroupId(), LEVEL_UP, "after Thorvald's talk");
  });
});

// ---- whose Talk-to it is ----

const THEFTS = "thieving:stall-thefts";
const idNamed = (name) => Object.values(N).find((id) => {
  const definition = h.core.NpcDefinition.forId(id);
  return definition?.getName?.()?.toLowerCase() === name && definition.isAttackable();
});

test("the Fish monger robbed a moment ago calls the guards, at every stage; otherwise he has his talk after the quest", async () => {
  for (const stage of [0, 2, 8]) for (const robbed of [true, false]) await each(async (t) => {
    const f = actor(t, { stage, trials: stage === 8 ? { BARD: 2 } : {}, attributes: { [`${KEY}name`]: "Baldar", ...(robbed && { [THEFTS]: { fish: ["vikingfish"] } }) } });
    const monger = h.spawn(f, N.FISH_MONGER, [2660, 3669, 0]), guard = h.spawn(f, idNamed("guard"), [2661, 3670, 0]), chats = [];
    const chat = monger.forceChat.bind(monger);
    monger.forceChat = (text) => { chats.push(text); return chat(text); };
    await f.connection.dispatch([{ type: "npc_option", index: monger.getIndex(), clickType: 1 }]);
    h.ticks(f, 5);
    const what = `stage ${stage}, ${robbed ? "robbed" : "not robbed"}`;
    if (robbed) {
      assert.deepEqual(chats, ["You're the one who stole something from me!", "Guards guards!"], what);
      assert.ok(guard.getCombat().getTarget() === f.player, `${what}: the guard`);
      assert.equal(h.shown(f), null, what);
    } else {
      assert.deepEqual(chats, [], what);
      assert.ok(h.shown(f), what);
      assert.equal(guard.getCombat().getTarget() === f.player, false, what);
    }
    if (!robbed && stage === 8) assert.notEqual(manager(f).getOwner(), undefined, `${what}: his talk after the quest is this quest's`);
  });
});

test("the quest's Talk-to answers nobody another way than the server does without it, whatever the player's quests", async () => {
  const index = require("../data/definitions/npc-dialogue-index.json"), townsfolk = require("node:fs").readFileSync(require.resolve("../plugins/quests/fremenniktrials/Townsfolk.FremennikTrials.js"), "utf8");
  const pages = new Set(["The Fremennik Trials", "Fossegrimen", "Council workman", ...[...townsfolk.slice(townsfolk.indexOf("const AFTER"), townsfolk.indexOf("const talk =")).matchAll(/^ {2}\["([^"]+)"/gm)].map(([, page]) => page)]);
  const ids = Object.keys(index).filter((id) => index[id]?.some(({ page }) => pages.has(String(page).replace(/^Transcript:/, "")))).map(Number);
  assert.ok(ids.length > 70, `${ids.length} of them`);
  const PLAYERS = {
    "before the quest": { stage: 0 }, "on the quest": { stage: 2 }, "after it": { stage: 8 },
    "on the Isles": { stage: 8, others: { the_fremennik_isles: 10 } }, "after the Isles": { stage: 8, others: { the_fremennik_isles: true } },
    "on the Exiles": { stage: 8, others: { the_fremennik_isles: true, the_fremennik_exiles: 50 } },
    "after the Exiles and Dragon Slayer II": { stage: 8, others: { the_fremennik_isles: true, the_fremennik_exiles: true, dragon_slayer_ii: true } },
    "on Lunar Diplomacy": { stage: 8, others: { lunar_diplomacy: 20 } }, "a thief": { stage: 8, attributes: { [THEFTS]: { fish: ["vikingfish"] } } },
  };
  const hooks = h.PM.npcInteractionHooks, own = hooks.findIndex(({ handler }) => /ours\(event\)/.test(String(handler)));
  assert.ok(own >= 0, "the quest's handler");
  const [hook] = hooks.slice(own, own + 1), { random } = Math;
  const answer = async (id, { stage, others = {}, attributes = {} }) => each(async (t) => {
    const f = actor(t, { stage, items: [[I.COINS, 3000]], trials: { BARD: 2 }, attributes: { [`${KEY}name`]: "Baldar", ...attributes } });
    for (const [key, value] of Object.entries(others)) h.quest(key).setStage(f.player, value === true ? h.quest(key).completionValue : value);
    const npc = h.spawn(f, id, [2660, 3669, 0]), chats = [], definition = npc.getCurrentDefinition?.(f.player) ?? npc.getDefinition();
    npc.forceChat = (text) => { chats.push(text); return npc; };
    const clickType = (definition.getActions?.() ?? []).findIndex((action) => /^talk-to$/i.test(action ?? "")) + 1;
    if (!clickType) return null;
    const from = f.messages.length;
    const event = { player: f.player, npc, npcId: definition.getId(), clickType, definition };
    h.PM.emitNpcInteraction(event);
    h.ticks(f, 3);
    return { handled: event.handled === true, line: h.shown(f), interface: f.player.getInterfaceId(), chats, messages: f.messages.slice(from).map(({ text }) => text.replace(f.player.getUsername(), "")), owned: manager(f).getOwner?.() !== undefined && manager(f).isActive() };
  });
  const taken = {};
  try {
    Math.random = () => 0.3;
    for (const [name, player] of Object.entries(PLAYERS)) for (const id of ids) {
      const now = await answer(id, player);
      hooks.splice(own, 1);
      let without;
      try { without = await answer(id, player); } finally { hooks.splice(own, 0, hook); }
      if (!now) continue;
      if (now.owned && !without.owned) (taken[name] ??= []).push(id);
      delete now.owned;
      delete without.owned;
      assert.deepEqual(now, without, `${id}, ${name}`);
    }
  } finally { Math.random = random; }
  // It is the quest's own talks it takes: the council's and the townsfolk's on the quest and after it.
  for (const name of ["on the quest", "after it"]) assert.ok(taken[name]?.length > 15, `${name}: ${taken[name]}`);
  assert.ok(!taken["a thief"].includes(N.FISH_MONGER) && taken["after it"].includes(N.FISH_MONGER));
  for (const id of taken["before the quest"] ?? []) assert.ok(/Brundt|Sigli|Manni|Olaf|Peer|Swensen|Thorvald|Sigmund|Lalli|Askeladden|Bouncer/.test(h.core.NpcDefinition.forId(id).getName()), `${id} before the quest`);
});
