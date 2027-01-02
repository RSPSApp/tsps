// From server/: node --test tests/underground-pass-lair.test.cjs (after yarn build).
//
// Underground Pass in Iban's lair (stages 6-10) against the user's capture "Underground Pass" (rev 243.1) and,
// where the capture has nothing, the Wiki's transcript: the dwarves' tunnels, the broken bridges, the witch's cat,
// door and chest, Kardia's book, the doll's four elements, the temple and the well. Ticks are the capture's.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const H = require("./between-a-rock-harness.cjs");
const QuestRuntime = require("../plugins/quests/QuestRuntime");
const { STAGE, BIT, ITEM, NPC, BITS_ATTRIBUTE } = require("../plugins/quests/undergroundpass/Common.UndergroundPass");
const { LOC, FIREWALLS } = require("../plugins/quests/undergroundpass/Lair.UndergroundPass");

let core;
const upass = () => QuestRuntime.getRegisteredQuests().findLast((entry) => entry.key === "underground_pass");
const ALL_ELEMENTS = (1 << BIT.VENOM) | (1 << BIT.DOVE) | (1 << BIT.ASHES) | (1 << BIT.SHADOW);

before(async () => {
  core = await H.boot();
  for (const [x, y] of [[2150, 4545], [2336, 9794], [2304, 9915], [2162, 4663], [2146, 4583], [2335, 9821], [2158, 4724], [2333, 9866], [2131, 4602],
    [2158, 4566], [2136, 4578], [2356, 9800], [2327, 9799], [2134, 4702], [2143, 4647], [2482, 9607]]) {
    core.RegionManager.loadMapFiles(x, y);
  }
});
after(() => H.shutdown());

function player(t, { stage = STAGE.LAIR, items = [], at, bits = 0, worn = [] } = {}) {
  const f = H.actor(t, { items, at, worn });
  f.sounds = [];
  const sender = f.player.getPacketSender();
  const effect = sender.sendSoundEffect.bind(sender);
  sender.sendSoundEffect = (id, ...rest) => { f.sounds.push(id); return effect(id, ...rest); };
  upass().setStage(f.player, stage);
  f.player.setAttribute(BITS_ATTRIBUTE, bits);
  return f;
}
const bitOn = (f, bit) => ((Number(f.player.getAttribute(BITS_ATTRIBUTE)) >>> bit) & 1) === 1;
const texts = (f) => f.messages.map((entry) => entry.text).filter((text) => !String(text).startsWith("You have unlocked a new music track"));
const count = (f, id) => f.player.getInventory().getAmount(id);
const stage = (f) => upass().getStage(f.player);
/** Message boxes shown, held ones (no continue) included: messagebox (229) text writes. */
const boxes = (f) => H.callsNamed(f, "sendString").filter((call) => call.args[1] === ((229 << 16) | 3)).map((call) => call.args[0]);
const fades = (f) => H.callsNamed(f, "mountSubInterface").filter((call) => call.args[1] === 174)
  .map((call) => call.args[3]?.postScripts?.[0]?.args);
const fill = (n) => Array.from({ length: n }, () => 1925);
function withRandom(t, value) {
  const random = Math.random;
  Math.random = () => value;
  t.after(() => { Math.random = random; });
}

test("the tunnel down to the dwarves: held box and fade, the move, then the box to continue (t4041-4046)", async (t) => {
  const f = player(t, { at: [2150, 4546, 1] });
  await H.objectOption(f, LOC.TUNNEL_DOWN, [2150, 4545]);
  H.ticks(f, 1);
  assert.deepEqual(boxes(f), ["You climb down through the tunnel."]);
  assert.deepEqual(fades(f)[0], [0, 255, 0, 0, 50]);
  H.ticks(f, 4);
  assert.deepEqual(H.xy(f.player.getLocation()), [2336, 9794, 0]);
  assert.equal(H.shown(f)?.text, "You climb down through the tunnel.");
  assert.deepEqual(fades(f).at(-1), [0, 0, 0, 255, 50]);
  await H.finishChat(f);
  assert.equal(f.player.getPacketSender().getSubInterfaceAt((161 << 16) | 1), undefined, "the fade closes with the box");
});

test("a bridge crossed: 4 tiles on, the long jump, and the temple seen the first time (t5617-5641)", async (t) => {
  withRandom(t, 0);
  const f = player(t, { stage: STAGE.CHEST, at: [2162, 4666, 1] });
  await H.objectOption(f, LOC.BRIDGES[0], [2162, 4663]);
  H.ticks(f, 3);
  assert.deepEqual(H.xy(f.player.getLocation()), [2162, 4662, 1]);
  assert.ok(f.animations.some((entry) => entry.id === 807));
  assert.ok(f.sounds.includes(2467));
  assert.deepEqual(texts(f).slice(0, 2), ["You attempt to jump over the gap...", "...you manage to cross safely."]);
  H.ticks(f, 3);
  assert.ok(bitOn(f, BIT.SEEN_TEMPLE));
  assert.ok(boxes(f).includes("You see a large temple in the middle of the cavern."));
  const move = H.callsNamed(f, "sendCameraMoveTo")[0];
  assert.deepEqual(move.args.slice(0, 3), [2160, 4647, 1100]);
  assert.deepEqual(H.callsNamed(f, "sendCameraLookAt")[0].args.slice(0, 3), [2138, 4647, 750]);
  H.ticks(f, 12);
  assert.equal(H.callsNamed(f, "sendCameraReset").length, 1);
  assert.equal(H.shown(f)?.text, "You see a large temple in the middle of the cavern.");
});

test("a bridge failed: tumble into the cavern below, 20% of current Hitpoints + 5 (t5118-5123; rsprox.com 0854cee5 t6675-6679)", async (t) => {
  withRandom(t, 0.999);
  const f = player(t, { stage: STAGE.CHEST, at: [2150, 4583, 1] });
  const hp = f.player.getSkillManager().getCurrentLevel(core.Skill.HITPOINTS);
  await H.objectOption(f, LOC.BRIDGES[1], [2147, 4583]);
  H.ticks(f, 6);
  assert.deepEqual(H.xy(f.player.getLocation()), [2335, 9821, 0]);
  assert.deepEqual(texts(f).slice(0, 2), ["You attempt to jump over the gap...", "...but you tumble into the darkness."]);
  assert.ok(f.animations.some((entry) => entry.id === 2586));
  assert.ok(f.animations.some((entry) => entry.id === 534));
  assert.equal(f.player.getSkillManager().getCurrentLevel(core.Skill.HITPOINTS), hp - (Math.floor(hp * 0.2) + 5));
});

test("a bridge failed: the hit goes by the Hitpoints left, and the lair's north has its own cavern (rsprox.com 8085242c t5093-5301)", async (t) => {
  withRandom(t, 0.999);
  for (const [from, bridge, before, after, landing] of [
    [[2161, 4724, 1], [LOC.BRIDGES[0], [2158, 4724]], 71, 52, [2333, 9866, 0]],
    [[2150, 4583, 1], [LOC.BRIDGES[1], [2147, 4583]], 58, 42, [2335, 9821, 0]],
    [[2150, 4583, 1], [LOC.BRIDGES[1], [2147, 4583]], 53, 38, [2335, 9821, 0]],
  ]) {
    const f = player(t, { stage: STAGE.CHEST, at: from });
    const skills = f.player.getSkillManager();
    skills.setMaxLevels(core.Skill.HITPOINTS, 76);
    skills.setCurrentLevel(core.Skill.HITPOINTS, before, false);
    await H.objectOption(f, ...bridge);
    H.ticks(f, 6);
    assert.deepEqual(H.xy(f.player.getLocation()), landing);
    assert.equal(f.player.getHitpoints(), after);
  }
});

test("the witch's cat: refused early, picked up later, and runs off when dropped (t4309; Wiki)", async (t) => {
  const early = player(t, { stage: STAGE.LAIR, at: [2131, 4603, 1] });
  const cat = H.spawn(early, NPC.CAT, [2131, 4602, 1]);
  await H.talk(early, cat, 1);
  assert.equal(H.shown(early)?.text, "You don't have any need to pick the cat up.");
  assert.equal(count(early, ITEM.CAT), 0);

  const f = player(t, { stage: STAGE.NILOOF, at: [2131, 4603, 1] });
  await H.talk(f, cat, 1);
  H.ticks(f, 2);
  assert.equal(count(f, ITEM.CAT), 1);
  assert.ok(f.animations.some((entry) => entry.id === 832));
  assert.ok(f.sounds.includes(2582));
  assert.equal(cat.isVisible(), false);
  await H.itemOption(f, ITEM.CAT, "Drop");
  assert.equal(count(f, ITEM.CAT), 0);
  assert.ok(texts(f).includes("The cat runs off and hides."));
});

test("the witch's door: the cat for the witch, then the way in while she is busy (t4374-4406)", async (t) => {
  const f = player(t, { stage: STAGE.NILOOF, at: [2158, 4567, 1], items: [ITEM.CAT] });
  await H.objectOption(f, LOC.WITCH_DOOR, [2158, 4566]);
  H.ticks(f, 2);
  assert.ok(boxes(f).includes("You place the cat on the floor and then knock on the door..."));
  H.ticks(f, 6);
  assert.ok(bitOn(f, BIT.GAVECAT));
  assert.equal(count(f, ITEM.CAT), 0);
  assert.equal(H.shown(f)?.text, "...the witch takes the cat inside while you hide around the corner.");
  await H.finishChat(f);
  await H.objectOption(f, LOC.WITCH_DOOR, [2158, 4566]);
  H.ticks(f, 4);
  assert.ok(texts(f).includes("You open the door..."));
  assert.ok(texts(f).includes("...the witch is busy talking to her cat."));
  assert.equal(f.player.getLocation().getX(), 2157, "through the doorway");
  const witch = H.spawn(f, NPC.WITCH, [2155, 4566, 1]);
  await H.talk(f, witch, 1);
  assert.equal(H.shown(f)?.text, "Kardia is busy talking to her cat.");
});

test("the witch's door before Niloof sends the player there: she sounds angry (Wiki)", async (t) => {
  const f = player(t, { stage: STAGE.LAIR, at: [2158, 4567, 1] });
  await H.objectOption(f, LOC.WITCH_DOOR, [2158, 4566]);
  H.ticks(f, 2);
  assert.equal(H.shown(f)?.text, "Inside you hear a witch. She sounds angry.");
  assert.equal(f.player.getLocation().getX(), 2158);
});

test("the witch's chest: doll, book and potions with 4 free slots, stage 8 (t4413-4417); full pack refused (Wiki)", async (t) => {
  const full = player(t, { stage: STAGE.NILOOF, bits: 1 << BIT.GAVECAT, at: [2157, 4565, 1], items: fill(25) });
  await H.objectOption(full, LOC.WITCH_CHEST, [2157, 4564]);
  H.ticks(full, 2);
  assert.equal(H.shown(full)?.text, "You search the chest and find a doll, a book and some potions. However, you don't have enough room to take them.");
  assert.equal(count(full, ITEM.DOLL), 0);

  const f = player(t, { stage: STAGE.NILOOF, bits: 1 << BIT.GAVECAT, at: [2157, 4565, 1] });
  await H.objectOption(f, LOC.WITCH_CHEST, [2157, 4564]);
  H.ticks(f, 3);
  assert.equal(stage(f), STAGE.CHEST);
  for (const id of [ITEM.DOLL, ITEM.OLD_JOURNAL, ITEM.SUPER_ATTACK_3, ITEM.RESTORE_3]) assert.equal(count(f, id), 1, String(id));
  assert.equal(H.shown(f)?.text, "You search the chest and find a doll, a book and some potions.");
  assert.ok(f.animations.some((entry) => entry.id === 536));
  assert.ok(H.callsNamed(f, "sendObject").some((call) => call.args[0].getId() === LOC.WITCH_CHEST_OPEN));
  await H.finishChat(f);
  f.player.getInventory().delete(ITEM.DOLL, 1);
  await H.objectOption(f, LOC.WITCH_CHEST, [2157, 4564]);
  H.ticks(f, 3);
  assert.equal(count(f, ITEM.DOLL), 1);
  assert.equal(count(f, ITEM.OLD_JOURNAL), 1);
  assert.equal(H.shown(f)?.text, "You search the chest and find a doll.");
});

test("Kardia's old journal: the read bit and The Tale of Iban in the indexed book (t4459)", async (t) => {
  const f = player(t, { stage: STAGE.CHEST, items: [ITEM.OLD_JOURNAL], at: [2157, 4565, 1] });
  await H.itemOption(f, ITEM.OLD_JOURNAL, "Read");
  assert.ok(bitOn(f, BIT.READ_IBAN_BOOK));
  assert.ok(f.animations.some((entry) => entry.id === 1350));
  assert.ok(H.callsNamed(f, "sendInterface").some((call) => call.args[0] === 680));
  const strings = H.callsNamed(f, "sendString").map((call) => call.args[0]);
  assert.ok(strings.includes("The Tale of Iban"));
  assert.ok(strings.includes("Introduction"), "a contents entry");
});

test("the demons' amulets drop only while the quest is under way", (t) => {
  const f = player(t, { stage: STAGE.CHEST });
  const ask = (itemId) => {
    const request = { player: f.player, itemId, allowed: undefined };
    H.PM.emitCustomEvent("npc-drops:quest-item", request);
    return request.allowed;
  };
  for (const id of ITEM.AMULETS) assert.equal(ask(id), true);
  upass().setStage(f.player, STAGE.COMPLETE);
  assert.equal(ask(ITEM.AMULETS[0]), false);
});

test("the shadow chest: sealed without the amulets; with them the shadow goes on the doll (t5068-5070)", async (t) => {
  const sealed = player(t, { stage: STAGE.CHEST, at: [2136, 4577, 1], items: [ITEM.DOLL, ITEM.AMULETS[0]] });
  await H.objectOption(sealed, LOC.SHADOW_CHEST, [2136, 4578]);
  H.ticks(sealed, 2);
  assert.ok(texts(sealed).includes("You attempt to open the chest but it's magically sealed."));

  const f = player(t, { stage: STAGE.CHEST, at: [2136, 4577, 1], items: [ITEM.DOLL, ...ITEM.AMULETS] });
  await H.objectOption(f, LOC.SHADOW_CHEST, [2136, 4578]);
  H.ticks(f, 4);
  assert.ok(texts(f).includes("The three amulets glow red so you place them on the chest."));
  for (const id of ITEM.AMULETS) assert.equal(count(f, id), 0);
  assert.ok(bitOn(f, BIT.SHADOW));
  assert.equal(H.shown(f)?.text, "The chest opens and inside you find a strange dark liquid. You pour it over the doll.");
  assert.ok(H.callsNamed(f, "sendObject").some((call) => call.args[0].getId() === LOC.SHADOW_CHEST_OPEN));
});

test("Iban's tomb: brew refused before the book, poured after; lit, the fire and the ashes (t5263-5286; Wiki)", async (t) => {
  const early = player(t, { stage: STAGE.CHEST, at: [2357, 9799, 0], items: [ITEM.DWARF_BREW, ITEM.DOLL] });
  await H.useOnObject(early, ITEM.DWARF_BREW, LOC.TOMBS[0], [2356, 9800]);
  H.ticks(early, 2);
  assert.ok(texts(early).includes("You have no reason to do that.")); // {{mes}}
  assert.equal(count(early, ITEM.DWARF_BREW), 1);

  const f = player(t, { stage: STAGE.CHEST, bits: 1 << BIT.READ_IBAN_BOOK, at: [2357, 9799, 0], items: [ITEM.DWARF_BREW, ITEM.DOLL, ITEM.TINDERBOX] });
  await H.useOnObject(f, ITEM.DWARF_BREW, LOC.TOMBS[0], [2356, 9800]);
  H.ticks(f, 2);
  assert.ok(texts(f).includes("You pour the brew over the tomb."));
  assert.ok(bitOn(f, BIT.BREW_TOMB));
  assert.equal(count(f, ITEM.BUCKET), 1);
  assert.ok(f.sounds.includes(1446));
  await H.useOnObject(f, ITEM.TINDERBOX, LOC.TOMBS[0], [2356, 9800]);
  H.ticks(f, 8);
  assert.ok(texts(f).includes("You light the tomb and it bursts into flames."));
  assert.equal(H.callsNamed(f, "sendObject").filter((call) => call.args[0].getId() === LOC.FIREWALL).length, FIREWALLS.length);
  assert.ok(bitOn(f, BIT.ASHES));
  assert.equal(H.shown(f)?.text, "You search the remains of the tomb and find the ashes of Iban's corpse. You smear them over the doll.");
  H.ticks(f, 6);
  assert.equal(H.callsNamed(f, "sendObjectRemoval").filter((call) => call.args[0].getId() === LOC.FIREWALL).length, FIREWALLS.length);
});

test("the brew barrel fills a bucket in its slot (t5170-5171)", async (t) => {
  const f = player(t, { stage: STAGE.CHEST, at: [2326, 9799, 0], items: [ITEM.BUCKET] });
  await H.objectOption(f, LOC.BREW_BARREL, [2327, 9799]);
  H.ticks(f, 2);
  assert.equal(count(f, ITEM.DWARF_BREW), 1);
  assert.equal(count(f, ITEM.BUCKET), 0);
  assert.equal(H.shown(f)?.text, "You fill a bucket with dwarf brew.");
});

test("a bucket used on the brew barrel fills as Search does (Quest Helper's step)", async (t) => {
  const f = player(t, { stage: STAGE.CHEST, at: [2326, 9799, 0], items: [ITEM.BUCKET] });
  await H.useOnObject(f, ITEM.BUCKET, LOC.BREW_BARREL, [2327, 9799]);
  H.ticks(f, 2);
  assert.equal(count(f, ITEM.DWARF_BREW), 1);
  assert.equal(count(f, ITEM.BUCKET), 0);
  assert.equal(H.shown(f)?.text, "You fill a bucket with dwarf brew.");
  assert.ok(!texts(f).includes("Nothing interesting happens."));
});

test("Kalrag's death smears the doll with venom after the book (t5401); without the doll it seeps away (Wiki)", (t) => {
  const kill = (f) => {
    const kalrag = H.spawn(f, NPC.KALRAG, [2356, 9911, 0]);
    H.PM.emitNpcDeath({ killer: f.player, npc: kalrag, npcId: kalrag.getContentId(f.player), location: { x: 2356, y: 9911, z: 0 } });
  };
  const noDoll = player(t, { stage: STAGE.CHEST, bits: 1 << BIT.READ_IBAN_BOOK });
  kill(noDoll);
  assert.deepEqual(texts(noDoll), ["Kalrag slumps to the floor...", "...poisonous blood flows from the corpse over the soil.",
    "But it seeps away into the earth. You can't collect it without the doll."]);
  assert.equal(bitOn(noDoll, BIT.VENOM), false);

  const f = player(t, { stage: STAGE.CHEST, bits: 1 << BIT.READ_IBAN_BOOK, items: [ITEM.DOLL] });
  kill(f);
  assert.deepEqual(texts(f), ["Kalrag slumps to the floor...", "...poisonous blood flows from the corpse over the soil.",
    "You smear the doll of Iban in the poisoned blood."]);
  assert.ok(bitOn(f, BIT.VENOM));
  assert.ok(f.sounds.includes(542));
});

test("the dove's cage with Klank's gauntlets worn: the dove on the doll (t5529-5530); without, the bite (Wiki)", async (t) => {
  const bitten = player(t, { stage: STAGE.CHEST, bits: 1 << BIT.READ_IBAN_BOOK, at: [2134, 4701, 1], items: [ITEM.DOLL] });
  await H.objectOption(bitten, LOC.CAGE_DOVE, [2134, 4702]);
  H.ticks(bitten, 3);
  assert.ok(texts(bitten).includes("The soulless being bites into your arm."));
  assert.equal(bitOn(bitten, BIT.DOVE), false);

  const f = player(t, { stage: STAGE.CHEST, bits: 1 << BIT.READ_IBAN_BOOK, at: [2134, 4701, 1], items: [ITEM.DOLL], worn: [ITEM.GAUNTLETS] });
  await H.objectOption(f, LOC.CAGE_DOVE, [2134, 4702]);
  H.ticks(f, 3);
  assert.ok(bitOn(f, BIT.DOVE));
  assert.ok(texts(f).includes("You search the cage and find Iban's dove. You smear the remains over the doll."));
  assert.ok(texts(f).includes("The soulless being bites into your arm but Klank's gauntlets protect you."));
});

test("the temple doors: the Wiki's refusals, then robed with the finished doll, stage 9 and Iban's line (t5708-5709)", async (t) => {
  const unread = player(t, { stage: STAGE.CHEST, at: [2144, 4647, 1] });
  await H.objectOption(unread, 3334, [2143, 4647]);
  H.ticks(unread, 2);
  assert.ok(texts(unread).includes("You have no reason to go in there."));

  const unrobed = player(t, { stage: STAGE.CHEST, bits: (1 << BIT.READ_IBAN_BOOK) | ALL_ELEMENTS, at: [2144, 4647, 1], items: [ITEM.DOLL] });
  await H.objectOption(unrobed, 3334, [2143, 4647]);
  H.ticks(unrobed, 2);
  assert.ok(texts(unrobed).includes("The door refuses to open. Only followers of Zamorak may enter."));

  const f = player(t, { stage: STAGE.CHEST, bits: (1 << BIT.READ_IBAN_BOOK) | ALL_ELEMENTS, at: [2144, 4647, 1], items: [ITEM.DOLL],
    worn: [ITEM.ZAMORAK_TOP, ITEM.ZAMORAK_BOTTOM] });
  await H.objectOption(f, 3334, [2143, 4647]);
  H.ticks(f, 4);
  assert.deepEqual(texts(f).slice(0, 2), ["You pull open the large doors...", "...and enter the temple."]);
  assert.equal(stage(f), STAGE.TEMPLE);
  assert.ok(f.player.getLocation().getX() < 2143, "inside the temple");
  assert.ok(H.callsNamed(f, "sendString").some((call) => String(call.args[0]).startsWith("The doll? You mean to destroy Iban?")));
});

test("a click during the step through the temple doors still lands inside and Iban's round hits twice (t5709, t5737-5739)", async (t) => {
  withRandom(t, 0); // the lowest hit (5) and the scattered bolts in the area's corner
  const f = player(t, { stage: STAGE.CHEST, bits: (1 << BIT.READ_IBAN_BOOK) | ALL_ELEMENTS, at: [2144, 4648, 1], items: [ITEM.DOLL],
    worn: [ITEM.ZAMORAK_TOP, ITEM.ZAMORAK_BOTTOM] });
  f.player.getSkillManager().setCurrentLevel(H.core.Skill.HITPOINTS, 50);
  f.player.setRunning(false);
  await f.connection.dispatch([{ type: "object_option", id: 3333, x: 2143, y: 4648, clickType: 1 }]);
  H.tick(f);
  // The player clicks the doors' tile while the step is under way.
  await f.connection.dispatch([{ type: "move", worldX: 2143, worldY: 4648, modifierFlags: 0, run: false }]);
  H.ticks(f, 4);
  assert.equal(stage(f), STAGE.TEMPLE);
  assert.deepEqual(H.xy(f.player.getLocation()), [2142, 4648, 1], "inside the doors");
  H.ticks(f, 32);
  assert.equal(f.player.getSkillManager().getCurrentLevel(H.core.Skill.HITPOINTS), 50 - 10, "the two aimed bolts, 5-8 each (Wiki)");
  assert.deepEqual(H.xy(f.player.getLocation()), [2142, 4648, 1], "put back inside the doors (Wiki: back to the entrance)");
});

test("Equipment Stats opened as the temple doors open, or a tick on, leaves the step inside and Iban's speech", async (t) => {
  const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");
  for (const wait of [0, 1]) {
    const f = player(t, { stage: STAGE.CHEST, bits: (1 << BIT.READ_IBAN_BOOK) | ALL_ELEMENTS, at: [2144, 4648, 1], items: [ITEM.DOLL],
      worn: [ITEM.ZAMORAK_TOP, ITEM.ZAMORAK_BOTTOM] });
    // World.process reads the clicks through the session, as after a login.
    const c = f.connection;
    f.player.getSession().setTurnPacketProcessor(() => c.processTurnPackets(), () => c.hasTurnInput(), () => c.lastQueuedWorldClick());
    await c.dispatch([{ type: "object_option", id: 3333, x: 2143, y: 4648, clickType: 1 }]);
    for (let i = 0; i < 5 && !texts(f).includes("You pull open the large doors..."); i++) core.World.process();
    assert.ok(texts(f).includes("You pull open the large doors..."));
    for (let i = 0; i < wait; i++) core.World.process();
    await c.dispatch(decodeClientPackets(Buffer.from("5b01830001ffffffff01", "hex"))); // 387:1
    for (let i = 0; i < 5; i++) core.World.process();
    const what = `${wait} ticks after the doors' line`;
    assert.equal(stage(f), STAGE.TEMPLE, what);
    assert.deepEqual(H.xy(f.player.getLocation()), [2142, 4648, 1], `${what}: inside the doors`);
    assert.ok(f.player.getMovementQueue().isMovementBlocked(), `${what}: held for the speech`);
    assert.ok(H.callsNamed(f, "sendString").some((call) => String(call.args[0]).startsWith("The doll? You mean to destroy Iban?")), what);
  }
});

test("the doll into the well: stage 10, the Koftik bits, the staff and the cave below (t5743-5761)", async (t) => {
  const early = player(t, { stage: STAGE.TEMPLE, bits: 1 << BIT.VENOM, at: [2138, 4647, 1], items: [ITEM.DOLL] });
  await H.useOnObject(early, ITEM.DOLL, LOC.ALTAR, [2136, 4647]);
  H.ticks(early, 2);
  assert.ok(texts(early).includes("The doll is still incomplete."));

  const f = player(t, { stage: STAGE.TEMPLE, bits: ALL_ELEMENTS, at: [2138, 4647, 1], items: [ITEM.DOLL] });
  await H.useOnObject(f, ITEM.DOLL, LOC.ALTAR, [2136, 4647]);
  assert.ok(boxes(f).includes("You throw the doll of Iban into the pit."));
  assert.equal(count(f, ITEM.DOLL), 0);
  H.ticks(f, 16);
  assert.equal(stage(f), STAGE.DOLL);
  assert.equal(count(f, ITEM.STAFF), 1);
  assert.ok(bitOn(f, BIT.KOFTIK_TEMPLE));
  assert.equal(bitOn(f, BIT.KOFTIK_END), false);
  assert.deepEqual(H.xy(f.player.getLocation()), [2482, 9607, 0]);
  assert.equal(H.callsNamed(f, "sendCameraShake").length, 1);
  assert.ok(boxes(f).includes("A huge roar comes from the well as the temple starts to collapse."));
  assert.equal(H.shown(f)?.text, "You land in a cave. Iban's staff lands next to you. You pick it up.");
  assert.ok(f.animations.some((entry) => entry.id === 534));
});

for (const tick of [2, 9]) {
  test(`overflow staff follows relocation on throw tick ${tick}`, async (t) => {
    const { ItemOnGroundManager } = require("../dist/game/entity/impl/grounditem/ItemOnGroundManager");
    const before = new Set(core.World.getItems());
    const drops = () => core.World.getItems().filter((item) => !before.has(item) && item.getItem().getId() === ITEM.STAFF);
    t.after(() => {
      for (const item of drops()) ItemOnGroundManager.deregister(item);
      ItemOnGroundManager.process();
      assert.equal(drops().length, 0);
    });
    for (const interrupt of [false, true]) {
      const f = player(t, { stage: STAGE.TEMPLE, bits: ALL_ELEMENTS, at: [2138, 4647, 1],
        items: [ITEM.DOLL, ...Array(27).fill(ITEM.BUCKET)] });
      await f.connection.dispatch([{ type: "item_on_object", objectId: LOC.ALTAR, x: 2136, y: 4647,
        itemId: ITEM.DOLL, slot: 0, widgetId: core.Inventory.INTERFACE_ID }]);
      for (let i = 0; i < 10 && count(f, ITEM.DOLL); i++) H.tick(f);
      assert.equal(count(f, ITEM.DOLL), 0);
      f.player.getInventory().add(new core.Item(ITEM.BUCKET, 1));
      assert.equal(count(f, ITEM.BUCKET), 28);
      H.ticks(f, tick);
      assert.equal(stage(f), tick === 9 ? STAGE.DOLL : STAGE.TEMPLE);
      const destination = interrupt ? [2327, 9799, 0] : [2482, 9607, 0];
      if (interrupt) f.player.moveTo(new core.Location(...destination));
      H.ticks(f, 16);
      assert.equal(stage(f), STAGE.DOLL);
      assert.equal(count(f, ITEM.STAFF), 0);
      assert.deepEqual(H.xy(f.player.getLocation()), destination);
      assert.deepEqual(drops().map((item) => H.xy(item.getPosition())), [destination]);
      ItemOnGroundManager.deregister(drops()[0]);
      ItemOnGroundManager.process();
    }
  });
}

test("overflow staff waits for where a teleport's cast or a death leaves the player", async (t) => {
  const { ItemOnGroundManager } = require("../dist/game/entity/impl/grounditem/ItemOnGroundManager");
  const { LEAVE } = require("./underground-pass-exits-harness.cjs")(() => core);
  const before = new Set(core.World.getItems());
  const drops = () => core.World.getItems().filter((item) => !before.has(item));
  const staffs = () => drops().filter((item) => item.getItem().getId() === ITEM.STAFF && !item.isPendingRemoval());
  const clear = () => { drops().forEach((item) => ItemOnGroundManager.deregister(item)); ItemOnGroundManager.process(); };
  t.after(clear);
  for (const way of ["a teleport's cast", "a death"]) for (const tick of [2, 9, 12]) {
    const f = player(t, { stage: STAGE.TEMPLE, bits: ALL_ELEMENTS, at: [2138, 4647, 1],
      items: [ITEM.DOLL, ...Array(27).fill(ITEM.BUCKET)] });
    await f.connection.dispatch([{ type: "item_on_object", objectId: LOC.ALTAR, x: 2136, y: 4647,
      itemId: ITEM.DOLL, slot: 0, widgetId: core.Inventory.INTERFACE_ID }]);
    for (let i = 0; i < 10 && count(f, ITEM.DOLL); i++) H.tick(f);
    f.player.getInventory().add(new core.Item(ITEM.BUCKET, 1));
    H.ticks(f, tick);
    LEAVE[way](f);
    H.ticks(f, 25);
    const what = `${way} on tick ${tick}`, at = H.xy(f.player.getLocation());
    assert.equal(stage(f), STAGE.DOLL, what);
    assert.ok(at[0] > 3000, `${what}: they are out of the pass`);
    // By tick 12 the throw has landed them, and the staff beside them.
    const [staff, ...more] = staffs().map((item) => H.xy(item.getPosition()));
    assert.equal(more.length, 0, what);
    if (tick === 12) assert.deepEqual(staff, [2482, 9607, 0], what);
    // A death's own scene walks them a few tiles on from where it puts them.
    else assert.ok(staff && staff[2] === at[2] && Math.hypot(staff[0] - at[0], staff[1] - at[1]) < 5, `${what}: ${staff} beside ${at}`);
    clear();
  }
});

test("the cat used on the witch's door knocks as Open with the cat does (Wiki quick guide, Quest Helper)", async (t) => {
  const f = player(t, { stage: STAGE.NILOOF, at: [2158, 4567, 1], items: [ITEM.CAT] });
  await H.useOnObject(f, ITEM.CAT, LOC.WITCH_DOOR, [2158, 4566]);
  H.ticks(f, 2);
  assert.ok(boxes(f).includes("You place the cat on the floor and then knock on the door..."));
  H.ticks(f, 6);
  assert.ok(bitOn(f, BIT.GAVECAT));
  assert.equal(count(f, ITEM.CAT), 0);
  assert.ok(!texts(f).includes("Nothing interesting happens."));
});

test("the lair's fighters spawned as base ids fight with their shown forms' stats (monsters-complete)", async (t) => {
  // The harness loads no monsters-complete stats: give the shown forms the dump's values (Othainian 8994: max hit 9,
  // aggressive; Sir Jerro 8987: max hit 8).
  const ND = H.core.NpcDefinition;
  Object.assign(ND.forId(8994), { maxHit: 9, aggressive: true });
  Object.assign(ND.forId(8987), { maxHit: 8 });
  const f = player(t, { at: [2140, 4650, 1] });
  H.spawn(f, 9217, [2142, 4652, 1]);
  H.spawn(f, 9210, [2143, 4652, 1]);
  assert.equal(ND.forId(9217).getMaxHit(), 9);
  assert.equal(ND.forId(9217).isAggressive(), true);
  assert.equal(ND.forId(9210).getMaxHit(), 8);
  assert.equal(ND.forId(9217).getName(), "null", "the base keeps its own name (the client shows the multinpc's)");
});

test("a chain's last box closes the chatbox: no dialogue left open after it", async (t) => {
  const f = player(t, { stage: STAGE.NILOOF, at: [2158, 4567, 1], items: [ITEM.CAT] });
  await H.objectOption(f, LOC.WITCH_DOOR, [2158, 4566]);
  await H.finishChat(f);
  H.ticks(f, 4);
  assert.equal(f.player.getDialogueManager().getCurrent?.() ?? null, null);
});

// ---- review fixes (#7490) ------------------------------------------------------------------------------------------
const regicide = () => QuestRuntime.getRegisteredQuests().findLast((entry) => entry.key === "regicide");

test("after the quest the temple doors let the player out, and in only once Regicide has begun, unrobed (Wiki: Iban's Temple)", async (t) => {
  // The Well of Voyage's landing (4005) is inside: leaving always works.
  const inside = player(t, { stage: STAGE.COMPLETE, at: [2138, 4647, 1] });
  await H.objectOption(inside, 3334, [2143, 4647]);
  H.ticks(inside, 6);
  assert.ok(texts(inside).includes("...and walk out of the temple"));
  assert.ok(inside.player.getLocation().getX() > 2143, "out of the temple");

  const shut = player(t, { stage: STAGE.COMPLETE, at: [2144, 4647, 1] });
  await H.objectOption(shut, 3334, [2143, 4647]);
  H.ticks(shut, 2);
  assert.ok(texts(shut).includes("The door refuses to open."));
  assert.ok(shut.player.getLocation().getX() > 2143);

  assert.ok(regicide(), "Regicide is registered");
  const f = player(t, { stage: STAGE.COMPLETE, at: [2144, 4647, 1] });
  regicide().setStage(f.player, 1);
  await H.objectOption(f, 3334, [2143, 4647]);
  H.ticks(f, 30);
  assert.ok(texts(f).includes("...and enter the temple."));
  assert.ok(f.player.getLocation().getX() < 2143, "inside without robes or doll");
  assert.equal(stage(f), STAGE.COMPLETE);
  assert.ok(!H.callsNamed(f, "sendString").some((call) => String(call.args[0]).startsWith("The doll? You mean to destroy Iban?")),
    "no speech after the quest");
  assert.equal(f.player.getSkillManager().getCurrentLevel(H.core.Skill.HITPOINTS), f.player.getSkillManager().getMaxLevel(H.core.Skill.HITPOINTS));
});

test("Iban speaks only on the first entry; a robed return at stage 9 walks straight in (Wiki: Changes, 25 July 2019)", async (t) => {
  const f = player(t, { stage: STAGE.TEMPLE, bits: (1 << BIT.READ_IBAN_BOOK) | ALL_ELEMENTS, at: [2144, 4647, 1], items: [ITEM.DOLL],
    worn: [ITEM.ZAMORAK_TOP, ITEM.ZAMORAK_BOTTOM] });
  await H.objectOption(f, 3334, [2143, 4647]);
  H.ticks(f, 4);
  assert.ok(texts(f).includes("...and enter the temple."));
  assert.ok(f.player.getLocation().getX() < 2143);
  assert.ok(!H.callsNamed(f, "sendString").some((call) => String(call.args[0]).startsWith("The doll? You mean to destroy Iban?")));
});

test("Iban attacks in rounds while a stage 9 player is inside: after the first, on a return, and at the well", async (t) => {
  withRandom(t, 0);
  const hp = (f) => f.player.getSkillManager().getCurrentLevel(H.core.Skill.HITPOINTS);
  // A teleport out as the speech's hold ends: no bolt follows.
  const away = player(t, { stage: STAGE.CHEST, bits: (1 << BIT.READ_IBAN_BOOK) | ALL_ELEMENTS, at: [2144, 4648, 1], items: [ITEM.DOLL],
    worn: [ITEM.ZAMORAK_TOP, ITEM.ZAMORAK_BOTTOM] });
  away.player.getSkillManager().setCurrentLevel(H.core.Skill.HITPOINTS, 50);
  await H.objectOption(away, 3333, [2143, 4648]);
  H.ticks(away, 26);
  assert.equal(stage(away), STAGE.TEMPLE);
  away.player.moveTo(new H.core.Location(1640, 3673, 0));
  H.ticks(away, 40);
  assert.equal(hp(away), 50, "no bolt in Kourend");
  assert.deepEqual(H.xy(away.player.getLocation()), [1640, 3673, 0]);

  // A stage 9 return (no speech): rounds still come, and one reaches the player at the well.
  const back = player(t, { stage: STAGE.TEMPLE, bits: (1 << BIT.READ_IBAN_BOOK) | ALL_ELEMENTS, at: [2144, 4648, 1], items: [ITEM.DOLL],
    worn: [ITEM.ZAMORAK_TOP, ITEM.ZAMORAK_BOTTOM] });
  back.player.getSkillManager().setCurrentLevel(H.core.Skill.HITPOINTS, 90);
  await H.objectOption(back, 3333, [2143, 4648]);
  H.ticks(back, 4);
  assert.ok(back.player.getLocation().getX() < 2143);
  back.player.moveTo(new H.core.Location(2138, 4647, 1));
  H.ticks(back, 12);
  assert.ok(hp(back) < 90, "hit at the well");
  assert.equal(back.player.getLocation().getX(), 2142, "put back inside the doors");
  const afterFirst = hp(back);
  H.ticks(back, 30);
  assert.ok(hp(back) < afterFirst, "a later round hits again");
});

test("no bolt reaches a player mid-throw: the doll's fall is not interrupted", async (t) => {
  withRandom(t, 0);
  const f = player(t, { stage: STAGE.TEMPLE, bits: ALL_ELEMENTS, at: [2138, 4647, 1], items: [ITEM.DOLL] });
  f.player.getSkillManager().setCurrentLevel(H.core.Skill.HITPOINTS, 10);
  H.ticks(f, 2); // a round's shout, its bolts due next
  await H.useOnObject(f, ITEM.DOLL, LOC.ALTAR, [2136, 4647]);
  H.ticks(f, 16);
  assert.equal(stage(f), STAGE.DOLL);
  assert.equal(f.player.getSkillManager().getCurrentLevel(H.core.Skill.HITPOINTS), 10, "no bolt during the throw");
  assert.deepEqual(H.xy(f.player.getLocation()), [2482, 9607, 0]);
});

test("Iban's tomb searched before the fire: the lines and a hit of 10 (Wiki: Tomb (Iban)); after the ashes, the lid alone", async (t) => {
  const f = player(t, { stage: STAGE.CHEST, at: [2357, 9799, 0] });
  const before = f.player.getSkillManager().getCurrentLevel(H.core.Skill.HITPOINTS);
  await H.objectOption(f, LOC.TOMBS[0], [2356, 9800]);
  H.ticks(f, 3);
  assert.ok(texts(f).includes("You hear a strange noise from below."));
  assert.equal(f.player.getSkillManager().getCurrentLevel(H.core.Skill.HITPOINTS), before - 10);

  const done = player(t, { stage: STAGE.CHEST, bits: 1 << BIT.ASHES, at: [2357, 9799, 0] });
  const full = done.player.getSkillManager().getCurrentLevel(H.core.Skill.HITPOINTS);
  await H.objectOption(done, LOC.TOMBS[0], [2356, 9800]);
  H.ticks(done, 3);
  assert.ok(!texts(done).includes("You hear a strange noise from below."));
  assert.equal(done.player.getSkillManager().getCurrentLevel(H.core.Skill.HITPOINTS), full);
});

test("the Well of Voyage searched without the doll: corrupted by Iban (Wiki transcript)", async (t) => {
  const f = player(t, { stage: STAGE.TEMPLE, at: [2138, 4647, 1] });
  await H.objectOption(f, LOC.ALTAR, [2136, 4647]);
  H.ticks(f, 2);
  assert.ok(boxes(f).includes("The Well of Voyage has been corrupted by Iban.")); // {{tbox}}
  const done = player(t, { stage: STAGE.COMPLETE, at: [2138, 4647, 1] });
  await H.objectOption(done, LOC.ALTAR, [2136, 4647]);
  H.ticks(done, 2);
  assert.ok(!boxes(done).includes("The Well of Voyage has been corrupted by Iban."), "not once Iban is dead");
});

test("Kardia's window: the door's lines without the knock; busy once she has her cat", async (t) => {
  const early = player(t, { stage: STAGE.LAIR, at: [2159, 4565, 1] });
  await H.objectOption(early, LOC.WITCH_WINDOW, [2158, 4565]);
  H.ticks(early, 2);
  assert.ok(boxes(early).includes("Inside you hear a witch. She sounds angry."));

  const looking = player(t, { stage: STAGE.NILOOF, at: [2159, 4565, 1], items: [ITEM.CAT] });
  await H.objectOption(looking, LOC.WITCH_WINDOW, [2158, 4565]);
  H.ticks(looking, 2);
  assert.ok(boxes(looking).includes("Inside you hear a witch. It sounds like she's looking for something."));
  assert.equal(count(looking, ITEM.CAT), 1, "the cat stays: it goes on the door");

  const busy = player(t, { stage: STAGE.NILOOF, bits: 1 << BIT.GAVECAT, at: [2159, 4565, 1] });
  await H.objectOption(busy, LOC.WITCH_WINDOW, [2158, 4565]);
  H.ticks(busy, 2);
  assert.ok(texts(busy).includes("The witch is busy with her cat...")); // transcript, "Distracted witch"
});

test("a second cat on the witch's door once she has hers: she is busy with her other cat (Wiki: Witch's cat)", async (t) => {
  const f = player(t, { stage: STAGE.NILOOF, bits: 1 << BIT.GAVECAT, at: [2158, 4567, 1], items: [ITEM.CAT] });
  await H.useOnObject(f, ITEM.CAT, LOC.WITCH_DOOR, [2158, 4566]);
  H.ticks(f, 3);
  assert.deepEqual(texts(f), ["The witch is busy playing with her other cat..."]);
  assert.equal(count(f, ITEM.CAT), 1);
});

test("a demon whose amulet the player holds neither aggresses nor can be attacked (Wiki: Iban's shadow)", async (t) => {
  const f = player(t, { stage: STAGE.CHEST, at: [2140, 4580, 1], items: [ITEM.AMULETS[0]] });
  const demon = H.spawn(f, NPC.OTHAINIAN, [2142, 4580, 1]);
  const other = H.spawn(f, NPC.DOOMION, [2142, 4582, 1]);
  H.tick(f);
  const area = f.player.getArea();
  assert.ok(area, "in the pass area");
  assert.equal(H.PM.callArea(area, "npcAggression", f.player, demon), false);
  assert.equal(H.PM.callArea(area, "npcAggression", f.player, other), null);
  assert.equal(H.PM.callArea(area, "canAttack", f.player, demon, null), false);
  assert.equal(H.PM.callArea(area, "canAttack", demon, f.player, null), false, "nor hits back");
  assert.equal(H.PM.callArea(area, "canAttack", f.player, other, null), null);
  assert.notEqual(H.PM.emitCanAttackDecision(f.player, demon, null).allow, false, "no global hook");
  // A manual cast still may (Wiki: "using manual magic cast still allows you to attack the demon").
  const combat = f.player.getCombat();
  const original = combat.getCastSpell;
  combat.getCastSpell = () => ({ spellId: 1 });
  t.after(() => { combat.getCastSpell = original; });
  assert.equal(H.PM.callArea(area, "canAttack", f.player, demon, null), null);
});

test("without the doll the shadow, ashes and dove are taken, and used on the doll later (Wiki: Iban's shadow; transcript)", async (t) => {
  // The shadow chest.
  const chest = player(t, { stage: STAGE.CHEST, at: [2136, 4579, 1], items: ITEM.AMULETS });
  await H.objectOption(chest, LOC.SHADOW_CHEST, [2136, 4578]);
  H.ticks(chest, 4);
  assert.equal(count(chest, ITEM.SHADOW), 1);
  for (const id of ITEM.AMULETS) assert.equal(count(chest, id), 0);
  assert.equal(H.shown(chest)?.text, "The chest opens and inside you find a strange dark liquid.");
  assert.equal(bitOn(chest, BIT.SHADOW), false);
  chest.player.getInventory().add(new H.core.Item(ITEM.DOLL, 1));
  await chest.connection.dispatch([{ type: "inventory_use_on", slot: chest.player.getInventory().getSlotForItemId(ITEM.SHADOW), itemId: ITEM.SHADOW,
    target: { kind: "inventory", slot: chest.player.getInventory().getSlotForItemId(ITEM.DOLL) } }]);
  H.tick(chest);
  assert.ok(bitOn(chest, BIT.SHADOW));
  assert.equal(count(chest, ITEM.SHADOW), 0);
  assert.ok(texts(chest).includes("You pour the strange liquid over the doll."));

  // The tomb, lit from Search (Wiki: "either by using it on the tomb or via the search option").
  const tomb = player(t, { stage: STAGE.CHEST, bits: (1 << BIT.READ_IBAN_BOOK) | (1 << BIT.BREW_TOMB), at: [2357, 9799, 0], items: [ITEM.TINDERBOX] });
  const hp = tomb.player.getSkillManager().getCurrentLevel(H.core.Skill.HITPOINTS);
  await H.objectOption(tomb, LOC.TOMBS[0], [2356, 9800]);
  H.ticks(tomb, 9);
  assert.ok(texts(tomb).includes("You light the tomb and it bursts into flames."));
  assert.equal(tomb.player.getSkillManager().getCurrentLevel(H.core.Skill.HITPOINTS), hp, "no claw when it lights");
  assert.equal(count(tomb, ITEM.ASHES), 1);
  assert.equal(H.shown(tomb)?.text, "You search the remains of the tomb and find the ashes of Iban's corpse.");
  await H.objectOption(tomb, LOC.TOMBS[0], [2356, 9800]);
  H.ticks(tomb, 2);
  assert.ok(texts(tomb).includes("You have already obtained the flesh of Iban."));
  tomb.player.getInventory().add(new H.core.Item(ITEM.DOLL, 1));
  await tomb.connection.dispatch([{ type: "inventory_use_on", slot: tomb.player.getInventory().getSlotForItemId(ITEM.ASHES), itemId: ITEM.ASHES,
    target: { kind: "inventory", slot: tomb.player.getInventory().getSlotForItemId(ITEM.DOLL) } }]);
  H.tick(tomb);
  assert.ok(bitOn(tomb, BIT.ASHES));
  assert.ok(texts(tomb).includes("You smear the ashes onto the doll."));

  // The dove's cage, gauntlets worn.
  const cage = player(t, { stage: STAGE.CHEST, bits: 1 << BIT.READ_IBAN_BOOK, at: [2134, 4703, 1], worn: [ITEM.GAUNTLETS] });
  await H.objectOption(cage, LOC.CAGE_DOVE, [2134, 4702]);
  H.ticks(cage, 3);
  assert.equal(count(cage, ITEM.DOVE), 1);
  assert.ok(texts(cage).includes("You search through the bottom of the cage and find Iban's dove."));
  cage.player.getInventory().add(new H.core.Item(ITEM.DOLL, 1));
  await cage.connection.dispatch([{ type: "inventory_use_on", slot: cage.player.getInventory().getSlotForItemId(ITEM.DOLL), itemId: ITEM.DOLL,
    target: { kind: "inventory", slot: cage.player.getInventory().getSlotForItemId(ITEM.DOVE) } }]);
  H.tick(cage);
  assert.ok(bitOn(cage, BIT.DOVE));
  assert.ok(texts(cage).includes("You smear the remains of the dove onto the doll."));
});

test("Iban's tomb searched before the fire: the claw's hit comes with the player's cry (transcript)", async (t) => {
  const f = player(t, { stage: STAGE.CHEST, at: [2357, 9799, 0] });
  const said = [];
  const force = f.player.forceChat.bind(f.player);
  f.player.forceChat = (text, ...rest) => { said.push(text); return force(text, ...rest); };
  await H.objectOption(f, LOC.TOMBS[0], [2356, 9800]);
  H.ticks(f, 2);
  assert.deepEqual(said, ["Aaarrgghhh"]);
});

// ---- third review (#7490) --------------------------------------------------------------------------------------------
test("the half-soulless bite without the gauntlets takes 10 (Wiki: Iban's dove); after Iban, the cages are empty", async (t) => {
  const hp = (f) => f.player.getSkillManager().getCurrentLevel(H.core.Skill.HITPOINTS);
  const bare = player(t, { stage: STAGE.CHEST, at: [2134, 4701, 1] });
  bare.player.getSkillManager().setCurrentLevel(H.core.Skill.HITPOINTS, 50);
  await H.objectOption(bare, LOC.CAGE_DOVE, [2134, 4702]);
  H.ticks(bare, 3);
  assert.ok(texts(bare).includes("The soulless being bites into your arm."));
  assert.equal(hp(bare), 40);

  const gloved = player(t, { stage: STAGE.CHEST, at: [2134, 4701, 1], worn: [ITEM.GAUNTLETS] });
  gloved.player.getSkillManager().setCurrentLevel(H.core.Skill.HITPOINTS, 50);
  await H.objectOption(gloved, LOC.CAGE_DOVE, [2134, 4702]);
  H.ticks(gloved, 3);
  assert.equal(hp(gloved), 50);

  const after = player(t, { stage: STAGE.COMPLETE, at: [2134, 4701, 1] });
  after.player.getSkillManager().setCurrentLevel(H.core.Skill.HITPOINTS, 50);
  await H.objectOption(after, LOC.CAGE_DOVE, [2134, 4702]);
  H.ticks(after, 3);
  assert.deepEqual(texts(after), ["You search through the bottom of the cage but find nothing."]);
  assert.equal(hp(after), 50);
});

test("a full pack without the doll finds the dove and can't take it, gauntlets or not (transcript)", async (t) => {
  for (const worn of [[], [ITEM.GAUNTLETS]]) {
    const f = player(t, { stage: STAGE.CHEST, bits: 1 << BIT.READ_IBAN_BOOK, at: [2134, 4701, 1], items: fill(28), worn });
    await H.objectOption(f, LOC.CAGE_DOVE, [2134, 4702]);
    H.ticks(f, 3);
    assert.ok(texts(f).includes("You search the cage and find Iban's dove but you don't have enough room to take it."), `worn ${worn}`);
    assert.equal(count(f, ITEM.DOVE), 0);
  }
});

test("Iban's bolts stop on a dying player: no stun over the death", async (t) => {
  withRandom(t, 0);
  const f = player(t, { stage: STAGE.TEMPLE, bits: (1 << BIT.READ_IBAN_BOOK) | ALL_ELEMENTS, at: [2142, 4648, 1] });
  f.player.getSkillManager().setCurrentLevel(H.core.Skill.HITPOINTS, 4);
  const stuns = () => f.animations.filter((a) => a.id === 848).length;
  H.ticks(f, 12);
  assert.equal(stuns(), 1, "the first aimed bolt only");
});

// ---- fourth review (#7490) -------------------------------------------------------------------------------------------
/** Ticks (f.tick) of each Iban's bolt graphic the player is sent, and of the speech's release (busy varbit to 0). */
function watchBolts(f) {
  const sender = f.player.getPacketSender();
  const bolts = [];
  const original = sender.sendGraphic.bind(sender);
  sender.sendGraphic = (graphic, ...rest) => {
    if (graphic?.getId?.() === 83 || graphic?.id === 83) bolts.push(f.tick);
    return original(graphic, ...rest);
  };
  return bolts;
}
const releaseTick = (f) => H.callsNamed(f, "sendVarbit").filter((call) => call.args[0] === 12393 && call.args[1] === 0).at(-1)?.tick;

test("Iban's first round after the speech: the first bolts four ticks after the player is free (t5733 -> t5737)", async (t) => {
  withRandom(t, 0.99);
  const f = player(t, { stage: STAGE.CHEST, bits: (1 << BIT.READ_IBAN_BOOK) | ALL_ELEMENTS, at: [2144, 4648, 1], items: [ITEM.DOLL],
    worn: [ITEM.ZAMORAK_TOP, ITEM.ZAMORAK_BOTTOM] });
  const bolts = watchBolts(f);
  await H.objectOption(f, 3333, [2143, 4648]);
  H.ticks(f, 34);
  const free = releaseTick(f);
  assert.ok(free !== undefined, "the speech's hold released");
  assert.equal(bolts[0] - free, 4);
});

test("the doll used on the well during Iban's speech ends it: the player gets there before the first bolt (Wiki)", async (t) => {
  withRandom(t, 0);
  const f = player(t, { stage: STAGE.CHEST, bits: (1 << BIT.READ_IBAN_BOOK) | ALL_ELEMENTS, at: [2144, 4648, 1], items: [ITEM.DOLL],
    worn: [ITEM.ZAMORAK_TOP, ITEM.ZAMORAK_BOTTOM] });
  f.player.getSkillManager().setCurrentLevel(H.core.Skill.HITPOINTS, 50);
  const bolts = watchBolts(f);
  await H.objectOption(f, 3333, [2143, 4648]);
  H.ticks(f, 6); // inside, held, Iban talking
  assert.equal(stage(f), STAGE.TEMPLE);
  await H.useOnObject(f, ITEM.DOLL, LOC.ALTAR, [2136, 4647]);
  H.ticks(f, 20);
  assert.equal(stage(f), STAGE.DOLL, "the doll reached the well");
  assert.equal(f.player.getSkillManager().getCurrentLevel(H.core.Skill.HITPOINTS), 50, "no bolt landed on the player");
  assert.ok(bolts.length === 0 || bolts[0] > releaseTick(f));

  // A plain click on the well during the speech doesn't end it.
  const g = player(t, { stage: STAGE.CHEST, bits: (1 << BIT.READ_IBAN_BOOK) | ALL_ELEMENTS, at: [2144, 4648, 1], items: [ITEM.DOLL],
    worn: [ITEM.ZAMORAK_TOP, ITEM.ZAMORAK_BOTTOM] });
  await H.objectOption(g, 3333, [2143, 4648]);
  H.ticks(g, 6);
  await H.objectOption(g, LOC.ALTAR, [2136, 4647]);
  H.ticks(g, 4);
  assert.equal(g.player.getLocation().getX(), 2142, "still held inside the doors");
});

test("only the doll used on the well ends Iban's speech: another item leaves the player held", async (t) => {
  const f = player(t, { stage: STAGE.CHEST, bits: (1 << BIT.READ_IBAN_BOOK) | ALL_ELEMENTS, at: [2144, 4648, 1],
    items: [ITEM.DOLL, 1925], worn: [ITEM.ZAMORAK_TOP, ITEM.ZAMORAK_BOTTOM] });
  await H.objectOption(f, 3333, [2143, 4648]);
  H.ticks(f, 6);
  await H.useOnObject(f, 1925, LOC.ALTAR, [2136, 4647]);
  H.ticks(f, 4);
  assert.equal(f.player.getLocation().getX(), 2142, "still held inside the doors");
  assert.equal(stage(f), STAGE.TEMPLE);
});

test("a bridge jumped southwards faces south: ForceMovement direction 2, sent as angle 0 (#8322)", async (t) => {
  withRandom(t, 0);
  const f = player(t, { stage: STAGE.CHEST, at: [2162, 4666, 1] });
  await H.objectOption(f, LOC.BRIDGES[0], [2162, 4663]);
  assert.equal(f.player.getForceMovement().getDirection(), 2);
  H.ticks(f, 3);
  assert.deepEqual(H.xy(f.player.getLocation()), [2162, 4662, 1]);
});

/** Into the temple for the first time: Iban speaking and the player held (t5709). */
async function inSpeech(t) {
  const f = player(t, { stage: STAGE.CHEST, bits: (1 << BIT.READ_IBAN_BOOK) | ALL_ELEMENTS, at: [2144, 4648, 1], items: [ITEM.DOLL],
    worn: [ITEM.ZAMORAK_TOP, ITEM.ZAMORAK_BOTTOM] });
  await H.objectOption(f, 3333, [2143, 4648]);
  H.ticks(f, 6);
  assert.equal(f.player.getPacketSender().getChatboxGroupId(), 231, "Iban's line is up");
  assert.equal(f.player.getPacketSender().isChatboxHeld(), true, "without a continue (t5709: events=[])");
  return f;
}

test("a click on the well during Iban's speech leaves his line up until it ends (#8322)", async (t) => {
  const f = await inSpeech(t);
  await H.objectOption(f, LOC.ALTAR, [2136, 4647]);
  H.ticks(f, 10);
  assert.equal(f.player.getPacketSender().getChatboxGroupId(), 231);
  H.ticks(f, 10);
  assert.equal(f.player.getPacketSender().getChatboxGroupId(), -1, "closed with the hold (t5733)");
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
});

test("the doll searched during Iban's speech closes his line and does nothing else; afterwards it is searched (#8322)", async (t) => {
  const f = await inSpeech(t);
  const slot = f.player.getInventory().getSlotForItemId(ITEM.DOLL);
  const search = () => f.connection.dispatch([{ type: "widget_action", widgetId: 149 << 16, groupId: 149, childId: 0, buttonNum: 2, slot, itemId: ITEM.DOLL }]);
  await search();
  H.ticks(f, 1);
  assert.equal(f.player.getPacketSender().getChatboxGroupId(), -1);
  assert.ok(!texts(f).includes("You carefully search the doll..."));
  H.ticks(f, 18);
  await search();
  H.ticks(f, 1);
  assert.ok(texts(f).includes("You carefully search the doll..."));
});

test("opening the history of Iban is enough for the brew: no page has to be turned (t4459; #8322)", async (t) => {
  const f = player(t, { stage: STAGE.CHEST, at: [2357, 9799, 0], items: [ITEM.OLD_JOURNAL, ITEM.DWARF_BREW, ITEM.DOLL] });
  await f.connection.dispatch([{ type: "widget_action", widgetId: 149 << 16, groupId: 149, childId: 0, buttonNum: 2,
    slot: f.player.getInventory().getSlotForItemId(ITEM.OLD_JOURNAL), itemId: ITEM.OLD_JOURNAL }]);
  H.ticks(f, 1);
  await H.useOnObject(f, ITEM.DWARF_BREW, LOC.TOMBS[0], [2356, 9800]);
  H.ticks(f, 3);
  assert.ok(texts(f).includes("You pour the brew over the tomb."));
});

test("a click on the tick Iban's line opens, before the hold, leaves it up; the doll on the well still ends it (#8322)", async (t) => {
  const line = (f) => f.player.getPacketSender().getChatboxGroupId();
  const opening = async (x = 2144) => {
    const f = player(t, { stage: STAGE.CHEST, bits: (1 << BIT.READ_IBAN_BOOK) | ALL_ELEMENTS, at: [x, 4648, 1], items: [ITEM.DOLL],
      worn: [ITEM.ZAMORAK_TOP, ITEM.ZAMORAK_BOTTOM] });
    await H.objectOption(f, 3333, [2143, 4648]);
    for (let i = 0; i < 5 && line(f) !== 231; i++) H.ticks(f, 1);
    assert.equal(line(f), 231);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, "the hold has not begun");
    return f;
  };
  for (const click of [
    (f) => H.objectOption(f, LOC.ALTAR, [2136, 4647]),
    (f) => f.connection.dispatch([{ type: "move", worldX: 2138, worldY: 4647, modifierFlags: 0, run: false }]),
    // The doll on anything but the well.
    (f) => f.connection.dispatch([{ type: "inventory_use_on", slot: 0, itemId: ITEM.DOLL, target: { kind: "npc", id: 1 } }]),
    (f) => H.useOnObject(f, ITEM.DOLL, 3333, [2143, 4648]),
  ]) {
    const f = await opening();
    await click(f);
    H.ticks(f, 10);
    assert.equal(line(f), 231);
    assert.equal(f.player.getLocation().getX(), 2142, "held inside the doors");
  }
  // Still on the doors' outer side the doll can't reach the well: the click is dropped and the speech goes on.
  const early = await opening();
  early.player.setLocation(new core.Location(2144, 4648, 1));
  await H.useOnObject(early, ITEM.DOLL, LOC.ALTAR, [2136, 4647]);
  H.ticks(early, 5);
  assert.equal(line(early), 231);
  assert.equal(stage(early), STAGE.CHEST + 1);
  // Inside, it ends the speech.
  for (const x of [2144, 2145]) {
    const doll = await opening(x);
    await H.useOnObject(doll, ITEM.DOLL, LOC.ALTAR, [2136, 4647]);
    H.ticks(doll, 25);
    assert.equal(stage(doll), STAGE.DOLL);
  }
});

for (const cancel of [true, false]) {
  test(`temple camera resets only its own view on ${cancel ? "cancellation" : "completion"}`, async (t) => {
    withRandom(t, 0);
    for (const replace of [false, true]) {
      const f = player(t, { stage: STAGE.CHEST, at: [2162, 4666, 1] });
      await H.objectOption(f, LOC.BRIDGES[0], [2162, 4663]);
      H.ticks(f, 6);
      assert.equal(H.callsNamed(f, "sendCameraMoveTo").length, 1);
      if (cancel) core.StatementDialogue.send(f.player, "Replacement");
      if (replace) f.player.getPacketSender().sendCameraMoveTo(2161, 4648, 900).sendCameraLookAt(2139, 4648, 700);
      H.ticks(f, cancel ? 2 : 12);
      assert.equal(H.callsNamed(f, "sendCameraReset").length, replace ? 0 : 1);
    }
  });
}
