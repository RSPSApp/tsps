const assert = require("node:assert/strict");

const GROUP = 558; // tutorial_displayname
const button = (childId) => ({ type: "widget_action", widgetId: (GROUP << 16) | childId, groupId: GROUP, childId, buttonNum: 1, slot: -1, itemId: -1 });

/**
 * Takes a new account through the Set display name screen, which comes before the character designer,
 * keeping its login name: `send(message)` dispatches one client message, `ticks(count)` runs game ticks.
 */
module.exports = async function keepLoginName(player, { send, ticks }) {
  assert.equal(player.getInterfaceId(), GROUP, "a new account sets its display name first");
  await send({ type: "dialogue_input", value: player.getUsername() });
  await send(button(18)); // Look up name
  await ticks(3);
  await send(button(19)); // Set name
  await ticks(4);
  assert.notEqual(player.getInterfaceId(), GROUP, "the name is set");
};
