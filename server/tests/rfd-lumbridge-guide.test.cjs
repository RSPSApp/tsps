// From server/: node --test tests/rfd-lumbridge-guide.test.cjs (after yarn build).
// Recipe for Disaster, Freeing the Lumbridge Guide (#8302), in a real, headless world against the recording
// RFD-LumbridgeGuide (rev 243.1): who faces whom in the egg quiz's vision, and what Aris says once a rescue's scroll closes.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const path = require("node:path");
const { scenario } = require("./helpers/scenario.cjs");
const { PluginManager } = require(path.resolve(__dirname, "../dist/plugins/PluginManager"));
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");
const { PEOPLE } = require("../plugins/quests/quests/LumbridgeGuide.RecipeForDisaster");

const TRAIBORN = 5081, TRAIBORN_TILE = [3112, 3162, 1];
const VISION_AT = [2579, 4625], PERSON = [2580, 4630];
const SCROLL = 153, SCROLL_CLOSE = 16;
const FLAGS = "recipe-for-disaster:rescues";
const GUIDE_QUESTS = Object.fromEntries(["Big Chompy Bird Hunting", "Biohazard", "Demon Slayer", "Murder Mystery",
  "Nature Spirit", "Witch's House"].map((name) => [name, "complete"]));

const xyz = (tile) => tile && [tile.getX(), tile.getY(), tile.getZ()];
const shown = (player) => {
  const menu = MultiChatboxPrompt.getPending(player);
  return menu ? { options: menu.options } : { text: player.getDialogueManager().getCurrent()?.getText?.() };
};

/** The player's clicks as the client's packets, in the order given, on one tick. */
function clicks(s) {
  const connection = new ClientConnection({ kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} });
  connection.player = s.player;
  return async (packets, ticks = 1) => {
    await connection.dispatch(packets);
    connection.processTurnPackets();
    await s.ticks(ticks);
  };
}

async function talkOn(s, send, picks) {
  for (let i = 0; i < 60; i++) {
    const { options, text } = shown(s.player);
    if (options) {
      const pick = picks.find((entry) => options.includes(entry));
      if (!pick) return;
      await send([{ type: "dialogue_continue", widgetId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: options.indexOf(pick) + 1 }]);
    } else if (text) {
      const group = s.player.getPacketSender().getChatboxGroupId();
      await send([{ type: "dialogue_continue", widgetId: (group << 16) | 5, childIndex: -1 }]);
    } else return;
  }
}

test("the egg quiz: the player faces the egg's person in every vision, and Traiborn back in the tower", async (t) => {
  const s = await scenario(t, { at: [3111, 3162, 1], quests: { "Recipe for Disaster": 4 }, inventory: ["Egg"], seed: 3 });
  s.player.setAttribute("recipe-for-disaster:guide-stage", 2);
  const traiborn = s.core.NPC.create(TRAIBORN, new s.core.Location(...TRAIBORN_TILE));
  s.core.World.getNpcs().add(traiborn);
  t.after(() => s.core.World.getNpcs().remove(traiborn));
  await s.ticks(2);
  const send = clicks(s);
  await send([{ type: "npc_option", index: traiborn.getIndex(), clickType: 1 }], 2);
  await talkOn(s, send, ["Ask about helping the Lumbridge Guide.", "Okay. Let's start!"]);

  for (let round = 1; round <= 3; round++) {
    const inVision = () => s.player.getArea()?.getName?.() === "lumbridge-guide-vision scene";
    for (let i = 0; i < 10 && !inVision(); i++) await s.ticks(1);
    assert.ok(inVision(), `round ${round}: the vision opens`);
    const area = s.player.getArea();
    const source = (tile) => xyz(area.toSource(tile)).slice(0, 2);
    assert.deepEqual(source(s.player.getLocation()), VISION_AT);
    // Ticks 635-636, 791-792, 821-822, 854-855: down on one tick, turned to the person's tile on the next.
    await s.ticks(1);
    assert.deepEqual(source(s.player.getPositionToFace()), PERSON, `round ${round}: turned before the screen fades in`);
    let person = null;
    for (let i = 0; i < 20 && inVision(); i++) {
      assert.deepEqual(source(s.player.getPositionToFace()), PERSON, `round ${round}: and stays turned`);
      for (const npc of s.core.World.getNpcs()) if (npc?.getOwner?.() === s.player) person = PEOPLE.find((entry) => entry.npc === npc.getId()) ?? person;
      await s.ticks(1);
    }
    assert.ok(person, `round ${round}: somebody hatched`);
    for (let i = 0; i < 10 && !shown(s.player).text; i++) await s.ticks(1);
    assert.equal(shown(s.player).text, "Name that person!");
    // Ticks 657-658, 813-814, 843-844: the player to Traiborn with the question, Traiborn to the player on the next.
    assert.deepEqual(xyz(s.player.getPositionToFace()), TRAIBORN_TILE, `round ${round}: back to Traiborn`);
    await s.ticks(1);
    assert.equal(traiborn.getInteractingMobile(), s.player, `round ${round}: Traiborn looks at the player`);
    await talkOn(s, send, [person.names[person.answer]]);
  }
  assert.equal(s.player.getAttribute("recipe-for-disaster:guide-state") & 1, 1, "three names enchant the egg");
});

const button = { type: "widget_action", groupId: SCROLL, childId: SCROLL_CLOSE, widgetId: (SCROLL << 16) | SCROLL_CLOSE, buttonNum: 1 };
const close = { type: "interface_close" };
const RESCUES = [
  { name: "the Mountain Dwarf", loc: 12330, item: "DWARVEN_ROCK_CAKE_2", flag: 1, quests: { "Fishing Contest": "complete" } },
  { name: "the goblin generals", loc: 12332, item: "SLOP_OF_COMPROMISE", flag: 2, quests: { "Goblin Diplomacy": "complete" } },
  { name: "Pirate Pete", loc: 12337, item: "COOKED_FISHCAKE", flag: 4 },
  { name: "the Lumbridge Guide", loc: 12339, item: "CAKE_OF_GUIDANCE", flag: 8, quests: GUIDE_QUESTS },
  { name: "Skrach", loc: 12343, item: "COOKED_JUBBLY", flag: 32, quests: { "Big Chompy Bird Hunting": "complete" } },
  { name: "Sir Amik", loc: 12345, item: "BRULEE_SUPREME", flag: 64, quests: { all: "complete", "Recipe for Disaster": 4 } },
];

/** `rescue`'s dish used on the frozen guest with `freed` already saved: the scroll is open. */
async function handIn(t, rescue, freed) {
  const s = await scenario(t, { at: [1866, 5349, 0], quests: { ...rescue.quests, "Recipe for Disaster": 4 },
    skills: { cooking: 75, firemaking: 50, agility: 60 } });
  s.player.setAttribute("recipe-for-disaster:feast-seen", true);
  s.player.setAttribute(FLAGS, freed);
  PluginManager.emitPlayerLogin({ player: s.player, username: s.username, isNewAccount: false });
  await s.ticks(2);
  s.player.getInventory().adds(s.core.ItemIdentifiers[rescue.item], 1);
  const guest = s.core.MapObjects.ownerObjectsInScene(s.player, 1855, 5338, 32).find((object) => object.getId() === rescue.loc);
  assert.ok(guest, `${rescue.name} sits frozen at the table`);
  const at = guest.getLocation();
  s.sdk.client.write.useItemOnLoc(0, at.getX(), at.getY(), rescue.loc);
  for (let i = 0; i < 20 && s.player.getInterfaceId() !== SCROLL; i++) await s.ticks(1);
  assert.equal(s.player.getInterfaceId(), SCROLL, `${rescue.name}: the scroll is open`);
  assert.equal(Number(s.player.getAttribute(FLAGS)), freed | rescue.flag, `${rescue.name} is freed`);
  await s.ticks(2);
  return s;
}

for (const rescue of RESCUES) {
  test(`${rescue.name}: Aris counts who is left once the scroll closes, however the client closes it`, async (t) => {
    // Tick 2407 is close then button; the web client sends the button first; Esc is the close alone.
    for (const packets of [[close, button], [button, close], [button], [close]]) {
      const s = await handIn(t, rescue, 0);
      const send = clicks(s);
      for (const packet of packets) await send([packet]);
      assert.equal(shown(s.player).text, "Good work adventurer, I've teleported them away to safety! You only have 7 council members left to protect!",
        packets.map(({ type }) => type).join(" then "));
      assert.equal(s.sdk.client.read.getVarbit(1852), 1);
    }
  });

  test(`${rescue.name} freed last: Aris restarts time instead of counting nobody`, async (t) => {
    const s = await handIn(t, rescue, 255 & ~rescue.flag);
    await clicks(s)([button, close]); // the web client's order
    const lines = [];
    for (let i = 0; i < 115; i++) {
      const text = s.sdk.client.read.getDialog()?.text;
      if (text && lines.at(-1) !== text) lines.push(text);
      await s.ticks(1);
    }
    assert.match(lines[0] ?? "", /^Now you've freed them all, I'll restart time/);
    assert.equal(lines.some((text) => /council members? left/.test(text)), false, JSON.stringify(lines));
    assert.deepEqual(xyz(s.player.getLocation()), [3211, 3223, 0], "the all-freed scene ends in the castle (RFD-KingAwowogei tick 4632)");
    assert.equal(s.player.getMovementQueue().isMovementBlocked(), false);
    assert.equal(s.sdk.client.read.getVarbit(1850), 4);
    assert.equal(s.sdk.client.read.getVarbit(1852), 8);
  });
}

test("the Guide in Lumbridge and Sir Amik in Falador aren't frozen: their dish does nothing there (#8302)", async (t) => {
  for (const [id, at, item, flag, quests] of [[306, [3238, 3220, 0], "CAKE_OF_GUIDANCE", 8, GUIDE_QUESTS],
    [4771, [2960, 3336, 2], "BRULEE_SUPREME", 64, { all: "complete" }]]) {
    const s = await scenario(t, { at: [at[0], at[1] - 1, at[2]], quests: { ...quests, "Recipe for Disaster": 4 }, skills: { cooking: 75 } });
    s.player.setAttribute("recipe-for-disaster:feast-seen", true);
    s.player.setAttribute(FLAGS, 255 & ~flag);
    const npc = s.core.NPC.create(id, new s.core.Location(...at));
    s.core.World.getNpcs().add(npc);
    t.after(() => s.core.World.getNpcs().remove(npc));
    s.player.getInventory().adds(s.core.ItemIdentifiers[item], 1);
    await s.ticks(2);
    s.sdk.client.write.useItemOnNpc(0, npc.getIndex());
    await s.ticks(6);
    assert.equal(s.player.getInventory().contains(s.core.ItemIdentifiers[item]), true, `${id} doesn't take it`);
    assert.equal(Number(s.player.getAttribute(FLAGS)), 255 & ~flag);
    assert.notEqual(s.player.getInterfaceId(), SCROLL);
  }
});

test("a window opened over the last scroll doesn't stay over Aris's scene", async (t) => {
  const s = await handIn(t, RESCUES.find(({ flag }) => flag === 8), 247);
  await clicks(s)([{ type: "widget_action", groupId: 387, childId: 1, widgetId: (387 << 16) | 1, buttonNum: 1 }], 1);
  assert.equal(s.player.getInterfaceId(), 84, "Equipment stats takes the scroll's place");
  await s.ticks(6);
  assert.equal(s.player.getInterfaceId(), -1);
  assert.match(s.sdk.client.read.getDialog()?.text ?? "", /^Now you've freed them all/);
  await s.ticks(105);
  assert.deepEqual(xyz(s.player.getLocation()), [3211, 3223, 0]);
});
