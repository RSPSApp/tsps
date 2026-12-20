// Run after `yarn build`: node --test tests/primula-super-antifire.test.cjs
// Primula of the Myths' Guild teaches super antifire (Wiki, Super antifire potion 15364835, Transcript:Primula 14862232;
// rsprox 3279, ticks 5403 to 5651). Real packets and plugins.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");

const PRIMULA = { id: 7953, at: [2454, 2853, 1] };
const ANTIFIRE = 2452, BONES = 21975, SUPER_ANTIFIRE = 21978;
const TAUGHT = "myths-guild:super-antifire-taught";
const ASK = "What kind of potions?";
const UNTAUGHT_LINE = "Primula: Hello. Interested in learning about some potions?";
const TAUGHT_LINE = "Primula: Hello. Need anything?";
let core, varbit;

before(async () => {
  await h.setup([PRIMULA.at]);
  core = h.core;
  varbit = core.CacheDefinitions.getVarbitId("super_antifire_unlocked");
});
after(() => h.teardown());

function actor(t, { attributes } = {}) {
  const [x, y, z] = PRIMULA.at;
  const f = h.actor(t, { at: [x + 1, y, z], done: ["druidic_ritual", "dragon_slayer_ii"], items: [ANTIFIRE, BONES], attributes });
  f.player.getSkillManager().setMaxLevels(core.Skill.HERBLORE, 92);
  f.player.getSkillManager().setCurrentLevel(core.Skill.HERBLORE, 92, false);
  f.npc = h.spawn(f, PRIMULA.id, PRIMULA.at);
  return f;
}
const sent = (f) => f.calls.filter(({ name, args }) => name === "sendVarbit" && args[0] === varbit).map(({ args }) => args[1]);
async function mix(f) {
  const slotOf = (id) => f.player.getInventory().getItems().findIndex((item) => item.getId() === id);
  await h.dispatch(f, { type: "inventory_use_on", slot: slotOf(BONES), itemId: BONES, target: { kind: "inventory", slot: slotOf(ANTIFIRE), itemId: ANTIFIRE } });
  h.ticks(f, 3);
}

test("she teaches the potion as the message box opens, and then no longer offers it", async (t) => {
  const f = actor(t);
  await mix(f);
  assert.ok(f.messages.some(({ text }) => text === "You don't know how to make super antifire potions yet. Maybe someone can teach you."));
  f.calls.length = 0;

  const opening = await h.converse(f, () => h.talk(f, f.npc));
  assert.ok(opening.includes(UNTAUGHT_LINE), opening.join("\n"));
  assert.match(opening.at(-1), /Let's trade\.\|What kind of potions\?\|I'm good, thanks\.$/);
  await h.choose(f, ASK);
  await h.continueLine(f);
  assert.equal(h.shown(f).text, "Here's one I think you'll like. I found this recipe whilst exploring some old frozen ruins.");
  assert.deepEqual(sent(f), []);
  await h.continueLine(f);
  assert.deepEqual([h.shown(f).who, h.shown(f).text], ["StatementDialogue", "The herbalist teaches you how to make Super antifire potions."]);
  assert.deepEqual(sent(f), [1], "learned with the box still open");
  const rest = await h.converse(f, () => h.continueLine(f), ["I'm good, thanks."]);
  assert.ok(rest.includes("PLAYER: Thanks!"), rest.join("\n"));

  const again = await h.converse(f, () => h.talk(f, f.npc));
  assert.ok(again.includes(TAUGHT_LINE), again.join("\n"));
  assert.match(again.at(-1), /: Let's trade\.\|I'm good, thanks\.$/);
  await h.choose(f, "I'm good, thanks.");
  await h.converse(f, () => h.continueLine(f));
  await mix(f);
  assert.equal(f.player.getInventory().getAmount(SUPER_ANTIFIRE), 1);
});

test("the lesson is saved and its varbit sent at login", (t) => {
  for (const taught of [false, true]) {
    const f = actor(t, { attributes: { [TAUGHT]: taught } });
    const loaded = actor(t);
    PlayerSave.fromPlayer(f.player).applyToPlayer(loaded.player);
    loaded.calls.length = 0;
    h.PM.emitPlayerLogin({ player: loaded.player, username: loaded.player.getUsername() });
    assert.deepEqual(sent(loaded), [taught ? 1 : 0]);
  }
});

// rsprox 3279 shows her from x 2452 to 2456 and y 2852 to 2853.
test("she walks up to two tiles from her spawn", () => {
  const [spawn] = require("../data/definitions/npc-spawns.json").filter(({ id }) => id === PRIMULA.id);
  assert.deepEqual([spawn.x, spawn.y, spawn.level, spawn.wanderRadius], [...PRIMULA.at, 2]);
});
