/**
 * Dynamite(p): one cave nightshade, or one nightshade, on a pot of dynamite at 50 Firemaking, boosts counted, for no
 * XP, one every 2 ticks (Wiki: Dynamite(p); it took three until 23 September 2026). Ours, as no recording or Wiki
 * line shows them: the refusal, and the usual make-how-many menu when there is more than one to make.
 */
const { scheduledTicks } = require("../SkillActions");

const LEVEL = 50;
const TICKS = 2;
const NIGHTSHADES = ["nightshade", "stackable_nightshade"]; // Cave nightshade, Nightshade
const MENU = { title: "How many do you wish to make?", mode: 0 };

function attach(api) {
  const { CacheDefinitions, CreationMenu, Item, Skill, Task, TaskManager, WorldDefinition } = api.core;
  const obj = (name) => CacheDefinitions.getObjId(name);

  const makeable = (player, nightshade) => Math.min(
    player.getInventory().getAmount(obj("lovakengj_dynamite_fused")), player.getInventory().getAmount(nightshade));

  function makeOne(player, nightshade) {
    if (makeable(player, nightshade) <= 0) return false;
    player.getInventory().deleteNumber(nightshade, 1).deleteNumber(obj("lovakengj_dynamite_fused"), 1)
      .addItem(new Item(obj("lovakengj_dynamite_poison"), 1));
    return true;
  }

  /** The first a tick after the choice, the next every 2 ticks; a walk or a click stops it. */
  function start(player, nightshade, amount) {
    TaskManager.cancelTasks(player.getIndex());
    let left = Math.min(amount, makeable(player, nightshade));
    let wait = 1;
    TaskManager.submit(new (class extends Task {
      constructor() { super(1, player.getIndex(), false); }
      execute() {
        if (!player.isRegistered() || player.getHitpoints() <= 0) { this.stop(); return; }
        if (--wait > 0) return;
        wait = scheduledTicks(api, player, Skill.FIREMAKING, TICKS);
        if (left-- <= 0 || !makeOne(player, nightshade) || left <= 0) this.stop();
      }
    })());
  }

  api.onItemOnItem((event) => {
    const { player } = event;
    const pair = [event.usedItemId, event.usedWithItemId];
    const nightshade = NIGHTSHADES.map(obj).find((id) => pair.includes(id));
    if (nightshade === undefined || !pair.includes(obj("lovakengj_dynamite_fused")) || !WorldDefinition.isMembersWorld()) return;
    event.handled = true;
    if (player.getSkillManager().getCurrentLevel(Skill.FIREMAKING) < LEVEL) {
      player.sendMessage(`You need a Firemaking level of ${LEVEL} to make that.`);
      return;
    }
    const most = makeable(player, nightshade);
    if (most <= 1) {
      makeOne(player, nightshade);
      return;
    }
    player.getPacketSender().sendCreationMenu(new CreationMenu(MENU.title, [obj("lovakengj_dynamite_poison")],
      { execute: (_itemId, amount) => start(player, nightshade, amount) }, { mode: MENU.mode, maxAmount: most, lastAmount: most }));
  }, { noted: false });
}

module.exports = { attach };
