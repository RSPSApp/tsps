// Run after a build: node --test --test-concurrency=1 tests/sins-foundations.test.cjs
//
// Sins of the Father: the stage ladder's save migration, the dialogue-line writes, the world
// multinpcs each stage needs and the shared cutscene helper. Real Player, plugins, cache and map
// (quest-capture-harness). Stages and lines are those of RSProx captures 102, 1637, local 100913,
// 101499 and 1140.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const PREREQUISITES = ["priest_in_peril", "in_search_of_the_myreque", "in_aid_of_the_myreque",
  "darkness_of_hallowvale", "vampyre_slayer", "taste_of_hope"];
const STAGE_ATTRIBUTE = "quest.sins_of_the_father.stage";
const SCHEMA = "sins-of-the-father:schema";
const EXIT = "quest.sins_of_the_father.scene-exit";

let core;

before(async () => {
  h.key = "sins_of_the_father";
  await h.setup([[3729, 3318], [3750, 3296], [3439, 9897], [3548, 3516], [3444, 3485], [3486, 3241], [3529, 3168],
    [3707, 3187], [3633, 9690], [3611, 9737], [3600, 9611], [3719, 3215], [3720, 3359], [3618, 3377], [3612, 3363],
    [3662, 3347], [3704, 3190]]);
  core = h.core;
});
after(() => h.teardown());

const actor = (t, options) => h.actor(t, { done: PREREQUISITES, at: [3729, 3316, 0], ...options });
const at = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY(), f.player.getLocation().getZ()];
const varbit = (f, id) => f.player.getPacketSender().getVarbit(id);

/** A world spawn as npc-spawns.json places it, with the player next to it. */
function beside(f, id, [x, y, z]) {
  const npc = h.spawn(f, id, [x, y, z]);
  f.player.moveTo(new core.Location(x, y - 1, z));
  h.ticks(f, 2);
  return npc;
}

function shut(f) {
  f.player.getDialogueManager().reset();
  f.player.getPacketSender().sendInterfaceRemoval();
  h.ticks(f, 1);
}

test("schema 2 saves move to the live ladder once; schema 3 saves are left alone", (t) => {
  const moved = [[40, 42], [64, 66], [66, 68], [68, 70], [92, 94], [94, 96], [98, 100], [100, 102]];
  const kept = [2, 24, 38, 44, 62, 90, 112, 138];
  const f = actor(t, { stage: 0 });
  const login = (schema, stage) => {
    f.player.setAttribute(SCHEMA, schema);
    f.player.setAttribute(STAGE_ATTRIBUTE, stage);
    h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
    assert.equal(f.player.getAttribute(SCHEMA), 3);
    return h.stage(f);
  };
  for (const [old, live] of moved) assert.equal(login(2, old), live, `schema 2 stage ${old}`);
  for (const stage of kept) assert.equal(login(2, stage), stage, `schema 2 stage ${stage}`);
  for (const [old] of moved) assert.equal(login(3, old), old, `schema 3 stage ${old}`);
  // A save older than the schema marker goes through the old ladder first.
  for (const [legacy, live] of [[100, 36], [115, 42], [152, 66], [195, 94], [210, 102], [300, 138]]) {
    assert.equal(login(0, legacy), live, `legacy stage ${legacy}`);
  }
});

test("the start sets 4 on \"We'll split up\" and Hameln 6 on the player's line, not on the click", async (t) => {
  const f = actor(t, { stage: 2 });
  const hameln = beside(f, 9507, [3736, 3316, 0]);
  assert.equal(hameln.getContentId(f.player), 9505, "myq4 165 shows Hameln");
  await h.talk(f, hameln);
  assert.ok(h.shown(f), "he answers");
  assert.equal(h.stage(f), 2, "nothing on the click");
  shut(f);
  const picks = ["Bye!"];
  await h.converse(f, () => h.talk(f, hameln), picks);
  assert.equal(h.stage(f), 2, "\"Bye!\" learns nothing");
  const lines = await h.converse(f, () => h.talk(f, hameln), ["Do you know how he fell ill?"]);
  assert.ok(lines.some((line) => line.includes("you weren't drinking")), JSON.stringify(lines));
  assert.equal(h.stage(f), 6);

  const g = actor(t, { stage: 2 });
  h.quest().setStage(g.player, 2);
  h.PM.emitCustomEvent("npc-dialogue:line", lineEvent(g, "Veliaf Hurtz", "We'll split up. I'm going to try."));
  assert.equal(h.stage(g), 2, "not before the line is continued");
});

function lineEvent(f, speaker, text) {
  return { player: f.player, step: { type: "line", speaker, text }, text, pages: [{ page: "Sins of the Father" }] };
}

test("a line's write needs the quest's page and the stage before it", (t) => {
  const f = actor(t, { stage: 92 });
  const say = (page) => {
    const event = { player: f.player, step: { player: "No." }, text: "No.", pages: [{ page }] };
    h.PM.emitCustomEvent("npc-dialogue:line", event);
    event.after?.();
    return h.stage(f);
  };
  assert.equal(say("Transcript:Banker"), 92, "another page's \"No.\"");
  assert.equal(say("Sins of the Father"), 94, "Desmodus' task (capture 1140)");
  h.quest().setStage(f.player, 56);
  assert.equal(say("Sins of the Father"), 56, "out of the row's window");
});

test("the Paterdomus briefing writes 24, 26 and 28 line by line and survives being shut", async (t) => {
  const f = actor(t, { stage: 22 });
  const veliaf = beside(f, 9515, [3439, 9897, 0]);
  assert.equal(veliaf.getContentId(f.player), 9489, "15468 shows Veliaf at Paterdomus");
  await h.talk(f, veliaf);
  assert.equal(h.stage(f), 22, "nothing on the click");
  for (let i = 0; i < 20 && h.stage(f) < 24; i++) await h.continueLine(f);
  assert.equal(h.stage(f), 24);
  shut(f);
  await h.converse(f, () => h.talk(f, veliaf), ["Seven Priestly Warriors?"]);
  assert.equal(h.stage(f), 28);
});

test("convincing writes each member's varbit on the live line, Polmafi 1 then 2", async (t) => {
  const f = actor(t, { stage: 54 });
  // Polmafi first: his talk after another member's has no "So you don't support the plan?".
  const polmafi = beside(f, 8289, [3705, 3182, 0]);
  await h.converse(f, () => h.talk(f, polmafi));
  assert.equal(varbit(f, 10350), 1, "he has been asked");
  const vertida = beside(f, 8282, [3697, 3186, 0]);
  assert.equal(vertida.getContentId(f.player), 9547);
  await h.talk(f, vertida);
  assert.equal(varbit(f, 10348), 0, "not on the click");
  shut(f);
  await h.converse(f, () => h.talk(f, vertida));
  assert.equal(varbit(f, 10348), 1);
  const radigad = beside(f, 8284, [3690, 3189, 0]);
  await h.converse(f, () => h.talk(f, radigad));
  assert.equal(varbit(f, 10351), 1);
  f.player.moveTo(new core.Location(3705, 3181, 0));
  h.ticks(f, 2);
  await h.converse(f, () => h.talk(f, polmafi));
  assert.equal(varbit(f, 10350), 2);
  assert.equal(h.stage(f), 54);
});

// Each stage's talkers: [stages, world spawn id, tile, the id the player sees].
const CAST = [
  [[0, 2, 4, 6, 8, 20], 8278, [3729, 3318, 0], 9489],
  [[2, 4, 6, 8], 9507, [3736, 3316, 0], 9505],
  [[6, 8, 10], 9823, [3750, 3296, 0], 9767],
  [[22, 24, 26, 28, 30], 9515, [3439, 9897, 0], 9489],
  [[22, 24, 26, 28, 30, 32, 34], 9805, [3440, 9895, 0], 9636],
  [[28, 30, 32], 1035, [3548, 3516, 0], 9530],
  [[32], 9516, [3549, 3517, 0], 9489],
  [[34, 36], 1036, [3444, 3485, 0], 9530],
  [[38], 3488, [3486, 3241, 0], 9530],
  [[40, 42], 9517, [3529, 3168, 0], 9489],
  [[40, 42], 3489, [3530, 3169, 0], 9530],
  [[44, 46], 9518, [3685, 3181, 0], 9489],
  [[44, 46], 5050, [3684, 3182, 0], 9537],
  [[48, 50, 52], 8291, [3705, 3189, 0], 9574],
  [[48, 50, 52], 5058, [3706, 3188, 0], 9537],
  [[48, 50, 52, 54], 9519, [3689, 3182, 0], 9489],
  [[54], 8281, [3686, 3186, 0], 9543],
  [[54], 5047, [3696, 3181, 0], 9530],
  [[56, 58, 70, 72, 80, 88], 9520, [3707, 3188, 0], 9489],
  [[56, 58, 70, 72, 78, 80, 86, 88, 112, 120, 124, 126], 8292, [3708, 3187, 0], 9574],
  [[56, 58, 70, 72, 124, 126], 5060, [3707, 3186, 0], 9537],
  [[58, 60], 8279, [3633, 9690, 0], 9537],
  [[64, 66, 68, 70], 8280, [3611, 9737, 0], 9537],
  [[60, 72, 74, 76, 78], 8290, [3601, 9612, 0], 9554],
  [[80, 82, 84], 8278, [3729, 3318, 0], 9489],
  [[86, 88], 1033, [3720, 3359, 1], 9523],
  [[96, 98, 100], 8293, [3618, 3377, 0], 9594],
  [[122], 8272, [3719, 3215, 0], 9537],
  [[130], 9520, [3707, 3188, 0], 9521],
];

test("at every talking stage the world multinpc is there and its talk answers", async (t) => {
  const f = actor(t, { stage: 0 });
  for (const [stages, parent, tile, child] of CAST) {
    for (const stage of stages) {
      shut(f);
      h.quest().setStage(f.player, stage);
      const npc = beside(f, parent, tile);
      assert.equal(npc.getContentId(f.player), child, `stage ${stage}: multinpc ${parent}`);
      await h.talk(f, npc);
      assert.ok(h.shown(f), `stage ${stage}: ${parent} (${child}) says something`);
      core.World.getNpcs().remove(npc);
    }
  }
});

test("hidden forms stay hidden, and no owner copy stands on the world cast", (t) => {
  const f = actor(t, { stage: 24 });
  const hidden = (parent, tile) => {
    const npc = h.spawn(f, parent, tile);
    const seen = npc.getCurrentDefinition(f.player);
    core.World.getNpcs().remove(npc);
    return !seen || seen.getId() === parent;
  };
  assert.ok(hidden(8278, [3729, 3318, 0]), "Slepe's Veliaf has left by 24");
  assert.ok(hidden(8277, [3494, 9628, 0]), "and is not back in the Burgh de Rott hideout");
  const owned = () => [...core.World.getNpcs()].filter((npc) => npc?.getOwner?.() === f.player).map((npc) => npc.getId());
  for (let stage = 2; stage < 132; stage += 2) {
    h.quest().setStage(f.player, stage);
    // At 62 the cache shows no Safalaan: the one by the stairs, who takes the player back in.
    const fighters = { 62: [9537] }[stage] ?? [];
    // A Taste of Hope's own Vertida and Kael keep the old base.
    assert.deepEqual(owned().filter((id) => ![8220, 8230].includes(id)), fighters, `stage ${stage}`);
  }
});

test("a wandering cast member stays put while the player speaks first", async (t) => {
  const f = actor(t, { stage: 96 });
  const maria = beside(f, 8293, [3618, 3377, 0]);
  assert.ok(maria.hasFlag(core.NPC.HELD_WHEN_SPOKEN_TO_FLAG), "from its spawn, not from a talk");
  await h.talk(f, maria);
  assert.equal(typeof f.player.getDialogueManager().getCurrent().getNpcId, "undefined", "the player opens");
  const from = maria.getLocation().clone();
  // h.tick runs the player only; the NPC takes its own turn as World.process gives it.
  const turns = () => { for (let i = 0; i < 3; i++) { h.tick(f); maria.process(); } };
  maria.getMovementQueue().walkStep(1, 0);
  turns();
  assert.deepEqual([maria.getLocation().getX(), maria.getLocation().getY()], [from.getX(), from.getY()]);
  shut(f);
  turns();
  assert.equal(maria.getLocation().getX(), from.getX() + 1, "the held step is walked once the talk ends");
});

test("a standing cast member is not flagged, and talking to it changes nothing", async (t) => {
  const f = actor(t, { stage: 0 });
  const veliaf = beside(f, 8278, [3729, 3318, 0]);
  await h.talk(f, veliaf);
  assert.ok(h.shown(f));
  assert.ok(!veliaf.hasFlag(core.NPC.HELD_WHEN_SPOKEN_TO_FLAG));
});

test("after the quest the hideout Ivan is the cache's trading form", (t) => {
  const f = actor(t, { stage: 136 });
  h.quest().setStage(f.player, 138);
  const ivan = h.spawn(f, 5049, [3598, 9613, 0]);
  assert.equal(ivan.getContentId(f.player), 9532);
  assert.deepEqual(ivan.getCurrentDefinition(f.player).getActions().filter(Boolean), ["Talk-to", "Trade"]);
});

/** The mausoleum cutscene, from its open door at stage 52. */
async function openTomb(t) {
  const f = actor(t, { stage: 52, at: [3704, 3189, 0] });
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  h.ticks(f, 2);
  await h.dispatch(f, { type: "object_option", id: 38071, x: 3704, y: 3190, clickType: 1 });
  for (let i = 0; i < 25 && h.shown(f)?.text !== "Well?"; i++) h.tick(f);
  assert.equal(h.shown(f)?.text, "Well?");
  assert.equal(varbit(f, 542), 1);
  return f;
}

test("a logout inside a cutscene saves the player at its exit", async (t) => {
  const f = await openTomb(t);
  assert.deepEqual(f.player.getAttribute(EXIT), [3704, 3188, 0]);
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  assert.deepEqual(at(f), [3704, 3188, 0]);
  assert.equal(f.player.getAttribute(EXIT), null);
});

test("dying or being moved out of a cutscene copy ends it and gives the controls back", async (t) => {
  const f = await openTomb(t);
  f.player.moveTo(new core.Location(3222, 3218, 0));
  h.ticks(f, 3);
  assert.equal(varbit(f, 542), 0);
  assert.equal(varbit(f, 4606), 0);
  assert.deepEqual(at(f), [3222, 3218, 0]);
});

/** The helper on its own, with a transcript that waits on one beat. */
function beatScene(t) {
  const api = {
    core, spawnNpc: (definition) => h.PM.spawnNpc(definition), removeNpc: (npc) => h.PM.removeNpc(npc),
    persistAttribute: () => {}, onPlayerLogin: () => {}, onCustomEvent: () => {},
  };
  const cutscenes = require("../plugins/quests/quests/Scene.SinsOfTheFather")(api);
  const f = actor(t, { stage: 0, at: [3704, 3189, 0] });
  h.ticks(f, 2);
  const cut = cutscenes.start(f.player, { name: "test", exit: [3704, 3188, 0], speakers: { "Maria Gadderanks": 9595 } });
  const said = [];
  const chain = new core.DialogueChainBuilder();
  chain.add(new core.ActionDialogue(0, { execute: () => {} }, true));
  f.player.getDialogueManager().startDialogues(chain);
  const beat = (ticks, run) => {
    const event = { player: f.player };
    cut.beat(event, ticks, run);
    event.wait(() => said.push(f.tick));
  };
  return { f, cut, cutscenes, said, beat };
}

test("a beat opens a copy, can leave it again and carries the talk on", (t) => {
  const { f, cut, cutscenes, said, beat } = beatScene(t);
  const start = f.tick;
  beat(5, () => {
    cut.blackout();
    cut.later(2, () => cut.state(true, { song: 671 }));
    cut.later(3, () => cut.open({ instance: { sourceChunk: [457, 393], size: 13 },
      bounds: [[3656, 3759, 3144, 3247, 0]], at: [3704, 3188, 0] }));
  });
  h.ticks(f, 3);
  assert.notDeepEqual(at(f), [3704, 3189, 0]);
  assert.equal(varbit(f, 542), 1);
  const line = { player: f.player, step: { speaker: "Maria Gadderanks", text: "Yes..." } };
  cutscenes.handleLine(line);
  assert.equal(line.speakerId, 9595, "the scene's head");
  h.ticks(f, 2);
  assert.deepEqual(said, [start + 5]);

  beat(6, () => cut.leave({ to: [3704, 3188, 0], backAt: 3, fadeInAfter: 2 }));
  h.ticks(f, 3);
  assert.deepEqual(at(f), [3704, 3188, 0]);
  assert.equal(varbit(f, 542), 0);
  assert.equal(cutscenes.get(f.player), null);
  h.ticks(f, 3);
  assert.equal(said.length, 2, "the talk goes on after the copy");
});

test("a talk shut during a watched beat ends the scene and says nothing more", (t) => {
  const { f, cut, cutscenes, said, beat } = beatScene(t);
  beat(10, () => cut.state(true));
  cut.watch(() => cut.leave({ backAt: 2 }));
  h.ticks(f, 2);
  f.player.getDialogueManager().reset();
  h.ticks(f, 12);
  assert.equal(cutscenes.get(f.player), null);
  assert.equal(varbit(f, 542), 0);
  assert.deepEqual(said, []);
});

test("release gives play back inside the copy, which ends when the player leaves it", (t) => {
  const { f, cut, cutscenes, said, beat } = beatScene(t);
  beat(3, () => {
    cut.open({ instance: { sourceChunk: [457, 393], size: 13 }, bounds: [[3656, 3759, 3144, 3247, 0]], at: [3704, 3188, 0] });
    cut.state(true);
  });
  h.ticks(f, 3);
  cut.release();
  assert.equal(varbit(f, 542), 0);
  assert.equal(cutscenes.get(f.player)?.name, "test");
  f.player.moveTo(new core.Location(3222, 3218, 0));
  h.ticks(f, 3);
  assert.equal(cutscenes.get(f.player), null);
  assert.equal(said.length, 1);
});

const give = (f, ...ids) => { for (const id of ids) f.player.getInventory().add(new core.Item(id, 1), false); };
const has = (f, id) => f.player.getInventory().getAmount(id);

test("a Polmafi talk shut at 74 hands the vyrewatch set over through its jump: 76 then 78", async (t) => {
  const f = actor(t, { stage: 74 });
  give(f, 9634, 9636, 9638);
  const polmafi = beside(f, 8290, [3601, 9612, 0]);
  const lines = await h.converse(f, () => h.talk(f, polmafi), ["Here you go."]);
  assert.ok(lines.some((line) => line.includes("Here's your finished disguise")), JSON.stringify(lines));
  assert.equal(h.stage(f), 78);
  assert.deepEqual([has(f, 9634), has(f, 24673), has(f, 24674), has(f, 24675)], [0, 1, 1, 1]);
});

test("Slepe Veliaf sets 82 before \"Let's do this.\", and his repeat talk still starts the confrontation", async (t) => {
  const f = actor(t, { stage: 80 });
  const veliaf = beside(f, 8278, [3729, 3318, 0]);
  await h.converse(f, () => h.talk(f, veliaf));
  assert.equal(h.stage(f), 82);
  shut(f); // the menu left open
  give(f, 24673, 24674, 24675);
  const lines = await h.converse(f, () => h.talk(f, veliaf), ["Let's do this."]);
  assert.equal(lines[0], "Veliaf Hurtz: Are you ready to deal with Damien?", JSON.stringify(lines));
  // The confrontation's first line comes after its cutscene's fade and walk (sins-darkmeyer.test.cjs).
  for (let i = 0; i < 20 && !h.shown(f)?.text; i++) h.tick(f);
  assert.match(h.shown(f)?.text ?? "", /^So here you are/);
});

test("the walk back with Safalaan: 124 at the return, resumable, and 126 on \"I understand.\"", async (t) => {
  const f = actor(t, { stage: 124 });
  const vanescula = beside(f, 8292, [3708, 3187, 0]);
  await h.talk(f, vanescula);
  assert.equal(h.shown(f).text, "Well it looks like everything is ready.");
  assert.equal(h.stage(f), 124);
  const lines = await h.converse(f, async () => {});
  assert.equal(h.stage(f), 126, JSON.stringify(lines));
  assert.ok(lines.some((line) => line.startsWith("MENU") && line.includes("I'm ready.")), JSON.stringify(lines));
});

test("Vanescula's flail talk sets 122 as the player offers to look for Safalaan", async (t) => {
  const f = actor(t, { stage: 120 });
  give(f, 24699);
  const vanescula = beside(f, 8292, [3708, 3187, 0]);
  const lines = await h.converse(f, () => h.talk(f, vanescula));
  assert.ok(lines.some((line) => line.includes("Safalaan isn't back yet")), JSON.stringify(lines));
  assert.equal(h.stage(f), 122);
});

test("the dead bloodveld is 64, and Safalaan by the stairs then takes the quest to 66", async (t) => {
  const f = actor(t, { stage: 62 });
  const bloodveld = h.spawn(f, 9611, [3609, 9737, 0]);
  h.PM.emitNpcDeath({ npc: bloodveld, npcId: 9611, killer: f.player });
  assert.equal(h.stage(f), 64);
  const safalaan = beside(f, 8280, [3611, 9737, 0]);
  await h.converse(f, () => h.talk(f, safalaan), ["I'll be back soon."]);
  assert.equal(h.stage(f), 66);
});
