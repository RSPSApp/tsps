// Run after `yarn build`: node --test tests/tai-bwo-wannai-trio-rsprox-parity.test.cjs
// Tai Bwo Wannai Trio against the public rsprox.com recordings of whole runs (docs/quests/tai-bwo-wannai-trio/README.md).
// Real Player, PlayerSession and ClientConnection, the real plugins, cache and map: talks and clicks are packets, and
// each tick runs as World.process does.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "tai_bwo_wannai_trio";

const TIMFRAKU = 4698, TIADECHE = 4699, TINSAY = 4701, TAMAYU = 4703, LUBUFU = 4707;
const [HUNTER, VICTOR, BEAST, PELICAN, CORMORANT] = [4705, 4706, 4709, 283, 282];
const SCROLL = 153, POTION = 3032, SEAWEED = 401, RUM = 3164, SANDWICH = 3168, BONES = 3130, COINS = 995;
const JOGRE_BONES = 3125, BURNT_BONES = 3127, TINDERBOX = 590, BURNING_BONES = 3862;
const BY_TIMFRAKU = [2782, 3088, 1], BY_TIADECHE = [2911, 3117, 0], BY_TINSAY = [2767, 2971, 0], BY_TAMAYU = [2842, 3044, 0], BY_LUBUFU = [2773, 3171, 0];
const BONES_TILE = [2919, 3065, 0];
const K = (name) => `quest.tai_bwo_wannai_trio.${name}`;
const [SPIKE, PARRY, CLAW, FLINCH] = [428, 430, 1199, 1200];
let S;

before(async () => {
  await h.setup([[2782, 3089], [2773, 3170], [2912, 3118], [2841, 3044], [2766, 2971], [2520, 4568], [2919, 3065]]);
  S = h.core.Skill;
});
after(() => h.teardown());

const SENT = ["sendSound", "sendJingle", "sendCameraMoveTo", "sendCameraReset", "sendItemOnInterfaces", "sendInterfacePosition", "closeSubInterface"];
/** An actor whose `sent` keeps the calls of SENT as [tick, name, ...args]. */
function actor(t, options) {
  const f = h.actor(t, { done: ["jungle_potion"], ...options }), sender = f.player.getPacketSender();
  f.sent = [];
  for (const name of SENT) {
    const original = sender[name];
    sender[name] = function (...args) { f.sent.push([f.tick, name, ...args]); return original.apply(this, args); };
  }
  h.tick(f);
  return f;
}
const at = (f) => { const tile = f.player.getLocation(); return [tile.getX(), tile.getY(), tile.getZ()]; };
const state = (f, name) => Number(f.player.getAttribute(K(name))) || 0;
const xp = (f, skill) => f.player.getSkillManager().getExperience(skill);
const sent = (f, name) => f.sent.filter((row) => row[1] === name);
const varp = (f, id) => f.calls.filter((call) => call.name === "sendConfig" && call.args[0] === id).at(-1)?.args[1];

/** Continues to `text` (a line, or a menu that has it), failing if it never shows. */
async function until(f, text, limit = 80) {
  for (let i = 0; i < limit; i++) {
    const line = h.shown(f);
    if (line?.text.startsWith(text) || (line?.who === "menu" && line.text.includes(text))) return;
    if (line && line.who !== "menu") await h.continueLine(f);
    else h.tick(f);
  }
  assert.fail(`"${text}" never showed; said: ${JSON.stringify(f.said.slice(-6))}`);
}

// ------------------------------------------------------------------ the scroll

test("the scroll: the raw Karambwan at zoom 400, 78,128, and jingle 153 (fbeb42e0 t8101, ec55f06b t2986, f4b5faa8 t3179)", async (t) => {
  const f = actor(t, { at: BY_TIMFRAKU, stage: 4 });
  await h.talk(f, h.spawn(f, TIMFRAKU, [2782, 3089, 1]));
  await until(f, "Oh it was nothing really.");
  await h.choose(f, "Oh it was nothing really.");
  await until(f, "Timfraku hands you a big stack of gold coins.");
  await h.continueLine(f);
  h.ticks(f, 2);
  assert.equal(f.player.getInterfaceId(), SCROLL);
  assert.equal(f.player.getInventory().getAmount(COINS), 2000);
  assert.deepEqual(sent(f, "sendItemOnInterfaces").map((row) => row.slice(2)).at(-1), [(SCROLL << 16) | 5, 3142, 400]);
  assert.deepEqual(sent(f, "sendInterfacePosition").map((row) => row.slice(2)).at(-1), [(SCROLL << 16) | 5, 78, 128]);
  assert.deepEqual(sent(f, "sendJingle").map((row) => row[2]), [153]);
});

// ------------------------------------------------------------------ the brothers at home

for (const level of [5, 60]) test(`Tiadeche at home, Fishing ${level}: the XP and varp 321 at 7 come with his box, and the talk goes on (ec55f06b t3030, f4b5faa8 t3225)`, async (t) => {
  const f = actor(t, { at: BY_TIADECHE, stage: 6, attributes: { [K("tiadeche")]: 6 } });
  f.player.getSkillManager().setExperience(S.FISHING, 0);
  f.player.getSkillManager().setMaxLevels(S.FISHING, level).setCurrentLevel(S.FISHING, level, false);
  const fishing = xp(f, S.FISHING), npc = h.spawn(f, TIADECHE, [2912, 3118, 0]);
  await h.talk(f, npc);
  await until(f, "I wish to reward you for helping me.");
  assert.equal(xp(f, S.FISHING), fishing);
  await until(f, "Tiadeche trains you in fishing technique.");
  assert.equal(xp(f, S.FISHING) - fishing, 5000, "with the box");
  assert.equal(varp(f, 321), 7);
  await h.continueLine(f);
  assert.equal(h.shown(f)?.text, "Thanks.");
  await h.continueLine(f);
  h.ticks(f, 10);
  await h.talk(f, npc);
  assert.equal(h.shown(f)?.text, "Hello, Tiadeche.");
  assert.equal(xp(f, S.FISHING) - fishing, 5000, "once");
});

test("Tinsay at home: the XP comes with his box, once (ec55f06b t3087)", async (t) => {
  const f = actor(t, { at: BY_TINSAY, stage: 6, attributes: { [K("tinsay")]: 7 } });
  const cooking = xp(f, S.COOKING), npc = h.spawn(f, TINSAY, [2766, 2971, 0]);
  await h.talk(f, npc);
  await until(f, "Tinsay trains you in cooking technique.");
  assert.equal(xp(f, S.COOKING) - cooking, 5000);
  await until(f, "Okay...");
  await h.continueLine(f);
  h.ticks(f, 10);
  await h.talk(f, npc);
  assert.equal(xp(f, S.COOKING) - cooking, 5000);
});

test("an old save with Tiadeche's reward taken sends varp 321 at 7 at login", (t) => {
  const f = actor(t, { at: BY_TIADECHE, stage: 6, attributes: { [K("tiadeche")]: 7 } });
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  assert.equal(varp(f, 321), 7);
});

// ------------------------------------------------------------------ Tinsay's requests

for (const [progress, item, box] of [
  [2, RUM, "You hand Tinsay the sliced bananas in Karamjan rum."],
  [4, SANDWICH, "You hand Tinsay the seaweed in monkey skin sandwich."],
  [6, BONES, "You hand Tinsay the burnt Jogre bones marinated in Karambwanji."],
]) test(`Tinsay's request ${progress / 2}: "Yes, I have it right here." goes straight into its box (fbeb42e0 t7502, t7572, t7674)`, async (t) => {
  const f = actor(t, { at: BY_TINSAY, stage: 3, items: [item], attributes: { [K("tinsay")]: progress } });
  await h.talk(f, h.spawn(f, TINSAY, [2766, 2971, 0]));
  await until(f, "Yes.");
  await h.choose(f, "Yes.");
  assert.equal(h.shown(f).text, "Yes, I have it right here.");
  await h.continueLine(f);
  assert.equal(h.shown(f).text, box);
  assert.equal(f.player.getInventory().getAmount(item), 0);
});

test("Tinsay's first request, empty-handed: his reply is still the Wiki's", async (t) => {
  const f = actor(t, { at: BY_TINSAY, stage: 3, attributes: { [K("tinsay")]: 2 } });
  await h.talk(f, h.spawn(f, TINSAY, [2766, 2971, 0]));
  await until(f, "Yes.");
  await h.choose(f, "Yes.");
  await h.continueLine(f);
  assert.equal(h.shown(f).text, "Well, hand it here then.");
});

// ------------------------------------------------------------------ Lubufu

const IS = "What is a Karambwan?", DO = "What do you do with your Karambwan?", CATCH = "What do you use to catch Karambwan?", TASTE = "What does Karambwan taste like?";
const lubufu = async (t, progress) => {
  const f = actor(t, { at: BY_LUBUFU, stage: 3, attributes: { [K("lubufu")]: progress } });
  return [f, h.spawn(f, LUBUFU, [2773, 3170, 0])];
};
/** Asks one question and continues until the chat closes, or `stop` shows; the words heard. */
async function ask(f, npc, question, stop = null) {
  await h.talk(f, npc);
  await h.choose(f, question);
  const heard = [];
  while (h.shown(f) && h.shown(f).who !== "menu" && heard.length < 30) {
    heard.push(h.shown(f).text);
    if (h.shown(f).text === stop) return heard;
    await h.continueLine(f);
  }
  assert.equal(h.shown(f), null, "the talk ends, with no menu");
  h.ticks(f, 6);
  return heard;
}
const KEEN = "My, you're keen aren't you?";

test("Lubufu after the bait: any two questions answered, then what he catches them with, and he offers (8c29c761 t17120-17172)", async (t) => {
  const [f, npc] = await lubufu(t, 25);
  assert.deepEqual(await ask(f, npc, IS), [IS, "A species of octopus native to the island which I and I alone know how to catch.", "You should really ought to know that by now."]);
  assert.deepEqual(await ask(f, npc, DO), [DO, "I eat what I need and sell the rest to the Shrimp and Parrot restaurant.", "Before you ask, the Shrimp and Parrot is just north of here, in Brimhaven."]);
  assert.equal((await ask(f, npc, CATCH, KEEN)).at(-1), KEEN);
});

test("Lubufu after the bait: an answer walked away from doesn't count (ec55f06b t985-1058)", async (t) => {
  const [f, npc] = await lubufu(t, 25);
  await ask(f, npc, CATCH);
  await h.talk(f, npc);
  await h.choose(f, CATCH);
  await h.continueLine(f);
  assert.match(h.shown(f).text, /^Well ... since you ask/);
  f.player.getPacketSender().sendInterfaceRemoval();
  h.ticks(f, 6);
  assert.ok(!(await ask(f, npc, CATCH)).includes(KEEN), "two heard to the end");
  assert.equal((await ask(f, npc, CATCH, KEEN)).at(-1), KEEN);
});

test("Lubufu after the bait: the third answer is the offer only for what he catches them with", async (t) => {
  const [f, npc] = await lubufu(t, 25);
  for (const question of [TASTE, IS, DO, IS]) assert.ok(!(await ask(f, npc, question)).includes(KEEN));
  assert.equal((await ask(f, npc, CATCH, KEEN)).at(-1), KEEN);
  assert.equal(state(f, "lubufu"), 27, "left before his offer: it is made again");
  f.player.getPacketSender().sendInterfaceRemoval();
  h.ticks(f, 6);
  assert.equal((await ask(f, npc, CATCH, KEEN)).at(-1), KEEN);
});

test("Lubufu: 'Talk about Karambwan...' only once he has named it (8c29c761 t16976 without, fbeb42e0 t5658 with)", async (t) => {
  const menu = async (f, npc) => {
    await h.talk(f, npc);
    await until(f, "Talk about him...");
    return h.shown(f).text.split("|");
  };
  const [f, npc] = await lubufu(t, 0);
  await h.talk(f, npc);
  await until(f, "Who are you?");
  await h.choose(f, "I wasn't going anywhere...");
  await until(f, "Well then go away from here!");
  await h.continueLine(f);
  assert.deepEqual(await menu(f, npc), ["Talk about him...", "Talk about something else...", "Leave"]);
  const [g, other] = await lubufu(t, 0);
  await h.talk(g, other);
  await until(g, "Who are you?");
  await h.choose(g, "Who are you?");
  await until(g, "What a foolish question! Now leave!");
  await h.continueLine(g);
  assert.deepEqual(await menu(g, other), ["Talk about him...", "Talk about Karambwan...", "Talk about something else...", "Leave"]);
});

test("Lubufu: he has named the Karambwan, and told what he does with it, once that line shows, not once it is asked", async (t) => {
  for (const [question, key, before, after] of [["What do you do?", "karambwan-named", 0, 1], ["What do you do with your Karambwan?", "lubufu", 1, 2]]) {
    for (const hears of [false, true]) {
      const [f, npc] = await lubufu(t, 1);
      await h.talk(f, npc);
      await until(f, "Talk about him...");
      await h.choose(f, "Talk about him...");
      await h.choose(f, "What do you do?");
      if (question !== "What do you do?") {
        await until(f, question);
        await h.choose(f, question);
      }
      assert.equal(h.shown(f).text, question);
      if (hears) await h.continueLine(f);
      await f.connection.dispatch([{ type: "interface_close" }]);
      h.ticks(f, 2);
      assert.equal(h.shown(f), null);
      assert.equal(state(f, key), hears ? after : before, `${question} ${hears ? "answered" : "asked"}`);
    }
  }
});

for (const [name, progress, picks, asked, says] of [
  ["who he is", 0, ["Who are you?"], "Who are you?", "I am Lubufu - the only fisherman who knows the secret of the Karambwan!"],
  ["his children", 1, ["Talk about him...", "Who are you?", "Do you have any children?"], "Alas, no.", "It is a great shame that the secret of the Karambwan has to die with me."],
]) test(`Lubufu: it is his own line that names the Karambwan, not the question after it: ${name}`, async (t) => {
  for (const hears of [false, true]) {
    const [f, npc] = await lubufu(t, progress);
    await h.talk(f, npc);
    for (const pick of picks) {
      await until(f, pick);
      while (h.shown(f)?.who !== "menu") await h.continueLine(f);
      await h.choose(f, pick);
    }
    await until(f, hears ? says : asked);
    await f.connection.dispatch([{ type: "interface_close" }]);
    h.ticks(f, 2);
    assert.equal(state(f, "karambwan-named"), Number(hears));
    await h.talk(f, npc);
    await until(f, "Talk about him...");
    assert.equal(h.shown(f).text.includes("Talk about Karambwan..."), hears);
  }
});

// ------------------------------------------------------------------ the jogre bones

for (const [luck, burns] of [[0, 35], [0.999, 47]]) test(`the burning bones: ${burns} ticks, then the burnt ones a tick later, the player's alone for 75 (fbeb42e0 t6824-6860, f4b5faa8 t1614-1652, ec55f06b t1592-1640)`, async (t) => {
  const f = actor(t, { at: BONES_TILE, items: [TINDERBOX, JOGRE_BONES] });
  f.player.getSkillManager().setMaxLevels(S.FIREMAKING, 99).setCurrentLevel(S.FIREMAKING, 99, false);
  const items = f.player.getInventory().getItems();
  h.PM.emitItemOnItem({
    player: f.player, usedItem: items[0], usedItemId: TINDERBOX, usedItemSlot: 0,
    usedWithItem: items[1], usedWithItemId: JOGRE_BONES, usedWithItemSlot: 1, handled: false,
  });
  const tile = new h.core.Location(...BONES_TILE);
  const burning = () => h.core.ObjectManager.objectsAt(tile).some((object) => object.getId() === BURNING_BONES);
  const burnt = () => h.core.ItemOnGroundManager.getGroundItem(f.player.getUsername(), BURNT_BONES, tile, null);
  t.mock.method(Math, "random", () => luck && 0.5);
  for (let i = 0; i < 20 && !f.messages.some((m) => m.text === "The fire catches and the bones begin to burn."); i++) {
    if (f.messages.length) Math.random.mock.mockImplementation(() => (i < 3 ? 0 : luck));
    h.tick(f);
  }
  assert.ok(burning());
  h.ticks(f, burns - 1);
  assert.ok(burning());
  h.tick(f);
  assert.ok(!burning());
  assert.equal(burnt(), null, "not yet");
  h.tick(f);
  const item = burnt();
  assert.ok(item);
  assert.deepEqual([item.getgoesGlobal(), item.getDespawnDelay()], [false, 75]);
});
