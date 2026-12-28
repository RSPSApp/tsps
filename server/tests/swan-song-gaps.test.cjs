// Run after `yarn build`: node --test tests/swan-song-gaps.test.cjs
//
// The Swan Song gaps closed from the Wiki, the transcript page and recording 976020
// (rev 243): fresh monkfish take level 62 Fishing and pay 1 XP (Wiki "Fresh
// monkfish"), Arnold refuses bank/trade/collect and the colony poll booth and
// deposit box refuse during the quest (transcript variants), the Wise Old Man
// casts Saradomin Strike in the sea trolls' battle (Wiki, recording) as the one
// Wise Old Man his player sees, his kills count toward the seven, and he leaves
// (varbit 60, recorded) as his line asking for Herman opens; the Wave emote
// stage direction is performed.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { PluginManager } = require("../dist/plugins/PluginManager");

const [NET, FRESH_MONKFISH] = [303, 7942];
const SPOT = { id: 13477, x: 2311, y: 3696 };
const DEPOSIT_BOX = { id: 29104, x: 2330, y: 3686 };
const POLL_BOOTH = { id: 26813, x: 2329, y: 3693 };
const COINS = 995;
const VARBIT_SWAN_SONG = 2098;
const BLOOD_RUNE = 565;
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
    at: [2312, 3696, 0], stage: 65, done: [],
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
  const before = skills.getExperience(h.core.Skill.FISHING), random = Math.random;
  t.after(() => { Math.random = random; });
  Math.random = () => 0; // the first cast brings something
  h.tick(f);
  click();
  h.ticks(f, 6);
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

test("the colony deposit box and poll booth refuse during the quest, item uses included", async (t) => {
  const f = h.actor(t, { at: [2330, 3688, 0], stage: 65, done: [], items: [COINS] });
  const refused = () => f.messages.filter((m) => m.text.includes("instead of trying to deposit items")).length;
  await h.clickObject(f, DEPOSIT_BOX.id, [DEPOSIT_BOX.x, DEPOSIT_BOX.y]);
  h.ticks(f, 3);
  assert.equal(refused(), 1, JSON.stringify(f.messages));
  await h.dispatch(f, {
    type: "item_on_object", objectId: DEPOSIT_BOX.id, x: DEPOSIT_BOX.x, y: DEPOSIT_BOX.y,
    itemId: COINS, slot: 0, widgetId: 149 << 16,
  });
  h.ticks(f, 3);
  assert.equal(refused(), 2, JSON.stringify(f.messages));
  assert.equal(f.player.getInventory().getAmount(COINS), 1, "nothing was deposited");
  const poll = await h.converse(f, () => h.clickObject(f, POLL_BOOTH.id, [POLL_BOOTH.x, POLL_BOOTH.y]));
  assert.ok(poll.some((line) => line.includes("That thing broken")), poll.join("\n"));
});

/** The battle from login on, the Wise Old Man there; `own` gives the player's own NPCs of an id, those the world has queued too. */
function battle(t, at, attributes = { "quest.swan_song.trolls-left": 7, "quest.swan_song.wom-casts-left": 10 }) {
  const f = h.actor(t, { at, stage: 40, done: [], attributes });
  PluginManager.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  const { World } = h.core;
  const own = (id) => {
    const queue = World.getAddNPCQueue();
    while (queue.length) World.getNpcs().add(queue.shift());
    const found = [...World.getNpcs()].filter((npc) => npc?.getId() === id && npc.getOwner() === f.player);
    for (const npc of found) if (!f.npcs.includes(npc)) f.npcs.push(npc);
    return found;
  };
  if (attributes["quest.swan_song.trolls-left"] > 0) for (let i = 0; i < 5 && !own(WISE_AMBUSH).length; i++) h.tick(f);
  return { f, own };
}
const OPENING = 14; // ticks until the first troll is ashore and the player is free

test("the Wise Old Man casts Saradomin Strike in the sea trolls' battle", (t) => {
  const random = Math.random;
  t.after(() => { Math.random = random; });
  Math.random = () => 0.5; // his strikes land 10 each; stones would land 1
  const { f, own } = battle(t, [2344, 3656, 0]);
  h.ticks(f, OPENING + 6);
  const trolls = own(SEA_TROLL);
  assert.ok(trolls.length > 0, "the battle trolls are back");
  assert.ok(trolls.some((npc) => npc.getHitpoints() < npc.getMaxHitpoints()), "a troll is hurt");
  assert.ok(f.player.getAttribute("quest.swan_song.wom-casts-left") < 10, "casts were spent");
});

test("trolls the Wise Old Man kills alone count toward the seven", (t) => {
  const random = Math.random;
  t.after(() => { Math.random = random; });
  Math.random = () => 0.99; // no splash; each strike lands 45
  const { f, own } = battle(t, [2344, 3656, 0]);
  const left = () => f.player.getAttribute("quest.swan_song.trolls-left");
  for (let i = 0; i < 100 && left() === 7; i++) h.tick(f);
  assert.equal(left(), 6, "his kill counts, with no player killer");
  for (let i = 0; i < 300 && left() > 0; i++) {
    f.player.setAttribute("quest.swan_song.wom-casts-left", 10); // more than his ten would take
    h.tick(f);
    own(SEA_TROLL);
  }
  assert.equal(left(), 0, "his last kill ends the battle");
  const sent = f.calls.filter((c) => c.name === "sendVarbit" && c.args[0] === VARBIT_SWAN_SONG);
  assert.equal(sent.at(-1)?.args[1], 55, JSON.stringify(sent.map((c) => c.args[1])));
});

test("his fight is as recorded: a cast every 5 ticks, splashes cost none, then the message and stones", (t) => {
  // rsprox_transcripts/243/976020.txt: casts 1609, 1614, ...; splash graphic 85; message at 1669; human_throw + 663 from 1674.
  const random = Math.random;
  t.after(() => { Math.random = random; });
  Math.random = () => 0; // a splash
  const { f, own } = battle(t, [2344, 3656, 0], { "quest.swan_song.trolls-left": 7, "quest.swan_song.wom-casts-left": 1 });
  const [wom] = own(WISE_AMBUSH);
  let tick = 0;
  const seen = [];
  const animate = wom.performAnimation.bind(wom);
  wom.performAnimation = (a) => { seen.push({ tick, anim: a.getId() }); return animate(a); };
  const graphic = wom.performGraphic.bind(wom);
  wom.performGraphic = (g) => { seen.push({ tick, gfx: g.getId() }); return graphic(g); };
  const step = (n) => { for (let i = 0; i < n; i++) { tick++; h.tick(f); } };
  const casts = () => f.player.getAttribute("quest.swan_song.wom-casts-left");
  for (let i = 0; i < 20 && !seen.some((s) => s.anim === 811); i++) step(1);
  const first = seen.find((s) => s.anim === 811)?.tick;
  assert.ok(first, JSON.stringify(seen));
  assert.equal(casts(), 1, "a splash costs no cast");
  Math.random = () => 0.99;
  step(5);
  assert.ok(seen.some((s) => s.anim === 811 && s.tick === first + 5), JSON.stringify(seen));
  assert.equal(casts(), 0);
  assert.ok(f.messages.some((m) => m.text === "The Wise Old Man has run out of runes!"), JSON.stringify(f.messages));
  step(5);
  assert.ok(seen.some((s) => s.anim === 385 && s.tick === first + 10), JSON.stringify(seen));
  assert.ok(seen.some((s) => s.gfx === 663 && s.tick === first + 10), JSON.stringify(seen));
});

test("a quick relog in the battle leaves one strike chain: still a cast every 5 ticks (review)", (t) => {
  const random = Math.random;
  t.after(() => { Math.random = random; });
  Math.random = () => 0; // splashes: no cast is spent, so he casts for as long as the test runs
  const { f, own } = battle(t, [2344, 3656, 0]);
  h.ticks(f, 2);
  PluginManager.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  h.ticks(f, 1);
  PluginManager.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  h.ticks(f, 3);
  const [wom] = own(WISE_AMBUSH).filter((npc) => npc.isRegistered());
  assert.ok(wom, "a new Wise Old Man after the login");
  const casts = [];
  const animate = wom.performAnimation.bind(wom);
  let tick = 0;
  wom.performAnimation = (a) => { if (a.getId() === 811) casts.push(tick); return animate(a); };
  for (; tick < 37; tick++) h.tick(f);
  assert.ok(casts.length >= 5 && casts.length <= 6, `about six casts once the battle has opened: ${casts}`);
  for (let i = 1; i < casts.length; i++) assert.equal(casts[i] - casts[i - 1], 5, `5 ticks apart: ${casts}`);
});

test("he takes a rune only while trolls remain", async (t) => {
  const use = (f, npc) => h.dispatch(f, {
    type: "item_on_npc", targetIndex: npc.getIndex(), itemId: BLOOD_RUNE, slot: 0, widgetId: 149 << 16,
  });
  const fighting = battle(t, [2344, 3658, 0], { "quest.swan_song.trolls-left": 7, "quest.swan_song.wom-casts-left": 0 });
  h.ticks(fighting.f, OPENING);
  fighting.f.player.getInventory().add(new h.core.Item(BLOOD_RUNE, 2), false);
  await use(fighting.f, fighting.own(WISE_AMBUSH)[0]);
  h.ticks(fighting.f, 2);
  assert.equal(fighting.f.player.getInventory().getAmount(BLOOD_RUNE), 1);
  assert.equal(fighting.f.player.getAttribute("quest.swan_song.wom-casts-left"), 1);
  const done = battle(t, [2345, 3653, 0], { "quest.swan_song.trolls-left": 0, "quest.swan_song.wom-casts-left": 0 });
  done.f.player.getInventory().add(new h.core.Item(BLOOD_RUNE, 2), false);
  const tunnel = h.spawn(done.f, TUNNEL_WOM, [2345, 3651, 0]);
  await use(done.f, tunnel);
  h.ticks(done.f, 2);
  assert.equal(done.f.player.getInventory().getAmount(BLOOD_RUNE), 2, "kept once the trolls are dead");
  assert.equal(done.f.player.getAttribute("quest.swan_song.wom-casts-left"), 0);
});

test("he does not fight while his player is away from the battle", (t) => {
  const { f, own } = battle(t, [2344, 3656, 0]);
  h.ticks(f, OPENING);
  f.player.moveTo(new h.core.Location(2355, 3670, 0));
  h.ticks(f, 3); // what he had cast lands
  const state = () => [f.player.getAttribute("quest.swan_song.wom-casts-left"), own(SEA_TROLL).map((npc) => npc.getHitpoints())];
  const before = state();
  assert.equal(before[1].length, 3);
  h.ticks(f, 12);
  assert.deepEqual(state(), before);
});

test("a save from before he fought starts him with ten casts; none once the trolls are dead", (t) => {
  const { f, own } = battle(t, [2344, 3656, 0], { "quest.swan_song.trolls-left": 7 });
  assert.equal(f.player.getAttribute("quest.swan_song.wom-casts-left"), 10);
  assert.equal(own(WISE_AMBUSH).length, 1);
  const done = battle(t, [2344, 3656, 0], { "quest.swan_song.trolls-left": 0 });
  assert.equal(done.own(WISE_AMBUSH).length, 0);
});

test("the player sees one Wise Old Man in the battle, and he answers it", async (t) => {
  // On the battle side of the fence, where he stands (recorded); the map's multinpc waits by the tunnel.
  const { f, own } = battle(t, [2344, 3658, 0]);
  h.ticks(f, OPENING);
  const shared = h.spawn(f, TUNNEL_WOM, [2345, 3651, 0]);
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

test("the Wise Old Man goes (60) as his line asking for Herman opens", async (t) => {
  const f = h.actor(t, {
    at: [2345, 3664, 0], stage: 40, done: [],
    attributes: { "quest.swan_song.trolls-left": 0 },
  });
  const sent = () => f.calls.filter((c) => c.name === "sendVarbit" && c.args[0] === VARBIT_SWAN_SONG);
  h.ticks(f, 3);
  assert.equal(h.stage(f), 55);
  assert.ok(h.shown(f)?.text.startsWith("Please go and tell Herman"), JSON.stringify(h.shown(f)));
  assert.equal(sent().at(-1)?.args[1], 60, JSON.stringify(sent().map((c) => c.args[1])));
});

test("the Wave stage direction performs the emote", async (t) => {
  const f = h.actor(t, { at: [2354, 3681, 0], stage: 65, done: [] });
  const herman = h.spawn(f, HERMAN, [2354, 3683, 0]);
  await h.converse(f, () => h.talk(f, herman));
  assert.ok(f.animations.some((a) => a.id === 863), JSON.stringify(f.animations)); // emote_wave
});
