// From server/: node --test tests/underground-pass-playthrough.test.cjs (after yarn build).
//
// Underground Pass from King Lathas's offer to the completion scroll in one go, by one player: every step is its real click, talk
// or item use, sent as a packet, and may be done only once. `retries` counts the steps that had to be done again because
// something cut them short: none may be. The walk between two places is skipped, and so are the fights: Kalrag's death is
// reported as the server reports it, and what the paladins and the demons drop is put in the pack.
//
// Then the same with every step broken off as soon as it changes the player's stage, bits, pack or tile, in one way after the
// other: whatever was still to come of it is lost, and the player must be able to go on from there with no new login.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const H = require("./between-a-rock-harness.cjs");
const QuestRuntime = require("../plugins/quests/QuestRuntime");
const { STAGE, BIT, NPC, ITEM, BITS_ATTRIBUTE } = require("../plugins/quests/undergroundpass/Common.UndergroundPass");
const Upper = require("../plugins/quests/undergroundpass/Upper.UndergroundPass");
const Lair = require("../plugins/quests/undergroundpass/Lair.UndergroundPass");

const SCROLL = 153, DIARY = 392, BUSY = 12393, ATMOSPHERE = (161 << 16) | 1;
let core;
const quest = (key) => QuestRuntime.getRegisteredQuests().findLast((entry) => entry.key === key);

before(async () => {
  core = await H.boot();
  for (const [x, y] of [[2579, 3292], [2433, 3313], [2495, 9716], [2473, 9716], [2451, 9716], [2443, 9718], [2460, 9699], [2451, 9688], [2443, 9677],
    [2418, 9681], [2416, 9698], [2382, 9668], [2454, 9683], [2416, 9674], [2393, 9656], [2374, 9640], [2392, 9627], [2397, 9605],
    [2371, 9603], [2371, 9666], [2423, 9719], [2373, 9718], [2173, 4725], [2150, 4546], [2336, 9794], [2315, 9801], [2131, 4602], [2158, 4566],
    [2327, 9799], [2356, 9800], [2356, 9911], [2134, 4702], [2136, 4578], [2147, 4583], [2162, 4663], [2143, 4647], [2482, 9607], [2442, 9608]]) core.RegionManager.loadMapFiles(x, y);
});
after(() => H.shutdown());

const exits = require("./underground-pass-exits-harness.cjs")(() => core);
const BREAKS = {
  Escape: exits.CLICKS.Escape,
  "a move": exits.LEAVE["moved to their own tile"],
  "another feature's box": exits.otherBox,
  "a bank": exits.WINDOWS["the bank"][0],
};

test("the quest from start to end, no step done twice", (t) => play(t));
for (const [way, leave] of Object.entries(BREAKS)) {
  test(`the quest from start to end, every step broken off by ${way} at its first change`, (t) => play(t, leave));
}

async function play(t, leave = null) {
  t.mock.method(Math, "random", () => 0); // every roll a success
  const f = H.actor(t, { at: [2578, 3292, 1] }), { player } = f, sender = player.getPacketSender();
  quest("biohazard").setStage(player, quest("biohazard").completionValue);
  for (const skill of ["HITPOINTS", "AGILITY", "THIEVING", "RANGED", "CRAFTING"]) {
    player.getSkillManager().setMaxLevels(core.Skill[skill], 80, false).setCurrentLevels(core.Skill[skill], 80, false);
  }
  const varbits = new Map(), varbit = sender.sendVarbit.bind(sender);
  sender.sendVarbit = (id, value, ...rest) => { varbits.set(id, value); return varbit(id, value, ...rest); };

  const retries = [];
  const stage = () => quest("underground_pass").getStage(player);
  const bit = (index) => ((Number(player.getAttribute(BITS_ATTRIBUTE)) >>> index) & 1) === 1;
  const count = (id) => player.getInventory().getAmount(id);
  const at = () => H.xy(player.getLocation());
  const state = () => JSON.stringify([stage(), Number(player.getAttribute(BITS_ATTRIBUTE)) | 0, at(),
    player.getInventory().getItems().filter((item) => item?.getId() > 0).map((item) => [item.getId(), item.getAmount()])]);
  const near = ([x, y, z = 0]) => { const p = at(); return Math.abs(p[0] - x) + Math.abs(p[1] - y) <= 1 && p[2] === z; };
  const give = (...ids) => { for (const id of ids) player.getInventory().add(new core.Item(...[id].flat()), false); };
  let start = null;
  const go = (tile) => { start = tile; player.setLocation(new core.Location(...tile)); H.ticks(f, 2); };
  const packet = (entry) => f.connection.dispatch([entry]);
  const loc = (id, [x, y], clickType = 1) => () => packet({ type: "object_option", id, x, y, clickType });
  const use = (itemId, objectId, [x, y]) => () => packet({ type: "item_on_object", objectId, x, y, itemId,
    slot: player.getInventory().getSlotForItemId(itemId), widgetId: core.Inventory.INTERFACE_ID });
  const free = () => !player.getMovementQueue().isMovementBlocked() && varbits.get(BUSY) !== 1
    && sender.getSubInterfaceAt(ATMOSPHERE) === undefined && sender.getChatboxGroupId() < 0;

  /** Everything that is up is answered until nothing is, and the player is let go. */
  async function settle(picks, done, stop = () => false) {
    for (let i = 0, quiet = 0; i < 140 && quiet < 3 && !stop(); i++) {
      const line = H.shown(f);
      if (sender.isSubInterfaceOpen(SCROLL)) return;
      if (line && !sender.isChatboxHeld()) {
        quiet = 0;
        if (line.who === "menu") {
          const { options } = H.MultiChatboxPrompt.getPending(player);
          await H.choose(f, picks.find((pick) => options.includes(pick)) ?? options.at(-1)); // the last one leaves the talk
        }
        else await H.continueLine(f);
      } else if (player.getInterfaceId() > 0 || sender.getOpenSubInterfaces().some(({ groupId }) => groupId === DIARY)) {
        quiet = 0;
        await packet({ type: "interface_close" });
        H.tick(f);
      } else {
        H.tick(f);
        quiet = done() && free() ? quiet + 1 : 0;
      }
    }
  }
  async function step(name, act, done, picks = []) {
    assert.equal(done(), false, `${name}: not done yet`);
    if (leave) {
      const had = state();
      await act();
      await settle(picks, done, () => state() !== had);
      await leave(f);
      H.ticks(f, 40); // the longest scene, and nobody answers
      sender.sendInterfaceRemoval();
      H.ticks(f, 3);
      assert.equal(player.getMovementQueue().isMovementBlocked(), false, `${name}: broken off, they can walk`);
      if (done()) return;
      go(start);
    }
    for (let tries = 0; tries < 3; tries++) {
      if (tries) retries.push(name);
      await act();
      await settle(picks, done);
      if (done()) break;
    }
    assert.ok(done(), `${name}: ${JSON.stringify([stage(), at(), H.shown(f), f.messages.slice(-3).map(({ text }) => text)])}`);
    if (!sender.isSubInterfaceOpen(SCROLL)) assert.ok(free(), `${name}: the player is let go: ${JSON.stringify([varbits.get(BUSY), sender.getChatboxGroupId(), player.getMovementQueue().isMovementBlocked(), sender.getSubInterfaceAt(ATMOSPHERE) !== undefined])}`);
  }
  async function talk(name, id, [x, y, z], done, picks) {
    go([x + 1, y, z]);
    const npc = H.spawn(f, id, [x, y, z]);
    await step(name, () => packet({ type: "npc_option", index: npc.getIndex(), clickType: 1 }), done, picks);
    core.World.getNpcs().remove(npc);
    f.npcs.splice(f.npcs.indexOf(npc), 1);
  }
  const answerMake = async () => {
    for (let i = 0; i < 6 && !player.getCreationMenu(); i++) H.tick(f);
    await packet({ type: "dialogue_continue", widgetId: (270 << 16) | 15, childIndex: 1 });
  };
  const { LOC, TEXT } = Upper;

  // ---- the way in ----
  await talk("King Lathas's offer", NPC.LATHAS, [2578, 3292, 1], () => stage() === STAGE.STARTED, ["I am. What's our plan?", "Yes."]);
  await talk("Koftik outside", NPC.KOFTIK_OUTSIDE, [2435, 3314, 0], () => stage() === STAGE.KOFTIK, ["Tell me more..."]);
  await step("the cave entrance", loc(LOC.CAVE_ENTRANCE, [2433, 3313]), () => at()[1] > 9000);
  go([2458, 9713, 0]);
  await step("a rockslide", loc(LOC.ROCKSLIDE, [2458, 9712]), () => at()[1] < 9713);
  await talk("Koftik at the bridge", NPC.KOFTIK_BRIDGE, [2448, 9716, 0], () => bit(BIT.FOUND_BRIDGE), ["No.", "What does it say?", "I'll take a look later."]);

  // ---- the bridge ----
  go([2452, 9716, 0]);
  await step("the cloths", async () => {
    await loc(LOC.EQUIPMENT, [2452, 9715])();
    for (let i = 0; i < 6 && !sender.hasInputPrompt(); i++) H.tick(f);
    await packet({ type: "dialogue_amount", amount: 5 });
  }, () => count(ITEM.DAMP_CLOTH) >= 5);
  give([ITEM.STEEL_ARROW, 5], ITEM.TINDERBOX);
  await step("cloth round an arrow", async () => {
    const pack = player.getInventory();
    await packet({ type: "inventory_use_on", slot: pack.getSlotForItemId(ITEM.DAMP_CLOTH), itemId: ITEM.DAMP_CLOTH, target: { kind: "inventory", slot: pack.getSlotForItemId(ITEM.STEEL_ARROW) } });
    await answerMake();
  }, () => count(ITEM.STEEL_UNLIT) > 0);
  await step("the arrow lit", async () => { await use(ITEM.STEEL_UNLIT, LOC.FIRE, [2451, 9715])(); await answerMake(); }, () => count(ITEM.STEEL_LIT) > 0);
  player.getInventory().delete(ITEM.STEEL_LIT, count(ITEM.STEEL_LIT));
  player.getEquipment().setItem(core.Equipment.AMMUNITION_SLOT, new core.Item(ITEM.STEEL_LIT, 5));
  player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(841, 1));
  go([2446, 9721, 0]);
  await step("the guide rope", loc(LOC.GUIDE_ROPE, [2443, 9718]), () => stage() === STAGE.BRIDGE && at()[0] < 2444);

  // ---- to the well ----
  give(ITEM.ROPE, ITEM.PLANK);
  go([2459, 9699, 0]);
  await step("the rope swing", use(ITEM.ROPE, LOC.ROCK_NO_ROPE, [2460, 9699]), () => at()[0] >= 2466);
  go([2451, 9688, 0]);
  await step("the pipe", loc(LOC.PIPE, [2451, 9689]), () => at()[1] !== 9688, ["Yes."]);
  go([2444, 9677, 0]);
  await step("a spear trap", loc(LOC.SPEAR_TRAP, [2443, 9677]), () => near([2442, 9677]), [TEXT.DISARM_YES]);
  go([2418, 9680, 0]);
  await step("the plank on a flat rock", use(ITEM.PLANK, LOC.FLAT_ROCK, [2418, 9681]), () => near([2418, 9682]));
  go([2383, 9668, 0]);
  await step("the log trap", loc(LOC.LOG_TRAP, [2382, 9668]), () => count(ITEM.ORBS[0]) === 1, [TEXT.DISARM_YES]);
  go([2416, 9697, 0]);
  await step("an orb", loc(LOC.ORBS[3], [2416, 9698]), () => count(ITEM.ORBS[3]) === 1);
  give(ITEM.ORBS[1], ITEM.ORBS[2]);
  go([2454, 9682, 0]);
  for (const index of [0, 1, 2, 3]) await step(`orb ${index + 1} in the furnace`, loc(LOC.FURNACE, [2454, 9683], 2), () => bit(BIT.ORB[index]));
  go([2417, 9673, 0]);
  await step("the well", loc(LOC.WELL, [2416, 9674]), () => stage() === STAGE.WELL);

  // ---- the maze ----
  give(ITEM.SPADE);
  go([2393, 9656, 0]);
  await step("a cell's lock", loc(3266, [2393, 9656]), () => near([2393, 9657]) && at()[1] === 9657);
  go([2393, 9651, 0]);
  await step("the loose mud", use(ITEM.SPADE, 3216, [2393, 9650]), () => near([2392, 9646]));
  go([2375, 9644, 0]);
  await step("the ledge", loc(3238, [2374, 9644]), () => near([2374, 9638]));
  go([2393, 9627, 0]);
  await step("a stone bridge", loc(3276, [2392, 9627]), () => at()[0] === 2391);
  go([2419, 9605, 0]);
  await step("the pipe to the unicorn", loc(3237, [2417, 9605]), () => near([2412, 9605]));
  go([2397, 9604, 0]);
  await step("the railing", loc(3267, [2397, 9605], 2), () => count(ITEM.RAILING) === 1);
  go([2397, 9594, 0]);
  const rock = H.spawn(f, NPC.BOULDER, [2396, 9595, 0]);
  await step("the boulder", () => packet({ type: "npc_option", index: rock.getIndex(), clickType: 1 }), () => stage() === STAGE.BOULDER);
  go([2370, 9602, 0]);
  await step("the horn", loc(3308, [2371, 9603]), () => count(ITEM.UNICORN_HORN) === 1);
  go([2375, 9610, 0]);
  await step("the tunnel out", loc(3219, [2375, 9611]), () => near([2371, 9666]));
  await talk("Sir Jerro", NPC.PALADINS[0], [2423, 9719, 0], () => bit(BIT.PALADIN_FOOD));
  give(...ITEM.BADGES);
  go([2372, 9718, 0]);
  await step("the blood well read", async () => { await loc(3305, [2373, 9718])(); H.ticks(f, 2); await packet({ type: "interface_close" }); }, () => bit(BIT.READ_WELL));
  for (const id of [ITEM.UNICORN_HORN, ...ITEM.BADGES]) await step(`${id} in the well`, use(id, 3305, [2373, 9718]), () => count(id) === 0);
  go([2370, 9719, 0]);
  await step("the doors, and Koftik beyond them", loc(3221, [2368, 9719]), () => stage() === STAGE.LAIR && bit(BIT.KOFTIK_CHAT));

  // ---- the lair ----
  go([2150, 4546, 1]);
  await step("the tunnel down", loc(Lair.LOC.TUNNEL_DOWN, [2150, 4545]), () => at()[1] > 9000);
  await talk("Niloof", NPC.NILOOF, [2315, 9801, 0], () => stage() === STAGE.NILOOF);
  if (!leave) assert.ok(bit(BIT.DWARF_FOOD), "his food"); // lost with the talk that hands it over, as before
  await talk("Klank", NPC.KLANK, [2319, 9807, 0], () => count(ITEM.GAUNTLETS) === 1);
  go([2336, 9794, 0]);
  await step("the tunnel up", loc(Lair.LOC.TUNNEL_UP, [2336, 9793]), () => at()[2] === 1);
  player.getInventory().resetItems();
  player.getEquipment().setItem(core.Equipment.HANDS_SLOT, new core.Item(ITEM.GAUNTLETS, 1));
  player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(-1, 0));
  go([2131, 4603, 1]);
  const cat = H.spawn(f, NPC.CAT, [2131, 4602, 1]);
  await step("the cat", () => packet({ type: "npc_option", index: cat.getIndex(), clickType: 1 }), () => count(ITEM.CAT) === 1);
  go([2158, 4567, 1]);
  await step("the cat at the door", loc(Lair.LOC.WITCH_DOOR, [2158, 4566]), () => bit(BIT.GAVECAT));
  go([2157, 4565, 1]);
  await step("the witch's chest", loc(Lair.LOC.WITCH_CHEST, [2157, 4564]), () => stage() === STAGE.CHEST && count(ITEM.DOLL) === 1);
  await step("the old journal", async () => { await H.itemOption(f, ITEM.OLD_JOURNAL, "Read"); await packet({ type: "interface_close" }); }, () => bit(BIT.READ_IBAN_BOOK));
  go([2150, 4583, 1]);
  await step("a bridge", loc(Lair.LOC.BRIDGES[1], [2147, 4583]), () => at()[0] === 2146);
  give(ITEM.BUCKET, ITEM.TINDERBOX);
  go([2326, 9799, 0]);
  await step("the brew", loc(Lair.LOC.BREW_BARREL, [2327, 9799]), () => count(ITEM.DWARF_BREW) === 1);
  go([2357, 9799, 0]);
  await step("the brew on the tomb", use(ITEM.DWARF_BREW, Lair.LOC.TOMBS[0], [2356, 9800]), () => bit(BIT.BREW_TOMB));
  await step("the tomb lit", use(ITEM.TINDERBOX, Lair.LOC.TOMBS[0], [2356, 9800]), () => bit(BIT.ASHES));
  const kalrag = H.spawn(f, NPC.KALRAG, [2356, 9911, 0]);
  H.PM.emitNpcDeath({ killer: player, npc: kalrag, npcId: kalrag.getContentId(player), location: { x: 2356, y: 9911, z: 0 } });
  assert.ok(bit(BIT.VENOM), "Kalrag's blood");
  go([2134, 4701, 1]);
  await step("the dove's cage", loc(Lair.LOC.CAGE_DOVE, [2134, 4702]), () => bit(BIT.DOVE));
  give(...ITEM.AMULETS);
  go([2136, 4577, 1]);
  await step("the shadow chest", loc(Lair.LOC.SHADOW_CHEST, [2136, 4578]), () => bit(BIT.SHADOW));
  go([2162, 4666, 1]);
  await step("the bridge that shows the temple", loc(Lair.LOC.BRIDGES[0], [2162, 4663]), () => bit(BIT.SEEN_TEMPLE) && at()[1] === 4662);
  player.getEquipment().setItem(core.Equipment.BODY_SLOT, new core.Item(ITEM.ZAMORAK_TOP, 1));
  player.getEquipment().setItem(core.Equipment.LEG_SLOT, new core.Item(ITEM.ZAMORAK_BOTTOM, 1));
  go([2144, 4647, 1]);
  // Iban's line has no Continue: it is waited out.
  await step("the temple doors", async () => { await loc(3334, [2143, 4647])(); H.ticks(f, 30); }, () => stage() === STAGE.TEMPLE);
  go([2138, 4647, 1]);
  await step("the doll in the pit", use(ITEM.DOLL, Lair.LOC.ALTAR, [2136, 4647]), () => stage() === STAGE.DOLL && (leave !== null || at()[1] > 9000));
  if (at()[1] < 9000) { // broken off with the doll in the pit: Iban is dead, and the temple's doors open from inside
    go([2142, 4647, 1]);
    await step("out of the temple", loc(3334, [2143, 4647]), () => at()[0] >= 2144);
  }
  assert.equal(count(ITEM.STAFF), 1);

  // ---- the way out ----
  await talk("Koftik's way out", NPC.KOFTIK_END, [2442, 9608, 0], () => at()[1] > 9700);
  await talk("King Lathas's thanks", NPC.LATHAS, [2578, 3292, 1], () => (leave ? stage() === STAGE.COMPLETE : sender.isSubInterfaceOpen(SCROLL)), ["Sounds good. See you later."]);
  assert.equal(stage(), STAGE.COMPLETE);
  assert.equal(count(ITEM.STAFF), 1);
  t.diagnostic(`steps done again: ${retries.length}`);
  if (!leave) assert.deepEqual(retries, []);
}
