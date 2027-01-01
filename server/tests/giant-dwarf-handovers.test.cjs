// Run after `yarn build`: node --test tests/giant-dwarf-handovers.test.cjs
// What The Giant Dwarf gives and takes, and when: rsprox.com 8017ab2242fd47ef8478bff7deebbb86 and
// 598f5cc8f41148bda65c723b8fa1995b (rev 243 and 241), the ticks named below. Every way out of the talks: giant-dwarf-exits.test.cjs.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./between-a-rock-harness.cjs");
const { NPC, ITEM, BY, CLOTHES_AGAIN, quest, stage, count, attr, shows, actor, talkTo, go, LEAVES: WAYS } = require("./giant-dwarf-harness.cjs");

h.checkWorld(before, after);

const AXE_TALK = ["Yes, I'm looking for a particular battleaxe.", "Blasidar the sculptor needs it for his statue.", "Perhaps I can repair the axe?"];
const chatbox = (f) => f.player.getPacketSender().getChatboxGroupId();
const STATEMENT = 229, ITEM_BOX = 193;

/** Talks up to the menu with the next of `picks`, for each, then to the line that starts with `last`. */
async function reach(f, npc, picks, last) {
  await talkTo(f, npc);
  for (const pick of picks) {
    for (let i = 0; i < 60 && h.shown(f)?.who !== "menu"; i++) await h.continueLine(f);
    await h.choose(f, pick);
  }
  await h.until(f, last);
}

test("Santiri's axe and Vermundi's clothes come as the line is continued, not as it shows", async (t) => {
  const axe = actor(t, { at: BY.santiri });
  await reach(axe, NPC.SANTIRI, AXE_TALK, "I will entrust you with King Alvis' battleaxe");
  assert.equal(count(axe, ITEM.AXE), 0);
  await h.until(axe, "Thank you. I will not disappoint you.");
  assert.equal(count(axe, ITEM.AXE), 0);
  await h.continueLine(axe);
  assert.deepEqual([count(axe, ITEM.AXE), attr(axe, "axe-started")], [1, true], "8017ab22 t1635");

  const clothes = actor(t, { at: BY.vermundi, items: [[ITEM.COINS, 200]], attributes: { clothes: 2, machine: 2, "book-given": true } });
  await reach(clothes, NPC.VERMUNDI, [CLOTHES_AGAIN, "I'll pay."], "There we go!");
  assert.deepEqual([count(clothes, ITEM.CLOTHES), count(clothes, ITEM.COINS)], [0, 200]);
  await h.continueLine(clothes);
  assert.deepEqual([count(clothes, ITEM.CLOTHES), count(clothes, ITEM.COINS)], [1, 0], "t1264-t1267");
});

test("too few coins: Vermundi does not start, and nothing is taken", async (t) => {
  const f = actor(t, { at: BY.vermundi, items: [[ITEM.COINS, 199]], attributes: { clothes: 2, machine: 2, "book-given": true } });
  await talkTo(f, NPC.VERMUNDI);
  await go(f, CLOTHES_AGAIN, "I'll pay.");
  assert.equal(f.said.some(({ text }) => text.startsWith("There we go!")), false);
  assert.deepEqual([count(f, ITEM.CLOTHES), count(f, ITEM.COINS)], [0, 199]);
});

test("the recorded boxes: the book, Thurgo's eyes, the way back, the pair of boots", async (t) => {
  const book = actor(t, { at: BY.ladder, attributes: { librarian: true, clothes: 1 } });
  await h.objectOption(book, 6092, [2859, 10228]);
  await h.until(book, "You dust off the book");
  assert.equal(chatbox(book), STATEMENT, "8017ab22 t1040");
  assert.equal(count(book, ITEM.BOOK), 1);

  const pie = actor(t, { at: BY.thurgo, items: [ITEM.AXE, ITEM.PIE, ITEM.IRON_BAR], attributes: { "axe-started": true } });
  await reach(pie, NPC.THURGO, ["Would you like a redberry pie?"], "You see Thurgo's eyes light up.");
  assert.equal(chatbox(pie), STATEMENT, "t1780");
  await h.until(pie, "Can you help me with this ancient axe?");
  await h.choose(pie, "Can you help me with this ancient axe?");
  await h.until(pie, "You are well on your way");
  assert.equal(chatbox(pie), STATEMENT, "t1868");

  const boots = actor(t, { at: [2838, 10220, 0], items: [ITEM.LEFT_BOOT], attributes: { boots: 1 } });
  t.mock.method(Math, "random", () => 0.9);
  h.core.ItemOnGroundManager.registers(boots.player, new h.core.Item(ITEM.RIGHT_BOOT, 1));
  await boots.connection.dispatch([{ type: "ground_item_action", itemId: ITEM.RIGHT_BOOT, x: 2838, y: 10220, option: "Take" }]);
  await h.until(boots, "You now have the perfect pair of boots");
  assert.deepEqual([chatbox(boots), count(boots, ITEM.BOOTS)], [ITEM_BOX, 1], "t1493");
});

test("the sapphires go on with the recorded animation and sound", async (t) => {
  const f = actor(t, { at: BY.santiri, items: [ITEM.AXE, [ITEM.SAPPHIRE, 3]], attributes: { "axe-started": true } });
  const slot = (id) => f.player.getInventory().getSlotForItemId(id);
  await f.connection.dispatch([{ type: "inventory_use_on", itemId: ITEM.SAPPHIRE, slot: slot(ITEM.SAPPHIRE), widgetId: 149 << 16, target: { kind: "inventory", itemId: ITEM.AXE, slot: slot(ITEM.AXE) } }]);
  h.ticks(f, 2);
  assert.equal(count(f, ITEM.AXE_SAPPHIRES), 1);
  assert.equal(f.animations.some(({ id }) => id === 2144), true, "8017ab22 t1638, 598f5cc8 t7493");
  assert.equal(h.callsNamed(f, "sendSound").some(({ args }) => args[0] === 2586), true);
});

test("the meeting left out: the minutes, the quest complete and The Consortium unlocked, also with a full pack", async (t) => {
  const f = actor(t, { at: BY.veldaban, stage: 40, attributes: { company: 3, joined: true, points: 104 } });
  while (f.player.getInventory().getFreeSlots() > 0) f.player.getInventory().adds(1205, 1);
  await talkTo(f, NPC.VELDABAN);
  await go(f, "I'm ready.", "I do NOT want to attend, I don't have time to waste.", "I just have a lot of smithing to do today, I can't attend.");
  h.ticks(f, 8);
  assert.equal(quest().isComplete(f.player), true);
  const pile = h.core.World.getItems().find((item) => item.getItem().getId() === ITEM.NOTES && !item.isPendingRemoval());
  assert.ok(pile, "no room: the minutes fall to the floor");
  h.core.ItemOnGroundManager.deregister(pile);
  assert.ok(f.messages.some(({ text }) => /unlocked a new music track.*The Consortium/.test(text)), "598f5cc8 t9076");
});

test("\"On second thoughts\" attends the meeting as \"I want to see the meeting.\" does, to the end of the quest and without the minutes", async (t) => {
  const SECOND = "On second thoughts, I don't want to miss out.", SEE = "I want to see the meeting.", REFUSE = "I do NOT want to attend, I don't have time to waste.";
  const attend = async (...picks) => {
    const f = actor(t, { at: BY.veldaban, stage: 40, attributes: { company: 3, joined: true, points: 104 } });
    await talkTo(f, NPC.VELDABAN);
    await go(f, "I'm ready.", ...picks);
    await h.until(f, "You'll regret this, all of you!"); // the directors' overhead "Aye." leaves the chatbox empty
    await h.finishChat(f);
    h.ticks(f, 8);
    assert.equal(h.shown(f), null);
    assert.equal(quest().isComplete(f.player), true);
    assert.equal(count(f, ITEM.NOTES), 0, "no minutes of a meeting attended");
    assert.ok(!h.core.World.getItems().some((item) => item.getItem().getId() === ITEM.NOTES && !item.isPendingRemoval()));
    return f.said.slice(f.said.findLastIndex(({ who }) => who === "menu") + 1).map(({ who, text }) => [who, text.replaceAll(f.player.getUsername(), "[player]")]);
  };
  const seen = await attend(SEE), changed = await attend(REFUSE, SECOND);
  assert.equal(seen[0][1], SEE);
  assert.deepEqual(changed[0], [seen[0][0], SECOND], "the player says the option as it is written");
  assert.deepEqual(changed.slice(1), seen.slice(1));
  assert.ok(seen.some(([, text]) => text === "The Blue Opal!"), JSON.stringify(seen));
});

test("every option of the quest's menus is said and answered", async (t) => {
  const AXE = "Yes, I'm looking for a particular battleaxe.", CAPE = "What is that cape you're wearing?", HONOUR = "It's an honour to meet you!";
  const axe = { "axe-started": true };
  const director = { at: BY.consortium, stage: 30 }, member = { company: 3, joined: true, points: 104 };
  for (const [name, setup, npc, picks, lines] of [
    ["Santiri, the axe as he gave it", { at: BY.santiri, items: [ITEM.AXE], attributes: axe }, NPC.SANTIRI, [AXE], [/this piece of junk/]],
    ["Santiri, sapphires on it", { at: BY.santiri, items: [ITEM.AXE_SAPPHIRES], attributes: axe }, NPC.SANTIRI, [AXE], [/crafted some sapphires on the hilt/, /That's a great start!/]],
    ["Santiri, sharpened", { at: BY.santiri, items: [ITEM.AXE_SHARP], attributes: { ...axe, "axe-repaired": true } }, NPC.SANTIRI, [AXE], [/fix it up nice and proper/, /three sapphires crafted onto the hilt/]],
    ["Santiri, restored", { at: BY.santiri, items: [ITEM.AXE_RESTORED], attributes: { ...axe, "axe-repaired": true } }, NPC.SANTIRI, [AXE], [/it's all fixed up now!/, /Absolutely astounding work!/]],
    ["Thurgo's cape", { at: BY.thurgo, items: [ITEM.AXE], attributes: axe }, NPC.THURGO, [CAPE], [/^What is that cape/, /Skillcape of Smithing/]],
    ["a director after the bars", { ...director, items: [ITEM.IRON_BAR, ITEM.IRON_BAR], attributes: { company: 3, points: 80, "task-kind": "bar", "task-item": ITEM.IRON_BAR, "task-amount": 2, "task-active": true } },
      NPC.DIRECTOR, [HONOUR], [/^It's an honour to meet you!/, /./]],
    ["a member's task", { ...director, attributes: member }, NPC.DIRECTOR, ["Do you have any more tasks for me?"], [/You don't need to do this anymore/, /^We need [2-4] bars of (bronze|iron|steel|silver|gold|mithril) in the next \d+ minutes\.$/]],
    ["a secretary's task refused", { ...director, attributes: { company: 3 } }, NPC.SECRETARY, ["Is there anything I can help you with?", "No thanks."], [/^That's unfortunate|^That does not reflect|^Please, |^Fair enough|^I can't say|^The Blue Opal/]],
    ["the Silver Cog's secretary left", { ...director, attributes: { company: 6 } }, 5995, ["I have to go!"], [/^I have to go!$/, /./]],
    ["the boatman turned down in the quest", { at: BY.blasidar, attributes: {} }, 2433, ["What, on your ship! No thanks!"], [/Thanks to you I have to rebuild this statue/]],
    ["the boatman turned down after it", { at: BY.blasidar, stage: 50 }, 2433, ["What, on your ship! No thanks!"], [/how much time I spent rebuilding that statue/]],
  ]) {
    const f = actor(t, setup);
    await talkTo(f, npc);
    for (const pick of picks) {
      for (let i = 0; i < 60 && h.shown(f)?.who !== "menu"; i++) await h.continueLine(f);
      await h.choose(f, pick);
    }
    const from = f.said.findLastIndex(({ who }) => who === "menu") + 1;
    for (let i = 0; i < 30 && h.shown(f) && h.shown(f).who !== "menu"; i++) await h.continueLine(f);
    const said = f.said.slice(from).filter(({ who }) => who !== "menu").map(({ text }) => text);
    let after = -1;
    for (const line of lines) {
      const found = said.findIndex((text, index) => index > after && line.test(text));
      assert.ok(found > after, `${name}: ${line} in ${JSON.stringify(said)}`);
      after = found;
    }
    assert.ok(!said.some((text) => text.includes("[")), `${name}: ${JSON.stringify(said)}`);
    if (npc === 2433) assert.equal(said.filter((text) => text.startsWith("A slight accident??")).length, 1, name);
    if (name === "a member's task") {
      await h.choose(f, "I'll take it.");
      await h.finishChat(f);
      assert.equal(attr(f, "task-active"), true, "a member can take it");
    }
  }
});

test("a member who turns tasks down, or is late with one, is a member still: the director takes their support", async (t) => {
  const f = actor(t, { at: BY.consortium, stage: 30, attributes: { company: 3, joined: true, points: 100 } });
  for (const answer of ["No thanks.", "No thanks.", "I'll take it."]) {
    await talkTo(f, NPC.DIRECTOR);
    await go(f, "Do you have any more tasks for me?", answer);
  }
  f.player.setAttribute("giant-dwarf:task-deadline", 1);
  await talkTo(f, NPC.DIRECTOR);
  await go(f, "Blasidar the sculptor has sent me.", "I would support you.", "Yes! Long live the Blue Opal!");
  assert.deepEqual([attr(f, "task-active"), attr(f, "points"), stage(f)], [false, 100, 40]);
});

/**
 * What a talk has set stands by itself: with everything after that line broken off at once, the player goes on from there.
 */
test("a talk broken off right after it has moved the quest on is no dead end", async (t) => {
  const box = { "the bank": (f) => f.player.getBank(0).open(), Escape: (f) => f.connection.dispatch([{ type: "interface_close" }]), "another talk": (f) => talkTo(f, NPC.VELDABAN), "a move": (f) => WAYS["moved a tile"][0](f) };
  const clear = async (f) => {
    h.tick(f);
    await f.connection.dispatch([{ type: "interface_close" }]);
    h.ticks(f, 2);
    if (h.shown(f)) await f.connection.dispatch([{ type: "interface_close" }]);
    h.tick(f);
  };
  for (const [how, leave] of Object.entries(box)) {
    const refused = actor(t, { stage: 10, at: BY.blasidar });
    await reach(refused, NPC.BLASIDAR, [], "Yes, I will do this.");
    await h.choose(refused, "Yes, I will do this.");
    assert.equal(stage(refused), 20, how);
    await leave(refused);
    await clear(refused);
    refused.player.getInventory().adds(ITEM.CLOTHES, 1);
    await talkTo(refused, NPC.RIKI);
    await go(refused);
    assert.equal(attr(refused, "model"), 1, `${how}: the items are taken without the end of Blasidar's words`);

    const axe = actor(t, { at: BY.thurgo, items: [ITEM.AXE, ITEM.PIE, ITEM.IRON_BAR], attributes: { "axe-started": true } });
    await reach(axe, NPC.THURGO, ["Would you like a redberry pie?"], "I'd never say no");
    await h.continueLine(axe);
    assert.deepEqual([count(axe, ITEM.PIE), attr(axe, "pie")], [0, true], how);
    await leave(axe);
    await clear(axe);
    axe.player.moveTo(new h.core.Location(...BY.thurgo));
    h.tick(axe);
    await talkTo(axe, NPC.THURGO);
    await go(axe, "Can you repair that axe now?");
    h.ticks(axe, 8);
    assert.equal(count(axe, ITEM.AXE_SHARP), 1, `${how}: no second pie`);

    const statue = actor(t, { at: BY.blasidar, attributes: { model: 7 } });
    await reach(statue, NPC.BLASIDAR, [], "Great! In the mean time");
    await h.continueLine(statue);
    assert.equal(stage(statue), 30, how);
    await leave(statue);
    await clear(statue);
    statue.player.moveTo(new h.core.Location(...BY.consortium));
    h.tick(statue);
    await talkTo(statue, NPC.SECRETARY);
    await go(statue, "Is there anything I can help you with?", "I'll take it.");
    assert.equal(attr(statue, "task-active"), true, `${how}: the companies have work`);
  }
});

/** Every step that gives, takes or moves the quest on: the talk up to the line or menu before it, and what it changes. */
const STEPS = {
  "Blasidar's commission": [{ stage: 10, at: BY.blasidar }, NPC.BLASIDAR, [], "Yes, I will do this.", (f) => stage(f) === 20],
  "the book for Vermundi": [{ at: BY.vermundi, items: [ITEM.BOOK], attributes: { clothes: 1, librarian: true } }, NPC.VERMUNDI, [CLOTHES_AGAIN], "Yes, I have a book", (f) => count(f, ITEM.BOOK) === 0],
  "Santiri's axe": [{ at: BY.santiri }, NPC.SANTIRI, ["Yes, I'm looking for a particular battleaxe.", "Blasidar the sculptor needs it for his statue.", "Perhaps I can repair the axe?"], "Thank you. I will not", (f) => count(f, ITEM.AXE) === 1],
  "Thurgo's pie": [{ at: BY.thurgo, items: [ITEM.AXE, ITEM.PIE], attributes: { "axe-started": true } }, NPC.THURGO, ["Would you like a redberry pie?"], "I'd never say no", (f) => count(f, ITEM.PIE) === 0],
  "Riki's boots": [{ at: BY.blasidar, items: [ITEM.BOOTS, ITEM.CLOTHES, ITEM.AXE_RESTORED] }, NPC.RIKI, [], "Thank... you.", (f) => count(f, ITEM.BOOTS) === 0],
  "Blasidar's statue": [{ at: BY.blasidar, attributes: { model: 7 } }, NPC.BLASIDAR, [], "Great! In the mean time", (f) => stage(f) === 30],
};
const LEAVES = {
  teleport: (f) => f.player.moveTo(new h.core.Location(...BY.away)),
  death: (f) => { f.player.setHitpoints(0); f.player.appendDeath(); },
  bank: (f) => f.player.getBank(0).open(),
  "another box": (f) => f.player.getDialogueManager().startDialogues(new h.core.DialogueChainBuilder().add(new h.core.StatementDialogue(0, "Something else."))),
};

test("a line or menu continued after the player was taken out of the talk changes nothing", async (t) => {
  for (const [name, [setup, npc, picks, last, done]] of Object.entries(STEPS)) {
    const reach = async () => {
      const f = actor(t, setup);
      await talkTo(f, npc);
      for (const pick of picks) {
        for (let i = 0; i < 60 && h.shown(f)?.who !== "menu"; i++) await h.continueLine(f);
        await h.choose(f, pick);
      }
      await h.until(f, last);
      return f;
    };
    const answer = async (f) => {
      const chat = f.player.getPacketSender().getChatboxGroupId();
      if (chat < 0) return;
      const pick = h.MultiChatboxPrompt.getPending(f.player)?.options.indexOf(last) ?? -1;
      if (pick >= 0) await f.connection.dispatch([{ type: "dialogue_continue", widgetId: h.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: pick + 1 }]);
      else await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (chat << 16) | (chat === 229 ? 4 : 5), childIndex: -1 }]);
      h.ticks(f, 3);
    };
    const control = await reach();
    await answer(control);
    assert.equal(done(control), true, `${name}: with the player there`);
    for (const [exit, leave] of Object.entries(LEAVES)) {
      const f = await reach();
      leave(f);
      await answer(f);
      assert.equal(done(f), false, `${name}, ${exit}`);
      if (exit === "bank") assert.equal(f.player.getInterfaceId(), 12, `${name}: the bank stays open`);
    }
  }
});

test("the talk broken off once Vermundi has the book: she remembers it, and the fuel is asked for", async (t) => {
  const f = actor(t, { at: BY.vermundi, items: [ITEM.BOOK, ITEM.COAL, ITEM.LOGS], attributes: { clothes: 1, librarian: true } });
  await talkTo(f, NPC.VERMUNDI);
  for (let i = 0; i < 5 && h.shown(f)?.who !== "menu"; i++) await h.continueLine(f);
  await h.choose(f, CLOTHES_AGAIN);
  await h.until(f, "Yes, I have a book");
  await h.until(f, "Oh, I see, I see!");
  await f.connection.dispatch([{ type: "move", x: 2885, y: 10191, ctrl: false }]);
  h.ticks(f, 3);
  assert.equal(h.shown(f), null);
  await h.useOnObject(f, ITEM.COAL, 6080, [2885, 10188]);
  h.ticks(f, 4);
  assert.equal(attr(f, "machine"), undefined, "nobody has asked for fuel yet");
  await talkTo(f, NPC.VERMUNDI);
  const said = f.said.length;
  await go(f, CLOTHES_AGAIN);
  assert.deepEqual(f.said.slice(said).map(({ text }) => text).filter((text) => /remember|so you did|small problem/.test(text)), [
    "Yes, I gave you that book, remember?", "Oh, and so you did! Yes, I can definitely help you with that!",
    "I only have one small problem, you see... I've run out of fuel for my spinning machine.",
  ], "598f5cc8 t6859-t6866");
  assert.ok(!f.said.slice(said).some(({ text }) => text === "A book, how wonderful!"), "her answer to a player without the book");
  assert.equal(attr(f, "clothes"), 2);
});

test("what is handed over is looked at again on the Continue", async (t) => {
  for (const [setup, npc, picks, last, item, changed] of [
    [{ at: BY.vermundi, items: [ITEM.BOOK], attributes: { clothes: 1, librarian: true } }, NPC.VERMUNDI, [CLOTHES_AGAIN], "Yes, I have a book", ITEM.BOOK, (f) => attr(f, "book-given") === true],
    [{ at: BY.blasidar, items: [ITEM.BOOTS, ITEM.CLOTHES, ITEM.AXE_RESTORED] }, NPC.RIKI, [], "Thank... you.", ITEM.BOOTS, (f) => !!attr(f, "model")],
    [{ at: BY.thurgo, items: [ITEM.AXE, ITEM.PIE], attributes: { "axe-started": true } }, NPC.THURGO, ["Would you like a redberry pie?"], "I'd never say no", ITEM.PIE, (f) => attr(f, "pie") === true],
    [{ at: BY.thurgo, items: [ITEM.AXE, ITEM.IRON_BAR], attributes: { "axe-started": true, pie: true } }, NPC.THURGO, ["Can you repair that axe now?"], "Good, good!", ITEM.IRON_BAR, (f) => count(f, ITEM.AXE_SHARP) > 0],
  ]) {
    const f = actor(t, setup);
    await talkTo(f, npc);
    for (const pick of picks) {
      for (let i = 0; i < 60 && h.shown(f)?.who !== "menu"; i++) await h.continueLine(f);
      await h.choose(f, pick);
    }
    await h.until(f, last);
    f.player.getInventory().deleteNumber(item, 1);
    f.calls.length = 0;
    await h.continueLine(f);
    assert.equal(h.callsNamed(f, "sendInterfaceRemoval").length, 0, String(item));
    h.ticks(f, 8);
    assert.equal(changed(f), false, `${item}`);
  }
});

test("an axe or clothes in the bank are not lost: no second one", async (t) => {
  const axe = actor(t, { at: BY.santiri, attributes: { "axe-started": true } });
  axe.player.getBank(0).adds(ITEM.AXE, 1);
  await talkTo(axe, NPC.SANTIRI);
  await go(axe, "Yes, I'm looking for a particular battleaxe.");
  assert.equal(count(axe, ITEM.AXE), 0);
  assert.ok(axe.said.some(({ text }) => text.startsWith("Yes, but I was just wondering")), "he hears that it is still the player's");
  const repaired = actor(t, { at: BY.thurgo, attributes: { "axe-started": true, "axe-repaired": true, pie: true } });
  repaired.player.getBank(0).adds(ITEM.AXE_SHARP, 1);
  await talkTo(repaired, NPC.THURGO);
  assert.ok(!(h.MultiChatboxPrompt.getPending(repaired.player)?.options ?? []).includes("I've lost that axe you repaired for me."));
  const clothes = actor(t, { at: BY.vermundi, items: [[ITEM.COINS, 200]], attributes: { clothes: 5, machine: 2, "book-given": true } });
  clothes.player.getBank(0).adds(ITEM.CLOTHES, 1);
  await talkTo(clothes, NPC.VERMUNDI);
  for (let i = 0; i < 5 && h.shown(clothes)?.who !== "menu"; i++) await h.continueLine(clothes);
  assert.ok(!(h.MultiChatboxPrompt.getPending(clothes.player)?.options ?? []).includes(CLOTHES_AGAIN));
});

test("a full pack: no axe from Santiri and no book, and both can be had later", async (t) => {
  const fill = (f) => { while (f.player.getInventory().getFreeSlots() > 0) f.player.getInventory().adds(1205, 1); };
  const f = actor(t, { at: BY.santiri });
  fill(f);
  await talkTo(f, NPC.SANTIRI);
  await go(f, "Yes, I'm looking for a particular battleaxe.", "Blasidar the sculptor needs it for his statue.", "Perhaps I can repair the axe?");
  assert.deepEqual([count(f, ITEM.AXE), !!attr(f, "axe-started")], [0, false]);
  const g = actor(t, { at: BY.ladder, attributes: { librarian: true, clothes: 1 } });
  fill(g);
  await h.objectOption(g, 6092, [2859, 10228]);
  h.ticks(g, 12);
  assert.deepEqual([count(g, ITEM.BOOK), shows(g)], [0, undefined]);
  g.player.getInventory().deleteNumber(1205, 1);
  await h.objectOption(g, 6092, [2859, 10228]);
  h.ticks(g, 12);
  assert.equal(count(g, ITEM.BOOK), 1);
});

const purchaseSetup = { at: BY.vermundi, items: [[ITEM.COINS, 200]], attributes: { clothes: 2, machine: 2, "book-given": true } };
const payment = [NPC.VERMUNDI, [CLOTHES_AGAIN, "I'll pay."], "There we go!"];
const repair = [{ at: BY.thurgo, items: [ITEM.AXE, ITEM.IRON_BAR], attributes: { "axe-started": true, pie: true } },
  NPC.THURGO, ["Can you repair that axe now?"], "Good, good!"];

for (const [id, [setup, npc, picks, line]] of [
  [ITEM.BOOK, STEPS["the book for Vermundi"]], [ITEM.PIE, STEPS["Thurgo's pie"]], [ITEM.BOOTS, STEPS["Riki's boots"]],
  [ITEM.AXE, repair], [ITEM.IRON_BAR, repair], [ITEM.COINS, [purchaseSetup, ...payment]],
]) {
  test(`Continue cannot take a different copy of ${id}`, async (t) => {
    const f = actor(t, { ...setup, items: [...setup.items, id === ITEM.COINS ? 1205 : id] });
    await reach(f, npc, picks, line);
    const bag = f.player.getInventory(), slot = bag.getSlotForItemId(id);
    if (id === ITEM.COINS) bag.swap(slot, 1);
    else bag.deleteAtSlot(slot);
    const { kept } = require("./giant-dwarf-harness.cjs"), before = kept(f);
    f.calls.length = 0;
    await h.continueLine(f);
    h.ticks(f, 3);
    assert.equal(kept(f), before);
    assert.equal(h.callsNamed(f, "sendInterfaceRemoval").length, 0);
  });
}

for (const reverse of [false, true]) test(`use the selected sapphire and axe, reverse=${reverse}`, async (t) => {
  const f = actor(t, { at: BY.santiri, items: [ITEM.AXE, [ITEM.SAPPHIRE, 4], ITEM.AXE], attributes: { "axe-started": true } });
  const gem = { itemId: ITEM.SAPPHIRE, slot: 4 }, axe = { itemId: ITEM.AXE, slot: 5 };
  await f.connection.dispatch([{ type: "inventory_use_on", widgetId: 149 << 16, ...(reverse ? axe : gem),
    target: { kind: "inventory", ...(reverse ? gem : axe) } }]);
  h.ticks(f, 2);
  const bag = f.player.getInventory();
  assert.deepEqual([count(f, ITEM.SAPPHIRE), count(f, ITEM.AXE_SAPPHIRES), bag.getSlotForItemId(ITEM.AXE)], [1, 1, 0]);
  assert.notEqual(bag.getSlotForItemId(ITEM.SAPPHIRE), 4);
});

for (const why of ["lost coin", "full pack", "returned clothes", "model"]) test(`Vermundi refuses without closing unrelated interfaces: ${why}`, async (t) => {
  const f = actor(t, { ...purchaseSetup, items: [[ITEM.COINS, why === "full pack" ? 201 : 200]] });
  await reach(f, ...payment);
  const bag = f.player.getInventory();
  if (why === "lost coin") bag.deleteNumber(ITEM.COINS, 1);
  if (why === "full pack") while (bag.getFreeSlots()) bag.adds(1205, 1);
  if (why === "returned clothes") bag.adds(ITEM.CLOTHES, 1);
  if (why === "model") f.player.setAttribute("quest.giant_dwarf.model", 1);
  const coins = count(f, ITEM.COINS);
  f.calls.length = 0;
  await h.continueLine(f);
  assert.deepEqual([count(f, ITEM.COINS), count(f, ITEM.CLOTHES)], [coins, why === "returned clothes" ? 1 : 0]);
  assert.equal(h.callsNamed(f, "sendInterfaceRemoval").length, 0);
  assert.equal(chatbox(f), -1);
});

for (const place of ["bank", "floor", "grave"]) test(`book and clothes in the ${place} are still owned until lost`, async (t) => {
  for (const id of [ITEM.BOOK, ITEM.CLOTHES]) {
    const book = id === ITEM.BOOK;
    const f = actor(t, book ? { at: BY.ladder, attributes: { librarian: true, clothes: 1 } } : purchaseSetup);
    if (!book) await reach(f, ...payment);
    let stored = true;
    if (place === "bank") f.player.getBank(0).adds(id, 1);
    const pile = place === "floor" && h.core.ItemOnGroundManager.registers(f.player, new h.core.Item(id, 1));
    if (place === "grave") h.PM.createApi("GiantDwarfGrave").onCustomEvent("gravestones:state", (event) => {
      if (stored && event.player === f.player) event.grave = { items: [{ id, amount: 1 }] };
    });
    if (book) {
      await h.objectOption(f, 6092, [2859, 10228]);
      await h.finishChat(f);
      assert.ok([...f.messages, ...f.said].some(({ text }) => text.includes("already have a copy")));
      assert.ok(!f.said.some(({ text }) => text.includes("dust off the book")));
    } else {
      await h.continueLine(f);
      assert.equal(count(f, ITEM.COINS), 200);
    }
    assert.equal(count(f, id), 0);
    stored = false;
    if (pile) h.core.ItemOnGroundManager.deregister(pile);
    if (place === "bank") f.player.getBank(0).deleteNumber(id, 1);
    if (book) await h.objectOption(f, 6092, [2859, 10228]);
    else {
      await reach(f, ...payment);
      await h.continueLine(f);
    }
    h.ticks(f, book ? 8 : 3); // The climb awards the book on the descent.
    assert.equal(count(f, id), 1);
  }
});

async function pickUpRightBoot(t, spell) {
  const x = spell ? 2836 : 2838, y = spell ? 10226 : 10220;
  const f = actor(t, { at: [x, spell ? y + 2 : y, 0], items: [ITEM.LEFT_BOOT, [556, 5], [563, 5]], attributes: { boots: 1 } });
  f.player.setSpellbook(h.core.MagicSpellbook.NORMAL);
  h.core.ItemOnGroundManager.registerLocation(f.player, new h.core.Item(ITEM.RIGHT_BOOT, 1), new h.core.Location(x, y, 0));
  const grab = h.core.CacheDefinitions.getSpellByName("Telekinetic Grab");
  await f.connection.dispatch([spell
    ? { type: "spell_on_ground", spellWidget: grab.widgetId, spellChild: -1, spellItemId: grab.itemId, groundItemId: ITEM.RIGHT_BOOT, x, y }
    : { type: "ground_item_action", itemId: ITEM.RIGHT_BOOT, x, y, option: "Take" }]);
  for (let i = 0; i < 10 && !count(f, ITEM.RIGHT_BOOT); i++) h.tick(f);
  assert.equal(count(f, ITEM.RIGHT_BOOT), 1);
  return f;
}

async function retryBoots(f) {
  const { send } = require("./giant-dwarf-harness.cjs");
  const slot = (id) => f.player.getInventory().getSlotForItemId(id);
  const retry = { type: "inventory_use_on", widgetId: 149 << 16, itemId: ITEM.LEFT_BOOT, slot: slot(ITEM.LEFT_BOOT),
    target: { kind: "inventory", itemId: ITEM.RIGHT_BOOT, slot: slot(ITEM.RIGHT_BOOT) } };
  await send(f, retry);
  assert.equal(chatbox(f), ITEM_BOX);
  await send(f, retry);
  assert.deepEqual([ITEM.LEFT_BOOT, ITEM.RIGHT_BOOT, ITEM.BOOTS].map((id) => count(f, id)), [0, 0, 1]);
}

for (const when of ["before", "after"]) test(`a bullroarer swung just ${when} the right boot is picked up does not cost the pair`, async (t) => {
  const BULLROARER = 716, TILE = [2838, 10220, 0];
  const f = actor(t, { at: TILE, items: [ITEM.LEFT_BOOT, BULLROARER], attributes: { boots: 1 } });
  h.core.ItemOnGroundManager.registerLocation(f.player, new h.core.Item(ITEM.RIGHT_BOOT, 1), new h.core.Location(...TILE));
  const clicks = [
    { type: "inventory_action", widgetId: 149 << 16, itemId: BULLROARER, slot: f.player.getInventory().getSlotForItemId(BULLROARER), option: "Swing" },
    { type: "ground_item_action", itemId: ITEM.RIGHT_BOOT, x: TILE[0], y: TILE[1], option: "Take" },
  ];
  for (const click of when === "before" ? clicks : clicks.reverse()) await f.connection.dispatch([click]);
  h.ticks(f, 10);
  assert.deepEqual([ITEM.LEFT_BOOT, ITEM.RIGHT_BOOT, ITEM.BOOTS].map((id) => count(f, id)), [0, 0, 1]);
  assert.equal(chatbox(f), ITEM_BOX);
});

for (const spell of [true, false]) test(`${spell ? "Telekinetic Grab" : "Pickup"} leaves interrupted boots recoverable`, async (t) => {
  t.mock.method(Math, "random", () => 0.9);
  const { OPENS, LEAVES, send } = require("./giant-dwarf-harness.cjs");
  for (const [what, [leave, stays]] of Object.entries({
    ...OPENS, ...LEAVES, drop: [(f) => f.player.getInventory().deleteNumber(ITEM.LEFT_BOOT, 1)],
  })) {
    const f = await pickUpRightBoot(t, spell);
    await leave(f);
    h.ticks(f, 2);
    assert.equal(count(f, ITEM.BOOTS), 0, what);
    assert.ok(!attr(f, "pair"), what);
    if (typeof stays === "function") assert.ok(stays(f), what);
    if (what !== "the bank") continue;
    await send(f, { type: "interface_close" });
    await retryBoots(f);
  }
});

for (const [what, { items = [], stage: at0, boots = 1, watched, kept: gets = 0 }] of Object.entries({
  "is kept": { kept: 1 },
  "before Blasidar's list is refused": { stage: 10, boots: 0 },
  "with a right boot already carried is refused": { items: [ITEM.RIGHT_BOOT] },
  "in Dromund's sight is refused": { watched: true },
})) test(`a grab ${what} as it lands during a teleport`, async (t) => {
  t.mock.method(Math, "random", () => 0.9);
  const f = actor(t, { at: [2836, 10228, 0], stage: at0, items: [[556, 5], [563, 5], ...items], attributes: { boots } });
  const { player } = f, { ItemOnGroundManager, Location, TeleportHandler, TeleportType } = h.core;
  const piles = () => ItemOnGroundManager.ownedBy(player.getUsername()).filter((pile) => pile.getItem().getId() === ITEM.RIGHT_BOOT && !pile.isPendingRemoval());
  t.after(() => piles().forEach((pile) => ItemOnGroundManager.deregister(pile)));
  player.setSpellbook(h.core.MagicSpellbook.NORMAL);
  if (watched) {
    const dromund = h.spawn(f, NPC.DROMUND, [2839, 10221, 0]);
    // On his round he walks towards the window from here.
    for (let i = 0; i < 30 && h.xy(dromund.getLocation()).slice(0, 2).join() !== "2835,10222"; i++) h.tick(f);
  }
  ItemOnGroundManager.registerLocation(player, new h.core.Item(ITEM.RIGHT_BOOT, 1), new Location(2836, 10226, 0));
  const grab = h.core.CacheDefinitions.getSpellByName("Telekinetic Grab");
  await f.connection.dispatch([{ type: "spell_on_ground", spellWidget: grab.widgetId, spellChild: -1, spellItemId: grab.itemId, groundItemId: ITEM.RIGHT_BOOT, x: 2836, y: 10226 }]);
  h.tick(f);
  TeleportHandler.teleport(player, new Location(...BY.away), TeleportType.NORMAL, false);
  h.ticks(f, 10);
  assert.deepEqual([count(f, ITEM.RIGHT_BOOT) - items.length, piles().length], [gets, 1 - gets]);
  assert.equal(h.shown(f), null, "no talk follows the player");
});

for (const [slot, target] of [[2, 3], [3, 2]]) test(`manual boot pairing uses slot ${slot} on ${target}`, async (t) => {
  const items = [ITEM.LEFT_BOOT, ITEM.RIGHT_BOOT, ITEM.LEFT_BOOT, ITEM.RIGHT_BOOT];
  const f = actor(t, { at: BY.away, items, attributes: { boots: 1 } });
  const bag = f.player.getInventory();
  const [left, right] = bag.getItems();
  await f.connection.dispatch([{ type: "inventory_use_on", widgetId: 149 << 16, itemId: items[slot], slot,
    target: { kind: "inventory", itemId: items[target], slot: target } }]);
  h.ticks(f, 2);
  assert.deepEqual(bag.getItems().slice(0, 4).map((item) => item.getId()), [ITEM.LEFT_BOOT, ITEM.RIGHT_BOOT, ITEM.BOOTS, -1]);
  assert.equal(bag.getItems()[0], left);
  assert.equal(bag.getItems()[1], right);
});

for (const spell of [true, false]) test(`${spell ? "Telekinetic Grab" : "Take"} pairing stays cancelled after shutdown resumes`, async (t) => {
  t.mock.method(Math, "random", () => 0.9);
  const f = await pickUpRightBoot(t, spell);
  await h.shutdown();
  h.ticks(f, 2);
  assert.deepEqual([ITEM.LEFT_BOOT, ITEM.RIGHT_BOOT, ITEM.BOOTS].map((id) => count(f, id)), [1, 1, 0]);
  assert.ok(!attr(f, "pair"));
  await retryBoots(f);
  assert.ok(attr(f, "pair"));
});

for (const [slot, id] of [ITEM.AXE_SAPPHIRES, ITEM.IRON_BAR].entries()) {
  for (const during of [false, true]) {
    test(`same-slot replacement of ${id} ${during ? "during" : "before"} the repair fade`, async (t) => {
      const [setup, ...talk] = repair;
      const f = actor(t, { ...setup, items: [ITEM.AXE_SAPPHIRES, ITEM.IRON_BAR] });
      await reach(f, ...talk);
      const bag = f.player.getInventory(), replacement = new h.core.Item(id, 1);
      if (during) await h.continueLine(f);
      const fading = () => f.player.getPacketSender().getSubInterfaceAt((161 << 16) | 1)?.groupId === 174;
      assert.equal(fading(), during);
      bag.setItem(slot, replacement);
      if (!during) await h.continueLine(f);
      assert.equal(fading(), during);
      h.ticks(f, 8);
      assert.equal(bag.getItems()[slot], replacement);
      assert.deepEqual([ITEM.AXE_SAPPHIRES, ITEM.IRON_BAR, ITEM.AXE_RESTORED].map(item => count(f, item)), [1, 1, 0]);
    });
  }
}

async function questBox(t, group) {
  if (group === STATEMENT) {
    const f = actor(t, { at: BY.ladder, attributes: { librarian: true, clothes: 1 } });
    await h.objectOption(f, 6092, [2859, 10228]);
    await h.until(f, "You dust off the book");
    return f;
  }
  if (group === ITEM_BOX) {
    const f = actor(t, { at: BY.away, items: [ITEM.LEFT_BOOT, ITEM.RIGHT_BOOT], attributes: { boots: 1 } });
    await f.connection.dispatch([{ type: "inventory_use_on", widgetId: 149 << 16, itemId: ITEM.LEFT_BOOT, slot: 0,
      target: { kind: "inventory", itemId: ITEM.RIGHT_BOOT, slot: 1 } }]);
    await h.until(f, "You now have the perfect pair of boots");
    return f;
  }
  const f = actor(t, { stage: 10, at: BY.blasidar });
  await talkTo(f, NPC.BLASIDAR);
  for (let i = 0; i < 12 && chatbox(f) !== group; i++) await h.continueLine(f);
  return f;
}

function unrelated(group) {
  const { NpcDialogue, PlayerDialogue, StatementDialogue, ItemStatementDialogue } = h.core;
  if (group === 231) return new NpcDialogue(0, NPC.THURGO, "Other");
  if (group === 217) return new PlayerDialogue(0, "Other");
  if (group === STATEMENT) return new StatementDialogue(0, "Other");
  return new ItemStatementDialogue(0, ITEM.PIE, "Other");
}

for (const [group, child] of [[231, 5], [217, 5], [STATEMENT, 4], [ITEM_BOX, 0]]) {
  for (const type of ["dialogue_continue", "widget_action"]) {
    const reply = () => type === "dialogue_continue" ? { type, widgetId: (group << 16) | child, childIndex: -1 }
      : { type, widgetId: 0, groupId: group, childId: child, buttonNum: 1, opId: 1, slot: -1, itemId: -1 };
    for (const play of [false, true]) {
      const label = `${type} on ${group} ${play ? "after" : "before"} Play`;
      for (const delay of [0, 1]) {
        test(`retired ${label}, delay ${delay}`, async (t) => {
          const f = await questBox(t, group), manager = f.player.getDialogueManager();
          assert.equal(chatbox(f), group);
          if (play) {
            f.player.getPacketSender().forgetClosedSubInterfaces();
            manager.refreshCurrent();
          }
          await f.connection.dispatch([reply()]);
          const other = unrelated(group);
          manager.startDialogues(new h.core.DialogueChainBuilder().add(other));
          assert.equal(chatbox(f), group);
          if (delay) h.tick(f);
          else f.connection.processTurnPackets();
          assert.equal(manager.getCurrent(), other);
          await f.connection.dispatch([reply()]);
          f.connection.processTurnPackets();
          assert.equal(manager.isActive(), false);
        });
      }
      test(`fresh ${label}`, async (t) => {
        const f = await questBox(t, group), manager = f.player.getDialogueManager(), entry = manager.getCurrent();
        assert.equal(chatbox(f), group);
        if (play) {
          f.player.getPacketSender().forgetClosedSubInterfaces();
          manager.refreshCurrent();
          h.PM.emitCustomEvent("gameframe:ready", { player: f.player });
        }
        await f.connection.dispatch([reply()]);
        f.connection.processTurnPackets();
        assert.notEqual(manager.getCurrent(), entry);
      });
    }
  }
}

/** INVENTORY_MOVE, as the client sends an item dragged to another backpack slot. */
async function drag(f, [from, to]) {
  const items = f.player.getInventory().getItems(), item = items[from];
  await f.connection.dispatch(require("../dist/net/protocol/ClientProtocol").decodeClientPackets(Buffer.from([242, 0, from, 0, to])));
  f.connection.processTurnPackets();
  assert.ok(items[to] === item, "the item moved");
}

const REPAIR_DRAGS = {
  "the axe dragged to a free slot": [0, 9], "the bar dragged to a free slot": [1, 9], "the axe dragged onto the bar": [0, 1],
  "another item dragged onto the axe": [2, 0], "another item dragged onto the bar": [2, 1],
  "the bar swapped with an equal one": [1, 3], "an equal bar dragged onto it": [3, 1],
};
for (const [name, slots] of Object.entries(REPAIR_DRAGS)) for (const when of ["before", "at the start of", "late in"]) {
  test(`${name} ${when} the repair: Thurgo still repairs the axe, once`, async (t) => {
    const [setup, ...talk] = repair;
    const f = actor(t, { ...setup, items: [ITEM.AXE_SAPPHIRES, ITEM.IRON_BAR, ITEM.COAL, ITEM.IRON_BAR] });
    await reach(f, ...talk);
    const bag = f.player.getInventory(), spare = bag.getItems()[3];
    if (when !== "before") await h.continueLine(f);
    if (when === "late in") h.ticks(f, 2);
    assert.equal(count(f, ITEM.AXE_RESTORED), 0);
    await drag(f, slots);
    if (when === "before") await h.continueLine(f);
    h.ticks(f, 8);
    assert.deepEqual([ITEM.AXE_SAPPHIRES, ITEM.IRON_BAR, ITEM.COAL, ITEM.AXE_RESTORED].map((item) => count(f, item)), [0, 1, 1, 1]);
    assert.ok(bag.getItems().includes(spare) && spare.getId() === ITEM.IRON_BAR);
  });
}
