// Run after `yarn build`: node --test tests/player-sdk-client-options.test.cjs
//
// A script clicks only what its client shows. An NPC that changes form with a varbit (a multi-NPC) is read and clicked in the
// form the client draws from the variables it was sent, not in its base type's; while the client hides NPC or ground item
// options (HIDE_NPC_OPS / HIDE_OBJ_OPS, in cutscenes) no such click is sent; an NPC option its enabled-ops byte hides and an object
// option the client does not show are refused.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");

const AT = [3222, 3218];

/** A multi-NPC switched by a varbit whose first two forms have different names, from the cache. */
function multiNpc(core) {
  const { CacheDefinitions, NpcDefinition } = core;
  for (let id = 0; id < 15000; id++) {
    const type = CacheDefinitions.getNpc?.(id);
    if (!type?.transforms || type.transformVarbit === -1 || type.transforms.length < 3) continue;
    const [a, b] = type.transforms.map((form) => (form === -1 ? null : NpcDefinition.forId(form)));
    const nameOf = (definition) => definition?.getName?.();
    if (nameOf(a) && nameOf(b) && nameOf(a) !== nameOf(b) && nameOf(a) !== "null" && nameOf(b) !== "null") {
      return { id, varbit: type.transformVarbit, forms: [nameOf(a), nameOf(b)], formIds: type.transforms.slice(0, 2) };
    }
  }
  throw new Error("no multi-NPC with two named forms in the cache");
}

const tick = (core, n = 1) => { for (let i = 0; i < n; i++) core.World.process(); };

test("a multi-NPC is read in the form its varbit gives, as the client draws it", async (t) => {
  const s = await scenario(t, { at: AT });
  s.sdk.client.read.getPlayer(); // the client's mirror starts at its first read: what follows is what it is sent
  const multi = multiNpc(s.core);
  const npc = s.core.PluginManager.spawnNpc({ id: multi.id, x: AT[0] + 2, y: AT[1], z: 0, wanderRadius: 0 }, "ClientOptionsTest");
  t.after(() => npc?.isRegistered?.() && s.core.PluginManager.removeNpc(npc));
  const nameShown = () => s.sdk.client.read.getNearbyNpcs().find((entry) => entry.index === npc.getIndex())?.name;
  // Quest Helper asks for both: the type's id and the shown form's (NPC.getId and NPC.getComposition().getId in RuneLite).
  const helperIds = () => { const seen = s.sdk.client.read.getQuestHelperSnapshot().npcs.find((entry) => entry.index === npc.getIndex()); return [seen.id, seen.transformedId]; };
  s.player.getPacketSender().sendVarbit(multi.varbit, 0);
  tick(s.core, 2);
  assert.equal(nameShown(), multi.forms[0]);
  assert.deepEqual(helperIds(), [multi.id, multi.formIds[0]]);
  s.player.getPacketSender().sendVarbit(multi.varbit, 1);
  tick(s.core);
  assert.equal(nameShown(), multi.forms[1], "the form follows the varbit the client was sent");
  assert.deepEqual(helperIds(), [multi.id, multi.formIds[1]]);
});

test("no NPC or ground item click while the client hides those options", async (t) => {
  const s = await scenario(t, { at: AT });
  s.sdk.client.read.getPlayer(); // the client's mirror starts at its first read: what follows is what it is sent
  const npc = s.core.PluginManager.spawnNpc({ id: 3106, x: AT[0] + 2, y: AT[1], z: 0, wanderRadius: 0 }, "ClientOptionsTest"); // a Man
  t.after(() => npc?.isRegistered?.() && s.core.PluginManager.removeNpc(npc));
  tick(s.core, 2);
  const sender = s.player.getPacketSender();
  sender.sendHideNpcOps(true);
  sender.sendHideObjOps(true);
  assert.throws(() => s.sdk.client.write.interactNpc(npc.getIndex(), "Talk-to"), /shows no NPC options/);
  assert.throws(() => s.sdk.client.write.pickup(AT[0], AT[1], 1511), /shows no ground item options/);
  sender.sendHideNpcOps(false);
  sender.sendHideObjOps(false);
  assert.equal(s.sdk.client.write.interactNpc(npc.getIndex(), "Talk-to").success, true, "shown again, the click goes");
});

test("an NPC's enabled-ops byte hides its options from the script, as the client's menu does (a downed Colosseum swarm)", async (t) => {
  const s = await scenario(t, { at: AT });
  s.sdk.client.read.getPlayer(); // the client's mirror starts at its first read: what follows is what it is sent
  const npc = s.core.PluginManager.spawnNpc({ id: 3106, x: AT[0] + 2, y: AT[1], z: 0, wanderRadius: 0 }, "ClientOptionsTest"); // a Man
  t.after(() => npc?.isRegistered?.() && s.core.PluginManager.removeNpc(npc));
  const attackSlot = s.core.NpcDefinition.forId(3106).getActions().findIndex((action) => action === "Attack");
  assert.ok(attackSlot >= 0 && attackSlot < 5, "a Man has Attack among its five options");
  const shown = () => s.sdk.client.read.getNearbyNpcs().find((entry) => entry.index === npc.getIndex())?.options;
  tick(s.core, 2);
  assert.ok(shown().includes("Attack"), "no byte sent: the type's own options");
  npc.setEnabledOps(0x1f & ~(1 << attackSlot));
  tick(s.core);
  assert.ok(!shown().includes("Attack"), `Attack hidden: ${shown()}`);
  assert.ok(shown().includes("Talk-to"), "the options the byte keeps still show");
  assert.throws(() => s.sdk.client.write.interactNpc(npc.getIndex(), "Attack"), /no "Attack" option/);
  assert.throws(() => s.sdk.client.write.interactNpc(npc.getIndex(), attackSlot + 1), /shows no option/);
  assert.equal(s.sdk.client.write.interactNpc(npc.getIndex(), "Talk-to").success, true, "a shown option still goes");
  npc.setEnabledOps(0x1f);
  tick(s.core);
  assert.ok(shown().includes("Attack"), "enabled again, Attack shows again");
});

test("a travel click on an NPC takes the option's own slot, not its place among the shown options", async (t) => {
  const s = await scenario(t, { at: AT });
  s.sdk.client.read.getPlayer();
  const npc = s.core.PluginManager.spawnNpc({ id: 3106, x: AT[0] + 2, y: AT[1], z: 0, wanderRadius: 0 }, "ClientOptionsTest"); // a Man
  t.after(() => npc?.isRegistered?.() && s.core.PluginManager.removeNpc(npc));
  const actions = s.core.NpcDefinition.forId(3106).getActions();
  const attackSlot = actions.findIndex((action) => action === "Attack");
  const pickpocketSlot = actions.findIndex((action) => action === "Pickpocket");
  assert.ok(attackSlot >= 0 && pickpocketSlot > attackSlot && pickpocketSlot < 5, `a Man has Attack before Pickpocket: ${actions}`);
  npc.setEnabledOps(0x1f & ~(1 << attackSlot));
  tick(s.core, 2);
  const travel = require("../plugins/player-sdk/client/navigation/Travel.PlayerSdk").createTravel(s.core);
  const thing = travel.nearby(s.player, 10).npcs.find((entry) => entry.index === npc.getIndex());
  assert.ok(thing && !thing.options.includes("Attack"), `Attack hidden: ${thing?.options}`);
  assert.equal(travel.clickPacket(s.player, { kind: "npc", thing, option: "Pickpocket" }).clickType, pickpocketSlot + 1,
    "Pickpocket's own slot, not the hidden Attack's");
  assert.throws(() => travel.clickPacket(s.player, { kind: "npc", thing, option: "Attack" }), /no "Attack" option/);
});

test("an object option the client does not show is refused; one it shows is sent", async (t) => {
  const s = await scenario(t, { at: [3205, 3225] }); // by the castle's trees
  s.sdk.client.read.getPlayer();
  tick(s.core, 2);
  const tree = s.sdk.client.read.findNearbyLoc("Tree", { option: "Chop down" });
  assert.ok(tree, "a tree in view");
  assert.throws(() => s.sdk.client.write.interactLoc(tree.x, tree.y, tree.id, "Pick-lock"), /shows no "Pick-lock" option/);
  assert.equal(s.sdk.client.write.interactLoc(tree.x, tree.y, tree.id, "Chop down").success, true);
});

test("a trade request reaches the other player's client as its request line, which a script waits for", async (t) => {
  const asker = await scenario(t, { at: AT, name: "tradeasker" });
  const bot = await scenario(t, { at: [AT[0] + 1, AT[1]], name: "tradebot" });
  asker.sdk.client.read.getPlayer();
  bot.sdk.client.read.getPlayer();
  tick(asker.core, 2);
  // The server's own trade path, as the asker's click runs it.
  asker.player.getTrading().requestTrade(bot.player);
  const lines = bot.sdk.client.read.getChat({ types: ["request"] });
  assert.ok(lines.some((line) => /wishes to trade with you/.test(line.text) && line.from === asker.player.getDisplayName()),
    `the request line, as the client is sent it: ${JSON.stringify(lines)}`);
});

test("a watched bot hears another bot's public chat in view, as a client does (no stress flag)", async (t) => {
  assert.notEqual(process.env.STRESS_TEST_BOT_UPDATES, "1");
  const talker = await scenario(t, { at: AT, name: "chattalker" });
  const hearer = await scenario(t, { at: [AT[0] + 2, AT[1]], name: "chathearer" });
  hearer.sdk.client.read.getPlayer(); // the hearer's client is watched: it is sent what a client in view is
  const run = await talker.run("await sdk.client.actions.waitForTicks(2); sdk.client.write.say('nice weather today'); await sdk.client.actions.waitForTicks(3);", { maxTicks: 20 });
  assert.equal(run.reached, true, run.why);
  const heard = hearer.sdk.client.read.getChat({ types: ["public"] });
  assert.ok(heard.some((line) => /nice weather today/i.test(line.text) && line.from === talker.player.getDisplayName()), JSON.stringify(heard));
});

test("a player with no network address can chat (IP mute check)", async (t) => {
  const s = await scenario(t, { at: AT, name: "noaddress" });
  assert.equal(s.player.getHostAddress?.() ?? undefined, undefined);
  const run = await s.run("await sdk.client.actions.waitForTicks(2); sdk.client.write.say('hello there'); await sdk.client.actions.waitForTicks(3); return sdk.client.read.getChat({ types: ['public'] });", { maxTicks: 20 });
  assert.equal(run.reached, true, run.why);
  assert.ok(run.result.some((line) => /hello there/i.test(line.text)), JSON.stringify(run.result));
});
