import { ObjectDefinition } from "../../../game/definition/ObjectDefinition";
import { ItemOnGroundManager } from "../../../game/entity/impl/grounditem/ItemOnGroundManager";
import { MapObjects } from "../../../game/entity/impl/object/MapObjects";
import { World } from "../../../game/World";
import { Location } from "../../../game/model/Location";
import { PluginManager } from "../../../plugins/PluginManager";
import { ChatType } from "../../protocol/ClientProtocol";

export class UseItemPacketListener {
  /** Plugins can veto any item-on-X use (e.g. members items on a free-to-play world). */
  private static canUse(player: any, ...itemIds: number[]): boolean {
    return itemIds.every((itemId) => PluginManager.emitCanUseItem(player, itemId, "use") !== false);
  }

  /**
   * `player:item-used` { player, object } or { player, npc }: the use passed every check and runs now, whether or not a
   * plugin has an answer for it. A repeating action held outside the task keys can end on it.
   */
  private static used(player: any, target: { object: any } | { npc: any }): void {
    PluginManager.emitCustomEvent("player:item-used", { player, ...target });
  }

  /** Whether the slot still has the very item that was used. One just like it, moved there on the way, doesn't count. */
  private static stillHeld(player: any, slot: number, item: any, itemId: number): boolean {
    return player.getInventory().getItems()[slot] === item && item.getId() === itemId && item.getAmount() > 0;
  }

  /**
   * No plugin took an item used on an NPC, a player or a floor item. Live sends this line on the engine channel, and for
   * a few NPCs on the game's (plugins/npcs/NothingInteresting.plugin.js).
   */
  private static nothingInteresting(player: any): void {
    player.getPacketSender().sendTypedMessage(ChatType.ENGINE, "Nothing interesting happens.");
  }

  /**
   * The ids are what the client saw in the two slots. When either slot holds something else by the time the click is
   * handled (the item was used up or moved in between), the click is dropped, as an item on an object is.
   */
  public static itemOnItem(
    player: any,
    usedItemSlot: number,
    usedWithSlot: number,
    usedItemId?: number,
    usedWithItemId?: number
  ): void {
    if (
      usedWithSlot < 0 ||
      usedItemSlot < 0 ||
      usedItemSlot >= player.getInventory().capacity() ||
      usedWithSlot >= player.getInventory().capacity()
    ) {
      return;
    }

    const usedItem = player.getInventory().getItems()[usedItemSlot];
    const usedWithItem = player.getInventory().getItems()[usedWithSlot];
    // An item used on its own slot is dropped by live, chop and all (rsprox local 1000464, tick 474).
    if (usedItemSlot === usedWithSlot) return;
    if (!(usedItem?.getId() >= 0) || !(usedWithItem?.getId() >= 0)) return;
    if (usedItemId !== undefined && usedItem.getId() !== usedItemId) return;
    if (usedWithItemId !== undefined && usedWithItem.getId() !== usedWithItemId) return;
    if (!this.canUse(player, usedItem.getId(), usedWithItem.getId())) return;

    // Using one inventory item on another is an inventory item interaction, so it is a hard
    // interruption like the item options (osrs-docs: Entity Interactions - Interruptions): a chop,
    // a fishing spot or a queued walk-to ends before the use starts its own action (rsprox
    // captures: local 1000464 ticks 1057, 1278, 7250, logs used on a banker's note mid-chop, no
    // log follows and the player clicks the tree again; 83, 86, 89, a knife on logs mid-chop).
    player.clearPendingAction?.();

    const handled = PluginManager.emitItemOnItem({
      player,
      usedItem,
      usedItemId: usedItem.getId(),
      usedItemSlot,
      usedWithItem,
      usedWithItemId: usedWithItem.getId(),
      usedWithItemSlot: usedWithSlot,
      handled: false,
    });

    // rsprox 269 tick 7952, 543 tick 1056, 712 tick 2117, 2783 tick 172, 3342 tick 4024.
    if (!handled) player.sendMessage("Nothing interesting happens.");
  }

  public static itemOnObject(
    player: any,
    interfaceType: number,
    objectId: number,
    itemId: number,
    itemSlot: number,
    objectX: number,
    objectY: number
  ): void {
    if (itemSlot < 0 || itemSlot >= player.getInventory().capacity()) {
      return;
    }

    const item = player.getInventory().getItems()[itemSlot];
    if (!item || item.getId() !== itemId || !this.canUse(player, itemId)) {
      return;
    }

    const objectLocation = new Location(objectX, objectY, player.getLocation().getZ());
    const object = MapObjects.getPrivateArea(player, objectId, objectLocation);
    if (!object) {
      return;
    }

    const pendingAction: { execute(): void } = { execute: () => useItem() };
    const useItem = () => {
      // The click only starts the walk. A trade that opened, a teleport or a death on the way ends
      // the use, as busy() refuses an object's own option (ObjectActionPacketListener).
      if (player.busy()) return;
      if (!MapObjects.stillStands(player, objectId, objectLocation, object)) return;
      // The item was checked at the click; dropped, banked or moved during the walk, the use is gone.
      if (player.getInventory().getItems()[itemSlot]?.getId() !== itemId) return;
      player.getMovementQueue().reset();
      player.getMovementQueue().walkToReset();
      player.setPositionToFace(object.getLocation());
      this.used(player, { object });

      const handled = PluginManager.emitItemOnObject({
        player,
        object,
        definition: ObjectDefinition.forPlayer(object.getId(), player) ?? undefined,
        objectId: object.getId(),
        item,
        itemId,
        itemSlot,
        interfaceType,
        location: {
          x: object.getLocation().getX(),
          y: object.getLocation().getY(),
          z: object.getLocation().getZ(),
        },
        handled: false,
        action: pendingAction,
      });

      if (!handled) {
        player.sendMessage("Nothing interesting happens.");
      }
    };

    player.getMovementQueue().walkToObject(object, pendingAction, 0, itemId);
  }

  public static itemOnGroundItem(player: any, inventoryItemId: number, groundItemId: number, x: number, y: number, inventorySlot?: number): void {
    if (!player.getInventory().contains(inventoryItemId)) {
      return;
    }

    const slot = Number.isInteger(inventorySlot)
      ? inventorySlot!
      : player.getInventory().getItems().findIndex((it: any) => it?.getId() === inventoryItemId);
    const inventoryItem = player.getInventory().getItems()[slot];
    if (!inventoryItem || inventoryItem.getId() !== inventoryItemId || !this.canUse(player, inventoryItemId)) {
      return;
    }

    const position = new Location(x, y, player.getLocation().getZ());
    const floorItem = ItemOnGroundManager.getVisibleGroundItem(player, groundItemId, position);
    if (!floorItem) return;
    player.getSkillManager().stopSkillable();

    player.getMovementQueue().walkToGroundItem(position, () => {
      // As for an object: a trade or another window that opened on the way ends the use.
      if (player.busy()) return;
      // Either item can be gone by now: used up, moved, or taken by somebody else. No other one on the tile takes its place.
      if (!this.stillHeld(player, slot, inventoryItem, inventoryItemId) || !ItemOnGroundManager.canSee(player, floorItem)) return;
      player.setPositionToFace(position);
      const handled = PluginManager.emitItemOnGroundItem({
        player,
        inventoryItem,
        inventoryItemId,
        groundItem: floorItem,
        groundItemId,
        location: { x, y, z: position.getZ() },
        handled: false,
      });
      // rsprox.com 2a829bf8edd8456d8be2fd037d3ea0a7 ticks 10492-10493 (revision 242, normal world 368).
      if (!handled) this.nothingInteresting(player);
    });
  }

  public static itemOnPlayer(player: any, interfaceId: number, targetIndex: number, itemId: number, slot: number): void {
    if (slot < 0 || slot >= player.getInventory().capacity()) {
      return;
    }

    const target = World.getPlayers().get(targetIndex);
    if (!target) {
      return;
    }

    const item = player.getInventory().getItems()[slot];
    if (!item || item.getId() !== itemId || !this.canUse(player, itemId)) {
      return;
    }

    player.getMovementQueue().walkToEntity(target, () => {
      // As for an object: a trade, a teleport or a death on the way ends the use.
      if (player.busy()) return;
      // The use stops when the item is no longer in its slot.
      if (!this.stillHeld(player, slot, item, itemId)) return;
      player.setPositionToFace(target.getLocation());
      const handled = PluginManager.emitItemOnPlayer({
        player,
        target,
        targetIndex,
        interfaceId,
        item,
        itemId,
        slot,
        handled: false,
      });
      // rsprox.com 04d3b813fcad449aaa8d0dda5b20a015 tick 806 (revision 241, normal world 305).
      if (!handled) this.nothingInteresting(player);
    });
  }

  public static itemOnNpc(player: any, interfaceId: number, targetIndex: number, itemId: number, slot: number): void {
    if (slot < 0 || slot >= player.getInventory().capacity()) {
      return;
    }
    const target = World.getNpcs().get(targetIndex);
    const item = player.getInventory().getItems()[slot];
    if (!target || !target.canBeObservedBy(player) || !item || item.getId() !== itemId || !this.canUse(player, itemId)) {
      return;
    }
    const definition = target.getCurrentDefinition(player);
    // Item use has no option click, so clickType 0 marks item routes for onNpcRoute
    // handlers. Every such handler sees these (Death's desk, graves); like the NPC
    // options they already extend, item use is the same physical reach, so a handler
    // that extends range applies to both.
    const routeEvent = {
      player,
      npc: target,
      definition,
      npcId: target.getContentId(player),
      npcIndex: targetIndex,
      clickType: 0,
      itemId,
      location: {
        x: target.getLocation().getX(),
        y: target.getLocation().getY(),
        z: target.getLocation().getZ(),
      },
      handled: false,
      range: 1,
      ignoreProjectileClip: false,
    };
    PluginManager.emitNpcRoute(routeEvent);
    // Item use can target an NPC occupying the player's tile; route geometry governs approach.
    player.getMovementQueue().walkToEntity(target, () => {
      // As for an object: a trade, a teleport or a death on the way ends the use.
      if (player.busy()) return;
      // Inventory rearrangement and NPC removal can happen while walking to the target.
      if (!this.stillHeld(player, slot, item, itemId) ||
          World.getNpcs().get(targetIndex) !== target || !target.canBeObservedBy(player)) return;
      player.setPositionToFace(target.getLocation());
      this.used(player, { npc: target });
      const handled = PluginManager.emitItemOnNpc({
        player,
        target,
        definition: target.getCurrentDefinition(player),
        npcId: target.getContentId(player),
        targetIndex,
        interfaceId,
        item,
        itemId,
        slot,
        handled: false,
      });
      // rsprox 1637 tick 4405; Leagues V: 90 tick 3707, 102 tick 3187, 1846 tick 7427, 1885 tick 1639.
      if (!handled) this.nothingInteresting(player);
    }, routeEvent.range, routeEvent.ignoreProjectileClip === true, true);
  }

  public static spellOnObject(
    player: any,
    objectId: number,
    x: number,
    y: number,
    spellWidget: number,
    spellChild: number,
    spellItemId: number,
    spellId: number,
  ): void {
    const location = new Location(x, y, player.getLocation().getZ());
    const object = MapObjects.getPrivateArea(player, objectId, location);
    if (!object) {
      return;
    }
    player.getMovementQueue().walkToObject(object, {
      execute: () => {
        // As for an item: a trade, a teleport or a death on the way ends the cast.
        if (player.busy()) return;
        if (!MapObjects.stillStands(player, objectId, location, object)) return;
        player.getMovementQueue().reset();
        player.getMovementQueue().walkToReset();
        player.setPositionToFace(object.getLocation());
        PluginManager.emitSpellOnObject({
          player,
          object,
          objectId,
          spellWidget,
          spellChild,
          spellItemId,
          spellId,
          location: {
            x: object.getLocation().getX(),
            y: object.getLocation().getY(),
            z: object.getLocation().getZ(),
          },
          handled: false,
        });
      },
    });
  }

}
