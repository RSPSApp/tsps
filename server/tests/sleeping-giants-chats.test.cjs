// Run after `yarn build`: node --test tests/sleeping-giants-chats.test.cjs
// Sleeping Giants' talks played with real packets, each chatbox and chat head against public rsprox.com recordings on
// normal worlds (fixtures/sleeping-giants-recorded-talks.json: speaker, the chatbox's text, the head's animation).
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { ChatTextLayout } = require("../dist/game/model/dialogues/ChatTextLayout");
const Shared = require("../plugins/minigames/giantsfoundry/Shared.GiantsFoundry");
const RECORDED = require("./fixtures/sleeping-giants-recorded-talks.json");
const { h, FOUNDRY, setup, enter, click, own, play } = require("./sleeping-giants-harness.cjs");

const INTRO = "sleeping-giants:introduction", BITS = "quest.sleeping_giants.bits", TUTORIAL = "quest.sleeping_giants.tutorial";
const REPAIRED = 7, BRIEFED = 8, WORKSHOP = 1, ALL_REPAIRED = 2, COMMISSION = 3, CRUCIBLE_FULL = 5, MOULD_SET = 6, PREFORM_TAKEN = 9, POLISHED = 12, COMPLETE = 13;
const CAVE = { type: "object_option", id: 44635, x: 3359, y: 3150, clickType: 1 };
const HAMMER = [44773, [3363, 11496]], GRINDSTONE = [44774, [3361, 11491]], WHEEL = [44775, [3362, 11484]];
const CHEST = [43866, [3375, 11493], 2], CRATE = [44779, [3370, 11483]];
const EMPTY = 3, HAND_IN = 3, COMMISSION_OPTION = 4, FINISHED = 1000;
const NAME = "[player name]", BREAK = "<br>";
before(setup);
after(h.teardown);

/** The quest's own workshop with `bits` done, or the shared foundry from the commission on. */
function inside(t, stage, { bits = 0, tutorial = 0, items = [], nails = false } = {}) {
  const f = enter(t, { stage, at: FOUNDRY, items, attributes: { [INTRO]: 15, [BITS]: bits, [TUTORIAL]: tutorial } });
  if (nails) f.player.getInventory().adds(h.core.ItemIdentifiers.STEEL_NAILS, 5);
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  h.core.World.refreshActiveRegions();
  h.ticks(f, 3);
  return f;
}
const kovac = (f) => own(f, [11468, 11469]) ?? h.spawn(f, Shared.NPC.KOVAC_MULTI, [3368, 11487, 0]);
const talk = async (f, picks) => { await h.talk(f, kovac(f)); return play(f, picks); };
const use = async (f, object, picks) => { await h.clickObject(f, ...object); return play(f, picks); };
const wearPreform = (f, quality) => {
  f.player.getEquipment().setItem(h.core.Equipment.WEAPON_SLOT, new h.core.Item(Shared.ITEM.PREFORM, 1));
  Shared.set(f.player, Shared.VARBIT.PREFORM_QUALITY, quality);
};

/** Past the quest with a Narrow Light sword to make. */
const commissioned = (t) => {
  const f = inside(t, COMPLETE);
  Shared.set(f.player, Shared.VARBIT.COMMISSION_WORD_1, 1);
  Shared.set(f.player, Shared.VARBIT.COMMISSION_WORD_2, 2);
  return f;
};
const UNSURE = "I'm not sure what something does.";
/** What Kovac says of one topic after the quest, from the player's question on; his message boxes are Giants' Foundry's. */
const topic = (question) => async (t) => {
  const lines = await talk(inside(t, COMPLETE), [UNSURE, question]);
  const spoken = lines.filter(({ who, npcId }) => who === "PLAYER" || npcId !== undefined);
  return Object.assign(spoken.slice(spoken.findIndex(({ text }) => text === question)), { name: lines.name });
};

/** How each recorded talk is reached here. */
const TALKS = {
  "the start": async (t) => {
    const f = enter(t, {});
    h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
    h.ticks(f, 3);
    await h.talk(f, own(f, [11467, 11494]));
    return play(f, ["Yes."], ({ text }) => text === "No... follow.");
  },
  "the introduction": async (t) => {
    const f = enter(t, { stage: WORKSHOP, attributes: { [INTRO]: 5 }, at: [3361, 3148, 0] });
    await click(f, CAVE);
    h.ticks(f, 45);
    return play(f, [], ({ text }) => text === "We fix tools...");
  },
  "what is left": (t) => talk(inside(t, WORKSHOP)),
  "what is left with one tool repaired": (t) => talk(inside(t, WORKSHOP, { bits: 4 })),
  "the big chest": (t) => use(inside(t, WORKSHOP), CHEST),
  "the polishing wheel": (t) => use(inside(t, WORKSHOP, { items: ["OAK_LOGS", "OAK_LOGS", "WOOL", "HAMMER"], nails: true }), WHEEL, ["Yes."]),
  "the grindstone": (t) => use(inside(t, WORKSHOP, { items: ["CHISEL"] }), GRINDSTONE, ["Yes."]),
  "the trip hammer": (t) => use(inside(t, WORKSHOP, { items: ["OAK_LOGS", "HAMMER"], nails: true }), HAMMER, ["Yes."]),
  "the polishing wheel again": (t) => use(inside(t, WORKSHOP, { bits: REPAIRED }), WHEEL),
  "the grindstone again": (t) => use(inside(t, WORKSHOP, { bits: REPAIRED }), GRINDSTONE),
  "the trip hammer again": (t) => use(inside(t, WORKSHOP, { bits: REPAIRED }), HAMMER),
  "all repaired": (t) => talk(inside(t, ALL_REPAIRED, { bits: REPAIRED })),
  "before agreeing to start": (t) => talk(inside(t, ALL_REPAIRED, { bits: REPAIRED | BRIEFED })),
  "the commission": (t) => talk(inside(t, COMMISSION, { bits: REPAIRED | BRIEFED })),
  "the crate": (t) => use(inside(t, COMMISSION, { bits: REPAIRED | BRIEFED, tutorial: 10 }), CRATE),
  "before searching the crate": (t) => talk(inside(t, COMMISSION, { bits: REPAIRED | BRIEFED, tutorial: 10 })),
  "the crucible left alone": async (t) => {
    const f = inside(t, COMMISSION, { bits: REPAIRED | BRIEFED, tutorial: 10, items: ["BRONZE_BAR"] });
    await h.clickObject(f, Shared.OBJECT.CRUCIBLE_MULTI, [3373, 11488]);
    return play(f);
  },
  "emptying the crucible": async (t) => {
    const f = inside(t, COMMISSION, { bits: REPAIRED | BRIEFED, tutorial: 20 });
    await h.clickObject(f, Shared.OBJECT.CRUCIBLE_MULTI, [3373, 11488], EMPTY);
    return play(f);
  },
  "filling the crucible for another sword": async (t) => {
    const f = inside(t, PREFORM_TAKEN, { bits: REPAIRED | BRIEFED, tutorial: 50, items: ["BRONZE_BAR"] });
    await h.clickObject(f, Shared.OBJECT.CRUCIBLE_MULTI, [3373, 11488]);
    return play(f);
  },
  "the crucible full": async (t) => {
    const lines = await talk(inside(t, CRUCIBLE_FULL, { bits: REPAIRED | BRIEFED, tutorial: 25 }));
    return Object.assign(lines.slice(0, 1), { name: lines.name });
  },
  "the crucible full, on to the mould": (t) => talk(inside(t, CRUCIBLE_FULL, { bits: REPAIRED | BRIEFED, tutorial: 25 })),
  "what a mould is": async (t) => {
    const lines = await talk(inside(t, CRUCIBLE_FULL, { bits: REPAIRED | BRIEFED, tutorial: 25 }));
    const texts = lines.map(({ text }) => text);
    return Object.assign(lines.slice(texts.indexOf("What's a mould used for?"), texts.indexOf("Right... I think I'm with you.") + 1), { name: lines.name });
  },
  "the mould checked": (t) => talk(inside(t, MOULD_SET, { bits: REPAIRED | BRIEFED | 16, tutorial: 35 })),
  "the wrong tool": async (t) => {
    const f = inside(t, PREFORM_TAKEN);
    h.PM.emitCustomEvent("giants-foundry:tool-check", { player: f.player, tool: 1, requiredTool: 2, rightTool: false, rightTemperature: true });
    return play(f);
  },
  "after the quest: the commission": (t) => talk(commissioned(t), ["What's my current commission?"]),
  "after the quest: scrapping the commission": (t) => talk(commissioned(t), ["Can I scrap my current commission?"]),
  "after the quest: nothing": (t) => talk(inside(t, COMPLETE), [UNSURE, "Actually, I'm okay for now."]),
  "after the quest: the crucible": topic("How do I use the crucible?"),
  "after the quest: the mould jig": topic("What does the mould jig do?"),
  "after the quest: the preform's temperature": topic("How do I control the preform's temperature?"),
  "after the quest: the tools": topic("When should I use a tool?"),
  "after the quest: the shop": (t) => talk(inside(t, COMPLETE), ["I'd like to buy something."]),
  "the hand-in": (t) => {
    const f = inside(t, POLISHED, { tutorial: 50 });
    wearPreform(f, 50);
    return talk(f);
  },
  "the hand-in, Obor already killed": async (t) => {
    const f = inside(t, POLISHED, { tutorial: 50 });
    f.player.setAttribute("giant-lairs:obor-chests-opened", 1);
    wearPreform(f, 50);
    const lines = await talk(f), texts = lines.map(({ text }) => text);
    return Object.assign(lines.slice(texts.indexOf("Obor? He's just going to use it to kill me!"), texts.indexOf("Well, you're not wrong there... I normally just let myself in.") + 1), { name: lines.name });
  },
};

/** The chatbox as the client draws it: rows it wraps by itself become breaks, as in the recordings. */
function drawn(text, who, name) {
  if (who === "message") return text.replace(/<br>(?! |$)/g, " ").replace("... ...", "...<br>...");
  const rows = text.split(BREAK).flatMap((row) => row.trim() ? ChatTextLayout.wrap(row) : [row]).join(BREAK);
  // The player's name breaks the row elsewhere than the recorded one.
  return text.includes(name) || text.includes(NAME) ? rows.replaceAll(name, NAME).replace(/<br>(?! |$)/g, " ") : rows;
}

for (const [scene, reach] of Object.entries(TALKS)) {
  const { recording, ticks, lines } = RECORDED[scene];
  test(`${scene}: every chatbox and head as recorded (${recording.slice(0, 4)} ticks ${ticks.join("-")})`, async (t) => {
    const played = await reach(t);
    const name = played.name ?? "";
    assert.deepEqual(played.map(({ who, npcId, raw, head }) => {
      const speaker = who === "PLAYER" ? "player" : npcId === undefined ? "message" : who;
      return [speaker, drawn(raw, speaker, name), speaker === "message" ? null : head];
    }), lines.map(([speaker, text, head]) => [speaker, drawn(text, speaker, NAME), head]));
  });
}

// Live's first box of this talk has an extra blank row and head 590 (leagues-v 96 tick 10353); only the finished boxes are matched.
test("after looting the crate: each of Kovac's two-bit lines is one chatbox, leagues-v 96 ticks 10351-10355", async (t) => {
  const lines = await talk(inside(t, 4, { bits: REPAIRED | BRIEFED | 32, tutorial: 15 }));
  assert.deepEqual(lines.filter(({ who }) => who === "Kovac").map(({ raw, head }) => [raw, head]).filter((_, i) => i % 2), [
    ["You will need to fill the crucible...<br>Add metals, armour or weapon you find to fill it.", 589],
    ["We stick to bronze and iron for this sword...<br>We keep the first sword simple.", 589],
  ]);
});

test("after the quest: a new commission is named with its recorded head, abe1 ticks 4944-4950", async (t) => {
  const lines = await talk(inside(t, COMPLETE), ["Can I get a new commission?"]);
  const { who, raw, head } = lines.at(-1);
  assert.match(raw, /^Make <col=ef1020>.+<\/col> sword\.$/);
  assert.deepEqual([who, head], ["Kovac", 588]);
});

test("Hand-in with the sword done: his lines have their recorded heads, a8ee ticks 1153 and 1161", async (t) => {
  const f = commissioned(t);
  wearPreform(f, 53);
  Shared.set(f.player, Shared.VARBIT.COMPLETION, FINISHED);
  await h.talk(f, kovac(f), HAND_IN);
  const lines = await play(f, ["Yes."]);
  assert.deepEqual([lines[0].who, lines[0].text, lines[0].head], ["Kovac", "Hmm... sword look good. Hand over.", 588]);
  assert.match(lines.at(-1).raw, /^Make <col=ef1020>.+<\/col> sword\.$/);
  assert.deepEqual([lines.at(-1).who, lines.at(-1).head], ["Kovac", 588]);
});

test("Hand-in with the sword unfinished: the recorded head, a8ee tick 2705", async (t) => {
  const f = commissioned(t);
  wearPreform(f, 53);
  await h.talk(f, kovac(f), HAND_IN);
  const lines = await play(f);
  assert.deepEqual(lines.map(({ who, text, head }) => [who, text, head]), [["Kovac", "Hmm... sword not finished yet. Keep working.", 588]]);
});

test("Commission: the new one and the one to finish have their recorded heads, dae8 tick 30 and a8ee tick 2710", async (t) => {
  const f = inside(t, COMPLETE);
  await h.talk(f, kovac(f), COMMISSION_OPTION);
  const [given] = await play(f);
  assert.match(given.raw, /^Make <col=ef1020>.+<\/col> sword\.$/);
  assert.deepEqual([given.who, given.head], ["Kovac", 588]);
  await h.talk(f, kovac(f), COMMISSION_OPTION);
  const [reminder] = await play(f);
  assert.match(reminder.raw, /^Kovac give commission already\. Go make me <col=ef1020>.+<\/col> sword\.$/);
  assert.deepEqual([reminder.who, reminder.head], ["Kovac", 589]);
});

test("the jig is not set up again with the sword out of it, e2b1 ticks 1990-1991", async (t) => {
  const f = inside(t, PREFORM_TAKEN, { bits: REPAIRED | BRIEFED, tutorial: 50 });
  await h.clickObject(f, Shared.OBJECT.MOULD_JIG_MULTI, [3370, 11488]);
  h.ticks(f, 3);
  assert.notEqual(f.player.getInterfaceId(), Shared.INTERFACE.MOULD);
  const [line] = await play(f);
  assert.deepEqual([line.who, line.text, line.head], ["PLAYER", "I've already finished setting up the mould. No need to change it again.", 555]);
});

test("the jig still opens for the first setting up", async (t) => {
  const f = inside(t, CRUCIBLE_FULL, { bits: REPAIRED | BRIEFED | 16, tutorial: 30 });
  await h.clickObject(f, Shared.OBJECT.MOULD_JIG_MULTI, [3370, 11488]);
  assert.equal(f.player.getInterfaceId(), Shared.INTERFACE.MOULD);
});
