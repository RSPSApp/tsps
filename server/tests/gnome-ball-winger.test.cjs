const assert = require("node:assert/strict");
const { test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const { bossVisit } = require("./helpers/boss-visit.cjs");
const Pitch = require("../plugins/minigames/gnomeball/Pitch.GnomeBall");

async function pass(t) {
  const v = await bossVisit(t, { at: [2390, 3488] });
  const { core, player } = v;
  const npc = core.NPC.create(core.NpcIdentifiers.GNOME_WINGER, new core.Location(2394, 3488, 0));
  core.World.getNpcs().add(npc);
  player.getLocalNpcs().push(npc);
  player.getSession().addFrameTap(() => {});
  t.after(() => {
    Pitch.endSession(player);
    core.World.getNpcs().remove(npc);
  });
  assert.ok(Pitch.beginGame(player));
  v.input(() => v.clickNpc(npc, "Pass-to"));
  v.until(() => !Pitch.isCarrying(player), 4, "pass accepted");
  return { ...v, npc };
}

for (const delay of [0, 4, 8]) {
  for (const interruption of ["weapon", "personal ball", "forced movement", "death", "logout", "leave", "stop"]) {
    test(`winger after ${delay} ticks releases custody on ${interruption}`, async (t) => {
      const { core, player, ticks, PM, npc } = await pass(t);
      ticks(delay);
      const session = Pitch._test.sessions.get(player);
      assert.ok(session.passTask);
      const slot = core.Equipment.WEAPON_SLOT;
      const gear = player.getEquipment();
      if (interruption === "weapon" || interruption === "personal ball") {
        gear.setItem(slot, new core.Item(interruption === "weapon" ? 1277 : 751, 1));
        gear.refreshItems();
        assert.equal(session.passTask, undefined);
        gear.setItem(slot, new core.Item(-1, 0));
        gear.refreshItems();
      } else if (interruption === "forced movement") {
        player.setForceMovement(new core.ForceMovement(player.getLocation().clone(),
          new core.Location(1, 0, 0), 0, 30, 1, 819));
        ticks(1);
        assert.equal(session.passTask, undefined);
        assert.equal(session.ballHolder, undefined);
      } else if (interruption === "death") {
        player.setHitpoints(0);
        player.appendDeath();
      } else if (interruption === "logout") player.onLogout();
      else if (interruption === "leave") player.moveTo(new core.Location(2380, 3488, 0));
      else PM.emitServerShutdown({});
      ticks(12);
      assert.equal(gear.getSlot(slot), -1);
      assert.equal(session.passTask, undefined);
      assert.equal(npc.getId(), core.NpcIdentifiers.GNOME_WINGER);
      if (interruption === "stop") assert.ok(Pitch.beginGame(player));
    });
  }
}
