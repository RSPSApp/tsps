// What The Great Brain Robbery's tests share, on tests/quest-capture-harness.cjs (`h`).
const MONASTERY_DOOR = { id: 22119, x: 3805, y: 2844 };
const MI_GOR = 547, BARRELCHEST = 600;

module.exports = (h) => {
  const tile = (x, y, z = 0) => new h.core.Location(x, y, z);

  /** An actor at `stage` with the diving gear on: the island's gas knocks out whoever is out in it without. */
  function diver(t, { stage = 0, gear = true, ...options }) {
    const f = h.actor(t, { done: [], ...options });
    if (gear) {
      const { Equipment, Item, ItemIdentifiers } = h.core, worn = f.player.getEquipment();
      worn.setItem(Equipment.HEAD_SLOT, new Item(ItemIdentifiers.FISHBOWL_HELMET, 1));
      worn.setItem(Equipment.CAPE_SLOT, new Item(ItemIdentifiers.DIVING_APPARATUS, 1));
    }
    h.quest().setStage(f.player, stage);
    return f;
  }

  /** The player's own NPC `id`, taken into the world as the server's next tick would. */
  function own(f, id) {
    const { World } = h.core;
    const npc = [...World.getNpcs(), ...World.getAddNPCQueue()].findLast((each) => each?.getId?.() === id && each.getOwner?.() === f.player);
    if (npc && ![...World.getNpcs()].includes(npc)) {
      World.getNpcs().add(npc);
      f.npcs.push(npc);
    }
    npc?.setNeedsPlacement(false);
    return npc;
  }

  /** Clicks the monastery's door, in the player's own copy of it too. */
  async function throughDoor(f) {
    const { id, x, y } = MONASTERY_DOOR;
    const at = f.player.getPrivateArea()?.fromMap(tile(x, y)) ?? tile(x, y);
    await h.dispatch(f, { type: "object_option", id, x: at.getX(), y: at.getY(), clickType: 1 });
    h.ticks(f, 6);
  }

  /** Mi-Gor's talk to its end, in the player's copy: the Barrelchest, as he attacks. */
  async function confront(f) {
    await h.talk(f, own(f, MI_GOR));
    for (let i = 0; i < 80; i++) {
      const boss = own(f, BARRELCHEST);
      if (boss?.getCombat().getTarget() === f.player) return boss;
      if (h.shown(f)) await h.continueLine(f);
      else h.tick(f);
    }
    throw new Error("the Barrelchest never attacked");
  }

  return { diver, own, throughDoor, confront, tile };
};
