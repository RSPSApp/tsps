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

/** Makes `amount`, the first `first` ticks after the choice and the next every `ticks`; a walk or a click stops it. */
function repeat(api, player, { amount, first, ticks, makeOne }) {
  const { Skill, Task, TaskManager } = api.core;
  TaskManager.cancelTasks(player.getIndex());
  let left = amount;
  let wait = first;
  TaskManager.submit(new (class extends Task {
    constructor() { super(1, player.getIndex(), false); }
    execute() {
      if (!player.isRegistered() || player.getHitpoints() <= 0) { this.stop(); return; }
      if (--wait > 0) return;
      wait = scheduledTicks(api, player, Skill.FIREMAKING, ticks);
      if (left-- <= 0 || !makeOne() || left <= 0) this.stop();
    }
  })());
}

function attach(api) {
  const { CacheDefinitions, CreationMenu, Item, Skill, WorldDefinition } = api.core;
  const obj = (name) => CacheDefinitions.getObjId(name);

  const makeable = (player, nightshade) => Math.min(
    player.getInventory().getAmount(obj("lovakengj_dynamite_fused")), player.getInventory().getAmount(nightshade));

  function makeOne(player, nightshade) {
    if (makeable(player, nightshade) <= 0) return false;
    player.getInventory().deleteNumber(nightshade, 1).deleteNumber(obj("lovakengj_dynamite_fused"), 1)
      .addItem(new Item(obj("lovakengj_dynamite_poison"), 1));
    return true;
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
      { execute: (_itemId, amount) => repeat(api, player, { amount, first: 1, ticks: TICKS, makeOne: () => makeOne(player, nightshade) }) }, { mode: MENU.mode, maxAmount: most, lastAmount: most }));
  }, { noted: false });
}

module.exports = { MENU, attach, repeat };
