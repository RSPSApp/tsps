// Run from server/: node --test tests/player-sdk-interface-text.test.cjs
//
// An interface's own words (a piano's key letters, a lock's labels) are in the client's cache and never sent. Quest Helper reads them to
// tell that the interface is open: without them Misthalin Mystery's piano was "Play the piano" for ever, though it was open.
"use strict";
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");

const PIANO = 554;
const KEY_C = (PIANO << 16) | 20;
const KEY_D = (PIANO << 16) | 21;

test("an open interface's own text is in the read of its components and in the Quest Helper snapshot", async (t) => {
  const bot = await scenario(t, { at: [3222, 3222, 0] });
  const texts = (snapshot) => new Map(snapshot.widgets.map((widget) => [widget.id, widget.text]));
  const { result: closed } = await bot.run(async (sdk) => ({ components: sdk.client.read.interfaceComponents(PIANO), snapshot: sdk.client.read.getQuestHelperSnapshot() }));
  assert.equal(closed.components.find((c) => c.uid === KEY_C).text, "C");
  assert.equal(texts(closed.snapshot).has(KEY_C), false, "a closed interface shows nothing");

  bot.player.getPacketSender().sendInterface(PIANO);
  bot.player.getPacketSender().sendString("changed", KEY_D);
  await bot.ticks(1);
  const { result: open } = await bot.run(async (sdk) => sdk.client.read.getQuestHelperSnapshot());
  assert.equal(texts(open).get(KEY_C), "C");
  assert.equal(texts(open).get(KEY_D), "changed", "a text the server sent replaces the cache's");
  assert.equal(open.widgets.length, new Set(open.widgets.map((widget) => widget.id)).size, "each widget once");
  assert.ok(texts(open).has(PIANO << 16), "the interface itself is there");
});

test("the Quest Helper snapshot carries the weight the run orb shows (Temple of Ikov asks for it)", async (t) => {
  const bot = await scenario(t, { at: [3222, 3222, 0], inventory: ["Rune platebody"] });
  await bot.ticks(2);
  const { result: weights } = await bot.run(async (sdk) => [sdk.client.read.getQuestHelperSnapshot().weight]);
  assert.ok(weights[0] > 0, "a platebody weighs something");
  assert.equal(weights[0], bot.player.getWeightKg());
});

test("in a private copy of a place the snapshot names the place it copies, as the client's map rebuild did (Fight Arena's ogre was 'talk to Sammy' for ever)", async (t) => {
  const bot = await scenario(t, { at: [3222, 3222, 0] });
  const snapshot = async () => (await bot.run(async (sdk) => sdk.client.read.getQuestHelperSnapshot())).result;
  // What Quest Helper does with it (RuneLite's WorldPoint.fromLocalInstance): the zone the player stands in, and the map tile it copies.
  const copied = (snap) => {
    const { x, y, plane } = snap.localPlayer;
    const packed = snap.instanceTemplateChunks[plane][(x - snap.baseX) >> 3][(y - snap.baseY) >> 3];
    return [((packed >> 14) & 0x3ff) * 8 + (x & 7), ((packed >> 3) & 0x7ff) * 8 + (y & 7), (packed >> 24) & 3];
  };
  assert.equal("instanceTemplateChunks" in (await snapshot()), false, "the open world is not a copy");

  const area = new bot.core.TemplatedInstanceArea(4, 4);
  for (let x = 0; x < 4; x++) for (let y = 0; y < 4; y++) area.setChunk(0, x, y, { sourceChunkX: 402 + x, sourceChunkY: 402 + y, sourcePlane: 0, rotation: 0 });
  area.enter(bot.player);
  bot.player.moveTo(area.tile(3, 3, 0));
  await bot.ticks(3);
  const entered = await snapshot();
  assert.deepEqual(copied(entered), [402 * 8 + 3, 402 * 8 + 3, 0]);

  // Two zones on, the client still holds the map it built on the way in: the base is that map's, not the player's.
  bot.player.moveTo(area.tile(19, 11, 0));
  await bot.ticks(3);
  const moved = await snapshot();
  assert.equal(moved.localPlayer.x - entered.localPlayer.x, 16);
  assert.equal(moved.baseX, entered.baseX, "no new map was sent");
  assert.deepEqual(copied(moved), [402 * 8 + 19, 402 * 8 + 11, 0]);

  area.leave(bot.player, false);
  bot.player.moveTo(new bot.core.Location(3222, 3218, 0));
  await bot.ticks(3);
  assert.equal("instanceTemplateChunks" in (await snapshot()), false, "out again");
});

test("the open interface's components carry the place, model and hidden flag they are drawn with (Tower of Life's pipe machine and cage are solved from those)", async (t) => {
  const bot = await scenario(t, { at: [3222, 3222, 0] });
  const [PIPES, CAGE] = [511, 509];
  const [PIECE, SIDE, BAR] = [(PIPES << 16) | 10, (CAGE << 16) | 5, (CAGE << 16) | 7];
  const sender = bot.player.getPacketSender();
  const drawn = async () => new Map((await bot.run(async (sdk) => sdk.client.read.getQuestHelperSnapshot())).result.widgets.map((widget) => [widget.id, widget]));

  await drawn(); // the first read starts the view: it holds what is sent from then on
  sender.sendInterface(PIPES);
  await bot.ticks(1);
  const cached = (await drawn()).get(PIECE);
  assert.ok([cached.originalX, cached.originalY, cached.modelId].every(Number.isInteger), "where the cache draws it, before the server moved it");
  sender.sendInterfacePosition(PIECE, 83, 80);
  sender.sendInterfaceRawModel(PIECE, 22531);
  await bot.ticks(1);
  const moved = (await drawn()).get(PIECE);
  assert.deepEqual([moved.originalX, moved.originalY, moved.modelId], [83, 80, 22531], "what the server sent replaces the cache's");

  sender.sendInterface(CAGE);
  sender.sendInterfaceDisplayState(SIDE, true);
  await bot.ticks(1);
  const cage = await drawn();
  assert.equal(cage.has(PIECE), false, "the closed interface is gone");
  assert.equal(cage.get(SIDE).hidden, true);
  assert.equal(cage.get(BAR).hidden, true, "a part of a hidden part is hidden");
  sender.sendInterfaceDisplayState(SIDE, false);
  await bot.ticks(1);
  assert.equal((await drawn()).get(BAR).hidden, false);
});

test("a puzzle in a side panel is drawn too (Enlightened Journey's Balloon Controls: the guide stayed on the step before the flight)", async (t) => {
  const bot = await scenario(t, { at: [3222, 3222, 0] });
  const snapshot = async () => (await bot.run(async (sdk) => sdk.client.read.getQuestHelperSnapshot())).result;
  const controls = async () => (await snapshot()).widgets.find((widget) => widget.id === ((471 << 16) | 1))?.text;
  assert.equal(await controls(), undefined);
  bot.player.getPacketSender().sendSubInterface((161 << 16) | 74, 471, 0); // toplevel's side_modal
  await bot.ticks(1);
  assert.equal(await controls(), "Balloon Controls");
});

test("a window's title, which the client's own frame script draws, is in the snapshot as that window's second child (Misthalin Mystery's switch panel was never known to be open)", async (t) => {
  const bot = await scenario(t, { at: [3222, 3222, 0] });
  const sender = bot.player.getPacketSender();
  const snapshot = async () => (await bot.run(async (sdk) => sdk.client.read.getQuestHelperSnapshot())).result;
  await snapshot(); // the first read starts the view: it holds what is sent from then on
  const frame = async (group, component) => {
    sender.sendInterface(group);
    await bot.ticks(1);
    return (await snapshot()).widgets.find((widget) => widget.id === ((group << 16) | component)).dynamicChildren;
  };
  // Quest Helper asks for (555, 1, 1) and (738, 2, 1): the frame, then the child the script makes for the words.
  assert.deepEqual(await frame(555, 1), [{ id: (555 << 16) | 1, index: 1, text: "Gemstone switch panel" }]);
  assert.deepEqual(await frame(738, 2), [{ id: (738 << 16) | 2, index: 1, text: "Fairy Ring Power Relay" }]);
  assert.equal(await frame(PIANO, 1), undefined, "a window with no frame has no title");
});

test("the lines of a window are in the snapshot as the children of what holds them (Beneath Cursed Sands' riddle was read for ever)", async (t) => {
  const bot = await scenario(t, { at: [3222, 3222, 0] });
  const sender = bot.player.getPacketSender();
  const snapshot = async () => (await bot.run(async (sdk) => sdk.client.read.getQuestHelperSnapshot())).result;
  await snapshot(); // the first read starts the view: it holds what is sent from then on
  // As Tomb.BeneathCursedSands.js opens its plaque: the lines, then the window. Quest Helper joins the texts of 749:2's static children.
  const PLAQUE = 749;
  const uid = (component) => (PLAQUE << 16) | component;
  sender.sendString("To the one that arrived first,", uid(3));
  sender.sendString("he offered a carving.", uid(4));
  sender.sendInterface(PLAQUE);
  await bot.ticks(1);
  const { widgets } = await snapshot();
  const lines = widgets.find((widget) => widget.id === uid(2)).staticChildren;
  assert.deepEqual(lines.slice(0, 2).map(({ id, text }) => [id, text]), [[uid(3), "To the one that arrived first,"], [uid(4), "he offered a carving."]]);
  assert.equal(lines.length, 11, "749:3 to 749:13");
  assert.equal(widgets.find((widget) => widget.id === uid(3)).staticChildren, undefined, "a line holds nothing");
});

test("a window's part is the same whether it is read from the list or as a child (Beneath Cursed Sands' pillar puzzle had no model)", async (t) => {
  const bot = await scenario(t, { at: [3222, 3222, 0] });
  const snapshot = async () => (await bot.run(async (sdk) => sdk.client.read.getQuestHelperSnapshot())).result;
  await snapshot(); // the first read starts the view: it holds what is sent from then on
  const PILLARS = 750;
  bot.player.getPacketSender().sendInterface(PILLARS);
  await bot.ticks(1);
  // Compared in the script: what it returns is cut off at a depth.
  const { result } = await bot.run(async (sdk) => {
    const { widgets } = sdk.client.read.getQuestHelperSnapshot();
    const listed = new Map(widgets.map((widget) => [widget.id, JSON.stringify(widget)]));
    const children = widgets.filter(({ id }) => id >> 16 === 750).flatMap((widget) => widget.staticChildren ?? []);
    return { children: children.map(({ id }) => id), other: children.filter((child) => JSON.stringify(child) !== listed.get(child.id)).map(({ id }) => id) };
  });
  assert.ok(result.children.includes((PILLARS << 16) | 3), "750:3, which Quest Helper reads the model of, is inside another");
  // Quest Helper's bridge keeps the first of two with one id, and that is often the child.
  assert.deepEqual(result.other, []);
});
