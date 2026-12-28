// Run after `yarn build`: node --test tests/in-aid-of-the-myreque-recorded.test.cjs
//
// In Aid of the Myreque as public recordings show it (docs/quests/in-aid-of-the-myreque/README.md lists them; ticks are
// rsprox.com f46dc501's unless another is named). Real players, packets, maps and every plugin.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { h, setup, actor, at, varbit, held, send, widget, answer, STAGE, VARBIT } = require("./helpers/in-aid-of-the-myreque-interrupts.cjs");

let I;
before(async () => {
  await setup();
  I = h.core.ItemIdentifiers;
});
after(h.teardown);

const TITHE_OVER = { [VARBIT.BLOOD_TITHE]: 3 };
const slotOf = (f, id) => f.player.getInventory().getItems().findIndex((item) => item?.getId() === id);
const useOn = (f, itemId, objectId, x, y) => send(f, { type: "item_on_object", itemId, slot: slotOf(f, itemId), widgetId: 149 << 16, objectId, x, y });
const own = (f, id) => [...h.core.World.getNpcs()].filter((npc) => npc?.isRegistered?.() && npc.getOwner?.() === f.player && npc.getId() === id);
const sounds = (f) => f.calls.filter(({ name }) => name === "sendSound").map(({ args }) => args[0]);
const said = (f) => f.messages.map((message) => message.text ?? message);
async function until(f, done, what, limit = 40) {
  for (let i = 0; i < limit && !done(); i++) h.tick(f);
  assert.ok(done(), `${what}: ${h.shown(f)?.text}`);
}
async function talk(f, id) {
  const here = f.player.getLocation();
  const npc = h.spawn(f, id, [here.getX() + 1, here.getY(), here.getZ()]);
  npc.getMovementQueue().setBlockMovement?.(true);
  await h.talk(f, npc);
}
/** Continues lines until a menu or the end of the talk. */
async function toMenu(f) {
  for (let i = 0; i < 20 && h.shown(f) && h.shown(f).who !== "menu"; i++) await h.continueLine(f);
  return h.shown(f)?.text.split("|") ?? null;
}

test("start: the quest's message comes with Veliaf's line and 20 (t2609, 2bfb1300 t4066, 529de720 t3290, 00f9e47a t1653)", async (t) => {
  const started = (f) => said(f).filter((text) => text.startsWith("You've started a new quest"));
  const f = actor(t, { stage: 0, at: [3512, 9841, 0] });
  await talk(f, 9620);
  await toMenu(f);
  await h.choose(f, "Yes.");
  while (!h.shown(f).text.startsWith("Exactly. Head down to Burgh de Rott")) {
    assert.deepEqual([h.stage(f), started(f)], [0, []]);
    await h.continueLine(f);
  }
  assert.equal(h.stage(f), STAGE.STARTED);
  assert.deepEqual(started(f).map((text) => text.replace(/<[^>]*>|@\w+@/g, "")), ["You've started a new quest: In Aid of the Myreque"]);
  while (h.shown(f)) await h.continueLine(f);
  await talk(f, 9620);
  while (h.shown(f)) await h.continueLine(f);
  assert.equal(started(f).length, 1, "once");
});

test("let-in: the first way through the gate after the food is 50 and the townspeople's box (t2788, 2bfb1300 t4250)", async (t) => {
  const f = actor(t, { stage: 40, at: [3484, 3244, 0] });
  await send(f, { type: "object_option", id: 12816, x: 3485, y: 3244, clickType: 1 });
  await until(f, () => h.shown(f), "the box");
  assert.equal(h.shown(f).text, "The townspeople allow you to enter, curious as to what you put in the chest.");
  assert.equal(h.stage(f), STAGE.LET_IN);
  h.ticks(f, 6);
  assert.ok(at(f)[1] < 3244, `through the gate: ${at(f)}`);
});

test("bucket: a bucket used on the pile empties alone, in its slot (t3628-3669)", async (t) => {
  const f = actor(t, { stage: 70, at: [3489, 3226, 0], items: [I.BUCKET_OF_RUBBLE_5, I.BUCKET_OF_RUBBLE_3] });
  const slot = slotOf(f, I.BUCKET_OF_RUBBLE_5);
  await useOn(f, I.BUCKET_OF_RUBBLE_5, 12749, 3489, 3227);
  await until(f, () => held(f, I.BUCKET) > 0, "emptied");
  assert.equal(f.player.getInventory().getItems()[slot].getId(), I.BUCKET);
  assert.equal(held(f, I.BUCKET_OF_RUBBLE_3), 1, "the other one keeps its rubble");
  assert.ok(said(f).includes("You empty the bucket of rubble."), said(f).join("|"));
});

test("keyhole: its box asks to insert the key; Yes unlocks the trapdoor with its click (t7954-7969)", async (t) => {
  const f = actor(t, { stage: 350, at: [3442, 9898, 0], items: [I.TEMPLE_LIBRARY_KEY] });
  await h.clickObject(f, 12765, [3443, 9898]);
  assert.equal(h.shown(f).text, "You inspect the panel. It looks like there's some sort of keyhole in it.");
  await h.continueLine(f);
  assert.deepEqual([h.shown(f).title, h.shown(f).text], ["Insert the library key?", "Yes.|No."]);
  await h.choose(f, "Yes.");
  assert.equal(varbit(f, VARBIT.TEMPLE_TRAPDOOR), 1);
  assert.equal(h.shown(f).text, "You use the library key in the keyhole and you hear a click to the left of you.");
  assert.ok(sounds(f).includes(2419));
  assert.equal(held(f, I.TEMPLE_LIBRARY_KEY), 1);

  const without = actor(t, { stage: 350, at: [3442, 9898, 0] });
  await h.clickObject(without, 12765, [3443, 9898]);
  await h.continueLine(without);
  assert.equal(h.shown(without), null, "nothing to insert");
});

async function mapFor(t) {
  const f = actor(t, { stage: 310, at: [3512, 9842, 0], vars: TITHE_OVER });
  await talk(f, 9630);
  while (!/lead the way/.test(h.shown(f)?.text ?? "")) await h.continueLine(f);
  return f;
}

test("route 1: through Canifis, on its own ground, with two level 75 juvinates (t7208-7350)", async (t) => {
  const f = await mapFor(t);
  await h.continueLine(f);
  await send(f, widget(53, 23));
  await send(f, widget(53, 38));
  h.tick(f);
  assert.ok(said(f).includes("You decide to take the route through Canifis."), said(f).join("|"));
  await until(f, () => own(f, 4442).length === 2, "the ambush");
  assert.equal(varbit(f, VARBIT.ROUTE_TAKEN), 0);
  const [ivan] = own(f, 4441), here = f.player.getLocation();
  assert.deepEqual([ivan.getLocation().getX() - here.getX(), ivan.getLocation().getY() - here.getY()], [0, -1]);
  h.ticks(f, 3);
  for (const juvinate of own(f, 4442)) { juvinate.setHitpoints(0); juvinate.appendDeath(); }
  await until(f, () => h.shown(f)?.text === "You manage to slay the last of the vampyre juvinates and continue on your journey.", "won");
  h.ticks(f, 6);
  assert.ok(h.shown(f), "the box waits for its continue (t7332-7335)");
  const from = f.calls.length;
  await send(f, answer(f));
  let map = 0, icons = 0, there = 0;
  for (let tick = 1; tick < 20 && !there; tick++) {
    h.tick(f);
    const calls = f.calls.slice(from);
    if (!map && calls.some(({ name, args }) => name === "sendInterface" && args[0] === 53)) map = tick;
    if (!icons && calls.some(({ name, args }) => name === "sendInterfaceAnimation" && args[1] === 3560)) icons = tick;
    if (at(f)[0] === 3432 && at(f)[1] === 3484) there = tick;
  }
  assert.deepEqual([icons - map, there - icons], [3, 6], "t7336, t7339, t7345");
  await until(f, () => /^Many thanks for bringing me/.test(h.shown(f)?.text ?? ""), "his thanks");
  assert.equal(h.stage(f), 310);
  await send(f, { type: "interface_close" });
  h.tick(f);
  assert.deepEqual([h.stage(f), varbit(f, VARBIT.HIDEOUT_NPCS)], [315, 1], "delivered as it closes (t7350)");
});

test("mackerel: Aurel's request names them as live does and notes the choice; leaving before the crate draws it again (2bfb1300 t5498, Wiki)", async (t) => {
  const asked = new Set();
  for (let i = 0; i < 40 && asked.size < 2; i++) {
    const f = actor(t, { stage: 160, at: [3516, 3241, 0] });
    for (let again = 0; again < 3; again++) {
      await talk(f, 4445);
      await toMenu(f);
      await h.choose(f, "What should I do now?");
      for (let n = 0; n < 5 && !/^I need 3/.test(h.shown(f)?.text ?? ""); n++) await h.continueLine(f);
      const { text } = h.shown(f), mackerel = text === "I need 3 tinderboxes, 10 mackerel and 10 bronze axes.";
      assert.ok(mackerel || text === "I need 3 tinderboxes, 10 snails of any type and 10 bronze axes.", text);
      assert.equal(varbit(f, VARBIT.MACKEREL_ASKED), mackerel ? 1 : 0);
      asked.add(`${i}:${text}`);
      await send(f, { type: "interface_close" });
      h.ticks(f, 2);
      assert.equal(h.stage(f), 160);
    }
    if ([...asked].filter((entry) => entry.startsWith(`${i}:`)).length === 2) return;
    asked.clear();
  }
  assert.fail("one player is never asked for the other food");
});

test("menus: the town's goodbyes, the greetings about the chest and the answers that go back (t2759-5039)", async (t) => {
  const gate = actor(t, { stage: 20, at: [3484, 3246, 0] });
  await talk(gate, 4454);
  assert.equal((await toMenu(gate)).at(-1), "Okay, goodbye.");
  await h.choose(gate, "Okay, goodbye.");
  assert.equal(h.shown(gate).text, "Okay, goodbye.");

  const greetings = new Set();
  for (let i = 0; i < 60 && greetings.size < 3; i++) {
    const f = actor(t, { stage: 50, at: [3484, 3242, 0] });
    await talk(f, 4468);
    greetings.add(h.shown(f).text);
    await h.continueLine(f);
    assert.equal(h.shown(f).who, "menu", "straight to the menu");
    assert.equal(h.shown(f).text.split("|").at(-1), "I'd best be off.");
  }
  assert.deepEqual([...greetings].sort(), [
    "Hey, we're all wondering what you put in that chest...",
    "Hey, what did you put in that chest? Is it something tasty, like a nice cooked snail? Or perhaps a well matured piece of cheese with some fresh bread? Ohhh, I bet it's dead tasty...",
    "It's really good of you to put something in that chest for us!",
  ]);

  const furnace = actor(t, { stage: 200, at: [3484, 3242, 0] });
  await talk(furnace, 4468);
  await toMenu(furnace);
  await h.choose(furnace, "What should I do now?");
  const back = await toMenu(furnace);
  assert.ok(back?.includes("What do you do here?"), JSON.stringify(back));
  assert.equal(back.at(-1), "I'd best be off.");

  const store = actor(t, { stage: 110, at: [3516, 3241, 0] });
  await talk(store, 4445);
  await toMenu(store);
  await h.choose(store, "I'd like to help fix up the town.");
  const rest = await toMenu(store);
  assert.ok(rest.length > 1 && !rest.includes("I'd like to help fix up the town.") && !rest.includes("What should I do now?"), JSON.stringify(rest));
});

test("map: the route map opens on the tick Ivan's last line closes (t7202)", async (t) => {
  const f = await mapFor(t);
  await send(f, answer(f));
  assert.equal(f.player.getInterfaceId(), 53, "with the continue, not a tick later");
  assert.equal(f.player.getPacketSender().getChatboxGroupId(), -1);
});

/** Every tile with a heap in the five recordings of the cellar (x: the y of its heaps). */
const RUBBLE_SEEN = new Set(Object.entries({
  3494: [9624, 9625, 9626, 9627, 9628], 3495: [9622, 9623, 9624, 9625, 9626], 3496: [9622, 9623, 9624, 9625],
  3497: [9622, 9623, 9624, 9625, 9626, 9627], 3498: [9623, 9624, 9625, 9626, 9627, 9628], 3499: [9623, 9625, 9626, 9627, 9628],
}).flatMap(([x, ys]) => ys.map((y) => `${x},${y}`)));
test("rubble: 15 heaps on the recorded tiles, strewn anew at each entry (t2881, 2bfb1300 t4348)", async (t) => {
  const layouts = new Set(), all = new Set(), [AT_X, AT_Y] = [3491, 9632]; // where the player lands (t2881)
  for (let i = 0; i < 6; i++) {
    const f = actor(t, { stage: 90, at: [3490, 3231, 0] });
    await send(f, { type: "object_option", id: 12743, x: 3490, y: 3232, clickType: 1 });
    await until(f, () => f.player.getPrivateArea()?.getObjects?.().some((loc) => loc.getId() === 12812), "the cellar");
    const heaps = f.player.getPrivateArea().getObjects().filter((loc) => loc.getId() === 12812);
    assert.equal(heaps.length, 15);
    // Each copy lies elsewhere: read the tiles from the player's landing.
    const [x, y] = at(f), tiles = heaps.map((loc) => [loc.getLocation().getX() - x + AT_X, loc.getLocation().getY() - y + AT_Y]);
    assert.equal(new Set(tiles.map(String)).size, 15, "one to a tile");
    for (const tile of tiles) all.add(String(tile));
    layouts.add(tiles.map(String).sort().join(" "));
  }
  assert.ok(layouts.size > 1, "always one layout");
  for (const tile of all) assert.ok(RUBBLE_SEEN.has(tile), `no recording has a heap at ${tile}`);
});

test("fighters: the levels of the cache and the hits of the recordings (cache rev 243, 2bfb1300 t6891-6946)", async (t) => {
  const f = actor(t, { stage: 230, at: [3514, 3240, 0], vars: { [VARBIT.BLOOD_TITHE]: 1, [VARBIT.GADDERANKS_CHAT]: 1, [VARBIT.JUVINATE_CHAT]: 1 } });
  await talk(f, 4479);
  for (let i = 0; i < 60 && !own(f, 4487).length; i++) { if (h.shown(f)) await h.continueLine(f); else h.tick(f); }
  const levels = (npc) => [...npc.getCurrentDefinition().getStats().slice(0, 3), npc.getHitpoints(), npc.getMaxHitpoints()];
  assert.deepEqual(levels(own(f, 4484)[0]), [20, 20, 70, 20, 20], "Gadderanks, level 35");
  assert.deepEqual(levels(own(f, 4486)[0]), [50, 37, 30, 60, 60], "level 50");
  assert.deepEqual(levels(own(f, 4487)[0]), [55, 40, 30, 65, 65], "level 54");
  while (h.shown(f)) await h.continueLine(f);
  h.ticks(f, 2);
  const [first] = own(f, 4486);
  first.setHitpoints(0);
  first.appendDeath();
  await until(f, () => own(f, 989).length, "Veliaf");
  const definition = own(f, 989)[0].getCurrentDefinition();
  assert.deepEqual([...definition.getStats().slice(0, 3), definition.getAttackSpeed(), definition.getMaxHit()], [60, 60, 60, 5, 8]);
});

/** A tick in which the player's own NPCs run their combat too, before the update, as World does. */
function fightTick(f) {
  const before = f.player.resetUpdating, npcs = [...h.core.World.getNpcs()].filter((npc) => npc?.isRegistered?.() && npc.getOwner?.() === f.player);
  f.player.resetUpdating = function () {
    for (const npc of npcs) if (npc.isRegistered()) npc.process();
    const result = before.call(this);
    for (const npc of npcs) npc.resetUpdating();
    return result;
  };
  try { h.tick(f); } finally { f.player.resetUpdating = before; }
}
/** The area sounds of the fighters, by whose tile they come from. */
function hear(f) {
  const sender = f.player.getPacketSender(), original = sender.sendAreaSound.bind(sender), heard = [];
  sender.sendAreaSound = (id, x, y, ...rest) => {
    const npc = [...h.core.World.getNpcs()].find((other) => other?.isRegistered?.() && other.getOwner?.() === f.player && other.getLocation().getX() === x && other.getLocation().getY() === y);
    heard.push(`${id} at ${npc?.getId() ?? "nobody"}`);
    return original(id, x, y, ...rest);
  };
  return heard;
}

test("sounds: Ivan and the juvinates against each other in the swamp (f46dc501 t7285-7332, 2bfb1300 t8296-8413)", async (t) => {
  const f = await mapFor(t);
  f.player.setHitpoints(60);
  await h.continueLine(f);
  await send(f, widget(53, 23));
  await send(f, widget(53, 38));
  await until(f, () => own(f, 4442).length === 2, "the ambush");
  const heard = hear(f), from = f.calls.length;
  const wanted = ["2549 at 4441", "2571 at 4441", "879 at 4442"];
  const struck = () => f.calls.slice(from).some(({ name, args }) => name === "sendSound" && args[0] === 884);
  for (let i = 0; i < 150 && own(f, 4441).length && !(struck() && wanted.every((sound) => heard.includes(sound))); i++) {
    f.player.setHitpoints(60);
    fightTick(f);
  }
  for (const sound of wanted) assert.ok(heard.includes(sound), `${sound}: ${[...new Set(heard)]}`);
  assert.ok(struck(), "a juvinate Ivan hits");
});

test("sounds: Veliaf and the store's vampyres (f46dc501 t5608-5609, 2bfb1300 t6886-6935)", async (t) => {
  const f = actor(t, { stage: 230, at: [3514, 3240, 0], vars: { [VARBIT.BLOOD_TITHE]: 1, [VARBIT.GADDERANKS_CHAT]: 1, [VARBIT.JUVINATE_CHAT]: 1 } });
  await talk(f, 4479);
  for (let i = 0; i < 60 && !own(f, 4487).length; i++) { if (h.shown(f)) await h.continueLine(f); else h.tick(f); }
  while (h.shown(f)) await h.continueLine(f);
  h.ticks(f, 2);
  const heard = hear(f), [first] = own(f, 4486);
  first.setHitpoints(0);
  first.appendDeath();
  await until(f, () => own(f, 989).length, "Veliaf");
  for (let i = 0; i < 80 && !(heard.includes("2565 at 989") && heard.some((sound) => /^(884 at 448[67]|513 at 4484)$/.test(sound))); i++) {
    if (h.shown(f)) await h.continueLine(f);
    f.player.setHitpoints(60);
    fightTick(f);
  }
  assert.ok(heard.includes("2565 at 989"), [...new Set(heard)].join(", "));
  assert.ok(heard.some((sound) => /^(884 at 448[67]|513 at 4484)$/.test(sound)), [...new Set(heard)].join(", "));
});

test("sounds: the vampyres' own against the player (f46dc501 t5593-5605, t7225-7275, 2bfb1300 t6886-6898)", () => {
  const sounds = require("../data/definitions/npc-combat-sounds.json").npcs;
  assert.deepEqual([sounds[4442], sounds[4487]], [{ attack: [[879, 0]], hit: [[884, 0]] }, { attack: [[879, 0]], hit: [[884, 0]] }]);
});

test("pet: Ivan does not leave while a pet follows, and none is with the player in the swamp (Wiki)", async (t) => {
  const f = actor(t, { stage: 310, at: [3512, 9842, 0], vars: TITHE_OVER, items: [I.CALLISTO_CUB] });
  await send(f, { type: "inventory_action", itemId: I.CALLISTO_CUB, slot: slotOf(f, I.CALLISTO_CUB), widgetId: 149 << 16, option: "Drop" });
  h.ticks(f, 2);
  const pet = f.player.getAttribute("pets:current");
  if (!pet) assert.fail(`no pet: ${said(f).join("|")}`);
  await talk(f, 9630);
  assert.match(h.shown(f).text, /Let's leave when your follower is safe\.$/);
  await h.continueLine(f);
  h.ticks(f, 3);
  assert.equal(h.shown(f), null);
  assert.notEqual(f.player.getInterfaceId(), 53);
});

test("music: Burgh's song in the inn's cellar, Spooky 2 only in the plane-0 one, Stagnant a tick before the castle (t2881, t8367, t5129)", async (t) => {
  const listen = (f) => {
    const sender = f.player.getPacketSender(), play = sender.sendSong.bind(sender);
    f.songs = [];
    sender.sendSong = (id, ...rest) => { f.songs.push([f.tick, id]); return play(id, ...rest); };
  };
  const cellar = actor(t, { stage: 90, at: [3490, 3231, 0], vars: { [VARBIT.INN_TRAPDOOR]: 1 } });
  listen(cellar);
  await send(cellar, { type: "object_option", id: 12743, x: 3490, y: 3232, clickType: 1 });
  await until(cellar, () => cellar.player.getLocation().getX() > 6400, "down the trapdoor");
  h.ticks(cellar, 10);
  assert.deepEqual(cellar.songs.filter(([, id]) => id !== 501), [], "the copy");
  assert.ok(!said(cellar).some((text) => /Spooky 2/.test(text)), said(cellar).join("|"));

  const later = actor(t, { stage: 420, at: [3490, 3231, 0], vars: { [VARBIT.INN_TRAPDOOR]: 1 } });
  listen(later);
  await send(later, { type: "object_option", id: 12743, x: 3490, y: 3232, clickType: 1 });
  await until(later, () => later.songs.some(([, id]) => id === 11), "Spooky 2");

  const fire = actor(t, { stage: 210, at: [3526, 3209, 0], items: [I.TINDERBOX], vars: { [VARBIT.FURNACE]: 2 } });
  listen(fire);
  await useOn(fire, I.TINDERBOX, 12805, 3527, 3209);
  await until(fire, () => fire.player.getLocation().getX() > 6400, "the castle");
  const arrived = fire.tick;
  assert.equal(fire.songs.find(([, id]) => id === 241)?.[0], arrived - 1);
});
