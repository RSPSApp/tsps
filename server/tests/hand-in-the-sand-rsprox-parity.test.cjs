// Run after `yarn build`: node --test tests/hand-in-the-sand-rsprox-parity.test.cjs
//
// The Hand in the Sand against six public rsprox.com recordings (2ac658b7..., 5ae3cd40..., e774821b..., 79bdc9cc...,
// 16c1d6cf..., face14df...; ticks below are the first one's unless another is named) and the OSRS Wiki. Real players,
// packets and map, every plugin.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const { INTERRUPTIONS, each, send } = require("./helpers/enlightened-journey-interrupts.cjs");
const T = require("./helpers/hand-in-the-sand-talks.cjs");
const { h, TALKS, REGIONS, AT_THE_BELL, BELL, BELL_AT, open } = T;

let I;
before(async () => {
  h.key = "hand_in_the_sand";
  await h.setup([...REGIONS, [3222, 3218]], { definitions: true });
  I = h.core.ItemIdentifiers;
});
after(h.teardown);

const amount = (f, id) => f.player.getInventory().getAmount(id);
const at = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY()];
const give = (f, id, count = 1) => f.player.getInventory().add(new h.core.Item(id, count), false);
const bank = (f, id) => f.player.getBank(0).add(new h.core.Item(id, 1), false);
const slotOf = (f, id) => f.player.getInventory().getItems().findIndex((item) => item?.getId() === id);
const used = (f, id, target) => send(f, { type: "inventory_use_on", slot: slotOf(f, id), itemId: id, target });
const messages = (f) => f.messages.map(({ text }) => text);

/** Plays the open talk to its end or to a menu with no pick left: each line with the state it opened in. */
async function play(f, picks = []) {
  const lines = [], left = [...picks];
  for (let idle = 0, i = 0; i < 300 && idle < 16; i++) {
    const line = h.shown(f);
    if (!line) { idle++; h.tick(f); continue; }
    idle = 0;
    lines.push({ ...line, tick: f.tick, stage: h.stage(f), serum: Number(f.player.getAttribute(T.SERUM)) || 0, pack: f.player.getInventory().getItems().map((item) => item?.getId()) });
    if (line.who === "menu") {
      if (!left.length) break;
      await h.choose(f, left.shift());
    } else await h.continueLine(f);
  }
  return lines;
}
/** Opens a talk and plays it with its own picks. */
async function had(t, setup) {
  const f = await open(t, setup);
  return { f, lines: await play(f, setup.picks) };
}
const texts = (lines) => lines.map(({ text }) => text);
const line = (lines, start) => lines.find(({ text }) => text.startsWith(start)) ?? assert.fail(`no "${start}" in ${JSON.stringify(texts(lines))}`);
const said = (lines, start) => lines.some(({ text }) => text.startsWith(start));

// --- The sandpit scene's way back (t8635; 16c1d6cf... t2023, 5ae3cd40... t2151, 79bdc9cc... t5628, e774821b... t8047) ---

for (const [x, y] of [[2598, 3086], [2597, 3085], [2598, 3084]]) test(`the sandpit scene brings the player back to (${x},${y}), where they rang, and Zavistic to the bell`, async (t) => {
  const f = await open(t, { stage: 130, bell: true, items: () => [I.BUCKET_OF_SAND] }, { begin: false });
  give(f, I.EARTH_RUNE, 5);
  f.player.setLocation(new h.core.Location(x, y, 0));
  await h.clickObject(f, BELL, BELL_AT);
  const zavistic = () => [...h.core.World.getNpcs()].find((npc) => npc?.isRegistered?.() && npc.getId() === h.core.NpcIdentifiers.ZAVISTIC_RARVE && npc.isOwnerOnly?.() && npc.getOwner?.() === f.player);
  for (let i = 0; i < 80 && h.stage(f) === 130; i++) if (h.shown(f)) await h.continueLine(f); else h.tick(f);
  assert.equal(h.stage(f), 140);
  assert.deepEqual(at(f), [x, y]);
  // Live's strolls about it meanwhile, so no tile of his own.
  const stands = zavistic().getLocation();
  assert.ok(Math.max(Math.abs(stands.getX() - BELL_AT[0]), Math.abs(stands.getY() - BELL_AT[1])) <= 4, `Zavistic at ${stands}`);
});

// --- Betty sets the vial down (t8101-8104; 16c1d6cf... t1485-1488) ---

test("Betty sets the vial on her counter two ticks after her talk closes, turned to the counter's side, as its box opens", async (t) => {
  const f = await open(t, TALKS["the vial on the counter"]);
  const done = [], animate = f.npc.performAnimation.bind(f.npc), turn = f.npc.setPositionToFace.bind(f.npc);
  f.npc.performAnimation = (animation) => { done.push([f.tick, "animation", animation.getId()]); return animate(animation); };
  f.npc.setPositionToFace = (tile) => { done.push([f.tick, "turn", tile?.getX(), tile?.getY()]); return turn(tile); };
  let last = 0, box = null;
  for (let i = 0; i < 40 && !box; i++) {
    const up = h.shown(f);
    if (up?.text.startsWith("Betty places")) box = f.tick;
    else if (up?.who === "menu") await h.choose(f, T.HAND);
    else if (up) { last = f.tick; assert.notEqual(f.player.getAttribute(T.COUNTER), true); await h.continueLine(f); } else h.tick(f);
  }
  const closed = last + 1;
  assert.equal(box - closed, 2);
  assert.equal(f.player.getAttribute(T.COUNTER), true);
  const of = (kind) => done.filter(([tick, what]) => what === kind && tick >= box - 1).map((entry) => entry.slice(2));
  assert.deepEqual(of("animation"), [[832]]);
  assert.deepEqual(of("turn").at(0), [3016, 3259]);
  assert.ok(f.calls.some(({ name, args, tick }) => name === "sendSoundEffect" && args[0] === 2739 && tick >= box - 1), "put_down with it");
});

test("a player taken away while Betty sets the vial down gets neither vial nor box", async () => {
  for (const [name, interrupt] of Object.entries(INTERRUPTIONS)) for (let ticks = 0; ticks < 2; ticks++) await each(async (t) => {
    const f = await open(t, TALKS["the vial on the counter"]);
    for (let i = 0; i < 40 && !h.shown(f)?.text.startsWith("Why it makes the person"); i++) {
      if (h.shown(f)?.who === "menu") await h.choose(f, T.HAND); else if (h.shown(f)) await h.continueLine(f); else h.tick(f);
    }
    await h.continueLine(f);
    assert.equal(h.shown(f), null);
    h.ticks(f, ticks - 1);
    interrupt(f);
    h.ticks(f, 14);
    assert.ok(!f.said.some(({ text }) => text.startsWith("Betty places")), `${name}, ${ticks} ticks on`);
    assert.notEqual(f.player.getAttribute(T.COUNTER), true, `${name}, ${ticks} ticks on`);
  });
});

// --- When the stage and the items change ---

test("60, the scroll and both rotas come as Bert's next line opens (t7881-7882)", async (t) => {
  const { lines } = await had(t, TALKS["the scroll"]);
  const asked = line(lines, "A scroll appeared?"), next = lines[lines.indexOf(asked) + 1];
  assert.deepEqual([asked.stage, next.stage], [50, 60]);
  assert.ok(asked.pack.includes(I.SANDYS_ROTA) && !asked.pack.includes(I.A_MAGIC_SCROLL));
  assert.ok(next.pack.includes(I.A_MAGIC_SCROLL) && !next.pack.includes(I.SANDYS_ROTA) && !next.pack.includes(I.BERTS_ROTA));
});

test("80 and the sand come as Betty's last line closes, not with the sand's box (t8148-8149)", async (t) => {
  const { f, lines } = await had(t, TALKS["the sand"]);
  const box = line(lines, "You hand the sand"), last = line(lines, "Don't forget to dilute it");
  assert.deepEqual([box.stage, box.serum, last.stage, last.serum], [70, 5, 70, 5]);
  assert.ok(last.pack.includes(I.SAND));
  assert.deepEqual([h.stage(f), f.player.getAttribute(T.SERUM), amount(f, I.SAND)], [80, 6, 0]);
});

test("130 and the orb come as the player asks why (t8560)", async (t) => {
  const { lines } = await had(t, TALKS["the full orb"]);
  const box = line(lines, "You hand the magical scrying orb"), well = line(lines, "Well, well"), next = lines[lines.indexOf(well) + 1];
  assert.deepEqual([box.stage, well.stage, next.stage], [120, 120, 130]);
  assert.ok(well.pack.includes(I.MAGICAL_ORB_A_) && !next.pack.includes(I.MAGICAL_ORB_A_));
});
for (const [talk, before, item, stage] of [["the scroll", "A scroll appeared?", () => I.SANDYS_ROTA, 50], ["the sand", "Don't forget to dilute it", () => I.SAND, 70], ["the full orb", "Well, well", () => I.MAGICAL_ORB_A_, 120]]) {
  test(`${talk}: gone from the pack before the hand-over's line is continued, nothing is made of it`, async (t) => {
    const f = await open(t, TALKS[talk]), picks = [...(TALKS[talk].picks ?? [])];
    for (let i = 0; i < 40 && !h.shown(f)?.text.startsWith(before); i++) {
      if (!h.shown(f)) h.tick(f);
      else if (h.shown(f).who === "menu") await h.choose(f, picks.shift());
      else await h.continueLine(f);
    }
    f.player.getInventory().deleteNumber(item(), 1);
    await h.continueLine(f);
    h.ticks(f, 3);
    assert.equal(h.stage(f), stage);
    assert.equal(h.shown(f), null);
    assert.equal(amount(f, I.A_MAGIC_SCROLL), 0);
  });
}

// --- The boxes' words (each in every recording that reaches it) ---

const WORDS = {
  "the sand": ["You hand the sand over and watch Betty sprinkle it in the serum, it fizzes."],
  "the questions": ["Sandy has told you all he knows. The magical scrying orb is full and needs to be returned to the Wizard in Yanille."],
};
for (const [talk, words] of Object.entries(WORDS)) test(`${talk}: live's words`, async (t) => {
  const { lines } = await had(t, TALKS[talk]);
  for (const text of words) assert.ok(texts(lines).includes(text), JSON.stringify(texts(lines)));
});

test("Betty's menu: her other matters (t8045, t8121)", async (t) => {
  const f = await open(t, TALKS["Betty's vial"]);
  await play(f);
  assert.deepEqual(h.shown(f).text.split("|"), ["Talk to Betty about the Hand in the Sand.", "Talk to Betty about other matters."]);
});

test("Sandy's pockets, the juice, the lens, the counter and the coffee: live's words", async (t) => {
  const f = await open(t, { ...TALKS.Sandy, items: () => [I.BOTTLED_WATER, I.REDBERRIES, I.WHITE_BERRIES, I.LANTERN_LENS] }, { begin: false });
  await h.talk(f, f.npc, 3);
  assert.equal((await play(f))[0].text, "You rummage around in Sandy's pockets.....");
  h.quest().setStage(f.player, 70);
  await used(f, I.REDBERRIES, { kind: "inventory", slot: slotOf(f, I.BOTTLED_WATER) });
  h.ticks(f, 3);
  assert.equal(messages(f).filter((text) => text === "Now you just need to add white berries to make the pink dye.").length, 1);
  assert.ok(!messages(f).some((text) => text.includes("add the white berries")));
  await used(f, I.WHITE_BERRIES, { kind: "inventory", slot: slotOf(f, I.REDBERRY_JUICE) });
  h.ticks(f, 3);
  await used(f, I.PINK_DYE, { kind: "inventory", slot: slotOf(f, I.LANTERN_LENS) });
  assert.equal((await play(f))[0].text, "You use your dye to make a rose-tinted lens.");

  f.player.setAttribute(T.COUNTER, true);
  f.player.getPacketSender().sendVarbit(1537, 1);
  f.player.setLocation(new h.core.Location(3016, 3259, 0));
  h.ticks(f, 2);
  await used(f, I.ROSE_TINTED_LENS, { kind: "loc", id: T.COUNTER_LOC, x: T.COUNTER_AT[0], y: T.COUNTER_AT[1] });
  assert.equal((await play(f))[0].text, "As you focus the light on the vial and Betty pours the potion in, the lens heats up and shatters. After a few seconds Betty hands you the vial of Truth Serum.");

  h.quest().setStage(f.player, 90);
  f.player.setAttribute(T.SERUM, 6);
  f.player.setLocation(new h.core.Location(2789, 3175, 0));
  h.ticks(f, 2);
  await used(f, I.TRUTH_SERUM, { kind: "loc", id: T.MUG, x: T.MUG_AT[0], y: T.MUG_AT[1] });
  assert.equal((await play(f))[0].text, "You pour the serum into Sandy's coffee, then a little while later watch him drink it.");
});

test("the sandpit scene's first box: live's words (t8605)", async (t) => {
  const f = await open(t, { stage: 130, bell: true, items: () => [I.BUCKET_OF_SAND] }, { begin: false });
  give(f, I.EARTH_RUNE, 5);
  await h.clickObject(f, BELL, BELL_AT);
  assert.ok(said(await play(f), "The Wizard chants and your attention is taken to the sandpit where Bert found the hand."));
});

// --- The requirements are the player's own levels (Wiki: neither can be boosted) ---

test("a boost to 17 Thieving or 49 Crafting doesn't start the quest, and a drained level doesn't stop it", async () => {
  const { Skill } = { get Skill() { return h.core.Skill; } };
  for (const [own, now, starts] of [[[16, 49], [20, 49], false], [[17, 48], [17, 53], false], [[17, 49], [5, 5], true]]) await each(async (t) => {
    const f = await open(t, TALKS["the start"], { begin: false }), skills = f.player.getSkillManager();
    [Skill.THIEVING, Skill.CRAFTING].forEach((skill, i) => skills.setMaxLevels(skill, own[i]).setCurrentLevel(skill, now[i], false));
    await h.talk(f, f.npc);
    await play(f, TALKS["the start"].picks);
    assert.equal(h.stage(f), starts ? 10 : 0, `${own} at ${now}`);
    assert.equal(amount(f, I.SANDY_HAND), starts ? 1 : 0);
  });
});

// --- Only a lost item is replaced, and every lost one can be ---

/** Talk -> the item that must not be doubled while it is in the bank. */
const REPLACED = {
  "Bert's second hand": () => I.SANDY_HAND, "Bert's wet hand": () => I.BEER_SOAKED_HAND,
  "Bert's rota again": () => I.BERTS_ROTA, "Bert's second scroll": () => I.A_MAGIC_SCROLL, "a lost orb": () => I.MAGICAL_ORB,
  "a lost orb, the serum made": () => I.MAGICAL_ORB, "a lost serum": () => I.TRUTH_SERUM, "a lost head": () => I.WIZARDS_HEAD,
};
for (const [talk, item] of Object.entries(REPLACED)) {
  test(`${talk}: replaced once lost, not while it is in the bank, and not into a full pack`, async () => {
    await each(async (t) => {
      const { f } = await had(t, TALKS[talk]);
      assert.equal(amount(f, item()), 1, "lost");
      assert.equal(h.stage(f), TALKS[talk].stage);
    });
    await each(async (t) => {
      const f = await open(t, TALKS[talk], { begin: false });
      bank(f, item());
      await (TALKS[talk].bell ? h.clickObject(f, BELL, BELL_AT) : h.talk(f, f.npc));
      const picks = [...(TALKS[talk].picks ?? [])];
      for (let i = 0; i < 60 && (h.shown(f) || i < 20); i++) {
        const up = h.shown(f);
        if (!up) h.tick(f);
        else if (up.who !== "menu") await h.continueLine(f);
        else if (up.text.split("|").includes(picks[0])) await h.choose(f, picks.shift());
        else break;
      }
      assert.equal(amount(f, item()), 0, "banked");
    });
    await each(async (t) => {
      const f = await open(t, TALKS[talk], { begin: false });
      while (f.player.getInventory().getFreeSlots() > 0) give(f, I.SHARK);
      await (TALKS[talk].bell ? h.clickObject(f, BELL, BELL_AT) : h.talk(f, f.npc));
      await play(f, TALKS[talk].picks);
      assert.equal(amount(f, item()), 0);
      f.player.getInventory().deleteNumber(I.SHARK, 1);
      await (TALKS[talk].bell ? h.clickObject(f, BELL, BELL_AT) : h.talk(f, f.npc));
      await play(f, TALKS[talk].picks);
      assert.equal(amount(f, item()), 1, "asked again with room");
      assert.equal(h.stage(f), TALKS[talk].stage);
    });
  });
}

/** Talk -> what it gives, the stage a full pack leaves (the Wiki's refusals) and the talk with room. */
const HANDED = {
  "Bert's rota": [() => I.BERTS_ROTA, 30, "Bert's rota", 40],
  "Sandy's desk": [() => I.SANDYS_ROTA, 40, "Sandy's desk", 50], Mazion: [() => I.WIZARDS_HEAD, 140, "Mazion", 150],
};
for (const [talk, [item, stage, again, then = stage]] of Object.entries(HANDED)) test(`${talk}: a pack that is full leaves the item to be had again`, async (t) => {
  const f = await open(t, TALKS[talk], { begin: false }), setup = TALKS[again];
  const start = () => (setup.click ? h.clickObject(f, ...setup.click) : h.talk(f, f.npc));
  while (f.player.getInventory().getFreeSlots() > 0) give(f, I.SHARK);
  await start();
  await play(f, TALKS[talk].picks);
  assert.equal(h.stage(f), stage);
  assert.equal(amount(f, item()), 0);
  f.player.getInventory().deleteNumber(I.SHARK, 1);
  await start();
  await play(f, setup.picks);
  assert.equal(amount(f, item()), 1);
  assert.equal(h.stage(f), then);
});

test("the pickpocketed sand needs room, and is there to be taken again", async (t) => {
  const f = await open(t, TALKS.Sandy, { begin: false });
  while (f.player.getInventory().getFreeSlots() > 0) give(f, I.SHARK);
  await h.talk(f, f.npc, 3);
  await play(f);
  assert.equal(amount(f, I.SAND), 0);
  f.player.getInventory().deleteNumber(I.SHARK, 1);
  await h.talk(f, f.npc, 3);
  await play(f);
  assert.equal(amount(f, I.SAND), 1);
});

test("at 50 a lost Bert's rota is copied again, and the scroll waits for both", async (t) => {
  const f = await open(t, { ...TALKS["the scroll"], items: () => [I.SANDYS_ROTA] });
  await play(f);
  assert.deepEqual([h.stage(f), amount(f, I.BERTS_ROTA), amount(f, I.A_MAGIC_SCROLL)], [50, 1, 0]);
  await h.talk(f, f.npc);
  await play(f);
  assert.deepEqual([h.stage(f), amount(f, I.BERTS_ROTA), amount(f, I.SANDYS_ROTA), amount(f, I.A_MAGIC_SCROLL)], [60, 0, 0, 1]);
});

test("with the bottle and all that comes of it gone, Betty takes another vial; with the dye in the bank she doesn't", async () => {
  for (const banked of [false, true]) await each(async (t) => {
    const f = await open(t, { stage: 70, serum: 3, npc: "BETTY", items: () => [I.VIAL] }, { begin: false });
    if (banked) bank(f, I.PINK_DYE);
    await h.talk(f, f.npc);
    await play(f, [T.HAND]);
    assert.deepEqual([amount(f, I.VIAL), amount(f, I.BOTTLED_WATER)], banked ? [1, 0] : [0, 1]);
    assert.equal(f.player.getAttribute(T.SERUM), 3, "the serum doesn't go back");
  });
});

test("the vial gone before \"I have one here!\" is continued gives no bottle", async (t) => {
  const f = await open(t, TALKS["Betty's vial"]);
  const picks = [T.HAND];
  for (let i = 0; i < 40 && h.shown(f)?.text !== "I have one here!"; i++) {
    if (h.shown(f)?.who === "menu") await h.choose(f, picks.shift()); else if (h.shown(f)) await h.continueLine(f); else h.tick(f);
  }
  f.player.getInventory().deleteNumber(I.VIAL, 1);
  await h.continueLine(f);
  assert.equal(amount(f, I.BOTTLED_WATER), 0);
  assert.equal(Number(f.player.getAttribute(T.SERUM)) || 0, 0);
  assert.equal(h.shown(f), null, "the talk ends there");
});

test("a lens made after the quest takes varbit 1532 from 6 back to 4, as on rsprox.net 1698 t2800; during it nothing goes back", async () => {
  for (const [stage, serum, left] of [[160, 6, 4], [70, 5, 5], [70, 3, 4]]) await each(async (t) => {
    const f = await open(t, { stage, serum, npc: "BETTY", items: () => [I.PINK_DYE, I.LANTERN_LENS] }, { begin: false });
    f.player.getPacketSender().sendVarbit(1532, serum);
    await used(f, I.PINK_DYE, { kind: "inventory", slot: slotOf(f, I.LANTERN_LENS) });
    assert.deepEqual(texts(await play(f)), ["You use your dye to make a rose-tinted lens."]);
    assert.deepEqual([f.player.getAttribute(T.SERUM), f.player.getPacketSender().getVarbit(1532)], [left, left], `${stage}, ${serum}`);
  });
});

test("the lens While Guthix Sleeps asks for is made the same way, whatever its stage there", async () => {
  for (const guthix of [250, 260, 319]) for (const [stage, serum, left] of [[70, 3, 4], [70, 5, 5], [80, 6, 6], [150, 6, 6], [160, 6, 4]]) await each(async (t) => {
    const f = await open(t, { stage, serum, npc: "BETTY", items: () => [I.PINK_DYE, I.LANTERN_LENS] }, { begin: false });
    const sender = f.player.getPacketSender(), sounds = [], sendSound = sender.sendSound;
    sender.sendVarbit(1532, serum);
    h.quest("while_guthix_sleeps").setStage(f.player, guthix);
    sender.sendSound = function (id, ...rest) { sounds.push(id); return sendSound.call(this, id, ...rest); };
    await used(f, I.PINK_DYE, { kind: "inventory", slot: slotOf(f, I.LANTERN_LENS) });
    assert.deepEqual(texts(await play(f)), ["You use your dye to make a rose-tinted lens."], `${guthix}, ${stage}`);
    assert.deepEqual([f.player.getAttribute(T.SERUM), sender.getVarbit(1532)], [left, left], `${guthix}, ${stage}`);
    assert.ok(sounds.includes(2392), `sounds: ${sounds}`);
    assert.deepEqual([amount(f, I.ROSE_TINTED_LENS), amount(f, I.PINK_DYE), amount(f, I.LANTERN_LENS)], [1, 0, 0]);
  });
});

test("the lens While Guthix Sleeps asks for is made without a word before this quest is that far, and moves nothing in it", async () => {
  for (const guthix of [250, 260, 319]) for (const stage of [0, 10, 20, 30, 40, 50, 60]) await each(async (t) => {
    const f = await open(t, { stage, npc: "BETTY", items: () => [I.PINK_DYE, I.LANTERN_LENS] }, { begin: false });
    const what = `${guthix}, ${stage}`, wgs = h.quest("while_guthix_sleeps");
    wgs.setStage(f.player, guthix);
    await used(f, I.PINK_DYE, { kind: "inventory", slot: slotOf(f, I.LANTERN_LENS) });
    assert.deepEqual(await play(f), [], what);
    assert.deepEqual([amount(f, I.ROSE_TINTED_LENS), amount(f, I.PINK_DYE), amount(f, I.LANTERN_LENS)], [1, 0, 0], what);
    assert.ok(!messages(f).includes("Nothing interesting happens."), what);
    assert.deepEqual([h.stage(f), Number(f.player.getAttribute(T.SERUM)) || 0, f.player.getPacketSender().getVarbit(1532) || 0, wgs.getStage(f.player)], [stage, 0, 0, guthix], what);
  });
});

// --- The reward scroll (t9032) ---

test("the reward scroll shows the sandy hand at zoom 400, at (78,128)", async (t) => {
  const f = await open(t, TALKS["the head"], { begin: false }), sender = f.player.getPacketSender(), sent = [];
  for (const name of Object.getOwnPropertyNames(Object.getPrototypeOf(sender))) {
    if (!/^send(InterfaceModel|ItemOnInterfaces|InterfaceItem|InterfacePosition|.*Position|.*Object)$/.test(name)) continue;
    const real = sender[name].bind(sender);
    sender[name] = (...args) => { sent.push([name, ...args]); return real(...args); };
  }
  await h.clickObject(f, BELL, BELL_AT);
  await play(f);
  assert.equal(h.stage(f), 160);
  assert.ok(sent.some((row) => row.includes(I.SANDY_HAND) && row.includes(400)), JSON.stringify(sent));
  assert.ok(sent.some((row) => row.includes(78) && row.includes(128)), JSON.stringify(sent));
});

// --- The orb is rubbed beside Sandy (Wiki, "Magical orb") ---

const rub = (f) => send(f, { type: "inventory_action", slot: slotOf(f, I.MAGICAL_ORB), itemId: I.MAGICAL_ORB, widgetId: 149 << 16, option: "Activate" });
test("the orb records Sandy beside him only", async () => {
  for (const [x, y, works] of [[2789, 3175, true], [2787, 3179, true], [2784, 3176, false], [2598, 3084, false]]) await each(async (t) => {
    const f = await open(t, { stage: 100, npc: "SANDY", items: () => [I.MAGICAL_ORB] }, { begin: false });
    f.player.setLocation(new h.core.Location(x, y, 0));
    h.ticks(f, 2);
    await rub(f);
    await play(f);
    assert.equal(h.stage(f), works ? 110 : 100, `at ${x},${y}`);
    assert.equal(messages(f).includes("Nothing interesting happens!"), !works);
    assert.deepEqual([amount(f, I.MAGICAL_ORB), amount(f, I.MAGICAL_ORB_A_)], works ? [0, 1] : [1, 0]);
  });
});

// --- The bell at every step, and after the quest (Wiki) ---

/** Stage -> what he asks or says there, the player carrying the orb at 80 to 100. */
const ASKED = {
  30: "Did you find out who killed Clarence yet?", 40: "Did you find out who killed Clarence yet?", 50: "Did you find out who killed Clarence yet?",
  80: "Have you made the serum and talked to Sandy yet?", 90: "Have you made the serum and talked to Sandy yet?", 100: "Have you made the serum and talked to Sandy yet?",
  110: "What is there to do in the Wizards' Guild?", 140: "Did you visit the Entrana sandpit yet?",
};
test("the bell brings Zavistic with this quest's words at the steps between its own rings too", async () => {
  for (const [stage, words] of Object.entries(ASKED)) await each(async (t) => {
    const f = await open(t, { stage: Number(stage), bell: true, items: () => (stage < 110 ? [I.MAGICAL_ORB] : []) });
    assert.ok(said(await play(f), words), `${stage}: ${JSON.stringify(f.said)}`);
    assert.equal(h.stage(f), Number(stage));
  });
});

test("after the quest Zavistic thanks the player for Clarence, at the bell and in the guild", async () => {
  for (const where of [{ bell: true }, { npc: "ZAVISTIC_RARVE" }]) await each(async (t) => {
    const f = await open(t, { stage: 160, ...where });
    assert.ok(said(await play(f), "Thank you so much for helping to lay Clarence"), JSON.stringify(f.said));
  });
});

test("after the quest, with Zogre Flesh Eaters under way, Zavistic is that quest's", async (t) => {
  const f = await open(t, { stage: 160, bell: true }, { begin: false });
  h.quest("zogre_flesh_eaters").setStage(f.player, 2);
  await h.clickObject(f, BELL, BELL_AT);
  assert.ok(!said(await play(f), "Thank you so much for helping to lay Clarence"));
});

// --- Zavistic's teleport is given once (Wiki) ---

test("once sent to Betty the player isn't offered the teleport again", async (t) => {
  const f = await open(t, { ...TALKS["the offer of a teleport"], attributes: { [T.TELEPORTED]: 1 } });
  await play(f);
  const options = h.shown(f).text.split("|");
  assert.equal(options.length, 3, JSON.stringify(options));
  assert.ok(!options.includes("Can you help me more?"));
  await h.choose(f, options[2]);
  assert.ok(h.shown(f), "the others still answer");
});

// --- No more lenses once nothing needs one (Wiki, "Rose-tinted lens") ---

test("a rose-tinted lens can be made until this quest and While Guthix Sleeps are both done", async () => {
  for (const [stage, guthix, made] of [[70, true, true], [160, false, true], [160, true, false]]) await each(async (t) => {
    const f = await open(t, { stage, npc: "BETTY", items: () => [I.PINK_DYE, I.LANTERN_LENS] }, { begin: false });
    if (guthix) { const wgs = h.quest("while_guthix_sleeps"); wgs.setStage(f.player, wgs.completionValue); }
    await used(f, I.PINK_DYE, { kind: "inventory", slot: slotOf(f, I.LANTERN_LENS) });
    await play(f);
    assert.deepEqual([amount(f, I.ROSE_TINTED_LENS), amount(f, I.PINK_DYE)], made ? [1, 0] : [0, 1], `${stage}, ${guthix}`);
    assert.equal(messages(f).includes("You have no need for a rose-tinted lens right now."), !made);
  });
});

// --- Betty's other matters (Ours: her standard page; no recording picks it) ---

test("Betty's other matters are her own talk, at every step she offers them", async () => {
  for (const talk of ["Betty's vial", "Betty waits for the lens", "the vial on the counter", "the sand", "Betty, the serum not tried", "Betty after the coffee"]) await each(async (t) => {
    const f = await open(t, TALKS[talk]);
    await play(f);
    await h.choose(f, "Talk to Betty about other matters.");
    const lines = await play(f, ["I'm good, thanks."]);
    assert.equal(lines[0]?.text, "Hello again. What can I do for you?", talk);
    assert.equal(h.stage(f), TALKS[talk].stage);
  });
});

// --- The Captain's second hand (Wiki) ---

test("the Guard Captain gives a lost hand back, not one that is in the bank, and says so to a full pack", async () => {
  const captain = TALKS["the Captain's second hand"];
  await each(async (t) => {
    const { f, lines } = await had(t, captain);
    assert.equal(amount(f, I.BEER_SOAKED_HAND), 1);
    assert.ok(!messages(f).some((text) => text.includes("isn't available")));
    assert.equal(lines.at(-1).text, "E're, you left this 'and in me beer!");
    await h.talk(f, f.npc);
    await play(f);
    assert.equal(amount(f, I.BEER_SOAKED_HAND), 1);
  });
  await each(async (t) => {
    const f = await open(t, captain, { begin: false });
    bank(f, I.BEER_SOAKED_HAND);
    await h.talk(f, f.npc);
    await play(f);
    assert.equal(amount(f, I.BEER_SOAKED_HAND), 0);
  });
  await each(async (t) => {
    const f = await open(t, captain, { begin: false });
    while (f.player.getInventory().getFreeSlots() > 0) give(f, I.SHARK);
    await h.talk(f, f.npc);
    assert.ok(said(await play(f), "No good if you don' have space"));
    f.player.getInventory().deleteNumber(I.SHARK, 1); // the last slot
    await h.talk(f, f.npc);
    assert.ok(!said(await play(f), "No good if you don' have space"));
    assert.equal(amount(f, I.BEER_SOAKED_HAND), 1);
  });
});

// --- An item gone in the middle of a hand-over (Ours: no public recording) ---

/**
 * Talk -> the items it takes, each removed at every line, box and menu before the stage moves. Zavistic has words of his own
 * for an orb already lost when he asks ("I got the whole story from Sandy... but I lost the orb."), and goes on.
 */
const TAKEN = {
  "the Captain's beer": () => [I.SANDY_HAND, I.BEER], "the bell": () => [I.BEER_SOAKED_HAND], "Zavistic in the guild": () => [I.BEER_SOAKED_HAND],
  "the scroll at the bell": () => [I.A_MAGIC_SCROLL], "the scroll": () => [I.SANDYS_ROTA, I.BERTS_ROTA], "the sand": () => [I.SAND], "the full orb": () => [I.MAGICAL_ORB_A_],
  "the head": () => [I.WIZARDS_HEAD],
};
for (const [talk, items] of Object.entries(TAKEN)) test(`${talk}: what it takes, gone at any line before, moves nothing on`, async () => {
  const { stage, picks = [] } = TALKS[talk];
  for (const item of items()) for (let depth = 0, more = true; more; depth++) await each(async (t) => {
    const f = await open(t, TALKS[talk]), left = [...picks];
    const next = async () => {
      for (let i = 0; i < 6 && !h.shown(f); i++) h.tick(f);
      const up = h.shown(f);
      if (!up) return false;
      if (up.who === "menu") await h.choose(f, left.shift()); else await h.continueLine(f);
      return true;
    };
    for (let i = 0; i < depth; i++) if (!await next()) { more = false; return; }
    for (let i = 0; i < 6 && !h.shown(f); i++) h.tick(f);
    // Once it is handed over there is nothing left to lose.
    if (h.stage(f) !== stage || !h.shown(f) || !amount(f, item)) { more = false; return; }
    f.player.getInventory().deleteNumber(item, 1);
    const what = `${item} gone at "${h.shown(f).text}"`;
    for (let i = 0; i < 40 && await next(); i++) if (h.shown(f)?.text.endsWith("but I lost the orb.")) return; else assert.equal(h.stage(f), stage, what);
    assert.equal(h.stage(f), stage, what);
    for (const given of [I.BEER_SOAKED_HAND, I.MAGICAL_ORB, I.A_MAGIC_SCROLL]) if (!items().includes(given)) assert.equal(amount(f, given), 0, what);
  });
});

test("Zavistic's teleport: the vial gone at any line before, nobody is sent and the one teleport is kept", async () => {
  const picks = ["Can you help me more?", "Yes, that would be great!"], LAST = "Off you go then, break a leg!";
  // Before he asks for it the page has its own answer ("Bring me a vial..."), so from the player's offer of it on.
  for (const start of ["I have a vial here for you.", "Ok, would you like me to transport you", "Yes, that would be great!", LAST]) await each(async (t) => {
    const f = await open(t, TALKS["the offer of a teleport"]), left = [...picks];
    const go = async () => { if (h.shown(f)?.who === "menu") await h.choose(f, left.shift()); else if (h.shown(f)) await h.continueLine(f); else h.tick(f); };
    for (let i = 0; i < 40 && !h.shown(f)?.text.startsWith(start); i++) await go();
    assert.ok(h.shown(f)?.text.startsWith(start), start);
    f.player.getInventory().deleteNumber(I.VIAL, 1);
    for (let i = 0; i < 20 && h.shown(f); i++) await go();
    h.ticks(f, 8);
    assert.deepEqual(at(f), T.AT_THE_BELL.slice(0, 2), start);
    assert.notEqual(f.player.getAttribute(T.TELEPORTED), 1, start);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, start);
  });
});

test("the lens gone while its walk to the doorway is made, the counter's box never opens", async (t) => {
  const f = await open(t, { stage: 70, serum: 4, npc: "BETTY", items: () => [I.ROSE_TINTED_LENS], attributes: { [T.COUNTER]: true } }, { begin: false });
  f.player.getPacketSender().sendVarbit(1537, 1);
  await used(f, I.ROSE_TINTED_LENS, { kind: "loc", id: T.COUNTER_LOC, x: T.COUNTER_AT[0], y: T.COUNTER_AT[1] });
  f.player.getInventory().deleteNumber(I.ROSE_TINTED_LENS, 1);
  assert.deepEqual(await play(f), []);
  assert.deepEqual([f.player.getAttribute(T.SERUM), amount(f, I.TRUTH_SERUM)], [4, 0]);
});

// --- Bert's hand and a full pack (Ours: the Wiki's page is marked incomplete here, and no public recording has it) ---

test("a full pack doesn't start the quest; the last free slot does", async (t) => {
  const f = await open(t, TALKS["the start"], { begin: false }), { picks } = TALKS["the start"];
  while (f.player.getInventory().getFreeSlots() > 0) give(f, I.SHARK);
  await h.talk(f, f.npc);
  const lines = await play(f, picks);
  assert.equal(lines.at(-1).text, "..... Nae, ye can 'ave the 'and as h'evidence.");
  assert.deepEqual([h.stage(f), amount(f, I.SANDY_HAND)], [0, 0]);
  assert.ok(messages(f).includes("You don't have enough inventory space."));
  f.player.getInventory().deleteNumber(I.SHARK, 1);
  await h.talk(f, f.npc);
  await play(f, picks);
  assert.deepEqual([h.stage(f), amount(f, I.SANDY_HAND)], [10, 1]);
});

// 16c1d6cf, ticks 1446, 1452 and 1458. The lens changes in place even with earlier holes.
for (const reverse of [false, true]) {
  test(`Betty's ingredients keep the lens in slot 4 (reverse clicks: ${reverse})`, async t => {
    const items = () => [I.WHITE_BERRIES, I.BOTTLED_WATER, I.LOGS, I.REDBERRIES, I.LANTERN_LENS];
    const f = await open(t, { stage: 70, serum: 1, npc: "BETTY", items }, { begin: false });
    const inv = f.player.getInventory();
    for (const [a, b, result, slot, serum] of [
      [1, 3, I.REDBERRY_JUICE, 1, 2],
      [1, 0, I.PINK_DYE, 0, 3],
      [0, 4, I.ROSE_TINTED_LENS, 4, 4],
    ]) {
      const [from, to] = reverse ? [b, a] : [a, b];
      await send(f, { type: "inventory_use_on", slot: from, itemId: inv.get(from).getId(), target: { kind: "inventory", slot: to, itemId: inv.get(to).getId() } });
      assert.equal(inv.get(slot)?.getId(), result);
      assert.equal(f.player.getAttribute(T.SERUM), serum);
      await play(f);
    }
    assert.equal(amount(f, I.PINK_DYE), 0);
    assert.equal(inv.get(2).getId(), I.LOGS);
  });
}

for (const [a, b, result, serum, slot] of [
  ["BOTTLED_WATER", "REDBERRIES", "REDBERRY_JUICE", 1, 2],
  ["REDBERRY_JUICE", "WHITE_BERRIES", "PINK_DYE", 2, 2],
  ["PINK_DYE", "LANTERN_LENS", "ROSE_TINTED_LENS", 3, 3],
]) {
  test(`Betty's ingredients leave earlier spares alone when making ${result}`, async t => {
    const items = () => [I[a], I[b], I[a], I[b]];
    const f = await open(t, { stage: 70, serum, npc: "BETTY", items }, { begin: false });
    await send(f, { type: "inventory_use_on", slot: 2, itemId: I[a], target: { kind: "inventory", slot: 3, itemId: I[b] } });
    const inv = f.player.getInventory();
    assert.deepEqual([0, 1, slot].map(i => inv.get(i)?.getId()), [I[a], I[b], I[result]]);
    assert.deepEqual([amount(f, I[a]), amount(f, I[b])], [1, 1]);
  });
}
