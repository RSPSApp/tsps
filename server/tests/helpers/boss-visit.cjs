// A player fighting a boss in the real, headless world of scenario.cjs, for the Combat Achievement tests:
// clicks go through the packet listeners in the player's own input turn, every tick is a World.process(), and the
// tasks finished are read off the real "combat-achievements:completed" event. Supplied, not played: the account
// (levels, gear, quests), where the player stands (`stand`), their hitpoints between ticks and the boss's.
//
//   const v = await bossVisit(t, { at: [2539, 2216], equipment: ["Abyssal whip"] });
//   v.input(() => v.clickObject(62250, [2538, 2215], "Climb"));
//   v.lethalHit(boss);
//   assert.ok(v.earned.includes("Perfect Mad Angel"));
const assert = require("node:assert/strict");
const path = require("node:path");
const { scenario } = require("./scenario.cjs");

const ROOT = path.resolve(__dirname, "../..");
const LEVELS = Object.fromEntries(["attack", "strength", "defence", "ranged", "magic", "hitpoints", "prayer", "slayer"].map((skill) => [skill, 99]));

async function bossVisit(t, { skills, autoRetaliate = false, ...setup }) {
  const s = await scenario(t, { skills: { ...LEVELS, ...skills }, autoRetaliate, ...setup });
  const { core, player } = s;
  const { PluginManager: PM } = require(path.join(ROOT, "dist/plugins/PluginManager"));
  const { NPCOptionPacketListener } = require(path.join(ROOT, "dist/net/packet/impl/NPCOptionPacketListener"));
  const { ObjectActionPacketListener } = require(path.join(ROOT, "dist/net/packet/impl/ObjectActionPacketListener"));
  // A turn every tick, like a client's player: the world lets an idle bot skip most of its own.
  player.setPlayerBot(false);
  const { EquipPacketListener } = require(path.join(ROOT, "dist/net/packet/impl/EquipPacketListener"));
  const { ItemActionPacketListener } = require(path.join(ROOT, "dist/net/packet/impl/ItemActionPacketListener"));
  /** Tasks finished, in order. */
  const earned = [];
  /** Tasks a boss's rules were met for, each time, whether or not the player already had them. */
  const met = [];
  /** Tasks the player was told they failed. */
  const failed = [];
  const messages = [];
  /** The same messages with the tick each came in. */
  const lines = [];
  const observer = PM.createApi(`BossVisit-${s.username}`);
  observer.onCustomEvent("combat-achievements:completed", (event) => { if (event.player === player) earned.push(event.task.name); });
  observer.onCustomEvent("combat-achievements:complete", (event) => { if (event.player === player) met.push(event.task); });
  observer.onCustomEvent("combat-achievements:failed", (event) => { if (event.player === player) failed.push(event.task); });
  const send = player.sendMessage.bind(player);
  player.sendMessage = (text) => {
    messages.push(String(text));
    lines.push({ tick: core.World.getProcessCycle(), text: String(text).replace(/<[^>]*>/g, "") });
    return send(text);
  };

  /** The clicks waiting for the player's next input turn. */
  let queued = [];
  /** What a click threw: the world logs a player's error and goes on, so the tick below throws it again. */
  let thrown = null;
  player.getSession().setTurnPacketProcessor(() => {
    const now = queued;
    queued = [];
    try {
      for (const action of now) action();
    } catch (error) {
      thrown = error;
    }
  });

  const visit = {
    ...s, PM, earned, met, failed, messages, lines,
    /** One world tick, with `action` (if any) as the player's clicks in it. Hitpoints and prayer are kept up between ticks. */
    tick(action) {
      if (action) queued.push(action);
      core.World.process();
      if (thrown) throw thrown;
      if (visit.survives && player.getHitpoints() > 0) player.setHitpoints(99);
      player.getSkillManager().setCurrentLevel(core.Skill.PRAYER, 99, false);
    },
    /** The kill's own lines since `lines` was last emptied: its count, its duration and the tasks it finished, all in one tick. */
    killLines() {
      const told = lines.filter(({ text }) => /kill count is|^Fight duration|combat task: /.test(text));
      assert.equal(new Set(told.map(({ tick }) => tick)).size, 1, `one tick: ${JSON.stringify(told)}`);
      return told.map(({ text }) => /combat task: (.*) \(/.exec(text)?.[1] ?? text);
    },
    survives: true,
    /** Hitpoints lost since the count was last set, each drop on its own: healing in the same tick hides none. */
    hurt: 0,
    input(action) { visit.tick(action); },
    ticks(count) { for (let i = 0; i < count; i++) visit.tick(); },
    until(test, limit, what) {
      for (let i = 0; i < limit && !test(); i++) visit.tick();
      assert.ok(test(), `${what} (within ${limit} ticks)`);
    },
    clickNpc(npc, option) {
      const actions = npc.getCurrentDefinition(player).getActions();
      const index = actions.findIndex((action) => action?.toLowerCase() === option.toLowerCase()) + 1;
      assert.ok(index > 0, `the NPC has ${option}: ${actions.join(", ")}`);
      new NPCOptionPacketListener().executeOption(player, npc.getIndex(), index);
    },
    clickObject(id, at, option) {
      const definition = core.ObjectDefinition.forPlayer?.(id, player) ?? core.ObjectDefinition.forId(id);
      const index = definition.getInteractions().findIndex((action) => action?.toLowerCase() === option.toLowerCase()) + 1;
      assert.ok(index > 0, `${id} has ${option}`);
      const [x, y] = Array.isArray(at) ? at : [at.getX(), at.getY()];
      new ObjectActionPacketListener().executeAction(player, id, x, y, index, option);
    },
    /** The inventory option (Wield, Drink...) of the first such item in the pack. */
    clickItem(id, option) {
      const slot = player.getInventory().getItems().findIndex((item) => item?.getId() === id);
      assert.ok(slot >= 0, `the pack has ${id}`);
      const index = player.getInventory().getItems()[slot].getDefinition().getInterfaceOptions?.()?.findIndex((action) => action?.toLowerCase() === option.toLowerCase()) ?? 0;
      ItemActionPacketListener.handleAction(player, core.Inventory.INTERFACE_ID, id, slot, Math.max(index, 0) + 1, option);
    },
    /** Remove on each worn item, or on the one with this id. */
    remove(id = null) {
      player.getEquipment().getItems().forEach((item, slot) => {
        if (!(item?.getId() > 0) || (id !== null && item.getId() !== id)) return;
        assert.equal(EquipPacketListener.unequip(player, slot), true, item.getDefinition().getName());
      });
    },
    /** Tiles moved by `stand` since the count was last set. */
    walked: 0,
    /** Stands the player on a tile, as if they had walked there. */
    stand(location) {
      const from = player.getLocation();
      if (from.equals(location)) return;
      visit.walked += Math.max(Math.abs(from.getX() - location.getX()), Math.abs(from.getY() - location.getY()));
      player.moveTo(location);
      player.setNeedsPlacement(false);
    },
    pray(prayer, on) {
      const { PrayerHandler } = core;
      if (PrayerHandler.isActivated(player, prayer) === on) return;
      if (on) PrayerHandler.activatePrayerPrayerId(player, prayer);
      else PrayerHandler.deactivatePrayer(player, prayer);
    },
    /** A lethal hit of the player's, through the hit queue, the killing blow and the death task. */
    lethalHit(npc) {
      core.CombatFactory.addPendingHit(new core.PendingHit(player, npc, core.CombatFactory.RANGED_COMBAT,
        { damage: npc.getHitpoints(), delay: 0, rollAccuracy: false, experience: false }));
    },
  };
  const setHitpoints = player.setHitpoints.bind(player);
  player.setHitpoints = (hitpoints) => {
    visit.hurt += Math.max(0, player.getHitpoints() - hitpoints);
    return setHitpoints(hitpoints);
  };
  return visit;
}

module.exports = { bossVisit };
