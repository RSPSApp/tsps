const assert = require("node:assert/strict");
const { CacheDefinitions } = require("../../dist/game/cache/CacheDefinitions");

const GROUP = 558; // tutorial_displayname

/** A component's packed id, from the loaded cache's own names: they move between revisions. */
function uid(name) {
  const id = CacheDefinitions.getComponentId(`tutorial_displayname:${name}`);
  assert.equal(id >>> 16, GROUP, `tutorial_displayname:${name} is in the cache`);
  return id;
}

const button = (name) => ({ type: "widget_action", widgetId: uid(name), groupId: GROUP, childId: uid(name) & 0xffff, buttonNum: 1, slot: -1, itemId: -1 });
/** What the client sends for Look up name with a newly typed name (script 4147, then the click); Enter sends the first alone. */
const lookUp = (name) => [{ type: "dialogue_input", value: name }, button("look_up_name")];

/**
 * Takes a new account through the Set display name screen, which comes before the character designer,
 * keeping its login name: `send(message)` dispatches one client message, `ticks(count)` runs game ticks.
 */
async function keepLoginName(player, { send, ticks }) {
  assert.equal(player.getInterfaceId(), GROUP, "a new account sets its display name first");
  for (const message of lookUp(player.getUsername())) await send(message);
  await ticks(3);
  await send(button("set_name"));
  await ticks(4);
  assert.notEqual(player.getInterfaceId(), GROUP, "the name is set");
}

module.exports = Object.assign(keepLoginName, { GROUP, uid, button, lookUp });
