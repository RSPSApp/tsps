// Run after `yarn build`: node --test tests/npc-switched-off-options.test.cjs
// NPC.setEnabledOps switches some of an NPC's menu options off, and the client is told so. The server still carried out a
// click on one of them (a client that shows it, or a packet sent by hand). Real Player, session, packets and NPCs.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const MAN = 3106;
const TALK = 1, ATTACK = 2, PICKPOCKET = 3;
const TILE = [3222, 3218, 0], BESIDE = [3223, 3218, 0], AWAY = [3218, 3218, 0];

before(() => h.setup([[3222, 3218]], { definitions: true }));
after(() => h.teardown());

function scene(t, tile = BESIDE) {
  const f = h.actor(t, { at: TILE });
  const man = h.spawn(f, MAN, tile);
  man.getMovementQueue().setBlockMovement(true);
  assert.deepEqual(man.getCurrentDefinition(f.player).getActions().slice(0, 3), ["Talk-to", "Attack", "Pickpocket"]);
  // A new player is busy at first, and a click then is dropped whatever the option.
  h.ticks(f, 3);
  assert.equal(f.player.busy(), false);
  return { ...f, f, man };
}
const click = (s, clickType) => s.connection.dispatch([{ type: "npc_option", index: s.man.getIndex(), clickType }]);
const target = (s) => s.player.getCombat().getTarget()?.getIndex() ?? null;
const said = (s) => s.f.messages.map((entry) => entry.text).filter((text) => !/new music track/.test(text));
const lastClicked = (s) => s.player.getLastInteractedNpc()?.getIndex() ?? null;

test("a click on Attack is refused while the NPC has it switched off, and taken once it is back", async (t) => {
  const s = scene(t);
  s.man.setEnabledOps(1 << (TALK - 1));
  await click(s, ATTACK);
  h.ticks(s.f, 3);
  assert.equal(target(s), null);
  assert.equal(lastClicked(s), null, "a refused click doesn't get to the NPC");
  s.man.setEnabledOps(0x1f);
  await click(s, ATTACK);
  h.tick(s.f);
  assert.equal(target(s), s.man.getIndex());
});

test("a click on Talk-to is refused while it is switched off; the options left on still work", async (t) => {
  const s = scene(t);
  s.man.setEnabledOps(1 << (ATTACK - 1));
  await click(s, TALK);
  h.ticks(s.f, 5);
  assert.equal(h.shown(s.f), null);
  assert.deepEqual(said(s), [], "refused without a word");
  await click(s, PICKPOCKET);
  h.ticks(s.f, 5);
  assert.deepEqual(said(s), []);
  await click(s, ATTACK);
  h.tick(s.f);
  assert.equal(target(s), s.man.getIndex());
});

test("an NPC with no mask, or with all options on, answers as before", async (t) => {
  const s = scene(t);
  assert.equal(s.man.getEnabledOps(), undefined);
  await h.talk(s.f, s.man, TALK);
  assert.ok(h.shown(s.f), "he talks");
});

test("an option switched off while the player walks up is not done on arrival", async (t) => {
  for (const off of [false, true]) {
    const s = scene(t, AWAY);
    await click(s, TALK);
    h.worldTick(s.f);
    assert.equal(h.shown(s.f), null, "still on the way");
    if (off) s.man.setEnabledOps(0);
    for (let i = 0; i < 12 && !h.shown(s.f); i++) h.worldTick(s.f);
    assert.equal(h.shown(s.f) !== null, !off, off ? "switched off" : "control: he talks");
  }
});

test("the agent's NPC list and option click leave out what is switched off", (t) => {
  const { npcOptions } = require("../plugins/agent/mcp/WorldLists.AgentMcp");
  const { createContext } = require("../plugins/agent/mcp/Context.AgentMcp");
  const s = scene(t);
  const { npcClick } = createContext(h.core, { registerTool() {} });
  assert.equal(npcClick(s.player, s.man, "Attack").clickType, ATTACK);
  s.man.setEnabledOps(1 << (TALK - 1));
  assert.deepEqual(npcOptions(s.player, s.man).filter(Boolean), ["Talk-to"]);
  assert.throws(() => npcClick(s.player, s.man, "Attack"), /NPC has no "Attack" option; options: Talk-to/);
  assert.equal(npcClick(s.player, s.man, "Talk-to").clickType, TALK);
});
