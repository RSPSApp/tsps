// Run after `yarn build`: node --test tests/shadow-of-the-storm-owned.test.cjs
//
// Who hands over a second Silverlight or Demonic tome. The Wiki: Father Reen returns a lost Silverlight; the tome's second copy is
// ours. Neither is lost while it lies in the player's grave.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const X = require("./helpers/shadow-of-the-storm.cjs");
const { h, S, NPC, ROOM, UZER, tick, pack, each, actor, talkTo, speaks } = X;

let core, I;
before(async () => { ({ core, I } = await X.setup()); });
after(() => h.PM.emitServerShutdown({}));

/** Dies for real where they stand, with more valuable things to keep, so that `itemId` goes to the grave. */
function die(f, itemId) {
  for (const kept of [I.TWISTED_BOW, I.SCYTHE_OF_VITUR, I.TUMEKENS_SHADOW]) f.player.getInventory().adds(kept, 1);
  f.player.setHitpoints(0);
  f.player.appendDeath();
  tick(f, 14);
  const stored = { player: f.player, grave: null, office: [] };
  h.PM.emitCustomEvent("gravestones:state", stored);
  return pack(f, itemId) === 0 && (stored.grave?.items ?? []).some((entry) => entry.id === itemId);
}
/** Everything said in a talk that takes the lost sword's or the first option each time. */
async function hear(f) {
  const said = [], taken = [];
  for (let i = 0; i < 60; i++) {
    const line = speaks(f);
    if (!line) { if (!f.player.getDialogueManager().isActive()) break; tick(f); continue; }
    if (line.who !== "menu") { said.push(line.text); await h.continueLine(f); continue; }
    const options = line.text.split("|"), pick = options.find((o) => /Silverlight/.test(o) && !taken.includes(o)) ?? options.find((o) => !taken.includes(o));
    if (!pick) break;
    taken.push(pick);
    await h.choose(f, pick);
  }
  return said;
}

test("Reen gives back no second Silverlight while the first is in the grave, and one when there is none", async () => {
  for (const [name, itemId] of [["plain", I.SILVERLIGHT], ["dyed", I.SILVERLIGHT_2], ["none", 0]]) await each(async (t) => {
    const f = actor(t, { stage: S.GOLEM, at: UZER, items: () => (itemId ? [itemId] : []) });
    if (itemId) assert.ok(die(f, itemId), `control: ${name} in the grave`);
    f.player.moveTo(new core.Location(...UZER));
    tick(f);
    await talkTo(NPC.REEN_UZER)(f);
    await hear(f);
    assert.deepEqual([pack(f, I.SILVERLIGHT), pack(f, I.SILVERLIGHT_2)], [itemId ? 0 : 1, 0], name);
  });
});

test("Matthew hands over no second tome while the first is in the grave or on the ground, and one when there is none", async () => {
  for (const where of ["the grave", "the ground", "nowhere"]) await each(async (t) => {
    const f = actor(t, { stage: S.BOOK, at: where === "the grave" ? UZER : ROOM, items: () => (where === "nowhere" ? [] : [I.DEMONIC_TOME]) });
    if (where === "the grave") {
      assert.ok(die(f, I.DEMONIC_TOME), "control: the tome is in the grave");
      f.player.moveTo(new core.Location(...ROOM));
    } else if (where === "the ground") {
      f.player.getInventory().deleteNumber(I.DEMONIC_TOME, 1);
      core.ItemOnGroundManager.registers(f.player, new core.Item(I.DEMONIC_TOME, 1));
    }
    h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername(), isNewAccount: false });
    tick(f, 2);
    await talkTo("MATTHEW")(f);
    await hear(f);
    assert.equal(pack(f, I.DEMONIC_TOME), where === "nowhere" ? 1 : 0, where);
  });
});
