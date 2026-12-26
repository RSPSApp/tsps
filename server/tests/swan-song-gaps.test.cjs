// Run after `yarn build`: node --test tests/swan-song-gaps.test.cjs
//
// The Swan Song gaps closed from the Wiki and the transcript page: fresh
// monkfish take level 62 Fishing and pay 1 XP (Wiki "Fresh monkfish"), Arnold
// refuses bank/trade/collect and the colony poll booth and deposit box refuse
// during the quest (transcript variants), the Wise Old Man casts Saradomin
// Strike in the eight-troll battle (Wiki) as the one Wise Old Man his player
// sees, and leaves (varbit 60, ours) after his transcript line asking for Herman;
// the Wave emote stage direction is performed. No recording plays the quest (936 rev235 has
// it complete at login), so the cutscene camera work stays unimplemented.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { PluginManager } = require("../dist/plugins/PluginManager");

const [NET, FRESH_MONKFISH] = [303, 7942];
const SPOT = { id: 13477, x: 2311, y: 3696 };
const DEPOSIT_BOX = { id: 29104, x: 2330, y: 3686 };
const ARNOLD = 4293;
const HERMAN = 4291;
const SEA_TROLL = 4308;
const WISE_AMBUSH = 4306; // swan_wom_ambush, his fighting actor
const TUNNEL_WOM = 4300; // swan_multioutside, the map's Wise Old Man by the tunnel hole

function mapObject(id, x, y) {
  const object = h.core.MapObjects.get(id, new h.core.Location(x, y, 0), null);
  assert.ok(object, `${id} at ${x},${y}`);
  return { object, objectId: id, location: { x, y, z: 0 } };
}

before(async () => {
  h.key = "swan_song";
  await h.setup([[2344, 3667], [2311, 3683], [2354, 3683]], { definitions: true });
});
after(h.teardown);

test("fresh monkfish need level 62 Fishing and pay 1 XP a catch", (t) => {
  const f = h.actor(t, {
    at: [2311, 3693, 0], stage: 65, done: [],
    attributes: { "quest.swan_song.arnold-met": 1 },
    items: [NET],
  });
  const skills = f.player.getSkillManager();
  const click = () => PluginManager.emitObjectInteraction({
    player: f.player, ...mapObject(SPOT.id, SPOT.x, SPOT.y), clickType: 1, handled: false,
  });
  skills.setMaxLevels(h.core.Skill.FISHING, 61);
  skills.setCurrentLevel(h.core.Skill.FISHING, 61, false);
  click();
  assert.equal(f.player.getInventory().getAmount(FRESH_MONKFISH), 0);
  assert.ok(f.messages.some((m) => m.text.includes("Fishing level of at least 62")), JSON.stringify(f.messages));
  skills.setMaxLevels(h.core.Skill.FISHING, 62);
  skills.setCurrentLevel(h.core.Skill.FISHING, 62, false);
  const before = skills.getExperience(h.core.Skill.FISHING);
  click();
  assert.equal(f.player.getInventory().getAmount(FRESH_MONKFISH), 1);
  assert.equal(skills.getExperience(h.core.Skill.FISHING) - before, 1);
});

test("Arnold refuses bank and trade while the quest runs", async (t) => {
  const f = h.actor(t, { at: [2329, 3690, 0], stage: 65, done: [] });
  const arnold = h.spawn(f, ARNOLD, [2329, 3692, 0]);
  const bank = await h.converse(f, () => h.talk(f, arnold, 4));
  assert.ok(bank.some((line) => line.includes("No way can I send items to bank")), bank.join("\n"));
  const trade = await h.converse(f, () => h.talk(f, arnold, 3));
  assert.ok(trade.some((line) => line.includes("I not have spare stuff to trade")), trade.join("\n"));
});

test("the colony deposit box refuses during the quest", (t) => {
  const f = h.actor(t, { at: [2330, 3688, 0], stage: 65, done: [] });
  PluginManager.emitObjectInteraction({
    player: f.player, ...mapObject(DEPOSIT_BOX.id, DEPOSIT_BOX.x, DEPOSIT_BOX.y), clickType: 1, handled: false,
  });
  h.ticks(f, 3);
  assert.ok(
    f.messages.some((m) => m.text.includes("focus your attention on that instead of trying to deposit")),
    JSON.stringify(f.messages)
  );
});

/** The battle at login, with the world's queued spawns in it; the player's own Wise Old Man and trolls. */
function battle(t, at, attributes = { "quest.swan_song.trolls-left": 8, "quest.swan_song.wom-casts-left": 10 }) {
  const f = h.actor(t, { at, stage: 40, done: [], attributes });
  PluginManager.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  const { World } = h.core;
  const queue = World.getAddNPCQueue();
  while (queue.length) World.getNpcs().add(queue.shift());
  const own = (id) => [...World.getNpcs()].filter((npc) => npc?.getId() === id && npc.getOwner() === f.player);
  for (const npc of [...own(SEA_TROLL), ...own(WISE_AMBUSH)]) if (!f.npcs.includes(npc)) f.npcs.push(npc);
  return { f, own };
}

test("the Wise Old Man casts Saradomin Strike in the eight-troll battle", (t) => {
  const random = Math.random;
  t.after(() => { Math.random = random; });
  Math.random = () => 0.5; // his strikes land 10 each; stones would land 1
  const { f, own } = battle(t, [2344, 3656, 0]);
  h.ticks(f, 12);
  const trolls = own(SEA_TROLL);
  assert.ok(trolls.length > 0, "the battle trolls are back");
  assert.ok(trolls.some((npc) => npc.getHitpoints() < npc.getMaxHitpoints()), "a troll is hurt");
  assert.ok(f.player.getAttribute("quest.swan_song.wom-casts-left") < 10, "casts were spent");
});

test("he does not fight while his player is away from the battle", (t) => {
  const { f, own } = battle(t, [2355, 3670, 0]);
  h.ticks(f, 12);
  assert.equal(f.player.getAttribute("quest.swan_song.wom-casts-left"), 10);
  assert.ok(own(SEA_TROLL).every((npc) => npc.getHitpoints() === npc.getMaxHitpoints()));
});

test("a save from before he fought starts him with ten casts; none once the trolls are dead", (t) => {
  const { f, own } = battle(t, [2344, 3656, 0], { "quest.swan_song.trolls-left": 8 });
  assert.equal(f.player.getAttribute("quest.swan_song.wom-casts-left"), 10);
  assert.equal(own(WISE_AMBUSH).length, 1);
  const done = battle(t, [2344, 3656, 0], { "quest.swan_song.trolls-left": 0 });
  assert.equal(done.own(WISE_AMBUSH).length, 0);
});

test("the player sees one Wise Old Man in the battle, and he answers it", async (t) => {
  // From the tunnel's side of the fence (y 3653), where he stands.
  const { f, own } = battle(t, [2345, 3649, 0]);
  const shared = h.spawn(f, TUNNEL_WOM, [2345, 3651, 0]); // the map's multinpc on the same tile
  const [actor] = own(WISE_AMBUSH);
  assert.ok(actor, "his fighting actor is there");
  assert.equal(shared.canBeObservedBy(f.player), false, "the shared one is hidden from the fighter");
  assert.equal(actor.canBeObservedBy(f.player), true);
  const said = [];
  const forceChat = actor.forceChat.bind(actor);
  actor.forceChat = (text, ...rest) => { said.push(text); return forceChat(text, ...rest); };
  await h.talk(f, actor);
  h.ticks(f, 3);
  // The battle's own line, said over him (or, as here where the harness syncs no NPCs to the client, marked as his
  // in chat); Draynor's standard talk would open a chatbox with "Greetings".
  const line = "First fight, talk later!";
  assert.ok(said.includes(line) || f.messages.some((m) => m.text === `Wise Old Man: ${line}`),
    JSON.stringify({ said, messages: f.messages.slice(-3) }));
  assert.ok(!f.said.some((s) => /Greetings/.test(s.text)), JSON.stringify(f.said));
});

test("the Wise Old Man goes (60) once he has asked for Herman, not before", async (t) => {
  const f = h.actor(t, {
    at: [2345, 3664, 0], stage: 40, done: [],
    attributes: { "quest.swan_song.trolls-left": 0 },
  });
  const sent = () => f.calls.filter((c) => c.name === "sendVarbit" && c.args[0] === 2098);
  h.ticks(f, 3);
  assert.equal(h.stage(f), 55);
  assert.ok(h.shown(f)?.text.startsWith("Please go and tell Herman"), JSON.stringify(h.shown(f)));
  assert.ok(!sent().some((c) => c.args[1] === 60), "still there while he speaks");
  await h.converse(f, async () => {});
  assert.equal(sent().at(-1)?.args[1], 60, JSON.stringify(sent().map((c) => c.args[1])));
});

test("the Wave stage direction performs the emote", async (t) => {
  const f = h.actor(t, { at: [2354, 3681, 0], stage: 65, done: [] });
  const herman = h.spawn(f, HERMAN, [2354, 3683, 0]);
  await h.converse(f, () => h.talk(f, herman));
  assert.ok(f.animations.some((a) => a.id === 863), JSON.stringify(f.animations)); // emote_wave
});
