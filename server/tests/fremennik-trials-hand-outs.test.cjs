// Run after `yarn build`: node --test tests/fremennik-trials-hand-outs.test.cjs
//
// What the council hands out, for a player with a full pack, and for one who banked, dropped or still carries the last one. Real
// packets, the real transcripts, every plugin.
require("./helpers/clean-hook-log.cjs");
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { h, KEY, TRIAL, REGIONS, bits, each, send, clickObject, useOnObject, startTalk, actor, amount, carried, banked, onGround } = require("./helpers/fremennik-trials-interrupts.cjs");

let I, N;
before(async () => {
  await h.setup(REGIONS, { definitions: true });
  I = h.core.ItemIdentifiers;
  N = h.core.NpcIdentifiers;
  h.PM.createApi("FremennikTrialsHandOutsTest").onCustomEvent("gravestones:state", (request) => Object.assign(request, stores.get(request.player)));
});
after(h.teardown);

const SOUP = 0b111100;
const fill = (f, free = 0) => { while (f.player.getInventory().getFreeSlots() > free) f.player.getInventory().add(new h.core.Item(I.LOBSTER, 1), false); };
/** The whole talk with `npc`, answering each menu with the next of `picks`; the lines said. */
const talkThrough = (f, npc, picks = []) => h.converse(f, async () => startTalk(f, npc), picks);
/** Drops it, as the pack's own option does. */
async function drop(f, item) {
  await send(f, { type: "inventory_action", widgetId: 149 << 16, itemId: item, slot: f.player.getInventory().getSlotForItemId(item), option: "Drop", optionIndex: 4 });
  h.tick(f);
  assert.equal(amount(f, item), 0, "dropped");
  assert.ok(onGround(f).includes(item), "on the ground");
}
const bank = (f, item) => {
  f.player.getInventory().deleteNumber(item, 1);
  f.player.getBank(0).add(new h.core.Item(item, 1), false);
};
const everywhere = (f, item) => amount(f, item) + banked(f).filter((entry) => entry.startsWith(`${item}x`)).length + onGround(f).filter((id) => id === item).length;

/**
 * Hand-out -> the item, its player, its talk, and whether a dropped one counts as theirs (the Wiki has players drop some for more).
 * `needsRoom`: with a full pack the talk asks for room and hands out nothing. `many`: "Sure, have as many as you like."
 */
const HAND_OUTS = {
  "Askeladden's pet rock": () => ({ item: I.PET_ROCK, setup: { trials: { BARD: 1 } }, npc: N.ASKELADDEN, ground: true }),
  "Askeladden's pet rock after the quest": () => ({ item: I.PET_ROCK, setup: { stage: 8, trials: { BARD: 2 } }, npc: N.ASKELADDEN, picks: ["Ask for a new pet rock"], needsRoom: true, many: true }),
  "Lalli's fleece": () => ({ item: I.GOLDEN_FLEECE, setup: { trials: { BARD: 1 }, flags: SOUP }, npc: N.LALLI, ground: false }),
  "Sigli's talisman": () => ({ item: I.HUNTERS_TALISMAN_2, setup: { trials: { HUNTER: 1 } }, npc: N.SIGLI_THE_HUNTSMAN, ground: false }),
  "Sigli's first talisman": () => ({ item: I.HUNTERS_TALISMAN_2, setup: {}, npc: N.SIGLI_THE_HUNTSMAN, ground: false, picks: ["What's a Draugen?", "Yes"], needsRoom: true, once: true }),
  "Askeladden's promissory note": () => ({ item: I.PROMISSORY_NOTE, setup: { trials: { MERCHANT: 1 }, chain: 14, items: [[I.COINS, 20_000]] }, npc: N.ASKELADDEN, ground: true, needsRoom: true,
    picks: ["Ask about the Merchant's trial", "Yes"] }),
};

for (const [name, make] of Object.entries(HAND_OUTS)) {
  test(`${name}: one, and none lost to a full pack`, async () => {
    const { item, setup, npc, ground, needsRoom, picks = [], once, many } = make();
    await each(async (t) => {
      const f = actor(t, setup);
      await talkThrough(f, npc, picks);
      assert.equal(amount(f, item), 1, "handed over");
      if (once) return;
      await talkThrough(f, npc, picks);
      assert.equal(everywhere(f, item), many ? 2 : 1, "still carried");
      if (many) return;
      bank(f, item);
      await talkThrough(f, npc, picks);
      assert.equal(everywhere(f, item), 1, "banked");
    });
    if (!once && !many) await each(async (t) => {
      const f = actor(t, setup);
      await talkThrough(f, npc, picks);
      await drop(f, item);
      await talkThrough(f, npc, picks);
      assert.equal(everywhere(f, item), ground ? 1 : 2, "dropped");
    });
    await each(async (t) => {
      const f = actor(t, setup);
      fill(f);
      const paid = amount(f, I.COINS);
      await talkThrough(f, npc, picks);
      if (needsRoom) {
        assert.equal(everywhere(f, item), 0, "he asks for room first");
        assert.equal(amount(f, I.COINS), paid, "and takes nothing");
      } else assert.deepEqual(onGround(f), [item], "at the player's feet");
    });
  });
}

/** Player -> what lies in their grave and at Death's Office, for the plugins that ask. */
const stores = new WeakMap();
/** Where else one is still the player's. */
const KEPT = {
  "in their grave": (f, id) => f.stored.grave = { items: [{ id, amount: 1 }] },
  "at Death's Office": (f, id) => f.stored.office = [{ id, amount: 1 }],
  "kept by an item retrieval service": (f, id) => f.player.setAttribute("zulrah:retrieval", { items: [{ id, amount: 1 }], paid: false }),
};
test("nobody hands out a second one while the first is in a grave, at Death's Office or kept by an item retrieval service", async () => {
  for (const [name, make] of Object.entries(HAND_OUTS)) for (const [where, keep] of Object.entries(KEPT)) await each(async (t) => {
    const { item, setup, npc, picks = [], once, many } = make();
    if (once || many) return;
    const f = actor(t, setup);
    f.stored = { grave: null, office: [] };
    stores.set(f.player, f.stored);
    keep(f, item);
    const coins = amount(f, I.COINS);
    await talkThrough(f, npc, picks);
    assert.equal(everywhere(f, item), 0, `${name}, ${where}`);
    assert.equal(amount(f, I.COINS), coins, `${name}, ${where}`);
  });
});

test("a pet rock dropped after the full pack is not handed out twice, and one of another player's does not count", async () => {
  await each(async (t) => {
    const f = actor(t, { trials: { BARD: 1 } });
    fill(f);
    await talkThrough(f, N.ASKELADDEN);
    await talkThrough(f, N.ASKELADDEN);
    assert.equal(everywhere(f, I.PET_ROCK), 1);
    const other = actor(t, { trials: { BARD: 1 } });
    await talkThrough(other, N.ASKELADDEN);
    assert.equal(amount(other, I.PET_ROCK), 1);
  });
});

test("Askeladden sells no second note while any chain item is the player's: carried, banked or dropped", async () => {
  const picks = ["Ask about the Merchant's trial", "Yes"], setup = () => ({ trials: { MERCHANT: 1 }, chain: 14, items: [[I.COINS, 20_000], I.TRACKING_MAP] });
  for (const keep of [() => {}, bank, drop]) await each(async (t) => {
    const f = actor(t, setup());
    await keep(f, I.TRACKING_MAP);
    await talkThrough(f, N.ASKELADDEN, picks);
    assert.equal(everywhere(f, I.PROMISSORY_NOTE), 0, keep.name);
    assert.equal(amount(f, I.COINS), 20_000);
  });
});

test("Peer's house with a full pack: every find and both disks stay where they are, and the herring stays raw", async () => {
  const PLACES = [[4171, 2635, 3665, [2635, 3664, 2], "RED_HERRING"], [4183, 2636, 3660, [2636, 3661, 2], "MAGNET_2"], [4181, 2632, 3660, [2632, 3661, 2], "OLD_RED_DISK"], [4182, 2634, 3660, [2634, 3661, 2], "WOODEN_DISK"]];
  const house = { trials: { SEER: 1, MERCHANT: 2 }, flags: 1 << 9 };
  for (const [id, x, y, tile, item] of PLACES) for (const full of [true, false]) await each(async (t) => {
    const f = actor(t, { ...house, at: tile });
    fill(f, full ? 0 : 1);
    await clickObject(f, [id, x, y]);
    for (let i = 0; i < 8; i++) { if (h.shown(f)) await h.continueLine(f); else h.tick(f); }
    assert.equal(everywhere(f, I[item]), full ? 0 : 1, item);
    assert.equal(f.messages.some(({ text }) => text === "You need another free inventory space."), full, item);
  });
  await each(async (t) => {
    const f = actor(t, { ...house, at: [2630, 3663, 2], items: [I.RED_HERRING] });
    fill(f);
    await useOnObject(f, I.RED_HERRING, [4172, 2629, 3663]);
    h.ticks(f, 3);
    assert.equal(amount(f, I.RED_HERRING), 1);
    assert.equal(amount(f, I.STICKY_RED_GOOP), 0);
    f.player.getInventory().deleteNumber(I.LOBSTER, 1);
    await useOnObject(f, I.RED_HERRING, [4172, 2629, 3663]);
    h.ticks(f, 3);
    assert.deepEqual([amount(f, I.HERRING), amount(f, I.STICKY_RED_GOOP)], [1, 1]);
  });
});

test("after Olaf's vote Lalli gives no fleece, whatever the player has done with theirs, until the quest is complete (Wiki)", async () => {
  for (const flags of [0, SOUP]) await each(async (t) => {
    const f = actor(t, { trials: { BARD: 2 }, flags, items: [[I.COINS, 5000]] });
    const lines = await talkThrough(f, N.LALLI);
    assert.ok(lines.length > 0, "he still talks");
    assert.equal(everywhere(f, I.GOLDEN_FLEECE), 0);
    assert.ok(!lines.some((line) => /DON'T\. WANT|all you have do is ask|Here you go/i.test(line)), JSON.stringify(lines));
    assert.equal(amount(f, I.COINS), 5000);
  });
  await each(async (t) => {
    const f = actor(t, { stage: 8, trials: { BARD: 2 }, items: [[I.COINS, 5000]] });
    startTalk(f, N.LALLI);
    for (let i = 0; i < 20 && h.shown(f); i++) {
      const line = h.shown(f);
      if (line.who === "menu") await h.choose(f, line.text.split("|").find((option) => /^yes/i.test(option)) ?? line.text.split("|")[0]);
      else await h.continueLine(f);
    }
    assert.deepEqual([amount(f, I.GOLDEN_FLEECE), amount(f, I.COINS)], [1, 4000], "then 1,000 coins each");
  });
});

test("the completion scroll shows the helm at the recorded zoom of 400, and pays 2,812.4 experience in each skill", async () => {
  await each(async (t) => {
    const f = actor(t, { stage: 7 }), { Skill } = h.core;
    f.player.setAttribute(`${KEY}trials`, bits(Object.fromEntries(Object.keys(TRIAL).map((name) => [name, 2]))));
    const skills = ["AGILITY", "ATTACK", "CRAFTING", "DEFENCE", "FISHING", "FLETCHING", "HITPOINTS", "STRENGTH", "THIEVING", "WOODCUTTING"];
    const xp = () => skills.map((name) => f.player.getSkillManager().getExperience(Skill[name])), was = xp();
    await h.talk(f, h.spawn(f, N.BRUNDT_THE_CHIEFTAIN, [2660, 3669, 0]));
    for (let i = 0; i < 12 && h.stage(f) !== 8; i++) await h.continueLine(f);
    h.ticks(f, 3);
    const model = f.calls.find(({ name, args }) => name === "sendItemOnInterfaces" && args[0] >>> 16 === 153);
    assert.deepEqual(model.args.slice(1, 3), [I.FREMENNIK_HELM, 400]);
    for (const [index, gained] of xp().map((value, i) => value - was[i]).entries()) assert.ok(Math.abs(gained - 2812.4) < 0.5, `${skills[index]}: ${gained}`);
  });
});
