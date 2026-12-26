// Run after `yarn build`: node --test tests/curse-of-arrav-mastaba.test.cjs
//
// The Uzer Mastaba's upper floor and Elias' first two talks as recorded (rsprox local capture 2026-12-25, rev 243, ticks
// 8788-9573): when varbit 11479 moves, the two levers' own varbits and ticks, the imposing doors and the golem guard's fight.
// Every plugin, the real map and real packets.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.tick = h.worldTick;

const COA = 11479, NORTH = 11481, SOUTH = 11482;
const LEVER_NORTH = 50203, LEVER_SOUTH = 50204, DOORS = 50211;
const KEY_NORTH = 30308, KEY_SOUTH = 30309;
const ELIAS = 12610, OASIS_ELIAS = 14123, GOLEM = 14125;
const DONE = ["defender_of_varrock", "troll_romance"];
const ATTACK = 10776, SPECIAL = 10777;

let golemFile;
before(async () => {
  h.key = "curse_of_arrav";
  await h.setup([[3850, 4578], [3894, 4555], [3505, 3037]], { definitions: true });
  golemFile = require("../plugins/quests/coa/Golem.CurseOfArrav");
});
after(h.teardown);

const varbit = (f, id) => f.player.getPacketSender().getVarbit(id);
const where = (f) => { const l = f.player.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };
const has = (f, id) => f.player.getInventory().getAmount(id);
const golemOf = (f) => [...h.core.World.getNpcs()].find((npc) => npc?.getId() === GOLEM && npc.getOwner() === f.player);
const relog = (f) => {
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
};

/** An actor whose sounds, loc animations and camera shakes are kept with their tick. */
function actor(t, stage, at, { items = [], attributes = {}, done = DONE } = {}) {
  const f = h.actor(t, { stage, at, items, attributes, done });
  f.sent = [];
  const sender = f.player.getPacketSender();
  let depth = 0; // one sender method can call another
  for (const name of ["sendSound", "sendSoundEffect", "sendObjectAnimation", "sendCameraShake", "sendCameraReset"]) {
    const original = sender[name];
    t.mock.method(sender, name, function (...args) {
      if (depth === 0) f.sent.push({ tick: f.tick, name, args });
      depth++;
      try { return original.apply(this, args); } finally { depth--; }
    });
  }
  h.PM.updatePlayerZones(f.player);
  return f;
}
const sounds = (f, id) => f.sent.filter((s) => /^sendSound/.test(s.name) && s.args[0] === id).map((s) => s.tick);
const locAnimations = (f) => f.sent.filter((s) => s.name === "sendObjectAnimation").map((s) => [s.tick, s.args[1].getId()]);

test("Elias' briefing: 2 at Yes, 4 with his last line; whoever walked out on him gets 4 by talking to him again", async (t) => {
  for (const early of [false, true]) {
    const f = actor(t, 0, [3505, 3036, 0]);
    const skills = f.player.getSkillManager(), { Skill } = h.core;
    for (const skill of [Skill.MINING, Skill.THIEVING, Skill.RANGED, Skill.AGILITY, Skill.STRENGTH, Skill.SLAYER]) {
      skills.setMaxLevels(skill, 70);
      skills.setCurrentLevel(skill, 70, false);
    }
    const elias = [...h.core.World.getNpcs()].find((npc) => npc?.getId() === OASIS_ELIAS);
    await h.talk(f, elias);
    for (let i = 0; i < 200 && h.shown(f)?.text !== "Good luck in there. I will meet you here once you are done."; i++) {
      const line = h.shown(f);
      if (!line) { h.tick(f); continue; }
      if (line.who === "menu") await h.choose(f, line.text.split("|").find((option) => /^Yes/.test(option)) ?? line.text.split("|")[0]);
      else await h.continueLine(f);
      if (h.stage(f) === 2 && h.shown(f)?.text !== "Good luck in there. I will meet you here once you are done.") {
        assert.equal(varbit(f, COA), 2, `still being briefed: ${h.shown(f)?.text}`);
        if (early) break;
      }
    }
    if (early) {
      f.player.moveTo(new h.core.Location(3507, 3034, 0));
      f.player.getPacketSender().sendInterfaceRemoval();
      h.ticks(f, 2);
      assert.equal(varbit(f, COA), 2);
      await h.talk(f, elias);
    }
    assert.deepEqual([h.stage(f), varbit(f, COA)], [2, 4]);
  }
});

test("the first lever: the key turns it, No leaves it at 1 over a login, and asking again pulls it", async (t) => {
  const f = actor(t, 4, [3893, 4553, 0], { items: [KEY_SOUTH] });
  const said = await h.converse(f, () => h.clickObject(f, LEVER_SOUTH, [3894, 4553]), ["No."]);
  assert.match(said[0], /perfectly fits the key you are carrying/);
  assert.match(said[1], /MENU\[Pull the lever\?\]: Yes\.\|No\./);
  assert.deepEqual([varbit(f, SOUTH), has(f, KEY_SOUTH), sounds(f, 2419).length], [1, 0, 1], "the key is in the lock");
  assert.equal(h.stage(f), 4);
  f.player.getPacketSender().sendVarbit(SOUTH, 0);
  relog(f);
  assert.equal(varbit(f, SOUTH), 1);

  f.sent.length = f.animations.length = 0;
  await h.clickObject(f, LEVER_SOUTH, [3894, 4553]);
  assert.equal(h.shown(f)?.title, "Pull the lever?", "no key needed twice");
  await h.choose(f, "Yes.");
  while (!h.shown(f)) h.tick(f);
  const pull = f.animations.find((animation) => animation.id === 798);
  assert.ok(pull, "human_boxlever");
  assert.deepEqual(sounds(f, 2400), [pull.tick]);
  assert.equal(h.shown(f).text, "You pull the lever.");
  assert.equal(f.said.at(-1).tick - pull.tick, 1, "the box a tick after the pull");
  assert.deepEqual([varbit(f, SOUTH), h.stage(f), varbit(f, COA), sounds(f, 2419).length], [2, 6, 6, 0]);
  h.ticks(f, 3);
  await h.continueLine(f);
  assert.equal(h.shown(f), null, "one box");
});

test("the second lever clicks elsewhere and opens the doors; a pulled lever answers no more", async (t) => {
  const f = actor(t, 6, [3893, 4598, 0], { items: [KEY_NORTH], attributes: { "quest.curse_of_arrav.bits": 1 << 8 } });
  const said = await h.converse(f, () => h.clickObject(f, LEVER_NORTH, [3894, 4598]), ["Yes."]);
  assert.equal(said.at(-1), "StatementDialogue: You pull the lever and hear a click coming from elsewhere in the mastaba.");
  assert.deepEqual([varbit(f, NORTH), h.stage(f), varbit(f, COA), sounds(f, 2419).length], [2, 8, 10, 2]);
  await h.clickObject(f, LEVER_NORTH, [3894, 4598]);
  assert.equal(h.shown(f), null);
});

test("without a key, and with the other lever's, the lever stays shut", async (t) => {
  const f = actor(t, 4, [3893, 4598, 0]);
  assert.deepEqual(await h.converse(f, () => h.clickObject(f, LEVER_NORTH, [3894, 4598])),
    ["StatementDialogue: You try to pull the lever, but it won't budge. However, you spot a small keyhole beneath it."]);
  f.player.getInventory().add(new h.core.Item(KEY_SOUTH, 1), false);
  assert.match((await h.converse(f, () => h.clickObject(f, LEVER_NORTH, [3894, 4598]))).join(), /the key you are carrying doesn't fit in it/);
  assert.deepEqual([varbit(f, NORTH), has(f, KEY_SOUTH), h.stage(f)], [0, 1, 4]);
});

test("the imposing doors take four ticks, both ways, and leave the player on their own row", async (t) => {
  const f = actor(t, 10, [3886, 4598, 0], { attributes: { "quest.curse_of_arrav.bits": 3 << 7 } });
  for (const [from, to] of [[3886, 3884], [3884, 3886]]) {
    f.sent.length = 0;
    await h.clickObject(f, DOORS, [3885, 4597]);
    h.ticks(f, 4);
    const [[open, opening], [shut, closing]] = locAnimations(f);
    assert.deepEqual([opening, closing, shut - open], [10752, 10754, 4], `from ${from}`);
    assert.deepEqual([sounds(f, 7778), sounds(f, 7824)], [[open], [shut]]);
    assert.deepEqual(where(f), [to, 4598, 0]);
    assert.equal(f.player.getMovementQueue().getMobility?.().canMove?.() ?? true, true);
  }
});

test("the doors stay shut until both levers are pulled", async (t) => {
  const f = actor(t, 6, [3886, 4598, 0], { attributes: { "quest.curse_of_arrav.bits": 1 << 8 } });
  await h.converse(f, () => h.clickObject(f, DOORS, [3885, 4597]));
  assert.deepEqual([where(f)[0], locAnimations(f)], [3886, []]);
});

test("the golem is the player's own, there until it is beaten", async (t) => {
  const f = actor(t, 8, [3850, 4578, 0]);
  h.tick(f);
  const golem = golemOf(f);
  assert.ok(golem);
  assert.deepEqual([golem.getLocation().getX(), golem.getLocation().getY(), golem.getHitpoints()], [3861, 4595, 150]);
  const other = actor(t, 10, [3850, 4578, 0]);
  h.tick(other);
  assert.equal(golemOf(other), undefined, "none for whoever has beaten it");

  f.player.moveTo(new h.core.Location(3505, 3036, 0));
  h.ticks(f, 2);
  assert.equal(golemOf(f), undefined, "it goes as the player leaves");
  f.player.moveTo(new h.core.Location(3850, 4578, 0));
  h.ticks(f, 2);
  assert.ok(golemOf(f));
  relog(f);
  h.tick(f);
  assert.equal([...h.core.World.getNpcs()].filter((npc) => npc?.getId() === GOLEM && npc.getOwner() === f.player).length, 1, "one after a login");
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  assert.equal(golemOf(f), undefined);
});

/** Ticks the player and the golem, keeping what the golem plays; `each(tick)` runs before every tick. */
function fight(f, golem, ticks, each = () => {}) {
  const log = [];
  const animate = golem.performAnimation.bind(golem);
  golem.performAnimation = (animation) => { log.push([f.tick, animation.getId()]); return animate(animation); };
  const until = f.tick + ticks;
  while (f.tick < until) {
    each(f.tick, log);
    f.player.setHitpoints(99);
    h.tick(f);
    golem.getMovementQueue().beginCycle?.();
    golem.process?.();
    golem.getMovementQueue().process();
    f.player.getCombat().getHitQueue().process?.(f.player);
  }
  golem.performAnimation = animate;
  return log;
}

test("the golem's fight: 3 to 5 attacks four ticks apart, then a slam of three swings", async (t) => {
  const f = actor(t, 8, [3863, 4595, 0]);
  h.tick(f);
  const golem = golemOf(f);
  golem.getCombat().attack(f.player);
  const log = fight(f, golem, 70);
  const specials = log.map(([, id], index) => id === SPECIAL ? index : -1).filter((index) => index >= 0);
  assert.ok(specials.length >= 2, JSON.stringify(log));
  let last = 0;
  for (const index of specials.slice(0, 2)) {
    const tick = log[index][0], before = log.slice(last, index);
    assert.ok(before.length >= 3 && before.length <= 5, `${before.length} attacks first`);
    assert.ok(before.every(([, id]) => id === ATTACK));
    assert.deepEqual(before.slice(1).map(([at], i) => at - before[i][0]), before.slice(1).map(() => 4));
    assert.deepEqual(log.slice(index + 1, index + 4).map(([at, id]) => [at - tick, id]), [[3, ATTACK], [5, ATTACK], [7, ATTACK]]);
    const shakes = f.sent.filter((s) => s.name === "sendCameraShake" && s.tick === tick).map((s) => s.args);
    assert.deepEqual(shakes, [[0, 3, 0, 0], [1, 3, 0, 0], [2, 3, 0, 0]]);
    assert.ok(sounds(f, 1465).includes(tick));
    assert.ok(f.sent.some((s) => s.name === "sendCameraReset" && s.tick === tick + 8), "still again after eight");
    if (log[index + 4]) assert.ok(log[index + 4][0] - tick >= 12);
    last = index + 4;
  }
});

test("the slam goes through Protect from Melee and misses whoever stepped away", async (t) => {
  for (const away of [false, true]) {
    const f = actor(t, 8, [3863, 4595, 0]);
    h.tick(f);
    const golem = golemOf(f), { CombatFactory } = h.core;
    const hits = [];
    const original = CombatFactory.applyStyleDamage;
    t.mock.method(CombatFactory, "applyStyleDamage", (hit, max, options) => {
      if (hit.getAttacker() === golem) hits.push([f.tick, max, options?.bypassProtectionPrayer]);
      return original.call(CombatFactory, hit, max, options);
    });
    golem.getCombat().attack(f.player);
    let slam = null;
    fight(f, golem, 40, (tick, log) => {
      if (slam !== null) return;
      slam = log.find(([, id]) => id === SPECIAL)?.[0] ?? null;
      if (slam !== null && away) f.player.moveTo(new h.core.Location(3868, 4595, 0));
    });
    assert.ok(slam !== null);
    const during = hits.filter(([tick]) => tick >= slam && tick < slam + 8);
    assert.deepEqual(during, away ? [] : [[slam + 3, 30, true], [slam + 5, 30, true], [slam + 7, 30, true]]);
    CombatFactory.applyStyleDamage.mock.restore();
  }
});

test("the golem's death: 11479 goes to 12 three ticks after it falls, and it stays gone", async (t) => {
  const f = actor(t, 8, [3863, 4595, 0]);
  h.tick(f);
  const golem = golemOf(f);
  const definition = golem.getDefinition();
  assert.deepEqual([definition.getAttackAnim(), definition.getDefenceAnim(), definition.getDeathAnim(), definition.getDeathTicks()], [10776, -1, 10779, 3]);
  golem.getCombat().addDamage(f.player, 150);
  let fell = null, moved = null;
  const animate = golem.performAnimation.bind(golem);
  golem.performAnimation = (animation) => { if (animation.getId() === 10779) fell = f.tick; return animate(animation); };
  golem.setHitpoints(0);
  h.core.TaskManager.submit(new (require("../dist/game/task/impl/NPCDeathTask").NPCDeathTask)(golem));
  for (let i = 0; i < 12 && moved === null; i++) {
    h.tick(f);
    if (varbit(f, COA) === 12) moved = f.tick;
  }
  assert.deepEqual([h.stage(f), moved - fell], [10, 3]);
  f.player.moveTo(new h.core.Location(3505, 3036, 0));
  h.ticks(f, 2);
  f.player.moveTo(new h.core.Location(3850, 4578, 0));
  h.ticks(f, 2);
  assert.equal(golemOf(f), undefined);
});

test("cut short: a logout mid-pull keeps the key turned, one in the doors stands on a real tile, and a death ends the slam", async (t) => {
  const f = actor(t, 4, [3893, 4553, 0], { items: [KEY_SOUTH] });
  await h.clickObject(f, LEVER_SOUTH, [3894, 4553]);
  await h.continueLine(f);
  for (let i = 0; i < 5 && h.shown(f)?.who !== "menu"; i++) h.tick(f);
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId: h.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: 1 }]);
  for (let i = 0; i < 5 && !f.animations.some((animation) => animation.id === 798); i++) h.tick(f);
  f.player.onLogout();
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  assert.deepEqual([varbit(f, SOUTH), h.stage(f)], [1, 4], "it asks again");

  const door = actor(t, 10, [3886, 4598, 0], { attributes: { "quest.curse_of_arrav.bits": 3 << 7 } });
  for (let i = 0; i < 10 && door.player.busy(); i++) h.tick(door);
  await door.connection.dispatch([{ type: "object_option", id: DOORS, x: 3885, y: 4597, clickType: 1 }]);
  for (let i = 0; i < 6 && !locAnimations(door).length; i++) h.tick(door);
  assert.equal(locAnimations(door).length, 1);
  door.player.onLogout();
  assert.ok([3884, 3886].includes(where(door)[0]), String(where(door)));

  const slain = actor(t, 8, [3863, 4595, 0]);
  h.tick(slain);
  const golem = golemOf(slain);
  golem.getCombat().attack(slain.player);
  let slam = null;
  fight(slain, golem, 40, (tick, log) => { slam ??= log.find(([, id]) => id === SPECIAL)?.[0] ?? null; if (slam !== null) slain.player.setAttribute("test:slam", true); });
  assert.ok(slam !== null);
  const again = golemOf(slain);
  slain.player.setHitpoints(0);
  h.ticks(slain, 2);
  slain.player.moveTo(new h.core.Location(3222, 3218, 0));
  h.ticks(slain, 2);
  assert.equal(golemOf(slain), undefined, "gone with the player");
  assert.equal(again.isRegistered(), false);
  assert.equal(h.stage(slain), 8);
  slain.player.setHitpoints(99);
});

test("a full pack leaves the keys and the jar where they are", async (t) => {
  const full = Array(28).fill(1931); // pots
  for (const [stage, id, at, from, item] of [[4, 50350, [3875, 4554], [3875, 4555, 0], KEY_NORTH], [4, 50353, [3880, 4585], [3880, 4584, 0], KEY_SOUTH]]) {
    const f = actor(t, stage, from, { items: full });
    await h.converse(f, () => h.clickObject(f, id, at));
    assert.equal(has(f, item), 0);
    assert.match(f.messages.at(-1).text, /enough room/);
    f.player.getInventory().deleteNumber(1931, 1);
    await h.converse(f, () => h.clickObject(f, id, at));
    assert.equal(has(f, item), 1);
  }
});

test("the finds and the jar are item boxes with the recorded sounds, and Elias' tunnels line moves the quest on", async (t) => {
  const f = actor(t, 4, [3875, 4555, 0]);
  await h.converse(f, () => h.clickObject(f, 50350, [3875, 4554]));
  assert.deepEqual([has(f, KEY_NORTH), sounds(f, 2582).length], [1, 1]);
  assert.ok(f.calls.some((call) => /sendItemOnInterface/.test(call.name) && call.args.includes(KEY_NORTH)), "the key's box");

  const back = actor(t, 16, [3505, 3036, 0], { items: [30314] });
  const elias = [...h.core.World.getNpcs()].find((npc) => npc?.getId() === OASIS_ELIAS);
  await h.talk(back, elias);
  for (let i = 0; i < 60; i++) {
    const text = h.shown(back)?.text ?? "";
    if (text.startsWith("The entrance is right on the top of Trollweiss.")) break;
    assert.deepEqual([h.stage(back), varbit(back, COA)], [16, 18], `not yet at: ${text}`);
    await h.continueLine(back);
  }
  assert.deepEqual([h.stage(back), varbit(back, COA)], [18, 20]);
});
