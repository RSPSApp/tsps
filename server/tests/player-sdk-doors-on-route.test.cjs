// A route asks what stands on each blocked tile it comes to. A loc that is no door in any form is passed over without
// working out what this player sees of it, and the doors found are the same. Run after `yarn build`.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");

test("only locs that can be a door are worked out for the player, and the route through a door still names it", async (t) => {
  const { core, sdk, ticks } = await scenario(t, { at: [3222, 3218] });
  const { ObjectDefinition } = core;
  const { forPlayer } = ObjectDefinition;
  const asked = [];
  ObjectDefinition.forPlayer = function counted(id, ...rest) { asked.push(id); return forPlayer.call(this, id, ...rest); };
  t.after(() => { ObjectDefinition.forPlayer = forPlayer; });
  // To the tiles beside each shut door around the castle: some of them are inside.
  sdk.client.read.getPlayer();
  await ticks(2);
  const shut = sdk.client.read.getNearbyLocs({ radius: 40 }).filter((loc) => /door/i.test(loc.name) && loc.options.includes("Open"));
  assert.ok(shut.length > 0, "Lumbridge has shut doors");
  asked.length = 0;
  const doors = [];
  for (const { x, y } of shut) for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const route = sdk.client.queries.findPath(x + dx, y + dy, { exact: true });
    doors.push(...route.waypoints.filter((point) => point.door).flatMap((point) => point.doors));
  }
  const names = (id) => [id, ...(core.CacheDefinitions.getObject(id)?.transforms ?? [])].map((form) => (form >= 0 ? ObjectDefinition.forId(form)?.getName?.() : "") ?? "");
  const pointless = asked.filter((id) => !names(id).some((name) => /door|gate|curtain/i.test(name)));
  assert.equal(pointless.length, 0, `worked out: ${[...new Set(pointless)].slice(0, 5).join(", ")}`);
  assert.ok(doors.length > 0, "some ways in are through a door");
  assert.ok(doors.every((door) => /^open$/i.test(door.option)));
});
