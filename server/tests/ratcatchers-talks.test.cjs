// Run after `yarn build`: node --test tests/ratcatchers-talks.test.cjs
//
// Ratcatchers' conversations, played with packets over the real plugins, transcript and map. The stages' wire values
// (`ratcatch_var`, varbit 1404), the lines they move on and the hand-overs are from the user's revision 243 recordings
// (local 1003249 and 1003250). No client ran.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "ratcatchers";
let N, I;
before(async () => {
  await h.setup([[3150, 3400], [3250, 9860], [2561, 3320], [3270, 3400], [2930, 10213], [3018, 3232], [3355, 2950], [3040, 9630]]);
  N = h.core.NpcIdentifiers; I = h.core.ItemIdentifiers;
});
after(() => h.teardown());

const VARROCK = [3150, 3400, 0], SEWER = [3250, 9860, 0], ARDOUGNE = [2563, 3320, 0], JACK = [3270, 3400, 0], KELDAGRIM = [2930, 10213, 0];
const SARIM = [3018, 3233, 0], PIT = [3040, 9630, 0], POLLNIVNEACH = [3355, 2952, 0];
const CAT = 1561, OVERGROWN = 1567, POLE = 6773;
const DWARF = { "quest.giant_dwarf.stage": 5, "quest.the_giant_dwarf.stage": 5 };

const wires = (f) => f.calls.filter((c) => c.name === "sendVarbit" && c.args[0] === 1404).map((c) => c.args[1]).filter((v, i, all) => v !== all[i - 1]);
const amount = (f, id) => f.player.getInventory().getAmount(id);
function actor(t, { stage, at, items = [], attributes = {} }) {
  const f = h.actor(t, { stage, at, items, attributes, done: ["gertrudes_cat", "ictlharins_little_helper"] });
  f.calls.length = 0;
  return f;
}
async function meet(t, id, options) {
  const f = actor(t, options);
  const npc = h.spawn(f, id, [options.at[0] + 1, options.at[1], options.at[2]]);
  f.lines = await h.converse(f, () => h.talk(f, npc), options.picks);
  return f;
}
const says = (f, text) => assert.ok(f.lines.some((line) => line.includes(text)), `"${text}" in ${JSON.stringify(f.lines)}`);
const silent = (f, text) => assert.ok(!f.lines.some((line) => line.includes(text)), `no "${text}" in ${JSON.stringify(f.lines)}`);

test("Gertrude's question starts the quest once her conversation is over; No. leaves it unstarted", async (t) => {
  const yes = await meet(t, N.GERTRUDE_2, { stage: 0, at: VARROCK, attributes: DWARF, picks: ["Yes."] });
  assert.equal(h.stage(yes), 1);
  assert.equal(wires(yes).at(-1), 5);
  says(yes, "Is there anything else I can do for you?");
  assert.equal(yes.messages.filter((m) => /^You've started a new quest: .*Ratcatchers/.test(m.text)).length, 1);
  const no = await meet(t, N.GERTRUDE_2, { stage: 0, at: VARROCK, attributes: DWARF, picks: ["No."] });
  assert.equal(h.stage(no), 0);
});

test("Gertrude offers the quest only after her own, Icthlarin's Little Helper and a started Giant Dwarf", async (t) => {
  for (const [done, attributes] of [[["gertrudes_cat"], DWARF], [["ictlharins_little_helper"], DWARF], [["gertrudes_cat", "ictlharins_little_helper"], {}]]) {
    const f = h.actor(t, { stage: 0, at: VARROCK, attributes, done });
    const npc = h.spawn(f, N.GERTRUDE_2, [3151, 3400, 0]);
    await h.converse(f, () => h.talk(f, npc), ["Yes."]).catch(() => {});
    assert.equal(h.stage(f), 0, JSON.stringify([done, attributes]));
  }
});

test("each conversation moves the quest as recorded, with its hand-over", async (t) => {
  const HELLO = "Talk about something else.", TOPIC = "Talk about the Ratcatchers Quest.";
  const rows = [
    ["PHINGSPET", { stage: 1, at: SEWER, items: [CAT] }, 2, [10], {}],
    ["PHINGSPET", { stage: 2, at: SEWER, items: [CAT], attributes: { "quest.ratcatchers.rats": 8 }, picks: ["Yes."] }, 3, [20], { [POLE]: 1 }],
    ["JIMMY_DAZZLER", { stage: 3, at: ARDOUGNE, items: [CAT] }, 4, [25], { [I.DIRECTIONS]: 1 }],
    ["JIMMY_DAZZLER", { stage: 6, at: ARDOUGNE, items: [CAT] }, 7, [45], { 6767: 1 }],
    ["HOOKNOSED_JACK", { stage: 7, at: JACK, items: [CAT] }, 8, [50], {}],
    ["HOOKNOSED_JACK", { stage: 7, at: JACK, items: [I.VIAL, I.KWUARM, I.RED_SPIDERS_EGGS] }, 8, [50], { [I.RAT_POISON]: 1, [I.KWUARM]: 0 }],
    ["HOOKNOSED_JACK", { stage: 9, at: JACK }, 10, [57, 60], {}],
    ["APOTHECARY", { stage: 10, at: VARROCK, picks: [HELLO, TOPIC] }, 11, [65, 70], {}],
    ["APOTHECARY", { stage: 11, at: VARROCK, items: [I.BUCKET_OF_MILK, I.UNICORN_HORN_DUST, I.MARRENTILL], picks: [HELLO, TOPIC] }, 11, [], { [I.CAT_ANTIPOISON]: 1, [I.MARRENTILL]: 0 }],
    ["HOOKNOSED_JACK", { stage: 11, at: JACK, items: [I.CAT_ANTIPOISON] }, 12, [75, 80], { [I.CAT_ANTIPOISON]: 0 }],
    ["HOOKNOSED_JACK", { stage: 13, at: JACK }, 14, [90], {}],
    ["SMOKIN_JOE", { stage: 14, at: KELDAGRIM }, 15, [95], {}],
    ["SMOKIN_JOE", { stage: 16, at: KELDAGRIM }, 17, [105], {}],
    ["FELKRASH", { stage: 17, at: PIT }, 18, [110], {}],
    ["THE_FACE", { stage: 18, at: SARIM, picks: Array(2).fill("I just don't think Felkrash was that impressive.") }, 19, [115], {}],
  ];
  for (const [who, options, stage, wire, items] of rows) {
    const f = await meet(t, N[who], options);
    const name = `${who} at ${options.stage}`;
    assert.equal(h.stage(f), stage, name);
    assert.deepEqual(wires(f).filter((v) => v > 0).slice(-wire.length || Infinity), wire, name);
    for (const [id, count] of Object.entries(items)) assert.equal(amount(f, Number(id)), count, `${name}: item ${id}`);
  }
});

test("a conversation out of turn moves nothing and says where the player stands", async (t) => {
  const rows = [
    ["GRIMESQUIT", { stage: 1, at: SEWER }, "cat"],
    ["PHINGSPET", { stage: 2, at: SEWER, items: [CAT], attributes: { "quest.ratcatchers.rats": 3 } }, "needs 5 more of 'em."],
    ["HOOKNOSED_JACK", { stage: 11, at: JACK }, ""],
    ["HOOKNOSED_JACK", { stage: 12, at: JACK }, ""],
    ["FELKRASH", { stage: 18, at: PIT }, ""],
    ["THE_FACE", { stage: 17, at: SARIM }, ""],
    ["THE_FACE", { stage: 21, at: SARIM }, ""],
  ];
  for (const [who, options, text] of rows) {
    const f = await meet(t, N[who], options);
    assert.equal(h.stage(f), options.stage, who);
    assert.ok(f.lines.length > 0, `${who} answers`);
    says(f, text);
  }
});

test("restarting Jack's talk at the handover box keeps the spare vial", async (t) => {
  const f = actor(t, { stage: 11, at: JACK, items: [I.CAT_ANTIPOISON, I.CAT_ANTIPOISON] });
  const jack = h.spawn(f, N.HOOKNOSED_JACK, [3271, 3400, 0]);
  await h.talk(f, jack);
  for (let i = 0; i < 10 && h.shown(f)?.text !== "Yes, I've got it right here."; i++) await h.continueLine(f);
  assert.equal(h.shown(f)?.text, "Yes, I've got it right here.");
  assert.equal(amount(f, I.CAT_ANTIPOISON), 2);
  assert.ok(!wires(f).includes(75));
  await h.continueLine(f);
  assert.equal(h.shown(f)?.text, "You hand the vial of cat anti-poison to Jack.");
  assert.equal(wires(f).at(-1), 75);
  assert.equal(amount(f, I.CAT_ANTIPOISON), 1);
  f.lines = await h.converse(f, () => h.talk(f, jack));
  assert.equal(amount(f, I.CAT_ANTIPOISON), 1);
  silent(f, "You hand the vial");
  assert.equal(h.stage(f), 12);
});

test("the antipoison handed over before the talk was dropped is not asked for again", async (t) => {
  const f = await meet(t, N.HOOKNOSED_JACK, { stage: 11, at: JACK, attributes: { "quest.ratcatchers.mark": 75 } });
  assert.equal(h.stage(f), 12);
});

test("the sisters give another rat pole only to a player without one", async (t) => {
  const lost = await meet(t, N.GRIMESQUIT, { stage: 3, at: SEWER, items: [CAT] });
  assert.equal(amount(lost, POLE), 1);
  const has = await meet(t, N.GRIMESQUIT, { stage: 3, at: SEWER, items: [CAT, POLE] });
  assert.equal(amount(has, POLE), 1);
  silent(has, "another rat pole");
});

test("Jimmy hands the lost directions out again, and not while the player still owns them", async (t) => {
  const lost = await meet(t, N.JIMMY_DAZZLER, { stage: 4, at: ARDOUGNE, items: [CAT], picks: ["Yes."] });
  assert.equal(amount(lost, I.DIRECTIONS), 1);
  const has = await meet(t, N.JIMMY_DAZZLER, { stage: 4, at: ARDOUGNE, items: [CAT, I.DIRECTIONS], picks: ["Yes."] });
  assert.equal(amount(has, I.DIRECTIONS), 1);
});

test("the menus of names offer only the ratcatchers met so far", async (t) => {
  const f = await meet(t, N.JIMMY_DAZZLER, { stage: 7, at: ARDOUGNE, picks: ["Can you tell me where I can find..."] });
  const menu = h.MultiChatboxPrompt.getPending(f.player).options;
  assert.ok(menu.includes("Hooknosed Jack"));
  for (const name of ["Smokin' Joe", "The Face", "Felkrash"]) assert.ok(!menu.includes(name), name);
});

// ---- the snake charmer ----

const BOWL = 6230;
const CHARMING = "I want to talk to you about animal charming.";
async function coin(t, { stage, coins, bank = [], full = false }) {
  const f = actor(t, { stage, at: POLLNIVNEACH });
  h.spawn(f, N.ALI_THE_SNAKE_CHARMER, [3356, 2952, 0]);
  f.player.getInventory().add(new h.core.Item(I.COINS, coins), false);
  for (const id of bank) f.player.getBank(0).add(new h.core.Item(id, 1));
  if (full) for (let slot = 1; slot < 28; slot++) f.player.getInventory().setItem(slot, new h.core.Item(I.LOGS, 1));
  f.coin = async (picks) => {
    f.lines = await h.converse(f, async () => {
      await h.dispatch(f, { type: "item_on_object", itemId: I.COINS, slot: 0, objectId: BOWL, x: 3355, y: 2953 });
      for (let i = 0; i < 15 && !h.shown(f); i++) h.tick(f);
    }, picks);
  };
  return f;
}
const sayAction = (f, text) => {
  const event = { player: f.player, npc: null, npcId: N.ALI_THE_SNAKE_CHARMER, text, step: { type: "line", speaker: "Ali the Snake Charmer", text },
    playing: { page: "Ratcatchers", variant: "" }, skip: false };
  h.PM.emitCustomEvent("npc-dialogue:line", event);
  event.after?.();
};

const HAGGLE = [CHARMING, "What if I offered you some money?", "Forget about it. I don't care that much.", "Walk away slowly", "Stop"];

test("a coin in the bowl opens the talk; the price asked is one coin more than the player has left, and walking away brings it to 100", async (t) => {
  const f = await coin(t, { stage: 19, coins: 1000 });
  await f.coin(HAGGLE);
  says(f, "I'll teach you for 1,000 coins.");
  assert.deepEqual([I.COINS, I.SNAKE_CHARM, I.MUSIC_SCROLL].map((id) => amount(f, id)), [899, 1, 1]);
  silent(f, "kept the last one I gave you");
  assert.equal(h.stage(f), 20);
  assert.equal(wires(f).at(-1), 120);
});

test("his starter kit is a flute and a basket (1003250 tick 6893), and the sale then says he sees the flute was kept", async (t) => {
  const f = await coin(t, { stage: 19, coins: 1000 });
  await f.coin(["Wow, a snake charmer! Can I have a go? Can I have a go? Please?"]);
  assert.deepEqual([I.SNAKE_CHARM, I.SNAKE_BASKET].map((id) => amount(f, id)), [1, 1]);
  await f.coin(HAGGLE);
  says(f, "kept the last one I gave you");
  assert.deepEqual([I.SNAKE_CHARM, I.MUSIC_SCROLL].map((id) => amount(f, id)), [1, 1]);
});

test("the bowl works before The Face's story too, and he has nothing to teach yet", async (t) => {
  const f = await coin(t, { stage: 18, coins: 10 });
  await f.coin([CHARMING]);
  assert.equal(amount(f, I.COINS), 9);
  says(f, "I believe your talents lie in other areas.");
  assert.equal(h.stage(f), 18);
});

test("Gertrude asks after the ratcatchers only once the player has met them", async (t) => {
  const asks = "Did you ever get to talk to those ratcatchers";
  const none = await meet(t, N.GERTRUDE_2, { stage: 0, at: VARROCK });
  silent(none, asks);
  says(none, "Is there anything I can do for you?");
  const started = await meet(t, N.GERTRUDE_2, { stage: 1, at: VARROCK });
  silent(started, asks);
  says(started, "I think there are some people you should meet.");
  says(await meet(t, N.GERTRUDE_2, { stage: 22, at: VARROCK }), asks);
});

test("without the money there is no deal: he takes nothing, gives nothing and the talk can be had again", async (t) => {
  for (const [coins, ring, picks, cost] of [[61, false, HAGGLE, 100], [31, true, [CHARMING, "What if I offered you some money?", "(Charm) How about I give you 50 coins?"], 50]]) {
    const f = await coin(t, { stage: 19, coins });
    if (ring) f.player.getEquipment().setItem(h.core.Equipment.RING_SLOT, new h.core.Item(I.RING_OF_CHAROS_A_, 1));
    await f.coin(picks);
    for (const line of ["Deal!", "that sounds fair", "Here, take these", "Study the sheet music"]) silent(f, line);
    assert.ok(f.messages.some((m) => m.text === `You need ${cost} coins to pay the snake charmer.`));
    assert.deepEqual([I.COINS, I.SNAKE_CHARM, I.MUSIC_SCROLL].map((id) => amount(f, id)), [coins - 1, 0, 0]);
    assert.equal(h.stage(f), 19);
    f.player.getInventory().add(new h.core.Item(I.COINS, 1000), false);
    await f.coin(picks);
    assert.equal(h.stage(f), 20);
  }
});

test("a Ring of Charos(a) gets the lesson for half", async (t) => {
  const f = await coin(t, { stage: 19, coins: 1000 });
  f.player.getEquipment().setItem(h.core.Equipment.RING_SLOT, new h.core.Item(I.RING_OF_CHAROS_A_, 1));
  await f.coin([CHARMING, "What if I offered you some money?", "(Charm) How about I give you 50 coins?"]);
  assert.deepEqual([I.COINS, I.SNAKE_CHARM, I.MUSIC_SCROLL].map((id) => amount(f, id)), [949, 1, 1]);
});

test("the plain Ring of Charos has no [Charm] for him (Wiki: Ring of Charos(a))", async (t) => {
  const f = await coin(t, { stage: 19, coins: 1000 });
  f.player.getEquipment().setItem(h.core.Equipment.RING_SLOT, new h.core.Item(I.RING_OF_CHAROS, 1));
  await assert.rejects(f.coin([CHARMING, "What if I offered you some money?", "(Charm) How about I give you 50 coins?"]));
});

test("the Apothecary takes one use of a bottomless milk bucket", async (t) => {
  const f = actor(t, { stage: 11, at: VARROCK, items: [I.UNICORN_HORN_DUST, I.MARRENTILL] });
  const bucket = new h.core.Item(I.BOTTOMLESS_MILK_BUCKET, 1);
  bucket.setMetaValue("bottomless-milk", { uses: 10, type: I.BUCKET_OF_MILK });
  f.player.getInventory().add(bucket, false);
  const npc = h.spawn(f, N.APOTHECARY, [3151, 3400, 0]);
  f.lines = await h.converse(f, () => h.talk(f, npc), ["Talk about something else.", "Talk about the Ratcatchers Quest."]);
  assert.equal(amount(f, I.CAT_ANTIPOISON), 1, JSON.stringify(f.lines));
  assert.equal(f.player.getInventory().getItems().find((item) => item?.getId?.() === I.BOTTOMLESS_MILK_BUCKET).getMetaValue("bottomless-milk").uses, 9);
});

test("dust and marrentill without milk get no antipoison, and he says so: the first time and for another", async (t) => {
  const topic = ["Talk about something else.", "Talk about the Ratcatchers Quest."];
  for (const [attributes, picks] of [[{}, topic], [{ "quest.ratcatchers.antipoison-made": 1 }, [...topic, "Could you make me another cat anti-poison potion?"]]]) {
    const f = await meet(t, N.APOTHECARY, { stage: 11, at: VARROCK, items: [I.UNICORN_HORN_DUST, I.MARRENTILL], attributes, picks });
    silent(f, "hands you a bottle");
    assert.ok(f.lines.some((line) => /milk/i.test(line)), JSON.stringify(f.lines));
    assert.deepEqual([I.CAT_ANTIPOISON, I.UNICORN_HORN_DUST, I.MARRENTILL].map((id) => amount(f, id)), [0, 1, 1]);
  }
});

test("Gertrude keeps to A Tail of Two Cats while Bob is found", async (t) => {
  const f = await meet(t, N.GERTRUDE_2, { stage: 0, at: VARROCK, attributes: { ...DWARF, "quest.a_tail_of_two_cats.stage": 3 } });
  silent(f, "before I forget");
  silent(f, "Start the Ratcatchers quest?");
});

test("a beer is taken for nothing", async (t) => {
  const f = await coin(t, { stage: 19, coins: 1000 });
  f.player.getInventory().add(new h.core.Item(I.BEER, 1), false);
  await f.coin([CHARMING, "What if I offered you a drink?"]);
  says(f, "Ahh, that hit the spot.");
  assert.equal(amount(f, I.BEER), 0);
  assert.equal(h.stage(f), 19);
});

test("the sale takes 100 coins, hands over both and moves on; it never sells what the player owns or charges for nothing", async (t) => {
  const SALE = "It's not that difficult. Here, take these.";
  const plain = await coin(t, { stage: 19, coins: 150 });
  sayAction(plain, SALE);
  assert.deepEqual([I.COINS, I.SNAKE_CHARM, I.MUSIC_SCROLL].map((id) => amount(plain, id)), [50, 1, 1]);
  assert.equal(h.stage(plain), 20);

  const poor = await coin(t, { stage: 19, coins: 99 });
  sayAction(poor, SALE);
  assert.deepEqual([I.COINS, I.SNAKE_CHARM].map((id) => amount(poor, id)), [99, 0]);
  assert.equal(h.stage(poor), 19);

  const one = await coin(t, { stage: 19, coins: 150, bank: [I.SNAKE_CHARM] });
  sayAction(one, SALE);
  assert.deepEqual([I.COINS, I.SNAKE_CHARM, I.MUSIC_SCROLL].map((id) => amount(one, id)), [50, 0, 1]);

  const both = await coin(t, { stage: 19, coins: 150, bank: [I.SNAKE_CHARM, I.MUSIC_SCROLL] });
  sayAction(both, SALE);
  assert.equal(amount(both, I.COINS), 150);
  assert.equal(h.stage(both), 20);
});

test("a lost charm and scroll come back for the coin alone; banked ones are not lost, and a full backpack loses nothing", async (t) => {
  const lost = await coin(t, { stage: 20, coins: 1000 });
  await lost.coin([CHARMING]);
  assert.deepEqual([I.SNAKE_CHARM, I.MUSIC_SCROLL, I.COINS].map((id) => amount(lost, id)), [1, 1, 999]);

  const banked = await coin(t, { stage: 20, coins: 1000, bank: [I.SNAKE_CHARM, I.MUSIC_SCROLL] });
  await banked.coin([CHARMING]);
  assert.deepEqual([I.SNAKE_CHARM, I.MUSIC_SCROLL].map((id) => amount(banked, id)), [0, 0]);

  const dropped = [];
  const { ItemOnGroundManager } = require("../dist/game/entity/impl/grounditem/ItemOnGroundManager");
  const original = ItemOnGroundManager.registers;
  ItemOnGroundManager.registers = (_player, item) => { dropped.push(item.getId()); };
  t.after(() => { ItemOnGroundManager.registers = original; });
  const full = await coin(t, { stage: 20, coins: 1000, full: true });
  await full.coin([CHARMING]);
  assert.deepEqual(dropped, [I.SNAKE_CHARM, I.MUSIC_SCROLL]);
});

// ---- the end ----

test("Felkrash ends the quest once: without an overgrown cat after her line, with one as the naming closes", async (t) => {
  const without = await meet(t, N.FELKRASH, { stage: 21, at: PIT });
  assert.equal(h.stage(without), 22);
  assert.equal(wires(without).at(-1), 127);
  says(without, "overgrown cats");

  const f = actor(t, { stage: 21, at: PIT, items: [OVERGROWN] });
  const felkrash = h.spawn(f, N.FELKRASH, [PIT[0] + 1, PIT[1], 0]);
  f.player.getLocalNpcs().push(felkrash);
  const points = f.player.getSkillManager().getExperience(h.core.Skill.THIEVING);
  await h.converse(f, () => h.talk(f, felkrash));
  assert.equal(f.player.getInterfaceId(), 61, "the naming is open");
  assert.equal(h.stage(f), 21, "not done before it closes");
  assert.equal(amount(f, OVERGROWN), 0, "the cat is trained");
  await f.connection.dispatch([{ type: "interface_close" }]);
  h.ticks(f, 3);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(h.stage(f), 22);
  assert.equal(f.player.getSkillManager().getExperience(h.core.Skill.THIEVING) - points, 4500 * (h.core.GameConstants?.QUEST_XP_MULTIPLIER ?? 1));
});
