// Run after `yarn build`: node --test tests/quest-scene-emotes-after-tabs.test.cjs
// A cutscene closes the side tabs and the client drops their click options with them, so the emote tab has to get its
// options back when the tabs are reopened.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

before(() => h.setup([[3222, 3218]], { definitions: true }));
after(() => h.teardown());

test("emotes can be performed again after a cutscene gives the tabs back", async (t) => {
  h.key = "cooks_assistant";
  const f = h.actor(t, { at: [3222, 3218, 0], done: [] });
  h.ticks(f, 2);
  const sender = f.player.getPacketSender(), flags = [], send = sender.sendInterfaceFlagsRange.bind(sender);
  sender.sendInterfaceFlagsRange = (uid, ...rest) => { flags.push(uid >>> 16); return send(uid, ...rest); };
  const scenes = require("../plugins/quests/QuestScenes");
  scenes.createQuestScenes(require("../dist/plugins/PluginManager").PluginManager.createApi("EmotesAfterSceneTest"), {});
  scenes.hideSideTabs(f.player);
  scenes.restoreSideTabs(f.player);
  await Promise.resolve();
  assert.ok(flags.includes(216), `the emote tab's options were not sent again (got ${flags})`);
});

// These are the content entry points that put the ordinary tabs back.
async function watched(t) {
  h.key = "cooks_assistant";
  const f = h.actor(t, { at: [3222, 3218, 0], done: [] });
  h.ticks(f, 2);
  f.packets = [];
  const session = f.player.getSession(), send = session.sendClientPacket.bind(session);
  t.mock.method(session, "sendClientPacket", (packet) => { f.packets.push(packet); return send(packet); });
  await new Promise(resolve => setImmediate(resolve));
  f.packets.length = 0;
  return f;
}
function apiFor(name, overrides = {}) {
  const api = h.PM.createApi(name);
  return new Proxy(api, { get(target, key) {
    if (key in overrides) return overrides[key];
    if (String(key).startsWith("on")) return () => {};
    return target[key];
  } });
}
async function restoreThrough(t, kind) {
  const f = await watched(t), { player } = f;
  if (kind === "trek") {
    const common = require("../plugins/minigames/templetrekking/Common.TempleTrekking");
    common.hideTabs(player); common.restoreTabs(player);
  } else if (kind === "carpet") {
    const data = require("../plugins/world/data/magic-carpets.json");
    const from = data.stations.find(s => s.key === "shantay-pass");
    player.setLocation(new h.core.Location(...from.takeoff, 0));
    player.needsPlacement = false;
    player.getInventory().adds(995, 200);
    let travel;
    require("../plugins/world/MagicCarpets.plugin").register(apiFor("ReopenedCarpetTest", {
      onNpcInteraction: (_name, actions) => { travel = actions.Travel; },
    }));
    travel({ player, npc: { getLocation: () => player.getLocation() } });
    await h.choose(f, "Bedabin camp");
    assert.ok(player.getAttribute("magic-carpets:ride"), "the ride starts: " + JSON.stringify(f.messages));
    for (let i = 0; i < 180 && player.getAttribute("magic-carpets:ride"); i++) h.tick(f);
    assert.ok(!player.getAttribute("magic-carpets:ride"), "the flight must land");
  } else if (kind === "cold-war") {
    const ids = require("../plugins/quests/coldwar/Ids.ColdWar")(h.core);
    const suit = require("../plugins/quests/coldwar/Suit.ColdWar")(apiFor("ReopenedSuitTest"), ids,
      { varbit: (p, id, value) => p.getPacketSender().sendVarbit(id, value) });
    player.getInventory().adds(ids.ITEM.SUIT, 1);
    suit.putOn(player, null); h.ticks(f, 7);
    assert.ok(suit.transformed(player));
    f.packets.length = 0;
    suit.takeOff(player); h.ticks(f, 3);
    assert.ok(!suit.inSuit(player));
  } else if (kind === "catapult") {
    let process;
    require("../plugins/areas/warriors-guild/Catapult.WarriorsGuild")(apiFor("ReopenedCatapultTest", {
      onPlayerProcess: fn => { process = fn; },
    }));
    const guild = require("../plugins/areas/warriors-guild/Common.WarriorsGuild");
    player.moveTo(new h.core.Location(2842, 3545, 1));
    player.getEquipment().setItem(h.core.Equipment.SHIELD_SLOT, new h.core.Item(guild.ITEMS.DEFENSIVE_SHIELD, 1));
    process({ player });
    player.getEquipment().setItem(h.core.Equipment.SHIELD_SLOT, new h.core.Item(-1, 0));
    f.packets.length = 0;
    process({ player });
  } else if (kind === "vale") {
    const scenes = require("../plugins/quests/valetotems/Scenes.ValeTotems")(apiFor("ReopenedValeTest"));
    const definitions = require("../plugins/quests/valetotems/data/scenes.json").scenes;
    scenes.play(player, Object.keys(definitions)[0]); h.ticks(f, 3);
    f.packets.length = 0;
    scenes.end(player, false);
  } else {
    const scenes = require("../plugins/quests/QuestScenes");
    scenes.createQuestScenes(h.PM.createApi("ReopenedSceneTest"));
    player.getPacketSender().sendVarbit(8168, 1);
    scenes.hideSideTabs(player); scenes.restoreSideTabs(player);
  }
  await Promise.resolve();
  return f;
}
function afterMount(f, group, predicate) {
  const at = f.packets.findLastIndex(p => p[0] === 103 && p.readUInt16BE(7) === group);
  assert.ok(at >= 0, "the tab must actually be mounted");
  return f.packets.slice(at + 1).some(predicate);
}
for (const kind of ["trek", "carpet"]) test(kind + " restores inventory options after mounting", async t => {
  const f = await restoreThrough(t, kind);
  assert.ok(afterMount(f, 149, p => p[0] === 109 && p.readUInt32BE(1) === (149 << 16) && p.readUInt16BE(5) === 0 && p.readUInt16BE(7) === 27 && (p.readInt32BE(9) & (1 << 2)) !== 0),
    "the reopened inventory must receive its item option flags");
});
for (const kind of ["trek", "carpet", "vale", "cold-war", "catapult"]) test(kind + " restores emote options after mounting", async t => {
  const f = await restoreThrough(t, kind);
  assert.ok(afterMount(f, 216, p => p[0] === 109 && p.readUInt32BE(1) >>> 16 === 216),
    "the reopened emote tab must receive its options");
  if (kind === "trek") {
    f.animations.length = 0;
    await h.dispatch(f, { type: "widget_action", widgetId: (216 << 16) | 2, slot: 0, buttonNum: 1, opId: 1 });
    assert.ok(f.animations.some(a => a.id === 855), "the emote widget click performs Yes");
  }
});
test("shared scene restores settings sliders and the selected journal", async t => {
  const f = await restoreThrough(t, "shared");
  assert.ok(afterMount(f, 116, p => p[0] === 109 && p.readUInt32BE(1) >>> 16 === 116),
    "the reopened settings tab must receive its slider events");
  assert.ok(afterMount(f, 629, p => p[0] === 103 && p.readUInt32BE(3) >>> 16 === 629 && p.readUInt16BE(7) === 399),
    "the reopened journal must mount its selected page");
});
