// Run after `yarn build`: node --test tests/birds-and-the-wasps-parity.test.cjs
// The Birds and the Wasps against the public recording rsprox.com 40b873ba36644ef7809271e7f50db530 (rev 243, world 520;
// ticks in brackets are its own). Real packets, plugins, cache and map.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const BEA_AT = [3313, 3376, 0], BESIDE_SWARM = [3316, 3366, 0], SWARM_AT = [3315, 3366, 0];
const NPC = { BEA: 3216, SWARM: 16475, KILLER_SWARM: 16478 };
const ITEM = { HAT: 34777, STING: 34779, KILLER_STING: 34781, NET: 10010, REPELLENT: 28 };
const VAR = { WASP_1: 16841, KILLER_1: 16844 };
const SOUND = { FLY: [818, 819], ENRAGE: 12856, SPRAY: 1277 };
const NET_THROW = 6606, MESBOX = 115;
let core, Skill;

before(async () => {
  h.key = "the_birds_and_the_wasps";
  await h.setup([BEA_AT.slice(0, 2)]);
  core = h.core;
  Skill = core.Skill;
});
after(() => h.teardown());

function actor(t, stage, { items = [], vars = {}, at = BESIDE_SWARM, hunter = 1 } = {}) {
  const f = h.actor(t, { stage, at, done: [], items: [], attributes: { "baw:vars": vars } });
  f.player.getSkillManager().setMaxLevels(Skill.HUNTER, hunter);
  f.player.getSkillManager().setCurrentLevel(Skill.HUNTER, hunter, false);
  for (const [id, amount = 1] of items) f.player.getInventory().adds(id, amount);
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  return f;
}
/** A hunter with the net and the hat on, beside a swarm that stands still. */
function catcher(t, { stage = 25, id = NPC.SWARM, form = VAR.WASP_1, ...rest } = {}) {
  const f = actor(t, stage, { vars: { [form]: 1 }, ...rest });
  const { Equipment, Item } = core;
  f.player.getEquipment().setItem(Equipment.WEAPON_SLOT, new Item(ITEM.NET, 1));
  f.player.getEquipment().setItem(Equipment.HEAD_SLOT, new Item(ITEM.HAT, 1));
  f.swarm = h.spawn(f, id, SWARM_AT);
  f.swarm.setBlockMovement?.(true);
  return f;
}
const count = (f, id) => f.player.getInventory().getAmount(id);
const xp = (f, skill) => f.player.getSkillManager().getExperience(skill);
const sounds = (f) => f.calls.filter((call) => call.name === "sendSoundEffect").map((call) => call.args[0]);
const throws = (f) => f.animations.filter((entry) => entry.id === NET_THROW).length;
const click = (f, npc) => h.dispatch(f, { type: "npc_option", index: npc.getIndex(), clickType: 1 });

/** Math.random answers `value(call)` until the test is over. */
function rolls(t, value) {
  const random = Math.random;
  t.after(() => { Math.random = random; });
  let call = 0;
  Math.random = () => value(call++);
}
/** The same numbers every run, spread as a roll's are. */
function seeded(t, seed = 7) {
  let state = seed;
  rolls(t, () => { state = (state * 1103515245 + 12345) % 2147483648; return state / 2147483648; });
}
const boxLines = (f, text) => f.messages.filter((message) => message.text === text && message.type === MESBOX).length;

// --- The swarms -----------------------------------------------------------------------------------------

test("each message box of the swarms writes its line in the chat once (t2851, t2856)", async (t) => {
  const f = catcher(t, { items: [[ITEM.REPELLENT]] });
  rolls(t, () => 0); // the first throw catches and enrages
  await h.talk(f, f.swarm);
  const enraged = "The wasps become enraged with you!", calmed = "You calm the wasps down a bit by spraying them with insect repellent.";
  assert.equal(h.shown(f)?.text, enraged);
  assert.equal(boxLines(f, enraged), 1);
  await h.continueLine(f);
  await h.talk(f, f.swarm);
  assert.equal(h.shown(f)?.text, calmed);
  assert.equal(boxLines(f, calmed), 1);
  await h.continueLine(f);
  f.player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(-1));
  await h.talk(f, f.swarm);
  assert.equal(boxLines(f, "You need to be holding an insect net to catch these wasps."), 1);
});

test("a throw does not always catch: about half do at Hunter 1 (50 of 100, t2845-2987)", async (t) => {
  // The roll of every throw: just under and just over one in two.
  for (const [roll, hunter, caught] of [[0.49, 1, true], [0.51, 1, false], [0.51, 99, true], [0.99, 99, true]]) {
    const f = catcher(t, { hunter });
    rolls(t, () => roll);
    await click(f, f.swarm);
    h.ticks(f, 6);
    const thrown = throws(f);
    assert.ok(thrown >= 5, `${thrown} throws at Hunter ${hunter}`);
    assert.equal(count(f, ITEM.STING), caught ? thrown : 0, `a roll of ${roll} at Hunter ${hunter}`);
  }
});

test("killer wasps stop when a Hunter boost expires and need a new Catch after boosting again", async (t) => {
  const f = catcher(t, { stage: 55, id: NPC.KILLER_SWARM, form: VAR.KILLER_1, hunter: 11 });
  const skills = f.player.getSkillManager();
  skills.setCurrentLevel(Skill.HUNTER, 12, false);
  let roll = 0.4;
  rolls(t, () => roll);
  await click(f, f.swarm);
  assert.equal(count(f, ITEM.KILLER_STING), 1);
  const had = xp(f, Skill.HUNTER);
  f.player.setAttribute("potions:boost-cycle", core.World.getProcessCycle() * 600);
  require("../plugins/items/Potions.plugin")._test.processBoostDecay(f.player);
  assert.equal(skills.getCurrentLevel(Skill.HUNTER), 11);
  h.tick(f);
  assert.ok(f.messages.some(({ text }) => text.includes("Hunter level of at least 12")));
  skills.setCurrentLevel(Skill.HUNTER, 12, false);
  h.ticks(f, 2);
  assert.deepEqual([throws(f), count(f, ITEM.KILLER_STING), xp(f, Skill.HUNTER)], [1, 1, had]);
  roll = 0.9;
  await click(f, f.swarm);
  assert.equal(count(f, ITEM.KILLER_STING), 1, "the retry can miss");
  roll = 0.4;
  h.tick(f);
  assert.equal(count(f, ITEM.KILLER_STING), 2);
});

test("a throw that misses gives no sting, no XP and no sound (t2845, t2964)", async (t) => {
  const f = catcher(t);
  rolls(t, () => 0.9);
  const had = xp(f, Skill.HUNTER);
  await click(f, f.swarm);
  assert.equal(throws(f), 1);
  assert.equal(count(f, ITEM.STING), 0);
  assert.equal(xp(f, Skill.HUNTER), had);
  assert.ok(!sounds(f).some((id) => id === SOUND.ENRAGE || SOUND.FLY.includes(id)), "no swarm sound");
  assert.equal(h.shown(f), null);
});

test("a catch is 1.5 Hunter XP, so the whole points shown go 1, 2, 1, 2 from one Catch to the next (t2847-2866, t2948-2982)", async (t) => {
  const f = catcher(t);
  const shown = [];
  let whole = Math.floor(xp(f, Skill.HUNTER));
  rolls(t, () => 0.4); // caught, not enraged
  for (let i = 0; i < 6; i++) {
    // Two Catches of three throws each.
    if (i % 3 === 0) await click(f, f.swarm);
    else h.tick(f);
    const now = Math.floor(xp(f, Skill.HUNTER));
    shown.push(now - whole);
    whole = now;
    if (i % 3 === 2) f.player.setMobileInteraction(null);
  }
  assert.deepEqual(shown, [1, 2, 1, 2, 1, 2]);
  assert.equal(count(f, ITEM.STING), 6);
  const killers = catcher(t, { stage: 55, id: NPC.KILLER_SWARM, form: VAR.KILLER_1, hunter: 12 });
  const had = xp(killers, Skill.HUNTER);
  for (let i = 0; i < 2; i++) {
    // One throw each.
    await click(killers, killers.swarm);
    killers.player.setMobileInteraction(null);
  }
  assert.equal(count(killers, ITEM.KILLER_STING), 2);
  assert.equal(xp(killers, Skill.HUNTER) - had, 5, "2.5 each");
});

test("the swarm sounds with a Catch's first sting and then with the first at least 11 throws after its last sound (t2866-2941)", async (t) => {
  const f = catcher(t, { hunter: 99 });
  let catching = true, sound = 0.4;
  // Caught without enraging; the same number picks which of the two sounds.
  rolls(t, () => (catching ? sound : 0.9));
  await click(f, f.swarm);
  h.ticks(f, 10);
  assert.equal(throws(f), 11);
  assert.deepEqual(sounds(f), [818], "ten throws after the sound: none");
  h.tick(f);
  assert.deepEqual(sounds(f), [818, 818], "the eleventh throw after it, the swarm still where it was");
  sound = 0.6;
  h.ticks(f, 10);
  assert.equal(sounds(f).length, 2);
  // At 11 throws the swarm slips away: its sound waits for the next sting.
  f.player.getSkillManager().setCurrentLevel(Skill.HUNTER, 1, false);
  catching = false;
  h.ticks(f, 3);
  assert.equal(sounds(f).length, 2, "no sound with a miss");
  f.player.getSkillManager().setCurrentLevel(Skill.HUNTER, 99, false);
  catching = true;
  h.tick(f);
  assert.deepEqual(sounds(f), [818, 818, 819]);
  // A new Catch: its first sting sounds again at once (t2866, six throws after t2847).
  f.player.setMobileInteraction(null);
  h.ticks(f, 2);
  await click(f, f.swarm);
  assert.equal(sounds(f).length, 4);
});
