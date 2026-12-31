// Run after `yarn build`: node --test tests/giant-dwarf-playthrough.test.cjs
// The Giant Dwarf from the boatman to the scroll in one go, every click a packet: no talk, hand-over or journey has to be done
// twice. The two chances (lighting the machine, Dromund looking) are set, so that a second try can only be the quest's own fault.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./between-a-rock-harness.cjs");
const { NPC, ITEM, BY, CLOTHES_AGAIN, quest, stage, count, attr, held, at, send } = require("./giant-dwarf-harness.cjs");

before(h.boot);
after(h.shutdown);

const BOATMAN = 2432, SARO = 2358, AIR_RUNE = 556, LAW_RUNE = 563;
const HELP = "Is there anything I can help you with?", MORE = "Do you have any more tasks for me?", TAKE = "I'll take it.";
const TRIES = 3;

test("from the boatman to the scroll, nothing done twice", async (t) => {
  let chance = 0;
  t.mock.method(Math, "random", () => chance);
  for (const [x, y] of [[2842, 10129], [2888, 10227], [2840, 10224], [3000, 3145]]) h.core.RegionManager.loadMapFiles(x, y);
  const f = h.actor(t, { at: [2841, 10129, 0], items: [
    [ITEM.COINS, 1000], ITEM.COAL, ITEM.LOGS, ITEM.TINDERBOX, [ITEM.SAPPHIRE, 3], ITEM.IRON_BAR, ITEM.PIE, [AIR_RUNE, 5], [LAW_RUNE, 5],
  ] });
  const { player } = f, move = (to) => { player.moveTo(new h.core.Location(...to)); h.tick(f); };
  for (const [skill, level] of Object.entries({ CRAFTING: 12, FIREMAKING: 16, MAGIC: 33, THIEVING: 14 })) {
    player.getSkillManager().setMaxLevel(h.core.Skill[skill], level).setCurrentLevel(h.core.Skill[skill], level);
  }
  quest("the_knights_sword").setStage(player, quest("the_knights_sword").completionValue);
  player.setSpellbook(h.core.MagicSpellbook.NORMAL);
  const people = new Map(), again = [];
  const person = (id) => {
    const [x, y, z] = at(f);
    if (!people.has(id)) people.set(id, h.spawn(f, id, [x + 1, y, z]));
    return people.get(id);
  };

  /** Does `act` until `done`; what it took more than once is noted. */
  async function step(name, act, done) {
    for (let tried = 1; tried <= TRIES; tried++) {
      if (tried > 1) again.push(name);
      await act();
      for (let i = 0; i < 30 && !done(); i++) h.tick(f);
      if (done()) return;
    }
    assert.fail(`${name}: not done after ${TRIES} tries; said ${JSON.stringify(f.said.slice(-4))}`);
  }
  /** One talk, start to end: each menu it stops at is answered by the next pick. */
  const talk = (id, ...picks) => async () => {
    await h.talk(f, person(id));
    const left = [...picks];
    for (let i = 0, idle = 0; i < 200 && idle < 25; i++) {
      const line = h.shown(f);
      if (!line) { idle++; h.tick(f); continue; }
      idle = 0;
      if (line.who !== "menu") await h.continueLine(f);
      else if (!left.length) return void await send(f, { type: "interface_close" });
      else if (h.MultiChatboxPrompt.getPending(player).options.some((option) => option.startsWith(left[0]))) await h.choose(f, left.shift());
      else return;
    }
  };

  await step("the boat", async () => {
    await h.talk(f, person(BOATMAN));
    for (const pick of ["That's a deal!", "Yes.", "Play Cutscene"]) {
      await h.until(f, pick);
      await h.choose(f, pick);
    }
    for (let i = 0; i < 260 && !(h.shown(f) && !held(f) && !player.getPrivateArea()); i++) h.tick(f);
    await h.until(f, "Yes, I will do this.");
    await h.choose(f, "Yes, I will do this.");
    await h.finishChat(f, 40);
  }, () => stage(f) === 10);
  move(BY.blasidar);
  await step("the commission", talk(NPC.BLASIDAR, "Yes, I will do this."), () => stage(f) === 20);

  move(BY.vermundi);
  await step("the clothes asked for", talk(NPC.VERMUNDI, "Yes, I'm looking for some special clothes."), () => attr(f, "clothes") === 1);
  move([2859, 10225, 0]);
  await step("the librarian", talk(NPC.LIBRARIAN, "Do you know anything about King Alvis' clothes?"), () => attr(f, "librarian") === true);
  move(BY.ladder);
  await step("the book", async () => {
    await h.objectOption(f, 6092, [2859, 10228]);
    await h.until(f, "You dust off the book");
    await h.finishChat(f);
  }, () => count(f, ITEM.BOOK) === 1 && !h.shown(f));
  move(BY.vermundi);
  await step("the book handed over", talk(NPC.VERMUNDI, CLOTHES_AGAIN), () => attr(f, "clothes") === 2 && count(f, ITEM.BOOK) === 0);
  await step("the fuel", () => h.useOnObject(f, ITEM.COAL, 6080, [2885, 10188]), () => attr(f, "machine") === 1);
  await step("the fire", () => h.useOnObject(f, ITEM.TINDERBOX, 6080, [2885, 10188]), () => attr(f, "machine") === 2 && !held(f));
  await h.finishChat(f);
  await step("the clothes", talk(NPC.VERMUNDI, CLOTHES_AGAIN, "I'll pay."), () => count(f, ITEM.CLOTHES) === 1);
  assert.equal(count(f, ITEM.COINS), 800);

  move([2826, 10199, 0]);
  await step("Saro", talk(SARO, "Yes, I'm looking for a pair of special boots."), () => attr(f, "boots") === 1);
  chance = 0.9; // Dromund looks away
  for (const [boot, tile, stand] of [[ITEM.LEFT_BOOT, [2838, 10220], [2838, 10220, 0]], [ITEM.RIGHT_BOOT, [2836, 10226], [2836, 10228, 0]]]) {
    move(stand);
    const pile = h.core.ItemOnGroundManager.registerLocation(player, new h.core.Item(boot, 1), new h.core.Location(...tile, 0));
    t.after(() => pile && !pile.isPendingRemoval() && h.core.ItemOnGroundManager.deregister(pile));
    const spell = h.core.CacheDefinitions.getSpellByName("Telekinetic Grab");
    await step(boot === ITEM.LEFT_BOOT ? "the left boot" : "the right boot", async () => {
      await f.connection.dispatch([boot === ITEM.LEFT_BOOT
        ? { type: "ground_item_action", itemId: boot, x: tile[0], y: tile[1], option: "Take" }
        : { type: "spell_on_ground", spellWidget: spell.widgetId, spellChild: -1, spellItemId: spell.itemId, groundItemId: boot, x: tile[0], y: tile[1] }]);
      h.ticks(f, 8);
    }, () => (boot === ITEM.LEFT_BOOT ? count(f, boot) : count(f, ITEM.BOOTS)) === 1);
  }
  await h.finishChat(f);
  chance = 0;

  move(BY.santiri);
  await step("the axe", talk(NPC.SANTIRI, "Yes, I'm looking for a particular battleaxe.", "Blasidar the sculptor needs it for his statue.", "Perhaps I can repair the axe?"), () => count(f, ITEM.AXE) === 1);
  const slot = (id) => player.getInventory().getSlotForItemId(id);
  await step("the sapphires", async () => {
    await send(f, { type: "inventory_use_on", itemId: ITEM.SAPPHIRE, slot: slot(ITEM.SAPPHIRE), widgetId: 149 << 16, target: { kind: "inventory", itemId: ITEM.AXE, slot: slot(ITEM.AXE) } });
    await h.finishChat(f);
  }, () => count(f, ITEM.AXE_SAPPHIRES) === 1);
  move(BY.thurgo);
  await step("Thurgo", talk(NPC.THURGO, "Would you like a redberry pie?", "Can you help me with this ancient axe?", "Return to Keldagrim immediately."),
    () => count(f, ITEM.AXE_RESTORED) === 1 && at(f)[1] > 10000 && !held(f));
  assert.deepEqual(at(f), [2906, 10202, 0]);

  await step("Riki", talk(NPC.RIKI), () => attr(f, "model") === 7);
  await step("the statue", talk(NPC.BLASIDAR), () => stage(f) === 30 && !held(f));

  move(BY.consortium);
  await step("the first task", talk(NPC.SECRETARY, HELP, TAKE), () => attr(f, "task-active") === true);
  const bring = () => player.getInventory().adds(attr(f, "task-item"), attr(f, "task-amount"));
  for (const [points, id, ...picks] of [
    [20, NPC.SECRETARY, "Do you have another task for me?", TAKE], [40, NPC.SECRETARY, "Do you have another task for me?", TAKE],
    [60, NPC.SECRETARY, "Do you have another task for me?", TAKE], [80, NPC.SECRETARY],
  ]) {
    bring();
    await step(`${points} points`, talk(id, ...picks), () => attr(f, "points") === points && (points === 80 || attr(f, "task-active") === true));
  }
  await step("the director's task", talk(NPC.DIRECTOR, MORE, TAKE), () => attr(f, "task-active") === true);
  bring();
  await step("92 points", talk(NPC.DIRECTOR, MORE, TAKE), () => attr(f, "points") === 92 && attr(f, "task-active") === true);
  bring();
  await step("104 points", talk(NPC.DIRECTOR), () => attr(f, "points") === 104);
  await step("a company joined", talk(NPC.DIRECTOR, "I'd like to officially join your company."), () => attr(f, "joined") === true);
  await step("the support", talk(NPC.DIRECTOR, "Blasidar the sculptor has sent me.", "I would support you.", "Yes! Long live the Blue Opal!"), () => stage(f) === 40);

  move(BY.veldaban);
  await step("the end", talk(NPC.VELDABAN, "I'm ready.", "I do NOT want to attend, I don't have time to waste.", "I just have a lot of smithing to do today, I can't attend."),
    () => quest().isComplete(player) && !held(f));
  assert.equal(stage(f), 50);
  assert.equal(count(f, ITEM.NOTES), 1);
  assert.ok(h.callsNamed(f, "sendJingle").length > 0, "the scroll");
  assert.deepEqual(again, [], "what had to be done again");
});
