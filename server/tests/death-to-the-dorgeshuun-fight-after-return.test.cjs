// Run after `yarn build`: node --test tests/death-to-the-dorgeshuun-fight-after-return.test.cjs
//
// Death to the Dorgeshuun: the fight in the mill cellar on a return, after a death and after a logout. The set-up is death-to-the-dorgeshuun-fight-recorded.test.cjs's own.
// A is rsprox.com 1b129b1ce3e843878fbbef7a854ec8f8, B is rsprox.com 3501e226db054b27b1dcbb7a6652c65d.
require("./helpers/clean-hook-log.cjs");
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { STAGE, BIT } = require("../plugins/quests/deathtothedorgeshuun/Script.DeathToTheDorgeshuun");

const GUARDS_DEAD = 2283;
/** What a death in the cellar adds to the guards' bits (1, 2 and 4). */
const DIED = 8;
const SHOT = 5998, CLIMB = 828;
const BACK = /^\S+! Thank goodness you're all right!/;
const FOUL = "Saradomin protect me from this foul goblin!";
const BITS = BIT.DUKE | BIT.COMMON | BIT.AERECK | BIT.GOBLIN | BIT.SHOP | BIT.MET_ZANIK | BIT.SUN | BIT.MEETING | BIT.IN_MILL;
let core, N;

before(async () => {
  h.key = "death_to_the_dorgeshuun";
  await h.setup([[3230, 3286], [2000, 5086], [3222, 3218]], { definitions: true });
  core = h.core;
  N = core.NpcIdentifiers;
});
after(() => h.teardown());

const area = (f) => f.player.getPrivateArea();
const at = (f, mobile) => { const tile = area(f).toSource(mobile.getLocation()); return [tile.getX(), tile.getY()]; };
const cast = (f, ...ids) => [...core.World.getNpcs()].filter((npc) => npc?.isRegistered() && npc.__questSceneOwner === f.player && ids.includes(npc.getId()));
const guards = (f) => cast(f, N.GUARD);
const sigmund = (f) => cast(f, N.SIGMUND, N.SIGMUND_2, N.SIGMUND_5)[0];
const zanik = (f) => cast(f, N.ZANIK_10, N.ZANIK_7)[0];
const text = (f) => h.shown(f)?.text ?? "";
const dead = (f) => f.calls.filter(({ name, args }) => name === "sendVarbit" && args[0] === GUARDS_DEAD).at(-1)?.args[1];

/** One tick; what Zanik and Sigmund did in it goes to `f.did` with what the player's tick number was. */
function go(f, count = 1) {
  for (let i = 0; i < count; i++) {
    f.tick++;
    core.World.process();
    for (const npc of [zanik(f), sigmund(f)]) if (npc && !npc.__watched) watch(f, npc);
  }
}
function watch(f, npc) {
  npc.__watched = true;
  const animate = npc.performAnimation.bind(npc), chat = npc.forceChat.bind(npc);
  npc.performAnimation = (animation) => { if (animation) f.did.push([f.tick, npc.getId(), animation.getId()]); return animate(animation); };
  npc.forceChat = (words) => { f.did.push([f.tick, npc.getId(), words]); return chat(words); };
}
function until(f, done, what, limit = 30) {
  for (let i = 0; i < limit; i++) { if (done()) return i; go(f); }
  assert.fail(`${what} within ${limit} ticks; the chat: ${text(f)}`);
}
const send = (f, packet) => f.connection.dispatch([packet]);
const walk = (f, x, y) => { const tile = area(f).sourceTile(x, y, 0); return send(f, { type: "move", worldX: tile.getX(), worldY: tile.getY(), modifierFlags: 0, run: true }); };
const attack = (f, npc) => send(f, { type: "npc_option", index: npc.getIndex(), clickType: 2 });
const goOn = (f) => send(f, { type: "dialogue_continue", widgetId: (f.player.getPacketSender().getChatboxGroupId() << 16) | 5, childIndex: -1 });
function kill(f, npc) { npc.getCombat().addDamage(f.player, npc.getHitpoints()); npc.setHitpoints(0); npc.appendDeath(); until(f, () => !npc.isRegistered(), "his end"); }

// As a death leaves it (the real one is in death-to-the-dorgeshuun-fight-recorded.test.cjs).
function actor(t, { mask = DIED, stage = STAGE.MILL } = {}) {
  const f = h.actor(t, {
    stage, at: [3230, 3285, 0], done: ["the_lost_tribe", "tears_of_guthix"],
    attributes: { "account:onboarded": true, "quest.death_to_the_dorgeshuun.bits": BITS, "death-to-the-dorgeshuun:mill-guards-dead": mask },
  });
  const skills = f.player.getSkillManager();
  for (const skill of [core.Skill.ATTACK, core.Skill.STRENGTH, core.Skill.DEFENCE, core.Skill.HITPOINTS]) skills.setMaxLevels(skill, 90, false).setCurrentLevels(skill, 90, false);
  f.player.getSession().setTurnPacketProcessor(() => f.connection.processTurnPackets());
  f.did = [];
  go(f, 2);
  return f;
}

/** The trapdoor's click, to the tick the player stands in the cellar. */
async function down(f) {
  await send(f, { type: "object_option", id: 15765, x: 3230, y: 3286, clickType: 1 });
  until(f, () => area(f), "the cellar", 8);
}
/** A return, with her line read. */
async function back(t, options) {
  const f = actor(t, options);
  await down(f);
  until(f, () => text(f), "her line", 3);
  await goOn(f);
  go(f, 2);
  assert.equal(text(f), "");
  return f;
}
/** As both players did: along the row to `x`, and no further. */
async function runTo(f, x, y = 5088) {
  await walk(f, x, y);
  until(f, () => String(at(f, f.player)) === String([x, y]), `the run to ${x}, ${y}`);
}


test("the second guard turns back to the player two or three ticks after Zanik's first shot at him (A 7708 to 7711, B 4830 to 4832)", async (t) => {
  const f = await back(t);
  await runTo(f, 2010);
  const shots = () => f.did.filter(([, , what]) => what === SHOT);
  const drawn = () => guards(f).find((npc) => Math.abs(at(f, npc)[0] - 2010) <= 2 && !npc.getCombat().getTarget());
  until(f, () => shots().length, "her first shot");
  go(f);
  const before = shots().length; // she may shoot the second while the first is falling
  kill(f, drawn());
  until(f, () => shots().length > before, "her first shot at the second guard");
  const [shot] = shots()[before];
  if (f.tick === shot) go(f);
  const second = drawn();
  assert.ok(second, "he has turned to her (A 7709, B 4831)");
  // The player strikes back by themselves, and would kill him first now and then.
  until(f, () => { second.setHitpoints(30); return second.getCombat().getTarget() === f.player; }, "his turn back");
  assert.ok(f.tick - shot <= 3, `${f.tick - shot} ticks after the shot; recorded 3 and 2`);
});

test("with the guards dead Zanik goes to Sigmund by herself, and the player need not (B 4898 to 4904)", async (t) => {
  // B: the player stands on (2006, 5088) until 4901. She is beside them, and walks at 4899 and 4900, past them at 4901.
  const f = await back(t);
  await runTo(f, 2006);
  for (let left = 3; left > 0; left--) kill(f, guards(f)[0]);
  const stand = at(f, f.player);
  for (let i = 0; i < 25 && !f.did.some(([, , what]) => what === FOUL); i++) go(f);
  assert.deepEqual(at(f, f.player), stand, "the player has not moved");
  assert.ok(f.did.some(([, , what]) => what === FOUL), `no shot and no prayer in 25 ticks; she stands on ${at(f, zanik(f))}`);
});

test("his prayer against Zanik is heard as area sound 2677 from his tile (A 7752, B 4904, a3ea7b13 2556)", async (t) => {
  const f = await back(t), sender = f.player.getPacketSender(), heard = [];
  await runTo(f, 2006);
  for (const name of ["sendSoundEffect", "sendAreaSound"]) {
    const was = sender[name];
    sender[name] = function (...args) { heard.push([f.tick, name, args[0]]); return was.apply(this, args); };
  }
  for (let left = 3; left > 0; left--) kill(f, guards(f)[0]);
  await runTo(f, 2001, 5086);
  until(f, () => f.did.some(([, , what]) => what === FOUL), "his prayer");
  const [prayed] = f.did.find(([, , what]) => what === FOUL);
  const now = heard.filter(([tick]) => tick === prayed).map(([, name, id]) => `${name} ${id}`);
  assert.ok(now.includes("sendAreaSound 2677"), now.join(", "));
});

// No recording shows this return: it stays as on main (326e97d45c).
test("after a logout with two guards dead the fight opens as on main: Sigmund confronts the player again", async (t) => {
  const f = await back(t, { mask: 0b011 });
  assert.equal(guards(f).length, 1);
  await walk(f, 2003, 5087);
  let said = "";
  for (let i = 0; i < 20 && !said; i++) { go(f); said = text(f); }
  assert.ok(said, "Sigmund says nothing, and the fight is on from the start");
});
