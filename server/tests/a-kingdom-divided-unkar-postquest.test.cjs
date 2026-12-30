// Run after `yarn build`: node --test tests/a-kingdom-divided-unkar-postquest.test.cjs
// A Kingdom Divided: after the quest, the jailed Councillor Unkar talks from his cell
// (Transcript:Councillor Unkar, "after-completing-the-a-kingdom-divided-quest") instead of
// the Forsaken Tower post-quest conversation the generic fallback played on main. The
// real prisoner is the jail spawn 11131 at (1434, 9940, 0), which
// resolves to Kubec Unkar (10959) at the completion stage; the test spawns that id at that
// tile and checks the resolved Talk-to form. Before completion (arrest stage 146) he does
// not play the cell talk (control). Real packets, plugins, cache and map; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "a_kingdom_divided";

const JAIL_SPAWN = 11131, KUBEC_UNKAR = 10959, JAIL_TILE = [1434, 9940, 0], STAGE_ARREST = 146, STAGE_COMPLETE = 150;
before(() => h.setup([[1433, 9940]], { definitions: true }));
after(() => h.teardown());

async function talk(t, stage) {
  const f = h.actor(t, { at: [1433, 9940, 0], stage });
  const npc = h.spawn(f, JAIL_SPAWN, JAIL_TILE);
  return { form: npc.getContentId?.(f.player) ?? npc.getId?.(), lines: await h.converse(f, () => h.talk(f, npc)) };
}

test("post-quest jailed Unkar resolves to Kubec Unkar and talks from his cell", async (t) => {
  const { form, lines } = await talk(t, STAGE_COMPLETE);
  assert.equal(form, KUBEC_UNKAR);
  assert.ok(lines.some((line) => line.includes("Human.")), JSON.stringify(lines));
  assert.ok(lines.some((line) => line.includes("How's the cell?")), JSON.stringify(lines));
});

test("control: at the arrest stage Unkar does not play the cell talk", async (t) => {
  const { lines } = await talk(t, STAGE_ARREST);
  assert.ok(!lines.some((line) => line.includes("How's the cell?")), JSON.stringify(lines));
});
