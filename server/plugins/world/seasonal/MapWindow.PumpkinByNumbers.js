"use strict";

// The picture map's window. Live drew it as interface 889, which today's cache uses for something else, so the parts
// read from the event's own cache are served as a window of ours.
const { createWidgetGroup, FLAG_OP1 } = require("../../interface/widgetGroup");
const { parts } = require("./data/halloween-2024-map.json");
const GROUP_ID = 30224;
/** Where live opened it, beside whatever the player does: they walk and harvest while they read it. */
const FLOATER = (161 << 16) | 18;
const { widgets, uid, add } = createWidgetGroup(GROUP_ID);
for (const { component, parent, ...part } of parts) add(component, parent === undefined ? -1 : uid(parent), { ...part, flags: part.actions ? FLAG_OP1 : 0 });
const CLOSE = uid(parts.find(part => part.actions).component);

function open(player) { player.getPacketSender().sendSubInterface(FLOATER, GROUP_ID, 1); }
function isOpen(player) { return player.getPacketSender().isSubInterfaceOpen(GROUP_ID); }
function close(player) { if (isOpen(player)) player.getPacketSender().closeInterface(GROUP_ID); }
/** onInterfaceActionClick: its close button. */
function click(event) {
  if (event.buttonId !== CLOSE || !isOpen(event.player)) return;
  event.handled = true;
  close(event.player);
}

module.exports = { GROUP_ID, CLOSE, DEFINITION: { groupId: GROUP_ID, widgets }, open, isOpen, close, click };
