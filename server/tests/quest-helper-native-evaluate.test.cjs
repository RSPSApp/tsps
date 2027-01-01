const assert = require("node:assert/strict");
const { test } = require("node:test");
const { selectStep, checkRequirement } = require("../plugins/quests/questhelper/native/Evaluate.js");
const cook = require("../plugins/quests/questhelper/native/guides.json").cooks_assistant;

const snapshot = { localPlayer: { x: 3165, y: 3305, plane: 0 }, inventory: [], varbits: { 4920: 0 } };

test("Cook's Assistant matches the Java reference across 384 fresh sessions", () => {
  // One six-character answer per inventory mask, in plane then hopper-varbit order.
  const answers = [
    "000000 111111 000000 222222 000000 111111 000000 343565",
    "000000 222222 000000 222222 000000 777777 000000 777777",
    "111111 111111 222222 222222 111111 111111 343565 343565",
    "222222 222222 222222 222222 888888 888888 888888 888888",
    "000000 111111 000000 222222 000000 111111 000000 9495a5",
    "000000 222222 000000 222222 000000 777777 000000 777777",
    "111111 111111 222222 222222 111111 111111 9495a5 9495a5",
    "222222 222222 222222 222222 888888 888888 888888 888888",
  ].join(" ").split(" ");
  const text = [
    "Purchase a bucket from the Lumbridge General Store.",
    "Purchase a pot from the Lumbridge General Store.",
    "Grab an egg from the farm north of Lumbridge.",
    "Pick some wheat north of Lumbridge.",
    "Collect the flour in the bin.",
    "Climb down the ladder in the Mill to the ground floor.",
    "Operate the hopper controls.",
    "Milk the dairy cow north of Lumbridge.",
    "Give the Cook in Lumbridge Castle's kitchen the required items to finish the quest.",
    "Climb up the ladder in the Mill north of Lumbridge to the top floor.",
    "Fill the hopper with your grain.",
  ];
  for (let mask = 0; mask < 64; mask++) {
    const inventory = [1925, 1931, 1944, 1933, 1927, 1947]
      .filter((_, bit) => mask & (1 << bit)).map(id => ({ id, quantity: 1 }));
    for (const plane of [0, 1, 2]) for (const hopper of [0, 1]) {
      const localPlayer = { ...snapshot.localPlayer, plane };
      const step = selectStep(cook, 0, { inventory, localPlayer, varbits: { 4920: hopper } });
      assert.deepEqual(cook.nodes[step]?.text, [text[parseInt(answers[mask][plane * 2 + hopper], 16)]],
        JSON.stringify({ inventory, plane, hopper }));
    }
  }
});

test("delivered ingredients and chat persist only for the player's session", () => {
  const memory = {};
  const next = (state, events) => cook.nodes[selectStep(cook, 1, state, memory, events)].text[0];
  const message = "Here's a pot of flour.";
  assert.match(next({ ...snapshot, dialogueHistory: ["Here's a bucket of milk."] }), /Purchase a pot/);
  assert.match(next(snapshot, [{ type: "chatMessage", chatType: "PUBLICCHAT", message }]), /Purchase a pot/);
  assert.match(next(snapshot, [{ type: "chatMessage", chatType: "DIALOG", message }]), /Grab an egg/);
  assert.match(next(snapshot), /Grab an egg/);
  assert.match(next(snapshot, [{ type: "chatMessage", typeId: 114, message: "Here's a fresh egg." }]), /Give the Cook/);
  assert.match(cook.nodes[selectStep(cook, 1, snapshot)].text[0], /Purchase a bucket/);
  assert.equal(selectStep(cook, 99, snapshot), undefined);
});

test("unknown prioritized requirements and cycles cannot silently select the default", () => {
  const graph = { stages: [[1, { ref: 0 }]], nodes: [
    { kind: "step", type: "steps.ConditionalStep", steps: [[null, { ref: 1 }], [{ ref: 2 }, { ref: 0 }]] },
    { kind: "step", type: "steps.NpcStep" },
    { type: "unknown" },
  ] };
  assert.equal(selectStep(graph, 1, snapshot), undefined);
  graph.nodes[2] = { type: "requirements.var.VarbitRequirement", varbitID: 7, operation: "EQUAL", requiredValue: 0 };
  assert.equal(selectStep(graph, 1, snapshot), undefined);
  assert.equal(selectStep(graph, 1, { varbits: { 7: 0 } }), undefined);
  assert.equal(selectStep(graph, 1, { varbits: { 7: 1 } }), 1);
});

test("alternate item stacks combine across eligible containers and pass-once conditions latch", () => {
  const graph = { nodes: [
    { type: "requirements.conditional.Conditions", logicType: "AND", conditions: [{ ref: 1 }], onlyNeedToPassOnce: true },
    { type: "requirements.item.ItemRequirement", id: 1, alternateItems: [1, 2], quantity: 3 },
  ] };
  const state = { inventory: [{ id: 1, quantity: 1 }, { id: 2, quantity: 1 }], equipment: [{ id: 2, quantity: 1 }] };
  const memory = {};
  assert.equal(checkRequirement(graph, 0, state, memory), true);
  assert.equal(checkRequirement(graph, 0, snapshot, memory), true);
  graph.nodes[1].mustBeUnequipped = true;
  assert.equal(checkRequirement(graph, 0, state), false);
});

test("Darkness of Hallowvale finds the mechanical click in a nested message box", () => {
  const graph = require("../plugins/quests/questhelper/native/guides.json").darkness_of_hallowvale;
  const message = { id: (229 << 16) | 3, text: "You hear a mechanical click." };
  for (const key of ["children", "staticChildren", "dynamicChildren", "nestedChildren"]) {
    const state = { ...snapshot, localPlayer: { x: 3589, y: 3211, plane: 0 },
      widgets: [{ id: 1, [key]: [null, message] }, { id: message.id, text: "" }] };
    const index = selectStep(graph, 190, state);
    assert.match(graph.nodes[index].text.join(" "), /open the barricade/i);
  }
});

test("NPC hint arrows match the server index as well as the target type", () => {
  const graph = { nodes: [{ type: "requirements.npc.NpcHintArrowRequirement", npcIDs: [29] }] };
  const npcs = [{ id: 29, index: 4 }, { id: 28, index: 5 }];
  assert.equal(checkRequirement(graph, 0, { npcs, hintArrowNpcIndex: 4 }), true);
  assert.equal(checkRequirement(graph, 0, { npcs, hintArrowNpcIndex: 5 }), false);
});

test("every bundled stage returns an active step through the local engine for the export profile", async () => {
  const engine = require("../plugins/quests/questhelper/Bundled.QuestHelper");
  const guides = require("../plugins/quests/questhelper/native/guides.json");
  const { quests } = await engine.catalog();
  const upstream = require("../../tools/quest-helper-exporter/src/main/resources/catalog.json");
  const variants = list => list.flatMap(q => q.variants?.map(v => v.helperVariant) ?? (q.helperVariant ? [q.helperVariant] : [])).sort();
  assert.deepEqual(variants(quests), variants(upstream));
  assert.deepEqual(quests.map(q => q.questKey).sort(), upstream.map(q => q.questKey).sort());
  for (const graph of Object.values(guides)) {
    const row = require("../plugins/quests/questhelper/native/Guide").guides.find(q => q.helperVariant === graph.variant);
    assert.ok(quests.some(q => q.questKey === graph.quest));
    const state = {};
    const profile = {
      localPlayer: { index: 0, x: 3206, y: 3214, plane: 0, gender: 0, combatLevel: 126 }, inventory: [], equipment: [], bank: [],
      widgets: [], npcs: [], objects: [], groundItems: [], hintArrowNpcIndex: -1,
      baseX: 3152, baseY: 3160, plane: 0, weight: 0,
      skills: Object.fromEntries("ATTACK DEFENCE STRENGTH HITPOINTS RANGED PRAYER MAGIC COOKING WOODCUTTING FLETCHING FISHING FIREMAKING CRAFTING SMITHING MINING HERBLORE AGILITY THIEVING SLAYER FARMING RUNECRAFT HUNTER CONSTRUCTION SAILING".split(" ").map(name => [name,{real:99,boosted:99,xp:13034431}])),
      questStates: Object.fromEntries(Object.values(require("../plugins/quests/questhelper/native/progress.json")).flatMap(q => [q.quest,q.variant,q.questId].map(key => [key,"IN_PROGRESS"]))), varps: {},
      varbits: Object.fromEntries(row.requiredVarbits.map(id => [id, id === 1850 ? 3 : 0])),
    };
    let sequence = 0;
    for (const [stage] of graph.stages) {
      if (graph.varbit != null) profile.varbits[graph.varbit] = stage;
      else profile.varps[graph.varp] = stage;
      const result = engine.evaluate({
        session: graph.quest, sequence: ++sequence, questKey: graph.quest,
        helperVariant: row.helperVariant, snapshot: profile, events: [],
      }, state);
      assert.equal(result.status, "active", graph.quest + " at " + stage);
      assert.ok(Array.isArray(result.activeStep.text));
    }
  }
});

test("the SDK evaluator matches its generated Hub pin", () => {
  const fs = require("node:fs");
  const {createHash} = require("node:crypto");
  const dir = __dirname + "/../plugins/quests/questhelper/native/";
  const {revision, sha256} = require(dir + "SOURCE.json");
  assert.match(revision, /^[a-f0-9]{40}$/);
  assert.deepEqual(fs.readdirSync(dir).filter(n => /\.(js|json)$/.test(n) && n !== "SOURCE.json").sort(), Object.keys(sha256).sort());
  for (const [file, hash] of Object.entries(sha256))
    assert.equal(createHash("sha256").update(fs.readFileSync(dir + file)).digest("hex"), hash, file);
});
