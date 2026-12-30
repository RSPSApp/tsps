"use strict";

// The `write` group. One class per core it is installed on (Install.PlayerSdk.js joins them).
// Topic: Interact

const { Messages, track } = require("../../runtime/Sdk.PlayerSdk").shared;

// Installed on PlayerSDK by Sdk.PlayerSdk.js, which holds the class, its state and its shared helpers.
class SdkWriteInteract {
  /** Click an option (label or 1-based number) on a map object. */
  sendInteractLoc(x, y, id, option = 1) {
    if (typeof option === "string") {
      // A client sends an option it shows on the object: the form it draws, from the variables it was sent.
      const vars = require("../navigation/Doors.PlayerSdk").clientVars(this.player(), this.core.World, this.core.CacheDefinitions);
      const shown = (this.core.ObjectDefinition.forPlayer(id, vars)?.getInteractions?.() ?? []).filter(Boolean);
      if (shown.length && !shown.some((label) => label.toLowerCase() === option.toLowerCase())) {
        throw new Error(`The object shows no "${option}" option; options: ${shown.join(", ")}`);
      }
    }
    return this.send(Messages.objectOption(id, x, y, option));
  }

  /** Click an option (label or 1-based number) on an NPC by its index. */
  sendInteractNpc(index, option = 1) {
    const npc = require("../mirror/ClientScene.PlayerSdk").clientScene(this.core, this.player()).npcs.find((entry) => entry.index === index); // what the client shows
    if (!npc) throw new Error(`No NPC at index ${index} in view`);
    if (this._widgets().hideNpcOps) throw new Error("The client shows no NPC options now (a cutscene or a scripted scene hides them)");
    if (typeof option === "number") {
      if (option >= 1 && option <= 5 && !require("../mirror/Scene.PlayerSdk").opShown(npc.enabledOps, option - 1)) {
        throw new Error(`The NPC shows no option ${option} now (its enabled options hide it)`);
      }
      return this.send({ type: "npc_option", index, clickType: option });
    }
    const vars = require("../navigation/Doors.PlayerSdk").clientVars(this.player(), this.core.World, this.core.CacheDefinitions);
    const definition = require("../mirror/ClientWorld.PlayerSdk").npcDefinitionFor(this.core, npc.typeId, vars);
    return this.send(Messages.npcOption(this.core, npc, option, definition));
  }

  /** Click Talk-to on an NPC by index. */
  sendTalkToNpc(index) {
    return this.sendInteractNpc(index, "Talk-to");
  }

  /** Click Attack, Trade with, Follow, another option the player menu shows here (Challenge) or a 1-based slot on another player by index. */
  sendInteractPlayer(index, option = "Attack") {
    return this.send(Messages.playerOption(index, option, track(this.player(), this.core.World).playerOptions));
  }

  /** Click Take (or another option) on a ground item. */
  sendPickup(x, y, itemId, option = "Take") {
    if (this._widgets().hideObjOps) throw new Error("The client shows no ground item options now (a cutscene or a scripted scene hides them)");
    return this.send(Messages.groundItemOption(itemId, x, y, option));
  }

  /** Click Examine on an NPC by its type id. */
  sendExamineNpc(id) {
    return this.send(Messages.examineNpc(id));
  }

  /** Click Examine on a map object by its id. */
  sendExamineObject(id) {
    return this.send(Messages.examineObject(id));
  }

  /** Click Examine on a ship by its config id. */
  sendExamineWorldEntity(id) {
    return this.send(Messages.examineWorldEntity(id));
  }

  /** Click an option (1-5) on a world entity (a ship) by index. */
  sendWorldEntityOption(index, clickType = 1) {
    return this.send(Messages.worldEntityOption(index, clickType));
  }

  /** A raw interface trigger: a click on a child (and item) of a widget with the given option number (1-10). */
  sendLocalTrigger(widgetId, childIndex, itemId = -1, opcodeParam = 1, argsData) {
    return this.send(Messages.localTrigger(widgetId, childIndex, itemId, opcodeParam, argsData));
  }
}

module.exports = { Sdk: SdkWriteInteract };
