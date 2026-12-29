// Run after `yarn build`: node --test --test-concurrency=1 tests/legends-quest-talk-caves.test.cjs
// Legends' Quest: Ungadulu, Viyeldi and Echned Zekin, against the user's capture (rev 243) and, where it has
// none, the Wiki. Gujuo is in tests/legends-quest-talk-gujuo.test.cjs.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const L = require("./legends-quest-talk-harness.cjs");
const { h, STAGE, NPC, ITEM, ATTR, TalkCaves } = L;

const INSIDE = [2791, 9328, 0];
const OUTSIDE = [2793, 9336, 0];
const SHAMAN = [2792, 9327, 0];
const SPRING = [2390, 4690, 0];
const SPIRIT = [2391, 4690, 0];

before(async () => { await L.setup(); });
after(() => h.teardown());

function shaman(t, options) {
  const f = L.actor(t, { at: INSIDE, ...options });
  return { f, npc: L.npc(f, NPC.UNGADULU, SHAMAN) };
}
function spirit(t, id, options) {
  const f = L.actor(t, { at: SPRING, ...options });
  return { f, npc: L.npc(f, id, SPIRIT) };
}
const talk = (f, npc, picks) => L.converse(f, () => h.talk(f, npc), picks);
const call = (f, name, npc, picks) => L.converse(f, async () => { L.talk[name](f.player, npc); h.tick(f); }, picks);

// ---- Ungadulu ------------------------------------------------------------------------------------------

test("the fire wall investigated: three messageboxes, the overhead with the second, stage 7 on his first line's continue (t1557-1571)", async (t) => {
  const { f, npc } = shaman(t, { stage: STAGE.FOUND_CAVE, at: OUTSIDE });
  assert.equal(L.talk.investigateFireWall(f.player), true);
  h.tick(f);
  assert.deepEqual(L.box(f), { kind: "StatementDialogue", items: [], text: "The flames form a solid wall, rising straight up out of the ground. There's something odd about it..." });
  assert.equal(f.says.length, 0);
  await h.continueLine(f);
  assert.equal(h.shown(f).text, "You see a white-clad figure in the midst of the flames...");
  assert.deepEqual(f.says.map((s) => [s.who, s.text, s.tick === f.tick]), [["player", "Wow, that looks hot!", true]]);
  await h.continueLine(f);
  assert.equal(h.shown(f).text, "The white-robed figure in the octagram waves his arms at you.");
  await h.continueLine(f);
  assert.equal(h.shown(f).text, "Please, come no closer! The flames will incinerate you.");
  assert.equal(L.stage(f), STAGE.FOUND_CAVE);
  await h.continueLine(f);
  assert.equal(L.stage(f), STAGE.MET_UNGADULU);
  assert.deepEqual(L.menu(f), ["How can I extinguish the flames?", "Who are you?"]);
  assert.equal(npc.getId(), NPC.UNGADULU);
});

test("the fire wall: each possessed line shows ungadulu_bad's head under his own name and changes him, the next line changes him back (t1575-1596)", async (t) => {
  const { f, npc } = shaman(t, { stage: STAGE.MET_UNGADULU, at: OUTSIDE });
  const said = await call(f, "investigateFireWall", npc, ["How can I extinguish the flames?", "Where do I get pure water from?"]);
  assert.deepEqual(said.slice(5), [
    "PLAYER: How can I extinguish the flames?",
    "Ungadulu: Please, don't try-",
    "Ungadulu: Yes, douse the flames with water... pure water...",
    "Ungadulu: Please, leave now! Don't listen... I beg you, leave now, and do not return!",
    "MENU: Where do I get pure water from?|Who are you?",
    "PLAYER: Where do I get pure water from?",
    "Ungadulu: No... I will not tell you!",
    "Ungadulu: ...from the sacred pool, in the lands above... hurry and release me...",
    "Ungadulu: N-no! Please, Bwana, just leave while you still can!",
    "Ungadulu: Hurry, Vacu, the heat of these flames is killing me... ha ha ha!",
    "StatementDialogue: The shaman throws himself to the floor and starts convulsing.",
  ]);
  const heads = f.said.filter((s) => s.who === "Ungadulu").map((s) => s.npcId);
  assert.deepEqual(heads, [NPC.UNGADULU, NPC.UNGADULU, NPC.UNGADULU_POSSESSED, NPC.UNGADULU, NPC.UNGADULU, NPC.UNGADULU_POSSESSED, NPC.UNGADULU, NPC.UNGADULU_POSSESSED]);
  assert.deepEqual(f.forms.map((entry) => entry.form), [NPC.UNGADULU_POSSESSED, -1, NPC.UNGADULU_POSSESSED, -1, NPC.UNGADULU_POSSESSED, -1]);
  assert.equal(npc.getId(), NPC.UNGADULU);
  assert.equal(L.stage(f), STAGE.MET_UNGADULU, "stage 7 is set once");
});

test("the fire wall says nothing before the caves are found or once the demon is out; Talk-to from outside says nothing (t1539)", async (t) => {
  const early = shaman(t, { stage: STAGE.AGREED, at: OUTSIDE });
  assert.equal(L.talk.investigateFireWall(early.f.player), false);
  const freed = shaman(t, { stage: STAGE.DEMON_FIRE, at: OUTSIDE });
  assert.equal(L.talk.investigateFireWall(freed.f.player), false);
  const outside = L.actor(t, { stage: STAGE.MET_UNGADULU, at: OUTSIDE });
  const npc = L.npc(outside, NPC.UNGADULU, [2792, 9334, 0]);
  await h.talk(outside, npc);
  assert.equal(h.shown(outside), null);
});

test("the fire wall from inside: the Wiki's box and menu; attracting his attention opens the usual conversation", async (t) => {
  const { f } = shaman(t, { stage: STAGE.MET_UNGADULU });
  assert.equal(L.talk.investigateFireWall(f.player), true);
  assert.match(h.shown(f).text, /The flames form a solid wall/);
  await h.continueLine(f);
  assert.equal(h.shown(f).who, "menu");
  await h.choose(f, "Attract the shaman's attention.");
  assert.equal(h.shown(f).text, "Please, come no closer! The flames will incinerate you.");
});

test("inside the octagram at stage 10: the two boxes, the change, then the scene with the chatbox closed on the capture's clock (t3362-3378)", async (t) => {
  const { f, npc } = shaman(t, { stage: STAGE.SACRED_WATER });
  const skills = f.player.getSkillManager();
  const { Skill } = L.core;
  await h.talk(f, npc);
  await L.until(f, "The shaman's expression changes entirely.");
  assert.equal(npc.getId(), NPC.UNGADULU_POSSESSED);
  await h.continueLine(f);
  assert.deepEqual([h.shown(f).text, h.shown(f).npcId], ["Welcome Vacu, to eternal...", NPC.UNGADULU_POSSESSED]);
  await h.continueLine(f);
  const start = f.tick;
  assert.equal(h.shown(f), null);
  assert.deepEqual(f.says.at(-1), { tick: start, who: NPC.UNGADULU, text: "Foolish Vacu... now thou shalt be my pawn..." });
  h.ticks(f, 2);
  assert.deepEqual(f.says.at(-1), { tick: start + 2, who: NPC.UNGADULU, text: "Iles Resti Yam Darkus Spiritus Possesi Yanai..." });
  assert.deepEqual(f.npcAnims, [{ tick: start + 2, id: TalkCaves.SEQ.CASTING }]);
  assert.equal(L.messages(f).at(-1), "The thing that was the shaman begins to chant...");
  h.ticks(f, 2);
  assert.deepEqual(L.messages(f).slice(-3), ["You feel a strange power coming over you...", "You feel very weak..", "The thing seems to get stronger!"]);
  assert.deepEqual([Skill.ATTACK, Skill.DEFENCE, Skill.STRENGTH].map((skill) => skills.getCurrentLevel(skill)), [59, 57, 57]);
  assert.equal(f.hits.length, 0);
  h.ticks(f, 2);
  assert.deepEqual(f.hits.map((hit) => [hit.tick - start, hit.amount >= 1 && hit.amount <= 7]), [[6, true]], "the hit comes with the change back");
  assert.equal(npc.getId(), NPC.UNGADULU);
  assert.deepEqual([Skill.ATTACK, Skill.DEFENCE, Skill.STRENGTH].map((skill) => skills.getCurrentLevel(skill)), [60, 58, 58]);
  h.ticks(f, 2);
  assert.deepEqual(f.npcAnims.at(-1), { tick: start + 8, id: TalkCaves.SEQ.CRY });
  assert.equal(h.shown(f), null);
  h.tick(f);
  assert.ok(L.messages(f).includes("Just in time, the shaman wrests back control."));
  assert.deepEqual([h.shown(f).text, h.shown(f).npcId], ["Run, Bwana! Stay away from here!", NPC.UNGADULU]);
  assert.equal(L.stage(f), STAGE.SACRED_WATER);
});

test("the Book of Binding on him: stage 11 with the first box, his own head two ticks on, the Demon unit summoned as the second box is continued (t3386-3393)", async (t) => {
  const { f, npc } = shaman(t, { stage: STAGE.SACRED_WATER, items: [ITEM.BINDING_BOOK] });
  const summons = L.spy(t, "demon", "summon");
  await L.useOn(f, ITEM.BINDING_BOOK, npc);
  const opened = f.tick;
  assert.ok(h.shown(f).text.startsWith("You open the Book of Binding in front of Ungadulu"));
  assert.equal(L.box(f).kind, "StatementDialogue");
  assert.equal(L.stage(f), STAGE.BOOK_USED);
  await h.continueLine(f);
  assert.equal(h.shown(f), null, "t3388: a tick with nothing shown");
  h.tick(f);
  assert.deepEqual([h.shown(f).text, h.shown(f).npcId], ["Curse you... foul intruder... wretched Vacu! Thy meddling ways hath brought thee to thy doom!", NPC.UNGADULU]);
  assert.equal(f.forms.length, 0, "t3389: no change of form for this line");
  await h.continueLine(f);
  assert.ok(h.shown(f).text.startsWith("Ungadulu drops to the floor, unconscious."));
  assert.equal(summons.length, 0);
  await h.continueLine(f);
  assert.equal(summons.length, 1);
  assert.deepEqual([summons[0][1], summons[0][2], summons[0][3].npc === npc], ["octagram", null, true]);
  h.ticks(f, 3);
  assert.equal(h.shown(f), null, "the demon's words are the Demon unit's");
  assert.equal(L.count(f, ITEM.BINDING_BOOK), 1);
  assert.ok(opened > 0);
});

test("the Book of Binding again at stage 11 repeats the summoning; outside the flames, before the water or after the fight it does nothing", async (t) => {
  const again = shaman(t, { stage: STAGE.BOOK_USED, items: [ITEM.BINDING_BOOK] });
  const summons = L.spy(t, "demon", "summon");
  await L.converse(again.f, () => L.useOn(again.f, ITEM.BINDING_BOOK, again.npc), []);
  assert.equal(summons.length, 1);
  for (const options of [{ stage: STAGE.VESSEL }, { stage: STAGE.DEMON_FIRE }, { stage: STAGE.SACRED_WATER, at: OUTSIDE }]) {
    const { f } = shaman(t, { items: [ITEM.BINDING_BOOK], ...options });
    const npc = L.npc(f, NPC.UNGADULU, options.at ? [2792, 9334, 0] : SHAMAN);
    await L.useOn(f, ITEM.BINDING_BOOK, npc);
    assert.equal(h.shown(f), null, JSON.stringify(options));
    assert.ok(L.messages(f).includes("Nothing interesting happens."));
    assert.equal(L.stage(f), options.stage);
  }
  assert.equal(summons.length, 1);
});

test("Wiki: holy water thrown on him while possessed soaks him (one vial) and is remembered for the fight", async (t) => {
  const { f, npc } = shaman(t, { stage: STAGE.SACRED_WATER, items: [[ITEM.HOLY_WATER, 2]] });
  const said = await L.converse(f, () => L.useOn(f, ITEM.HOLY_WATER, npc), []);
  assert.deepEqual(said, ["Ungadulu: Vile serpent, thou wilt pay for that!", "Ungadulu: ...What, what happened? Why am I all wet?"]);
  assert.deepEqual(f.said.map((s) => s.npcId), [NPC.UNGADULU_POSSESSED, NPC.UNGADULU]);
  assert.ok(L.messages(f).includes("The vial smashes on Ungadulu, soaking him in sacred water."));
  assert.deepEqual(f.says.map((s) => s.text), ["!"]);
  assert.equal(L.count(f, ITEM.HOLY_WATER), 1);
  assert.equal(L.common.attr(f.player, ATTR.SOAKED), 1);
  assert.equal(npc.getId(), NPC.UNGADULU);
});

test("Wiki: Confuse, Weaken or Curse cast on him before the demon is out; other spells and later stages are left to combat", async (t) => {
  const { CombatSpells } = L.core;
  const cast = (f, npc, spell) => {
    const event = { player: f.player, npc, npcId: npc.getId(), spell, spellId: spell.spellId(), consumeRunes: () => true, handled: false };
    h.PM.emitSpellOnNpc(event);
    return event.handled;
  };
  const outside = L.actor(t, { stage: STAGE.MET_UNGADULU, at: OUTSIDE });
  const far = L.npc(outside, NPC.UNGADULU, SHAMAN);
  assert.equal(cast(outside, far, CombatSpells.CONFUSE), true);
  const lines = await L.converse(outside, async () => h.tick(outside), []);
  assert.deepEqual(lines, ["StatementDialogue: The spell fizzles and has no effect as it passes through the flames."]);
  const random = t.mock.method(Math, "random", () => 0.1);
  const inside = shaman(t, { stage: STAGE.SACRED_WATER });
  assert.equal(cast(inside.f, inside.npc, CombatSpells.CURSE), true);
  const heard = await L.converse(inside.f, async () => h.tick(inside.f), []);
  assert.equal(heard.length, 3);
  assert.ok(heard[0].startsWith("Ungadulu: Thank you, Bwana! You have released me from the demon's grasp"));
  assert.equal(heard[2], "StatementDialogue: The shaman's eyes roll back and he returns to his quiet, unassuming self.");
  random.mock.mockImplementation(() => 0.9);
  const resisted = shaman(t, { stage: STAGE.SACRED_WATER });
  assert.equal(cast(resisted.f, resisted.npc, CombatSpells.WEAKEN), true);
  assert.deepEqual(await L.converse(resisted.f, async () => h.tick(resisted.f), []), []);
  assert.deepEqual(resisted.f.says.map((entry) => entry.text), ["What...what's happening..."]);
  assert.deepEqual(L.messages(resisted.f), ["The shaman somehow resists the power of the spell.", "Perhaps you should try again?"]);
  random.mock.restore();
  assert.equal(cast(inside.f, inside.npc, CombatSpells.FIRE_STRIKE ?? CombatSpells.WIND_STRIKE), false);
  const freed = shaman(t, { stage: STAGE.DEMON_FIRE });
  assert.equal(cast(freed.f, freed.npc, CombatSpells.WEAKEN), false);
  const noRunes = shaman(t, { stage: STAGE.SACRED_WATER });
  const event = { player: noRunes.f.player, npc: noRunes.npc, npcId: NPC.UNGADULU, spell: CombatSpells.WEAKEN, spellId: CombatSpells.WEAKEN.spellId(), consumeRunes: () => false, handled: false };
  h.PM.emitSpellOnNpc(event);
  assert.equal(event.handled, false);
});

test("Confuse, Weaken and Curse clicked on him play the scene instead of starting a fight; any other spell, or a later stage, fights", async (t) => {
  const { CombatSpells, Item, Skill } = L.core;
  const RUNES = [554, 555, 556, 557, 558, 559];
  const click = async (stage, spell) => {
    const { f, npc } = shaman(t, { stage });
    f.player.getSkillManager().setMaxLevels(Skill.MAGIC, 70).setCurrentLevel(Skill.MAGIC, 70, false);
    for (const id of RUNES) f.player.getInventory().add(new Item(id, 100), false);
    const fights = t.mock.method(f.player.getCombat(), "castSpellOn", () => {});
    const { NPCOptionPacketListener } = require("../dist/net/packet/impl/NPCOptionPacketListener");
    for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f);
    NPCOptionPacketListener.castSpell(f.player, npc.getIndex(), spell.spellId());
    h.tick(f);
    return { fought: fights.mock.callCount(), paid: RUNES.some((id) => f.player.getInventory().getAmount(id) < 100) };
  };
  for (const spell of [CombatSpells.CONFUSE, CombatSpells.WEAKEN, CombatSpells.CURSE]) {
    assert.deepEqual(await click(STAGE.SACRED_WATER, spell), { fought: 0, paid: true });
    assert.deepEqual(await click(STAGE.DEMON_FIRE, spell), { fought: 1, paid: false });
  }
  assert.deepEqual(await click(STAGE.SACRED_WATER, CombatSpells.WIND_STRIKE), { fought: 1, paid: false });
});

test("the scene's casts keep a fight's pace, and none is paid for once the demon is out", async (t) => {
  const { CombatSpells, Item, Skill } = L.core;
  const { NPCOptionPacketListener } = require("../dist/net/packet/impl/NPCOptionPacketListener");
  const BODY_RUNE = 559;
  const caster = (stage) => {
    const { f, npc } = shaman(t, { stage });
    f.player.getSkillManager().setMaxLevels(Skill.MAGIC, 70).setCurrentLevel(Skill.MAGIC, 70, false);
    for (const id of [555, 557, BODY_RUNE]) f.player.getInventory().add(new Item(id, 100), false);
    for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f);
    const curse = () => { NPCOptionPacketListener.castSpell(f.player, npc.getIndex(), CombatSpells.CURSE.spellId()); h.tick(f); };
    return { f, npc, curse, paid: () => 100 - f.player.getInventory().getAmount(BODY_RUNE) };
  };
  const eager = caster(STAGE.SACRED_WATER);
  for (let i = 0; i < 10; i++) eager.curse();
  assert.equal(eager.paid(), 2, "ten clicks on ten ticks");

  const late = caster(STAGE.BOOK_USED);
  assert.ok(L.common.units.demon.summon(late.f.player, "octagram", null, { npc: late.npc }), "Nezikchened is out");
  h.tick(late.f);
  late.curse();
  h.ticks(late.f, 3);
  assert.equal(late.paid(), 0);
});

test("after the fight: the seeds box, three seeds only as the line after it is continued, and the recorded menus (t3621-3664)", async (t) => {
  const { f, npc } = shaman(t, { stage: STAGE.DEMON_FIRE });
  const said = await talk(f, npc, []);
  assert.deepEqual(said, [
    "Ungadulu: Bwana, you've saved me from the demon Nezikchened! How can I ever repay this favour?",
    "MENU: I need to collect some Yommi tree seeds for Gujuo.|How do I get out of here?|Okay, thanks...",
  ]);
  await h.choose(f, "I need to collect some Yommi tree seeds for Gujuo.");
  await L.until(f, "The Shaman holds out his gnarled old hand and reveals three largish green seeds.");
  assert.deepEqual(L.box(f).items, [ITEM.YOMMI_SEEDS]);
  assert.equal(L.count(f, ITEM.YOMMI_SEEDS), 0, "t3659: not with the box");
  await h.continueLine(f);
  assert.ok(h.shown(f).text.startsWith("Here you are, take these with my gratitude."));
  assert.equal(L.count(f, ITEM.YOMMI_SEEDS), 0);
  await h.continueLine(f);
  assert.equal(L.count(f, ITEM.YOMMI_SEEDS), TalkCaves.SEEDS, "t3664");
  assert.deepEqual(L.menu(f), ["How do I grow the Yommi tree?", "What do you know about the sacred water?", "Okay, thanks..."]);
});

test("asking for seeds while holding some: \"I already gave you some Yommi tree seeds.\" and the two-option menu, no more seeds (t3681-3683)", async (t) => {
  for (const seeds of [ITEM.YOMMI_SEEDS, ITEM.YOMMI_SEEDS_GERMINATED]) {
    const { f, npc } = shaman(t, { stage: STAGE.DEMON_FIRE, items: [[seeds, 2]] });
    const said = await talk(f, npc, ["I need to collect some Yommi tree seeds for Gujuo."]);
    assert.deepEqual(said.slice(2), [
      "PLAYER: I need to collect some Yommi tree seeds for Gujuo.",
      "Ungadulu: I already gave you some Yommi tree seeds. Try using those first.",
      "MENU: How do I grow the Yommi tree?|What do you know about the sacred water?",
    ]);
    assert.equal(L.count(f, seeds), 2);
    await h.choose(f, "How do I grow the Yommi tree?");
    assert.equal(h.shown(f).text, "How do I grow the Yommi tree?");
  }
});

test("Wiki: once the pool is dry he replaces lost seeds and refuses while some are held", async (t) => {
  const lost = shaman(t, { stage: STAGE.POOL_DRIED });
  const said = await talk(lost.f, lost.npc, ["I need more Yommi tree seeds."]);
  assert.ok(said.includes("ItemStatementDialogue: Ungadulu gives you some more seeds."));
  assert.equal(L.count(lost.f, ITEM.YOMMI_SEEDS), TalkCaves.SEEDS);
  const held = shaman(t, { stage: STAGE.POOL_DRIED, items: [[ITEM.YOMMI_SEEDS, 1]] });
  const refused = await talk(held.f, held.npc, ["I need more Yommi tree seeds."]);
  assert.equal(refused.filter((line) => line === "StatementDialogue: Ungadulu goes back to his studies.").length, 1, "the box once");
  assert.equal(L.count(held.f, ITEM.YOMMI_SEEDS), 1);
});

test("stage 20: his menu, and \"I have killed Viyeldi!\" only once Viyeldi is dead (t6297-6305)", async (t) => {
  const { f, npc } = shaman(t, { stage: STAGE.DAGGER });
  const said = await talk(f, npc, []);
  assert.equal(said.at(-1), "MENU: I met a spirit in the Viyeldi Caves.|The spirit told me to kill Viyeldi!|Do you know anything about daggers?|I need more Yommi tree seeds.|Okay, thanks...");
  const killer = shaman(t, { stage: STAGE.DAGGER, attributes: { [ATTR.VIYELDI]: 1 } });
  await talk(killer.f, killer.npc, []);
  assert.ok(L.menu(killer.f).includes("I have killed Viyeldi!"), JSON.stringify(L.menu(killer.f)));
});

test("the dark dagger used on him: both item boxes, the dagger swapped for Holy force in its slot as the second is continued (t6358-6363)", async (t) => {
  const { f, npc } = shaman(t, { stage: STAGE.DAGGER, items: [ITEM.SKETCH, ITEM.DARK_DAGGER] });
  const slot = f.player.getInventory().getSlotForItemId(ITEM.DARK_DAGGER);
  await L.useOn(f, ITEM.DARK_DAGGER, npc);
  assert.deepEqual(L.box(f), { kind: "ItemStatementDialogue", items: [ITEM.DARK_DAGGER], text: "You hand the dagger over to the shaman and his face turns pale." });
  await L.until(f, "The Shaman takes the dagger and gives you a folded piece of paper.");
  assert.deepEqual(L.box(f).items, [ITEM.HOLY_FORCE]);
  assert.equal(L.count(f, ITEM.DARK_DAGGER), 1, "t6361: not with the box");
  await h.continueLine(f);
  assert.equal(f.player.getInventory().getItems()[slot].getId(), ITEM.HOLY_FORCE);
  assert.equal(L.count(f, ITEM.DARK_DAGGER), 0);
  assert.equal(h.shown(f).text, "Use this spell on the spirit. It will force it to show its true self and make it vulnerable to attack.");
  assert.equal(L.stage(f), STAGE.DAGGER);
});

test("Wiki: the glowing dagger is swapped too; no dagger is taken before Echned's task or after the quest", async (t) => {
  const glowing = shaman(t, { stage: STAGE.DAGGER, items: [ITEM.GLOWING_DAGGER] });
  await L.converse(glowing.f, () => L.useOn(glowing.f, ITEM.GLOWING_DAGGER, glowing.npc), []);
  assert.deepEqual([L.count(glowing.f, ITEM.GLOWING_DAGGER), L.count(glowing.f, ITEM.HOLY_FORCE)], [0, 1]);
  for (const stage of [STAGE.ECHNED, STAGE.COMPLETE]) {
    const { f, npc } = shaman(t, { stage, items: [ITEM.DARK_DAGGER] });
    await L.useOn(f, ITEM.DARK_DAGGER, npc);
    assert.equal(h.shown(f), null);
    assert.ok(L.messages(f).includes("Nothing interesting happens."));
    assert.equal(L.count(f, ITEM.DARK_DAGGER), 1);
  }
});

test("a Yommi totem lost before it stood: he has more seeds; with the totem held or banked he has not (Wiki)", async (t) => {
  for (const stage of [STAGE.TOTEM, STAGE.DEMON_TOTEM ?? 32, STAGE.DEMON_FINAL]) {
    const { f, npc } = shaman(t, { stage });
    await talk(f, npc, []);
    assert.ok(L.menu(f).includes("I need more Yommi tree seeds."), `stage ${stage}: ${L.menu(f)}`);
    await h.choose(f, "I need more Yommi tree seeds.");
    for (let i = 0; i < 12 && h.shown(f) && !L.menu(f); i++) await h.continueLine(f);
    assert.equal(L.count(f, ITEM.YOMMI_SEEDS), 3, `stage ${stage}`);
    assert.equal(L.stage(f), stage);
    const held = shaman(t, { stage, items: [ITEM.YOMMI_TOTEM] });
    await talk(held.f, held.npc, []);
    assert.ok(!L.menu(held.f).includes("I need more Yommi tree seeds."));
  }
});

test("his later stages each have their own conversation, and every option is answered", async (t) => {
  const openings = [
    [STAGE.DEMON_FIRE, "Bwana, you've saved me from the demon Nezikchened!"], [STAGE.GERMINATED, "Bwana, you've saved me from the demon Nezikchened!"],
    [STAGE.POOL_DRIED, null], [STAGE.SOURCE, null], [STAGE.LOWER_CAVES, null], [STAGE.DEMON_SPRING, null], [STAGE.SOURCE_WATER, null],
    [STAGE.TOTEM, null], [STAGE.DEMON_FINAL, null],
  ];
  for (const [stage, opening] of openings) {
    const { f, npc } = shaman(t, { stage });
    const said = await talk(f, npc, []);
    const first = said.find((line) => line.startsWith("Ungadulu: "));
    assert.ok(first?.startsWith(`Ungadulu: ${opening ?? ""}`), `stage ${stage}: ${JSON.stringify(said)}`);
    const menu = L.menu(f);
    assert.ok(menu?.length >= 2, `stage ${stage}: ${JSON.stringify(said)}`);
    for (const option of menu) {
      const again = shaman(t, { stage });
      const lines = await talk(again.f, again.npc, [option]);
      const answer = lines.slice(lines.indexOf(`MENU: ${menu.join("|")}`) + 1);
      assert.ok(answer[0]?.startsWith("PLAYER: ") && answer.length >= 2, `stage ${stage} "${option}": ${JSON.stringify(answer)}`);
    }
  }
  {
    const { f, npc } = shaman(t, { stage: STAGE.REPLACED });
    assert.deepEqual(await talk(f, npc, []), [
      "Ungadulu: Tales of your exploits are told throughout the jungle!",
      "Ungadulu: You have done well, Bwana, to have succeeded where so many others have failed. You are a true legend.",
    ]);
  }
  {
    const { f, npc } = shaman(t, { stage: STAGE.COMPLETE });
    assert.deepEqual(await talk(f, npc, []), [
      "Ungadulu: Your Legendary exploits are travelling the whole jungle.",
      "Ungadulu: Gujuo has been to see me. He told me that you have been given a sacred totem pole. It was constructed by one of my ancestors many moons ago. It is a noble prize Bwana, you have earned it. Look after it well.",
    ]);
  }
});

test("ungaduluFreed turns him back if the fight ended while he was changed", async (t) => {
  const { f, npc } = shaman(t, { stage: STAGE.SACRED_WATER });
  await h.talk(f, npc);
  await L.until(f, "The shaman's expression changes entirely.");
  assert.equal(npc.getId(), NPC.UNGADULU_POSSESSED);
  L.talk.ungaduluFreed(f.player);
  assert.equal(npc.getId(), NPC.UNGADULU);
});

// ---- Viyeldi -------------------------------------------------------------------------------------------

test("Viyeldi: his line, the messagebox, three more lines, then the Lower unit takes him away (t4819-4830)", async (t) => {
  const { f, npc } = spirit(t, NPC.VIYELDI, { stage: STAGE.LOWER_CAVES });
  const leaves = L.spy(t, "lower", "viyeldiLeaves");
  const said = await call(f, "viyeldi", npc, []);
  assert.deepEqual(said, [
    "Viyeldi: Beware, adventurer. You are brave, but braver folk than you have fallen in pursuit of the sacred water.",
    "StatementDialogue: The spirit wavers slightly and then stands proud.",
    "Viyeldi: Perilous dangers do await thee, Tojalon, Senay and Devere make three. None hold malice but will test your might, pray you do not lose these fights.",
    "Viyeldi: If, however, you win this day, take heart that see the spring you may.",
    "Viyeldi: Through Dragon's eye will you gain new heart. Heed these words, else swiftly depart.",
  ]);
  assert.equal(leaves.length, 1);
  assert.ok(!L.messages(f).some((text) => /clothes/.test(text)), "the Lower unit sends the message");
});

test("Viyeldi without the Lower unit: the slump message and he is removed (t4830)", async (t) => {
  L.without(t, "lower", "viyeldiLeaves");
  const f = L.actor(t, { at: SPRING, stage: STAGE.LOWER_CAVES });
  const npc = L.common.spawn(f.player, NPC.VIYELDI, SPIRIT);
  await call(f, "viyeldi", npc, []);
  assert.equal(L.messages(f).at(-1), "The clothes slump to the floor again after he has finished.");
  assert.equal(L.common.findSpawn(f.player, NPC.VIYELDI) ?? null, null);
});

test("Wiki: attacking Viyeldi has him say he is already dead and crumple", async (t) => {
  const { f, npc } = spirit(t, NPC.VIYELDI, { stage: STAGE.LOWER_CAVES });
  const leaves = L.spy(t, "lower", "viyeldiLeaves");
  const said = await L.converse(f, () => h.talk(f, npc, 2), []);
  assert.deepEqual(said, ["Viyeldi: Adventurer, I am already deceased, and therefore impervious to your attacks. Still, I can tell when I'm not wanted..."]);
  assert.equal(L.messages(f).at(-1), "The spirit of Viyeldi crumples back into a pile of clothes. You may have hurt his feelings.");
  assert.deepEqual(leaves.map((entry) => entry[1]), [{ attacked: true }]);
  assert.equal(f.player.getCombat().getTarget() ?? null, null);
});

test("Wiki: the dark dagger used on Viyeldi at stage 20 makes it glow and is remembered; earlier it does nothing", async (t) => {
  const { f, npc } = spirit(t, NPC.VIYELDI, { stage: STAGE.DAGGER, items: [ITEM.DARK_DAGGER] });
  const leaves = L.spy(t, "lower", "viyeldiLeaves");
  await L.converse(f, () => L.useOn(f, ITEM.DARK_DAGGER, npc), []);
  assert.deepEqual([L.count(f, ITEM.DARK_DAGGER), L.count(f, ITEM.GLOWING_DAGGER)], [0, 1]);
  assert.equal(L.common.attr(f.player, ATTR.VIYELDI), 1);
  assert.deepEqual(leaves.map((entry) => entry[1]), [{ stabbed: true }]);
  assert.ok(L.messages(f).length >= 2);
  const early = spirit(t, NPC.VIYELDI, { stage: STAGE.LOWER_CAVES, items: [ITEM.DARK_DAGGER] });
  await L.useOn(early.f, ITEM.DARK_DAGGER, early.npc);
  assert.equal(L.count(early.f, ITEM.DARK_DAGGER), 1);
  assert.ok(L.messages(early.f).includes("Nothing interesting happens."));
});

// ---- Echned Zekin --------------------------------------------------------------------------------------

test("Echned at stage 19: the messageboxes, the recorded menus, the dagger with its message and stage 20 on the recorded continue, then he goes without a message (t5446-5546)", async (t) => {
  const { f, npc } = spirit(t, NPC.ECHNED_ZEKIN, { stage: STAGE.ECHNED });
  const leaves = L.spy(t, "lower", "echnedLeaves");
  const said = await call(f, "echned", npc, ["Who's asking?", "What can I do about that?", "I'll do what I must to get the water."]);
  assert.deepEqual(said.slice(0, 4), [
    "StatementDialogue: In a rasping, barely audible voice you hear the entity speak.",
    "Echned Zekin: Who disturbs the rocks of Zekin?",
    "StatementDialogue: There seems to be something slightly familiar about this presence.",
    "MENU: Er... me?|Who's asking?",
  ]);
  assert.ok(said.includes("StatementDialogue: The hooded, headless figure turns to face you... It's quite unnerving."));
  assert.ok(said.includes("MENU: What can I do about that?|Do I know you?|Why are you tortured?"));
  assert.ok(said.includes("StatementDialogue: The shapeless spirit seems to crackle with energy."));
  assert.ok(said.includes("ItemStatementDialogue: The spirit waves an arm and in front of you appears a dark dagger hewn from pure obsidian."));
  assert.equal(said.at(-1), "MENU: Ok, I'll do it.|I've changed my mind, I can't do it.");
  assert.ok(!said.some((entry) => entry.includes("Use this dagger to slay")), "t5541: straight to the menu");
  const given = f.messages.find((m) => m.text === "You take the dagger and place it in your backpack.");
  const line = f.said.find((s) => s.text === "To complete your task you must use this weapon on Viyeldi.");
  assert.equal(given.tick, line.tick + 1, "t5541: as that line is continued");
  assert.equal(L.count(f, ITEM.DARK_DAGGER), 1);
  assert.equal(L.stage(f), STAGE.DAGGER);
  assert.ok(!L.messages(f).includes("The shapeless form slowly floats towards you."), "the Lower unit's message");
  await h.choose(f, "Ok, I'll do it.");
  await L.until(f, "You've made the right decision.");
  assert.equal(leaves.length, 0);
  await h.continueLine(f);
  assert.deepEqual(leaves.map((entry) => entry[1]), [{ fades: false }]);
});

test("Echned refused at stage 19: no dagger, stage 19 kept, he goes without a message (t5506)", async (t) => {
  const { f, npc } = spirit(t, NPC.ECHNED_ZEKIN, { stage: STAGE.ECHNED });
  const leaves = L.spy(t, "lower", "echnedLeaves");
  const said = await call(f, "echned", npc, ["Er... me?", "Yes, I need it for my quest.", "What can I do about that?", "No, I won't take someone's life for you."]);
  assert.ok(said.at(-1).startsWith("Echned Zekin: If that is your decision then so be it"));
  assert.deepEqual([L.stage(f), L.count(f, ITEM.DARK_DAGGER)], [STAGE.ECHNED, 0]);
  assert.deepEqual(leaves.map((entry) => entry[1]), [{ fades: false }]);
});

test("Echned at stage 20 with the dagger: \"I have to be going...\" and he fades (t6850-6861); without the Lower unit the message is sent here", async (t) => {
  const { f, npc } = spirit(t, NPC.ECHNED_ZEKIN, { stage: STAGE.DAGGER, items: [ITEM.DARK_DAGGER] });
  const leaves = L.spy(t, "lower", "echnedLeaves");
  const said = await call(f, "echned", npc, ["I have to be going..."]);
  assert.deepEqual(said, [
    "Echned Zekin: Why do you return when your task is still incomplete?",
    "MENU: Who am I supposed to kill again?|Er, I've had second thoughts.|I have to be going...",
    "PLAYER: I have to be going...",
    "Echned Zekin: Return the dagger to me when your task is complete.",
  ]);
  assert.deepEqual(leaves.map((entry) => entry[1]), [{ fades: true }]);
  L.without(t, "lower", "echnedLeaves");
  const alone = L.actor(t, { at: SPRING, stage: STAGE.DAGGER, items: [ITEM.DARK_DAGGER] });
  const own = L.common.spawn(alone.player, NPC.ECHNED_ZEKIN, SPIRIT);
  await L.converse(alone, () => h.talk(alone, own), ["I have to be going..."]);
  assert.equal(L.messages(alone).at(-1), "The spirit slowly fades and then disappears.");
  assert.equal(L.common.findSpawn(alone.player, NPC.ECHNED_ZEKIN) ?? null, null);
});

test("Echned at stage 20 with Holy force and no dagger: \"You seem filled with determination...\" and its menu (t6845)", async (t) => {
  const { f, npc } = spirit(t, NPC.ECHNED_ZEKIN, { stage: STAGE.DAGGER, items: [ITEM.HOLY_FORCE] });
  const said = await call(f, "echned", npc, []);
  assert.deepEqual(said, [
    "Echned Zekin: You seem filled with determination. Have you slain Viyeldi? Give me the dagger, quickly!",
    "MENU: I don't have the dagger.|I haven't killed Viyeldi yet.|I have something else in mind!|I have to be going...",
  ]);
  await h.choose(f, "I don't have the dagger.");
  await L.until(f, "The spirit extends a wraithlike finger towards you.");
  assert.equal(f.hits.length, 0);
  await h.continueLine(f);
  h.tick(f);
  assert.equal(f.hits.length, 1, "Wiki: the player takes damage");
});

test("Holy force used on Echned is the Lower unit's cast: none of the six lines from here, the scroll kept (t6872)", async (t) => {
  const { f, npc } = spirit(t, NPC.ECHNED_ZEKIN, { stage: STAGE.DAGGER, items: [ITEM.HOLY_FORCE] });
  const casts = L.spy(t, "lower", "holyForce", () => true);
  const summons = L.spy(t, "demon", "summon");
  await L.useOn(f, ITEM.HOLY_FORCE, npc);
  h.ticks(f, 2);
  assert.equal(casts.length, 1);
  assert.equal(summons.length, 0, "the Lower unit summons him");
  assert.deepEqual(L.messages(f), []);
  assert.equal(L.count(f, ITEM.HOLY_FORCE), 1);
});

test("Echned at stage 20 with nothing of his: he sets the task and gives a dagger again (ours)", async (t) => {
  const { f, npc } = spirit(t, NPC.ECHNED_ZEKIN, { stage: STAGE.DAGGER });
  const said = await call(f, "echned", npc, ["Who's asking?", "What can I do about that?", "I'll do what I must to get the water."]);
  assert.equal(said[1], "Echned Zekin: Who disturbs the rocks of Zekin?");
  assert.equal(L.count(f, ITEM.DARK_DAGGER), 1);
  assert.equal(L.stage(f), STAGE.DAGGER);
});

test("Wiki: the dark dagger used on Echned is handed back only on \"Yes\"", async (t) => {
  const { f, npc } = spirit(t, NPC.ECHNED_ZEKIN, { stage: STAGE.DAGGER, items: [ITEM.DARK_DAGGER] });
  let said = await L.converse(f, () => L.useOn(f, ITEM.DARK_DAGGER, npc), ["No, I'll complete the task."]);
  assert.equal(said[0], "StatementDialogue: You hand the dark dagger to the spirit.");
  assert.equal(L.count(f, ITEM.DARK_DAGGER), 1);
  const back = spirit(t, NPC.ECHNED_ZEKIN, { stage: STAGE.DAGGER, items: [ITEM.DARK_DAGGER] });
  said = await L.converse(back.f, () => L.useOn(back.f, ITEM.DARK_DAGGER, back.npc), ["Yes, take the dagger back."]);
  assert.ok(said.includes("StatementDialogue: You feel a chill touch as the spirit removes the dagger from your hand."));
  assert.equal(L.count(back.f, ITEM.DARK_DAGGER), 0);
  assert.equal(L.stage(back.f), STAGE.DAGGER);
});

test("Wiki, dark path: the glowing dagger is taken and Nezikchened summoned through the Demon unit, by the boulder's tile", async (t) => {
  const { f, npc } = spirit(t, NPC.ECHNED_ZEKIN, { stage: STAGE.DAGGER, items: [ITEM.GLOWING_DAGGER], attributes: { [ATTR.VIYELDI]: 1 } });
  const leaves = L.spy(t, "lower", "echnedLeaves");
  const summons = L.spy(t, "demon", "summon");
  const said = await call(f, "echned", npc, []);
  assert.deepEqual(said, [
    "Echned Zekin: Aha, I see you have completed your task. I'll take that dagger from you now.",
    "StatementDialogue: The formless shape of Echned Zekin takes the dagger from you. As his ghostly hand wraps around the blade, a shadow flows from the dagger into the spirit's ethereal form.",
    "Echned Zekin: Ahhhhh, yes... I feel my power returning. Now, to deal with thee...",
  ]);
  assert.equal(L.count(f, ITEM.GLOWING_DAGGER), 0);
  assert.equal(leaves.length, 1);
  assert.deepEqual(summons.map((entry) => entry.slice(1)), [["spring", undefined, { darkPath: true }]]);
  // Met again before the fight is won, with the dagger gone: he only shows himself.
  const again = spirit(t, NPC.ECHNED_ZEKIN, { stage: STAGE.DAGGER, attributes: { [ATTR.VIYELDI]: 1 } });
  await call(again.f, "echned", again.npc, []);
  assert.deepEqual(again.f.says.map((s) => s.text), ["Foolish Vacu! Thou hast fallen for my tricks...", "Now, look upon my true face... and know thy doom!"]);
  assert.equal(summons.length, 2);
  assert.equal(L.messages(again.f).filter((text) => /sense of loss/.test(text)).length, 0, "the Demon unit's opening lines");
});

/** What the player wields. */
const worn = (f) => f.player.getEquipment().getItems()[h.core.Equipment.WEAPON_SLOT].getId();
const wield = (f, id) => f.player.getEquipment().setItem(h.core.Equipment.WEAPON_SLOT, new h.core.Item(id, 1));

test("the glowing dagger, worn or in the pack, goes as Nezikchened comes, on Continue when worn and one tick later from the pack", async (t) => {
  for (const how of ["worn", "in the pack"]) {
    const { f, npc } = spirit(t, NPC.ECHNED_ZEKIN, { stage: STAGE.DAGGER, items: how === "worn" ? [] : [ITEM.GLOWING_DAGGER], attributes: { [ATTR.VIYELDI]: 1 } });
    if (how === "worn") wield(f, ITEM.GLOWING_DAGGER);
    const held = () => worn(f) === ITEM.GLOWING_DAGGER || L.count(f, ITEM.GLOWING_DAGGER) === 1;
    await h.talk(f, npc);
    // e3c9417b t1342/1352 and fa746e61 t7181/7193.
    L.checkHead(f, "Echned Zekin", "Aha, I see you have completed your task. I'll take that dagger from you now.", 589);
    await L.until(f, "Ahhhhh, yes...");
    L.checkHead(f, "Echned Zekin", "Ahhhhh, yes... I feel my power returning. Now, to deal with thee...", 589);
    assert.ok(held(), `${how}: past the box that says he takes it`);
    const from = L.messages(f).length;
    await h.continueLine(f);
    // e3c9417b t1356 worn. fa746e61 t7198 Continue, t7199 pack removal and opening.
    if (how === "in the pack") {
      assert.ok(held());
      assert.equal(L.common.findSpawn(f.player, NPC.NEZIKCHENED), null);
      assert.deepEqual(L.messages(f).slice(from), []);
      h.tick(f);
    }
    assert.deepEqual([held(), Boolean(L.common.findSpawn(f.player, NPC.NEZIKCHENED))], [false, true], how);
    assert.deepEqual(L.messages(f).slice(from), ["A terrible fear comes over you...", "You feel a terrible sense of loss...", "Nezikchened: Perish, Vacu!", "A sense of loss and dread comes over you."], how);
    assert.equal(h.shown(f), null);
  }
});

test("ours: only the dagger that was offered is taken, from where it was", async (t) => {
  const inventory = (f) => f.player.getInventory();
  const ids = (f) => inventory(f).getItems().slice(0, 4).map((item) => item?.getId() ?? -1);
  // The second of two goes to Ungadulu, as it was the one used.
  const two = shaman(t, { stage: STAGE.DAGGER, items: [ITEM.DARK_DAGGER, ITEM.SKETCH, ITEM.DARK_DAGGER] });
  await L.useOn(two.f, ITEM.DARK_DAGGER, two.npc, 2);
  await L.until(two.f, "Use this spell on the spirit.");
  assert.deepEqual(ids(two.f), [ITEM.DARK_DAGGER, ITEM.SKETCH, ITEM.HOLY_FORCE, -1]);
  // fa746e61 t7198-7199: the packed copy offered to Echned leaves one tick after Continue.
  const { f, npc } = spirit(t, NPC.ECHNED_ZEKIN, { stage: STAGE.DAGGER,
    items: [ITEM.GLOWING_DAGGER, ITEM.SKETCH, ITEM.GLOWING_DAGGER], attributes: { [ATTR.VIYELDI]: 1 } });
  await L.useOn(f, ITEM.GLOWING_DAGGER, npc, 2);
  await L.until(f, "Ahhhhh, yes...");
  await h.continueLine(f);
  assert.equal(L.count(f, ITEM.GLOWING_DAGGER), 2);
  h.tick(f);
  assert.deepEqual(ids(f), [ITEM.GLOWING_DAGGER, ITEM.SKETCH, -1, -1]);
  // Put elsewhere before the step that takes it.
  const cases = [
    [shaman, NPC.UNGADULU, ITEM.DARK_DAGGER, "The Shaman takes the dagger"],
    [(tt, options) => spirit(tt, NPC.ECHNED_ZEKIN, options), NPC.ECHNED_ZEKIN, ITEM.GLOWING_DAGGER, "Ahhhhh, yes..."],
  ];
  for (const [make, id, dagger, before] of cases) {
    const { f, npc } = make(t, { stage: STAGE.DAGGER, items: [dagger] });
    await L.useOn(f, dagger, npc);
    await L.until(f, before);
    inventory(f).set(5, inventory(f).getItems()[0]);
    inventory(f).set(0, new h.core.Item(-1, 0));
    await h.continueLine(f);
    h.ticks(f, 3);
    assert.deepEqual([L.count(f, dagger), L.count(f, ITEM.HOLY_FORCE), h.shown(f), L.common.findSpawn(f.player, NPC.NEZIKCHENED) ?? null], [1, 0, null, null], String(id));
  }
});

test("a worn dark dagger is one he sees: Echned asks why the player is back, and gives no second one", async (t) => {
  const { f, npc } = spirit(t, NPC.ECHNED_ZEKIN, { stage: STAGE.DAGGER });
  wield(f, ITEM.DARK_DAGGER);
  const said = await call(f, "echned", npc, ["I have to be going..."]);
  assert.equal(said[0], "Echned Zekin: Why do you return when your task is still incomplete?");
  assert.deepEqual([L.count(f, ITEM.DARK_DAGGER), worn(f)], [0, ITEM.DARK_DAGGER]);
});

test("Echned says nothing before the recess is lit or after the spring fight, and other NPCs are not this unit's", async (t) => {
  for (const stage of [STAGE.HEART_CRYSTAL, STAGE.DEMON_SPRING]) {
    const { f, npc } = spirit(t, NPC.ECHNED_ZEKIN, { stage });
    assert.equal(L.talk.echned(f.player, npc), false);
    await h.talk(f, npc);
    assert.equal(h.shown(f), null);
  }
});
