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
