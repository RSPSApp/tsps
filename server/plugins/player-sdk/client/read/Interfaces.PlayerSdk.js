"use strict";

// The `read` group. One class per core it is installed on (Install.PlayerSdk.js joins them).
// Topic: Interfaces

const { Messages, cacheDefinitions, readDialogue, track } = require("../../runtime/Sdk.PlayerSdk").shared;

// Installed on PlayerSDK by Sdk.PlayerSdk.js, which holds the class, its state and its shared helpers.
class SdkReadInterfaces {
  /** The open chatbox dialogue: kind, speaker, text and options, or null. */
  getDialog() {
    return readDialogue(this.core, this.player());
  }

  /** The open input prompt (`{ kind: "amount" | "text", title }`) or null. */
  getPrompt() {
    return track(this.player(), this.core.World).prompt;
  }

  /** The open production (make-X) menu: `{ title, items: [{ index, id, name }] }`, or null. */
  getCreationMenu() {
    const menu = track(this.player(), this.core.World).creationMenu; // the CREATION menu the client was sent
    if (!menu || !this.isInterfaceOpen(270)) return null;
    return {
      title: menu.title ?? "",
      items: menu.items.map((id, index) => ({ index, id, name: menu.labels[index] ?? Messages.itemName(this.core, id) })),
    };
  }

  /** Every interface mounted right now, as the packets told the client: `{ groupId, target, targetUid, type }`, target as "group:child". */
  getInterfaces() {
    const { widgets } = track(this.player(), this.core.World);
    const mounted = [...widgets.mounts].map(([groupId, { targetUid, type }]) => ({
      groupId, target: `${targetUid >>> 16}:${targetUid & 0xffff}`, targetUid, type,
    }));
    const opened = [...widgets.opened].map(([groupId]) => ({ groupId, target: "root", targetUid: -1, type: 0 }));
    return [...mounted, ...opened];
  }

  /** Whether an interface group is open. */
  isInterfaceOpen(groupId) {
    const { widgets } = track(this.player(), this.core.World);
    return widgets.mounts.has(groupId) || widgets.opened.has(groupId);
  }

  /** The last text sent to a widget (packed group << 16 | child), or null. */
  getWidgetText(widgetId) {
    return track(this.player(), this.core.World).widgets.text.get(widgetId) ?? null;
  }

  /** The option labels sent for a widget (packed uid), or null. */
  getWidgetActions(widgetId) {
    return track(this.player(), this.core.World).widgets.actions.get(widgetId) ?? null;
  }

  /** What the client was told about a widget's look: colour, model, position, angle, animation, flags, heads. Empty fields are null. */
  getWidgetState(widgetId) {
    const { widgets } = track(this.player(), this.core.World);
    const get = (map) => map.get(widgetId) ?? null;
    return {
      colour: get(widgets.colour), model: get(widgets.model), position: get(widgets.position), angle: get(widgets.angle),
      rotateSpeed: get(widgets.rotateSpeed), animation: get(widgets.animation), flags: get(widgets.flags), npcHead: get(widgets.npcHead),
      playerHead: widgets.playerHead.has(widgetId),
    };
  }

  /** The client scripts the server ran lately: `{ tick, scriptId, args, when }`, newest last. */
  getWidgetScripts() {
    return track(this.player(), this.core.World).widgets.scripts.map((script) => ({ ...script }));
  }

  /** An interface's name in the cache (`bank`), by group id; null when the cache has none. */
  interfaceName(groupId) {
    return cacheDefinitions().getInterfaceName(groupId);
  }

  /** The interface's static layout from the cache: every named component, `{ id, uid, name }`, with the `text` it is drawn with when it has its own. */
  interfaceComponents(groupId) {
    const definitions = cacheDefinitions();
    const looks = definitions.getInterfaceLooks(groupId);
    return [...definitions.getInterfaceComponents(groupId)].map(([id, name]) => ({ id, uid: (groupId << 16) | id, name, ...(looks.get(id)?.text && { text: looks.get(id).text }) }));
  }

  /** `interface:component` for a packed widget uid (`bank:items`), from the cache, or null. */
  componentName(widgetId) {
    return cacheDefinitions().getComponentName(widgetId);
  }

  /** The packed widget uid of `interface:component`, from the cache, or null. */
  componentId(name) {
    return cacheDefinitions().getComponentId(name);
  }

  /** Items shown in a widget (a reward chest, a party list, a shop) or in a numbered inventory. */
  getWidgetItems(widgetIdOrInventoryId) {
    const view = track(this.player(), this.core.World);
    const items = view.widgetItems.get(widgetIdOrInventoryId) ?? view.inventories.get(widgetIdOrInventoryId)?.items ?? [];
    return items.map((item) => ({ ...item, name: Messages.itemName(this.core, item.id) }));
  }

  /** Whether a widget (group << 16 | child) is hidden. */
  isWidgetHidden(widgetId) {
    return track(this.player(), this.core.World).hidden.get(widgetId) === true;
  }
}

module.exports = { Sdk: SdkReadInterfaces };
