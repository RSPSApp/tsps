// Run after `yarn build`: node --test tests/greegree-attack-native.test.cjs
// Attacking in a greegree's form: "You cannot attack as a monkey." in a text box, the player turned to the target
// (rsprox 237/1157 tick 3253, 243/930086 tick 2259). Real clicks on the real map.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const Greegrees = require("../plugins/items/Greegrees.plugin");

const REFUSAL = "You cannot attack as a monkey.";
const AT = [2771, 2798, 0];
const SPIDER = 5238;
const MESBOX = 115; // ChatType.MESBOX
const KARAMJAN = 4031;

before(async () => {
  h.key = "monkey_madness_i";
  await h.setup([[2771, 2798]], { definitions: true });
});
after(() => h.teardown());

const ticks = (count) => { for (let i = 0; i < count; i++) h.core.World.process(); };

function monkey(t, greegree = KARAMJAN) {
  const f = h.actor(t, { stage: 0, at: AT, done: [], items: [greegree] });
  f.player.getSession().setTurnPacketProcessor(() => f.connection.processTurnPackets());
  h.PM.emitCustomEvent("player:bootstrap-complete", { player: f.player });
  ticks(2);
  if (greegree > 0) {
    f.player.getEquipment().setItem(h.core.Equipment.WEAPON_SLOT, new h.core.Item(greegree, 1));
    h.PM.emitCustomEvent("equipment:changed", { player: f.player });
  }
  ticks(1);
  f.messages.length = 0;
  return f;
}

const facing = (f) => { const at = f.player.getPositionToFace(); return at && [at.getX(), at.getY()]; };
const where = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY(), f.player.getLocation().getZ()];

function refused(f, target) {
  assert.deepEqual([h.shown(f)?.who, h.shown(f)?.text], ["StatementDialogue", REFUSAL]);
  // Only the box's own line in the chat history (type mesbox on live too), no game message.
  assert.deepEqual(f.messages.filter((message) => /attack/i.test(message.text)).map((message) => message.type), [MESBOX]);
  assert.ok(f.player.getCombat().getTarget() == null);
  assert.deepEqual(where(f), AT);
  assert.deepEqual(facing(f), [target.getLocation().getX(), target.getLocation().getY()]);
}

test("every greegree's form gets the box for a click on Attack", async (t) => {
  assert.ok(Greegrees._test.FORMS.size >= 9);
  for (const greegree of Greegrees._test.FORMS.keys()) {
    const f = monkey(t, greegree);
    const spider = h.spawn(f, SPIDER, [2771, 2795, 0]);
    const clickType = spider.getCurrentDefinition(f.player).getActions().indexOf("Attack") + 1;
    await f.connection.dispatch([{ type: "npc_option", index: spider.getIndex(), clickType }]);
    ticks(1);
    refused(f, spider);
    ticks(3);
    assert.deepEqual(where(f), AT);
    // Walking away closes the box, as in both recordings.
    await f.connection.dispatch([{ type: "move", worldX: 2771, worldY: 2800, modifierFlags: 0, run: false }]);
    ticks(1);
    assert.ok(h.shown(f) == null);
    assert.notDeepEqual(where(f), AT);
    h.PM.removeNpc(spider);
  }
});

test("a spell and an attack on a player get it too, and hitting back stays silent", async (t) => {
  const f = monkey(t);
  const spider = h.spawn(f, SPIDER, [2771, 2795, 0]);
  const spell = h.core.CombatSpells.WIND_STRIKE.getSpell();
  f.player.getCombat().castSpellOn(spider, spell);
  ticks(1);
  refused(f, spider);
  assert.ok(f.player.getCombat().getCastSpell() == null);

  const other = monkey(t, -1);
  other.player.moveTo(new h.core.Location(2771, 2796, 0));
  const g = monkey(t);
  g.player.getCombat().attack(other.player);
  ticks(1);
  refused(g, other.player);

  const quiet = monkey(t);
  quiet.player.getCombat().attack(spider, true);
  ticks(1);
  assert.ok(h.shown(quiet) == null);
  assert.ok(quiet.player.getCombat().getTarget() == null);
});
