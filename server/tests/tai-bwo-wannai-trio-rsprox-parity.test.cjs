// Run after `yarn build`: node --test tests/tai-bwo-wannai-trio-rsprox-parity.test.cjs
// Tai Bwo Wannai Trio against the public rsprox.com recordings of whole runs (docs/quests/tai-bwo-wannai-trio/README.md).
// Real Player, PlayerSession and ClientConnection, the real plugins, cache and map: talks and clicks are packets, and
// each tick runs as World.process does.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const h = require("./quest-capture-harness.cjs");
const Graves = require("../plugins/world/gravestones/Storage.Gravestones");
h.key = "tai_bwo_wannai_trio";

const TIMFRAKU = 4698, TIADECHE = 4699, TINSAY = 4701, TAMAYU = 4703, LUBUFU = 4707;
const [HUNTER, VICTOR, BEAST, PELICAN, CORMORANT] = [4705, 4706, 4709, 283, 282];
const SCROLL = 153, POTION = 3032, SEAWEED = 401, RUM = 3164, SANDWICH = 3168, BONES = 3130, COINS = 995;
const JOGRE_BONES = 3125, BURNT_BONES = 3127, TINDERBOX = 590, BURNING_BONES = 3862;
const BY_TIMFRAKU = [2782, 3088, 1], BY_TIADECHE = [2911, 3117, 0], BY_TINSAY = [2767, 2971, 0], BY_TAMAYU = [2842, 3044, 0], BY_LUBUFU = [2773, 3171, 0];
const BONES_TILE = [2919, 3065, 0], TABLET = 8007;
const K = (name) => `quest.tai_bwo_wannai_trio.${name}`;
const [SPIKE, PARRY, CLAW, FLINCH] = [428, 430, 1199, 1200];
let S;

before(async () => {
  require("../plugins/skills/shootingstars/Noticeboard.ShootingStars").resetForTests(); // its save is shared with the files run beside this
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

// ------------------------------------------------------------------ the hunt

const READY = { [K("tamayu")]: 3, [K("agility")]: 4, [K("spear")]: 7 };
/** The NPCs only this player sees, by id. */
const seen = (f, id) => [...h.core.World.getNpcs()].filter((npc) => npc?.getId() === id && npc.getPrivateArea() && npc.getPrivateArea() === f.player.getPrivateArea());

/** Sets off on a hunt with `attributes`; `f.left` is the tick the player is moved to the arena, `f.blows` each actor's animations from there. */
async function setOff(t, { win = false, items = [], luck = null, attributes = win ? READY : { [K("tamayu")]: 2 } } = {}) {
  if (luck !== null) t.mock.method(Math, "random", () => luck);
  const f = actor(t, { at: BY_TAMAYU, stage: 3, items, attributes });
  const again = attributes[K("tamayu")] >= 3;
  await h.talk(f, h.spawn(f, TAMAYU, [2841, 3044, 0]));
  await h.choose(f, again ? "Take me on your next hunt for the Shaikahan." : "When will you succeed?");
  if (!again) {
    await until(f, "Yes|No");
    await h.choose(f, "Yes");
  }
  await until(f, again ? "Very well, but you must not interfere." : "Lead the way.");
  f.sent.length = 0;
  f.calls.length = 0;
  await h.continueLine(f);
  f.left = f.tick;
  f.blows = [];
  watch(f);
  return f;
}
const watched = new WeakSet();
function watch(f) {
  for (const id of [HUNTER, VICTOR, BEAST]) for (const npc of seen(f, id)) {
    if (watched.has(npc)) continue;
    watched.add(npc);
    const animate = npc.performAnimation.bind(npc), say = npc.forceChat.bind(npc), tile = npc.getLocation().getX();
    npc.performAnimation = (animation) => { f.blows.push([f.tick - f.left, id, tile, animation.getId()]); return animate(animation); };
    npc.forceChat = (text) => { f.blows.push([f.tick - f.left, id, tile, text]); return say(text); };
  }
}
const pass = (f, count) => { for (let i = 0; i < count; i++) { h.tick(f); watch(f); } };
const sounds = (f) => sent(f, "sendSound").map(([tick, , id]) => [tick - f.left, id]);

test("a watched hunt: a blow every 3 ticks, his with sounds 2556 and 1264 (fbeb42e0 t7097-7122)", async (t) => {
  const f = await setOff(t, { luck: 0 });
  assert.deepEqual(at(f), [2520, 4568, 0]);
  pass(f, 25);
  const ticks = [1, 4, 7, 10, 13, 16, 19, 22];
  assert.deepEqual(f.blows.slice(0, 16), ticks.flatMap((tick) => [[tick, HUNTER, 2523, SPIKE], [tick, BEAST, 2524, FLINCH]]));
  assert.deepEqual(sounds(f), [...ticks, 25].flatMap((tick) => [[tick, 2556], [tick, 1264]]), "the last as the player leaves (t7122)");
  assert.equal(h.shown(f)?.text, "I simply cannot match the Shaikahan's agility!", "one of his two (8c29c761 t17868)");
  assert.deepEqual(at(f), [2845, 3040, 0], "by the mine (t7122)");
  assert.equal(state(f, "tamayu"), 3);
});

test("a watched hunt ends by the mine wherever the player set off from (ec55f06b t1913, f4b5faa8 t1918, 8c29c761 t17868, ad3d17b3 t21206)", async (t) => {
  const f = await setOff(t, { luck: 0.99 });
  pass(f, 25);
  assert.equal(h.shown(f)?.text, "Shaikhan is at present far too agile for me!");
  assert.deepEqual(at(f), [2843, 3048, 0]);
});

for (const [name, spear] of [["before the spear (fbeb42e0 t7155)", 0], ["after it (8c29c761 t17905-17911)", 7]]) test(`his first potion, ${name}: one line, then its box`, async (t) => {
  const f = actor(t, { at: BY_TAMAYU, stage: 3, items: [POTION], attributes: { [K("tamayu")]: 3, [K("spear")]: spear } });
  const npc = h.spawn(f, TAMAYU, [2841, 3044, 0]);
  await h.dispatch(f, { type: "item_on_npc", targetIndex: npc.getIndex(), itemId: POTION, slot: 0, widgetId: 149 << 16 });
  await until(f, "I've noticed you commenting on the Shaikahan's agility.");
  await h.continueLine(f);
  assert.equal(h.shown(f)?.text, "You hand over the agility potion to Tamayu.");
});

test("the beast's blows: his parry, its attack, sound 1262 and one of his four cries (fbeb42e0 t7098, ec55f06b t1887, f4b5faa8 t1893)", async (t) => {
  const f = await setOff(t, { luck: 0.6 });
  pass(f, 1);
  assert.deepEqual(f.blows, [[1, HUNTER, 2523, PARRY], [1, BEAST, 2524, CLAW]]);
  assert.deepEqual(sounds(f), [[1, 1262], [1, 515]]);
});

test("his win: four blows of his own, the last the beast's death, its cries and jingle 190, then beside the mine (fbeb42e0 t7223-7253, ec55f06b t2002-2033, f4b5faa8 t2010-2045)", async (t) => {
  const f = await setOff(t, { win: true, luck: 0.6 });
  pass(f, 14);
  assert.deepEqual(at(f), [2537, 4568, 0]);
  pass(f, 15);
  assert.deepEqual(f.blows.filter(([, , tile]) => tile >= 2540), [
    [16, VICTOR, 2541, SPIKE], [16, BEAST, 2540, FLINCH], [16, VICTOR, 2541, "The end approaches, Shaikahan!"],
    [19, VICTOR, 2541, SPIKE], [19, BEAST, 2540, FLINCH],
    [22, VICTOR, 2541, SPIKE], [22, BEAST, 2540, FLINCH], [22, VICTOR, 2541, "Gods! Witness this triumph!"],
    [25, VICTOR, 2541, SPIKE], [25, BEAST, 2540, FLINCH],
  ]);
  assert.deepEqual(f.blows.filter(([, id]) => id === HUNTER).map(([tick]) => tick), [1, 4, 7, 10, 13, 16, 19, 22, 25, 28], "the first pair fights on");
  assert.deepEqual(sounds(f).filter(([tick]) => tick > 14), [[16, 2556], [16, 1264], [19, 2556], [19, 1264], [22, 2556], [22, 1264], [25, 2556], [25, 1263]]);
  assert.deepEqual(sent(f, "sendJingle").map(([tick, , id]) => [tick - f.left, id]), [[22, 190]]);
  assert.equal(state(f, "tamayu"), 3);
  pass(f, 1);
  assert.deepEqual(at(f), [2848, 3040, 0]);
  assert.equal(state(f, "tamayu"), 4);
  assert.equal(f.player.getMovementQueue().isMovementBlocked?.() ?? false, false);
});

test("the arena: its birds and seaweed are there, and the side tabs and the minimap stay (fbeb42e0 t7097, t7237)", async (t) => {
  const f = await setOff(t);
  assert.equal(seen(f, PELICAN).length, 2);
  assert.equal(seen(f, CORMORANT).length, 1);
  const seaweed = (area) => [[2529, 4583], [2542, 4582], [2512, 4591], [2555, 4545], [2556, 4574]]
    .filter(([x, y]) => h.core.ItemOnGroundManager.getGroundItem(f.player.getUsername(), SEAWEED, new h.core.Location(x, y, 0), area)).length;
  assert.equal(seaweed(f.player.getPrivateArea()), 5);
  assert.deepEqual(sent(f, "closeSubInterface").filter(([, , uid]) => uid >> 16 === 161), [], "no tab closed");
  assert.deepEqual(f.calls.filter((call) => call.name === "sendVarbit" && [542, 6719].includes(call.args[0]) && call.args[1]), [], "no minimap or cutscene state");
  pass(f, 26);
  assert.equal(seaweed(null), 0, "gone with the hunt");
});

/** The spellbook's component of `name`, with the levels and runes to cast it. */
function spell(f, name) {
  for (const id of [556, 557, 554, 563]) f.player.getInventory().add(new h.core.Item(id, 100), false);
  f.player.getSkillManager().setMaxLevels(S.MAGIC, 99).setCurrentLevel(S.MAGIC, 99, false);
  for (let child = 0; child < 400; child++) if (h.core.CacheDefinitions.getSpellName((218 << 16) | child, -1) === name) return child;
  return assert.fail(name);
}
const cast = (child) => ({ type: "widget_action", widgetId: (218 << 16) | child, groupId: 218, childId: child, slot: -1, itemId: -1, buttonNum: 1, option: "Cast" });
const walkTo = (x, y) => ({ type: "move", worldX: x, worldY: y, modifierFlags: 0, run: false });
const drop = (itemId, slot = 0) => ({ type: "widget_action", widgetId: 149 << 16, groupId: 149, childId: 0, slot, itemId, buttonNum: 7, option: "Drop" });
const RUN = 173;
const EMOTE = { type: "widget_action", widgetId: (216 << 16) | 2, groupId: 216, childId: 2, slot: 0, itemId: -1, buttonNum: 1 }; // "Yes"

test("these packets work outside the arena: a step, the drop, the spell, the tablet, the emote, the run orb", async (t) => {
  const f = actor(t, { at: [3222, 3222, 0], items: [RUM] }), child = spell(f, "Varrock Teleport"), running = f.player.isRunningReturn();
  await f.connection.dispatch([walkTo(3222, 3221)]);
  h.ticks(f, 2);
  assert.deepEqual(at(f), [3222, 3221, 0]);
  await f.connection.dispatch([{ type: "varp_transmit", varpId: RUN, value: running ? 0 : 1 }]);
  h.tick(f);
  assert.equal(f.player.isRunningReturn(), !running);
  await f.connection.dispatch([drop(RUM)]);
  h.tick(f);
  assert.equal(f.player.getInventory().getAmount(RUM), 0);
  await f.connection.dispatch([cast(child)]);
  h.ticks(f, 8);
  assert.notDeepEqual(at(f), [3222, 3221, 0], "teleported");
  const g = actor(t, { at: [3222, 3222, 0], items: [TABLET] });
  await g.connection.dispatch([EMOTE]);
  h.ticks(g, 8);
  assert.ok(g.animations.length > 0, "the emote");
  await g.connection.dispatch([{ type: "inventory_action", widgetId: 149 << 16, itemId: TABLET, slot: 0, option: "Break" }]);
  h.ticks(g, 8);
  assert.notDeepEqual(at(g), [3222, 3222, 0], "teleported by the tablet");
});

for (const win of [false, true]) test(`clicks on every tick of ${win ? "the win" : "a watched hunt"} do nothing: a step, a far walk, a drop, a teleport spell and tablet, Escape, the run orb, an emote, a side tab`, async (t) => {
  const f = await setOff(t, { win, items: [RUM, TABLET] });
  const child = spell(f, "Varrock Teleport"), running = f.player.isRunningReturn(), played = f.animations.length;
  const sideTab = { type: "widget_action", widgetId: (399 << 16) | 7, groupId: 399, childId: 7, slot: 0, itemId: -1, buttonNum: 1 }; // the quest list
  for (let tick = 1; tick < (win ? 30 : 25); tick++) {
    const [x, y] = at(f);
    await f.connection.dispatch([walkTo(x - 1, y)]);
    await f.connection.dispatch([walkTo(2510, 4560)]);
    await f.connection.dispatch([drop(RUM)]);
    await f.connection.dispatch([cast(child)]);
    await f.connection.dispatch([{ type: "interface_close" }]);
    await f.connection.dispatch([{ type: "varp_transmit", varpId: RUN, value: running ? 0 : 1 }]);
    await f.connection.dispatch([{ type: "inventory_action", widgetId: 149 << 16, itemId: TABLET, slot: 1, option: "Break" }]);
    await f.connection.dispatch([EMOTE]);
    await f.connection.dispatch([sideTab]);
    pass(f, 1);
    assert.deepEqual(at(f), win && tick >= 14 ? [2537, 4568, 0] : [2520, 4568, 0], `tick ${tick}`);
  }
  assert.deepEqual([RUM, TABLET].map((id) => f.player.getInventory().getAmount(id)), [1, 1]);
  assert.deepEqual(f.animations.slice(played), [], "no emote");
  assert.equal(f.player.isRunningReturn(), running);
  pass(f, 1);
  assert.equal(state(f, "tamayu"), win ? 4 : 3);
  if (win) assert.deepEqual(at(f), [2848, 3040, 0]);
  else assert.match(h.shown(f)?.text, /Shaikhan is at present far too agile|I simply cannot match/);
});

/** The Wiki's outcomes: [spear key (1 iron or better, 2 poisoned, 4 Karambwan-poisoned), doses, lines]. */
const TOO_AGILE = "Shaikhan is at present far too agile for me!", HEALS = "... but it seems to be healing too quickly!";
const MATCHED = "I have matched the Shaikahan in agility! He can no longer avoid my strikes!", ENOUGH = "I can do enough damage ...";
for (const [name, spear, doses, lines] of [
  ["an iron spear, no potion", 1, 0, [TOO_AGILE, ENOUGH, HEALS]],
  ["an iron spear and three doses", 1, 3, [TOO_AGILE, ENOUGH, HEALS]],
  ["a poisoned spear and two doses", 3, 2, [TOO_AGILE, ENOUGH, HEALS]],
  ["a Karambwan-poisoned spear and three doses", 7, 3, [TOO_AGILE, ENOUGH, HEALS]],
  ["an iron spear and four doses", 1, 4, [MATCHED, ENOUGH, HEALS]],
  ["a poisoned spear and four doses", 3, 4, [MATCHED, ENOUGH, "... and it does seem quite sick! Perhaps another poison would be more effective?"]],
  ["a potion and no spear", 0, 4, ["I am beginning to match Shaikahan's agility!", "I cannot do enough damage ...", "... and it seems to be healing too quickly!"]],
]) test(`the next hunt with ${name}: the Wiki's three lines once the player is back`, async (t) => {
  const f = await setOff(t, { luck: 0, attributes: { [K("tamayu")]: 3, [K("spear")]: spear, [K("agility")]: doses } });
  pass(f, 25);
  const heard = [];
  for (let i = 0; i < 6 && h.shown(f); i++) {
    heard.push(h.shown(f).text);
    await h.continueLine(f);
  }
  assert.deepEqual(heard, lines);
  assert.equal(state(f, "tamayu"), 3);
});

for (const tick of [2, 15, 29]) test(`a logout ${tick} ticks into the win: saved where the player set off, the hunt still to come`, async (t) => {
  const f = await setOff(t, { win: true });
  pass(f, tick);
  f.player.onLogout();
  assert.deepEqual(at(f), BY_TAMAYU);
  assert.equal(state(f, "tamayu"), 3);
  assert.deepEqual([...h.core.World.getNpcs()].filter((npc) => npc && [HUNTER, VICTOR].includes(npc.getId())), []);
});

test("a save taken in the arena: only a hunt's own two tiles are left for the mine, and nobody is moved from anywhere else in it", (t) => {
  for (const [tile, to] of [
    [[2520, 4568, 0], [2845, 3041, 0]], [[2537, 4568, 0], [2845, 3041, 0]],
    [[2521, 4568, 0], null], [[2537, 4569, 0], null], [[2523, 4567, 0], null], [[2530, 4571, 0], null], [[2520, 4568, 1], null],
  ]) {
    const f = actor(t, { at: tile, stage: 3 });
    h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
    assert.deepEqual(at(f), to ?? tile, `saved at ${tile}`);
  }
});

const ELSEWHERE = [2530, 4571, 0];
for (const win of [false, true]) for (const boxed of [false, true]) test(`moved about the arena on any tick of ${win ? "the win" : "a watched hunt"}${boxed ? ", another box up too" : ""}: it is off there and then, uncounted, and the player stays where they were put`, async () => {
  for (let tick = 0; tick < (win ? 30 : 25); tick++) {
    const over = [], f = await setOff({ after: (leave) => over.push(leave) }, { win }), before = state(f, "tamayu");
    pass(f, tick);
    f.player.moveTo(new h.core.Location(...ELSEWHERE));
    if (boxed) h.core.StatementDialogue.send(f.player, ELSE);
    const mark = marks(f);
    pass(f, 35);
    assert.deepEqual(heardSince(f, mark), [], `tick ${tick}`);
    assert.deepEqual([at(f), state(f, "tamayu"), h.stage(f), f.player.getPrivateArea()], [ELSEWHERE, before, 3, null], `tick ${tick}`);
    assert.equal(f.player.getDialogueManager().isActive(), false, `tick ${tick}`);
    assert.equal(f.player.getPacketSender().getChatboxGroupId(), boxed ? 229 : -1, `tick ${tick}`);
    assert.ok(sent(f, "sendCameraReset").length > 0);
    assert.equal(f.player.getMovementQueue().isMovementBlocked?.() ?? false, false);
    over[0]();
    freeNpcs();
  }
});

test("a logout in the hunt of a player something else has moved about the arena: saved where that put them", async (t) => {
  const f = await setOff(t);
  pass(f, 3);
  f.player.setLocation(new h.core.Location(2530, 4571, 0));
  f.player.onLogout();
  assert.deepEqual(at(f), [2530, 4571, 0]);
});

const HOME = [3222, 3218, 0];
const DEATH_JINGLE = 90;
/** What the hunt still shows or plays after `mark`, a mark of `sent` and `blows`. */
const marks = (f) => [f.sent.length, f.blows.length];
const heardSince = (f, [sentAt, blowsAt]) => [
  ...f.sent.slice(sentAt).filter(([, name, id]) => name === "sendSound" || name === "sendCameraMoveTo" || (name === "sendJingle" && id !== DEATH_JINGLE)),
  ...f.blows.slice(blowsAt),
];

for (const win of [false, true]) test(`moved away on any tick of ${win ? "the win" : "a watched hunt"}: it ends in silence, no talk is left and it can be watched again`, async (t) => {
  for (let tick = 0; tick < (win ? 30 : 25); tick++) {
    const f = await setOff(t, { win }), before = state(f, "tamayu");
    pass(f, tick);
    f.player.moveTo(new h.core.Location(...HOME));
    const mark = marks(f);
    pass(f, 35);
    assert.deepEqual(heardSince(f, mark), [], `tick ${tick}`);
    assert.deepEqual(at(f), HOME);
    assert.equal(state(f, "tamayu"), before);
    assert.equal(f.player.getDialogueManager().isActive(), false, `tick ${tick}: no talk left`);
    assert.ok(sent(f, "sendCameraReset").length > 0);
    assert.equal(f.player.getPrivateArea(), null);
    assert.equal(f.player.getMovementQueue().isMovementBlocked?.() ?? false, false);
  }
});

/** Frees the NPC list's slots of the hunts so far, as World.process does each cycle: a few hundred hunts would fill it. */
function freeNpcs() {
  const { World } = h.core;
  for (const npc of World.getRemoveNPCQueue().splice(0)) World.getNpcs().remove(npc);
  World.getNpcs().releaseHeldSlots();
}
const ELSE = "Something else altogether.";
const OTHERS = {
  "a dialogue": [229, (player) => player.getDialogueManager().startDialogues(new h.core.DialogueChainBuilder().add(new h.core.StatementDialogue(0, ELSE)))],
  "a lone message box": [229, (player) => h.core.StatementDialogue.send(player, ELSE)],
  "a lone item box": [193, (player) => h.core.ItemStatementDialogue.send(player, SEAWEED, ELSE)],
  "a menu": [219, (player) => h.PM.createApi("TrioOtherMenu").sendMultiChatboxPrompt(player, ELSE, "One", () => {}, "Two", () => {})],
};
for (const win of [false, true]) for (const [kind, [group, open]] of Object.entries(OTHERS)) test(`${kind} on any tick of ${win ? "the win" : "a watched hunt"}, the talk closed first or not: the hunt is off, ${kind === "a menu" ? "and it ends as they are moved back" : "that stays and closes on its answer"}`, async () => {
  for (const close of [true, false]) for (let tick = 0; tick < (win ? 30 : 25); tick++) {
    const over = [], f = await setOff({ after: (leave) => over.push(leave) }, { win }), before = state(f, "tamayu"), sender = f.player.getPacketSender(), where = `tick ${tick}, ${close ? "closed" : "not closed"}`;
    pass(f, tick);
    if (close) sender.sendInterfaceRemoval();
    open(f.player);
    const mark = marks(f), serial = f.player.getTeleportSerial();
    pass(f, 25);
    assert.deepEqual(heardSince(f, mark), [], where);
    const ended = kind === "a menu" && f.player.getTeleportSerial() !== serial;
    assert.equal(sender.getChatboxGroupId(), ended ? -1 : group, where);
    assert.deepEqual([at(f), state(f, "tamayu"), f.player.getPrivateArea()], [BY_TAMAYU, before, null], where);
    assert.equal(f.player.getMovementQueue().isMovementBlocked?.() ?? false, false);
    await f.connection.dispatch([{ type: "dialogue_continue", widgetId: group === 219 ? h.MultiChatboxPrompt.OPTIONS_WIDGET_ID : (group << 16) | (group === 229 ? 4 : 0), childIndex: group === 219 ? 1 : -1 }]);
    pass(f, 3);
    assert.equal(sender.getChatboxGroupId(), -1, `${where}: it closes`);
    assert.equal(f.player.getDialogueManager().isActive(), false, where);
    over[0]();
    freeNpcs();
  }
});

const WHIP = 4151;
for (const win of [false, true]) test(`a real death on any tick of ${win ? "the win" : "a watched hunt"}: silence, the grave where the player set off, and nothing counted`, async (t) => {
  for (let tick = 0; tick < (win ? 30 : 25); tick++) {
    const f = await setOff(t, { win, items: Array(5).fill(WHIP) }), before = state(f, "tamayu");
    h.PM.emitCustomEvent("gravestones:met-death", { player: f.player });
    pass(f, tick);
    f.player.setHitpoints(0);
    f.player.appendDeath();
    const mark = marks(f);
    pass(f, 35);
    assert.deepEqual(heardSince(f, mark), [], `tick ${tick}`);
    const grave = Graves.grave(f.player);
    assert.deepEqual([grave?.x, grave?.y, grave?.z], BY_TAMAYU, `tick ${tick}: the grave`);
    assert.equal(grave.items.reduce((sum, item) => sum + (item?.id === WHIP ? item.amount : 0), 0) + f.player.getInventory().getAmount(WHIP), 5);
    assert.equal(state(f, "tamayu"), before);
    assert.equal(f.player.getDialogueManager().isActive(), false);
    assert.equal(f.player.getPrivateArea(), null);
    assert.ok(!(at(f)[1] > 4500), "out of the arena");
  }
});

// ------------------------------------------------------------------ the pastes

const [PESTLE, RAW, POORLY, RAW_PASTE, POISON_PASTE] = [233, 3142, 3146, 3152, 3153];
const DRAGON_DAGGER = 1215, RUNITE_BOLTS = 9144;
const useOn = (itemId, slot, targetItemId, targetSlot) => ({
  type: "inventory_use_on", itemId, slot, target: { kind: "inventory", itemId: targetItemId, slot: targetSlot },
});

for (const [name, item, paste, message] of [
  ["raw", RAW, RAW_PASTE, "You grind the raw Karambwan to form a sticky paste."],
  ["poorly cooked", POORLY, POISON_PASTE, "You grind the cooked Karambwan to form a sticky paste."],
]) test(`grinding a ${name} Karambwan (rsprox.net 1653 ${item === RAW ? "t558-563" : "t1251-1256"})`, async (t) => {
  const f = actor(t, { at: [3222, 3222, 0], items: [PESTLE, item, item, item] });
  await f.connection.dispatch([useOn(PESTLE, 0, item, 1)]);
  h.ticks(f, 8);
  const ground = f.messages.filter(({ text }) => text === message).map(({ tick }) => tick);
  assert.deepEqual(ground.map((tick) => tick - ground[0]), [0, 2, 5]);
  assert.equal(f.player.getInventory().getAmount(paste), 3);
});

for (const [paste, target] of [[RAW_PASTE, DRAGON_DAGGER], [POISON_PASTE, DRAGON_DAGGER], [POISON_PASTE, RUNITE_BOLTS]]) test(`paste ${paste} on ${target}, no spear: nothing interesting happens (rsprox.net 1653 t569, t1277, t1282)`, async (t) => {
  const f = actor(t, { at: [3222, 3222, 0], items: [paste, target] });
  await f.connection.dispatch([useOn(paste, 0, target, 1)]);
  h.ticks(f, 2);
  assert.deepEqual(f.messages.map(({ text }) => text).filter((text) => !/music track/.test(text)), ["Nothing interesting happens."]);
  assert.equal(f.player.getInventory().getAmount(paste), 1);
});

// ------------------------------------------------------------------ Timfraku's menus

test("Timfraku during the quest: \"Ask about Village.\" opens the village menu, and an answer comes back to it", async (t) => {
  const VILLAGE = "What do you do here?|Is there anything interesting to do here?|I've been doing some work around the village.|Ok, thanks.";
  const f = actor(t, { at: BY_TIMFRAKU, stage: 3 });
  await h.talk(f, h.spawn(f, TIMFRAKU, [2782, 3089, 1]));
  await until(f, "Ask about Village.");
  await h.choose(f, "Ask about Village.");
  assert.equal(h.shown(f)?.text, VILLAGE);
  for (const question of VILLAGE.split("|").slice(1, 3)) {
    await h.choose(f, question);
    await until(f, "Ok, thanks.");
    assert.equal(h.shown(f).text, VILLAGE, question);
  }
  await h.choose(f, "Ok, thanks.");
  await h.continueLine(f);
  assert.equal(h.shown(f), null);
});

test("Timfraku on his sons: each answer comes back to the menu of the three", async (t) => {
  const f = actor(t, { at: BY_TIMFRAKU, stage: 3 });
  await h.talk(f, h.spawn(f, TIMFRAKU, [2782, 3089, 1]));
  await until(f, "Ask about Village.");
  await h.choose(f, "Can you tell me more about your sons?");
  for (const son of ["Tamayu", "Tinsay", "Tiadeche"]) {
    await until(f, "Return to previous menu");
    await h.choose(f, `Can you tell me more about ${son}?`);
  }
  await until(f, "Return to previous menu");
  await h.choose(f, "Return to previous menu");
  await until(f, "Ask about Village.");
});
