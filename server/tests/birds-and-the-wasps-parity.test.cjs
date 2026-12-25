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
const click = (f, npc) => f.connection.dispatch([{ type: "npc_option", index: npc.getIndex(), clickType: 1 }]);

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
