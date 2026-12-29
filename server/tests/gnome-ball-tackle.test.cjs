const assert = require("node:assert/strict");
const { test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const { bossVisit } = require("./helpers/boss-visit.cjs");
const Pitch = require("../plugins/minigames/gnomeball/Pitch.GnomeBall");

// https://oldschool.runescape.wiki/w/Gnome_baller#Tackling
for (const [team, id, limit] of [["red", 3151, 201], ["orange", 3147, 221], ["yellow", 3143, 221]]) {
  test(`the Tackle option recovers the ${team} carrier's ball below roll ${limit}`, async (t) => {
    const v = await bossVisit(t, { at: [2396, 3488], skills: { agility: 99 } });
    const { core, player } = v;
    const npc = core.NPC.create(id, new core.Location(2397, 3488, 0));
    core.World.getNpcs().add(npc);
    player.getSession().addFrameTap(() => {});
    player.getLocalNpcs().push(npc);
    t.after(() => {
      Pitch._test.resetRandom();
      Pitch.endSession(player);
      core.World.getNpcs().remove(npc);
    });
    Pitch._test.setRandom(() => 0);
    assert.ok(Pitch.beginGame(player));
    v.until(() => !Pitch.isCarrying(player), 8, "the adjacent opponent stole the ball");
    assert.equal(npc.getId(), id + 1);
    v.ticks(4);
    const tackle = () => v.clickNpc(npc, "Tackle");
    Pitch._test.setRandom(() => limit / 256);
    v.input(tackle);
    v.ticks(3);
    assert.equal(npc.getId(), id + 1);
    assert.equal(Pitch.isCarrying(player), false);
    Pitch._test.setRandom(() => (limit - 1) / 256);
    v.input(tackle);
    v.until(() => Pitch.isCarrying(player), 6, "the player recovered the ball");
    assert.equal(npc.getId(), id);
  });
}
