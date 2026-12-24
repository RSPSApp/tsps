// node --test tests/yama.test.cjs
const assert = require("node:assert/strict");
const { test } = require("node:test");

const Common = require("../plugins/bosses/yama/Common.Yama");

const hooks = { variants: [], custom: {}, npc: {}, login: [], item: {} };
let aKingdomDividedComplete = false;

const fakeApi = {
  core: {
    ItemDefinition: { forId: (id) => ({ isStackable: () => id === 995 }) },
    Item: class { constructor(id, amount, meta) { this.id = id; this.amount = amount; this.meta = meta; } },
    ItemIdentifiers: { FORGOTTEN_LOCKBOX: 30763 },
    DialogueChainBuilder: class { constructor() { this.dialogues = []; } add(...d) { this.dialogues.push(...d); return this; } },
    ItemStatementDialogue: class { constructor(index, itemId, text) { this.itemId = itemId; this.text = text; } },
  },
  persistAttribute() {},
  onPlayerLogin(handler) { hooks.login.push(handler); },
  onNpcDialogueVariant(handler) { hooks.variants.push(handler); },
  onNpcDialogueCondition() {},
  onCustomEvent(name, handler) {
    (hooks.custom[name] ??= []).push(handler);
  },
  emitCustomEvent(name, payload) {
    if (name === "quest:is-complete" && payload.key === "a_kingdom_divided") payload.complete = aKingdomDividedComplete;
    for (const handler of hooks.custom[name] ?? []) handler(payload);
  },
  onNpcInteraction(name, actions) { hooks.npc[name] = actions; },
  onItemAction(name, actions) { hooks.item[name] = actions; },
  onObjectInteraction() {},
  onPlayerDeath() {},
  onPlayerBeforeDeath() {},
  onNpcDeath() {},
};
Common.init(fakeApi);

const Voice = require("../plugins/bosses/yama/Voice.Yama");
const Throne = require("../plugins/bosses/yama/Throne.Yama");
const Fight = require("../plugins/bosses/yama/Fight.Yama");
const Lockbox = require("../plugins/bosses/yama/Lockbox.Yama");
Voice.attachVoice(fakeApi);
Throne.attachThrone(fakeApi);
Lockbox.attachLockbox(fakeApi);

function fakePlayer(attributes = {}) {
  const store = new Map(Object.entries(attributes));
  const varbits = new Map();
  return {
    varbits,
    getAttribute: (key) => store.get(key),
    setAttribute: (key, value) => store.set(key, value),
    sendMessage(text) { this.message = text; },
    getPacketSender: () => ({ sendVarbit: (id, value) => varbits.set(id, value) }),
  };
}

const variantFor = (player, npcId) => hooks.variants.map((hook) => hook({ player, npcId })).find(Boolean) ?? null;

test("the domain copies all of plane 0 and the captured plane-1 chunks", () => {
  const { width, height, plane1 } = Common.data.instance;
  assert.equal(plane1.length, height);
  assert.ok(plane1.every((row) => row.length === width));
  const plane1Chunks = plane1.join("").split("").filter((cell) => cell === "#").length;
  assert.equal(width * height + plane1Chunks, 113);
});

test("the Voice plays its first talk until the player has met it, then the short one", () => {
  const player = fakePlayer();
  assert.equal(variantFor(player, 14183), "standard-dialogue-first-time");
  fakeApi.emitCustomEvent("npc-dialogue:choice", { player, npcId: 14183, option: "Stay." });
  assert.equal(player.varbits.get(16284), 2);
  assert.equal(variantFor(player, 14185), "standard-dialogue-subsequent-times");
});

test("Yama's domain requires A Kingdom Divided", () => {
  const Domain = require("../plugins/bosses/yama/Domain.Yama");
  const player = fakePlayer();
  aKingdomDividedComplete = false;
  assert.equal(Domain.canEnter(player), false);
  assert.equal(Domain.enter(player), false);
  assert.match(player.message, /complete A Kingdom Divided/i);
  aKingdomDividedComplete = true;
  assert.equal(Domain.canEnter(player), true);
  aKingdomDividedComplete = false;
});

test("Yama greets by the contract and the last fight, once", () => {
  const Domain = require("../plugins/bosses/yama/Domain.Yama");
  const player = fakePlayer();
  assert.equal(variantFor(player, 124), null, "outside the domain the transcript picks");
  const original = Domain.sessionOf;
  Domain.sessionOf = () => ({});
  try {
    assert.equal(variantFor(player, 124), "standard-dialogue-first-time");
    player.setAttribute(Common.CONTRACT_OFFERED_ATTRIBUTE, true);
    assert.equal(variantFor(player, 124), "standard-dialogue-after-backing-out-from-signing-the-contract");
    player.setAttribute(Common.CONTRACT_SIGNED_ATTRIBUTE, true);
    assert.equal(variantFor(player, 124), "standard-dialogue-afterwards");
    player.setAttribute(Common.LAST_RESULT_ATTRIBUTE, "defeated");
    assert.equal(variantFor(player, 124), "standard-dialogue-after-battle-defeated");
    assert.equal(variantFor(player, 124), "standard-dialogue-afterwards", "said once");
  } finally {
    Domain.sessionOf = original;
  }
});

test("the contract follows Yama's lines", () => {
  const player = fakePlayer();
  fakeApi.emitCustomEvent("npc-dialogue:line", { player, npcId: 124, text: "Sign right here." });
  assert.equal(player.getAttribute(Common.CONTRACT_OFFERED_ATTRIBUTE), true);
  assert.notEqual(player.getAttribute(Common.CONTRACT_SIGNED_ATTRIBUTE), true);
  fakeApi.emitCustomEvent("npc-dialogue:line", { player, npcId: 124, text: "Excellent... Challenge me when you are ready, Bob. I very much look forward to it." });
  assert.equal(player.getAttribute(Common.CONTRACT_SIGNED_ATTRIBUTE), true);
});

test("fight lengths print as m:ss", () => {
  assert.equal(Fight.formatTicks(92), "0:55");
  assert.equal(Fight.formatTicks(175), "1:45");
});

test("a domain death's grave is by the Voice, with Yama's discount", () => {
  const Domain = require("../plugins/bosses/yama/Domain.Yama");
  const player = fakePlayer();
  const original = Domain.sessionOf;
  Domain.sessionOf = () => ({});
  const request = { player, location: null, tile: null, feeMultiplier: 1 };
  try {
    fakeApi.emitCustomEvent("gravestones:grave-location", request);
  } finally {
    Domain.sessionOf = original;
  }
  const [x, y, z = 0] = Common.data.voice.respawn;
  assert.deepEqual(request.tile, { x, y, z });
  assert.equal(request.feeMultiplier, Common.data.graveFee.discountFactor);
  const outside = { player, location: null, tile: null, feeMultiplier: 1 };
  fakeApi.emitCustomEvent("gravestones:grave-location", outside);
  assert.equal(outside.tile, null, "a death elsewhere is left alone");
});

const Hazards = require("../plugins/bosses/yama/Hazards.Yama");
const Attacks = require("../plugins/bosses/yama/Attacks.Yama");

test("a cardinal Shadow Crash's shadows cover the captured bowtie", () => {
  const cells = Hazards.bowtie([0, 1], 3);
  const rows = new Map();
  for (const { dx, dy } of cells) rows.set(dy, (rows.get(dy) ?? 0) + 1);
  // As captured: 7 wide three tiles out, 5 at two, 3 at one, the centre alone.
  assert.deepEqual([3, 2, 1, 0, -1, -2, -3].map((dy) => rows.get(dy)), [7, 5, 3, 1, 3, 5, 7]);
  const delays = new Map(cells.map(({ dx, dy, delay }) => [`${dx},${dy}`, delay]));
  assert.equal(delays.get("0,0"), 30);
  assert.equal(delays.get("3,3"), 8);
  // One step to the side of the centre is out of it (Wiki: the dodge).
  assert.ok(!cells.some(({ dx, dy }) => dx === 1 && dy === 0));
});

// Live (940002:790 rocks at (1502, 10086), (1500, 10088) and (1504, 10084); 793 its 38 shadows, as x,y,delay).
test("a diagonal Shadow Crash's shadows fill the rock line's two quadrants out to 5 steps, 6 cycles a step", () => {
  const live = [
    "1497,10086,0", "1498,10086,6", "1498,10087,0", "1499,10086,12", "1499,10087,6", "1499,10088,0", "1500,10086,18",
    "1500,10087,12", "1500,10088,6", "1501,10086,24", "1501,10087,18", "1501,10088,12", "1501,10090,0", "1502,10081,0",
    "1502,10082,6", "1502,10083,12", "1502,10084,18", "1502,10085,24", "1502,10086,30", "1502,10087,24", "1502,10088,18",
    "1502,10090,6", "1502,10091,0", "1503,10082,0", "1503,10083,6", "1503,10084,12", "1503,10085,18", "1503,10086,24",
    "1504,10083,0", "1504,10084,6", "1504,10085,12", "1504,10086,18", "1505,10084,0", "1505,10085,6", "1505,10086,12",
    "1506,10085,0", "1506,10086,6", "1507,10086,0",
  ];
  const [cx, cy] = [1502, 10086];
  const cells = Hazards.bowtie([1, -1], 2).filter(({ dx, dy }) => Hazards.onFloor(cx + dx, cy + dy));
  assert.deepEqual(cells.map(({ dx, dy, delay }) => `${cx + dx},${cy + dy},${delay}`).sort(), [...live].sort());
  // The mirror diagonal covers the other pair of quadrants.
  const mirror = new Set(Hazards.bowtie([1, 1], 2).map(({ dx, dy }) => `${dx},${dy}`));
  assert.ok(mirror.has("4,1") && mirror.has("-1,-4") && !mirror.has("1,-1"));
});

test("a shadow wave reaches each tile at its captured step", () => {
  // The south-east wave as captured: the east edge first, the north-west corner last.
  assert.equal(Hazards.waveStep("southEast", 1516, 10074), 10);
  assert.equal(Hazards.waveStep("southEast", 1489, 10074), 37);
  assert.equal(Hazards.waveStep("southEast", 1499, 10093), 46);
  // The south-west one, as captured: a step behind the mirror of it.
  assert.equal(Hazards.waveStep("southWest", 1489, 10074), 11);
  // A pair crosses at the same column every time.
  const crossing = () => {
    for (let x = 1480; x < 1530; x++) {
      if (Hazards.waveStep("southEast", x, 10080) === Hazards.waveStep("southWest", x, 10080)) return x;
    }
    return null;
  };
  assert.equal(crossing(), 1502);
});

test("void flares come before the 2nd or 3rd shadow special (1st or 2nd after fire), one roll a fight, and again every third shadow turn", () => {
  for (let i = 0; i < 50; i++) {
    const fight = {};
    const firstSpecial = Attacks.startRotation(fight);
    const { flareShadow } = fight.rotation;
    assert.ok((firstSpecial === "shadow" ? [2, 3] : [1, 2]).includes(flareShadow), `${firstSpecial} first: ${flareShadow}`);
    assert.equal(firstSpecial, Attacks.OTHER[fight.rotation.opening]);
    // The next phase's rotation keeps the fight's roll.
    const choice = fight.flareChoice;
    Attacks.startRotation(fight);
    assert.equal(fight.flareChoice, choice);
  }
});

test("the Forgotten lockbox rolls the Wiki table's 403 chances", () => {
  const { entries } = Common.data.lockbox;
  assert.equal(entries.reduce((sum, entry) => sum + entry.weight, 0), 403);
  assert.deepEqual(entries.map((entry) => [entry.itemId, entry.amount, entry.weight]), [
    [21930, 125, 60], [11230, 125, 60], [30765, 14, 60],
    [11230, 80, 50], [30765, 11, 50], [4087, 1, 50], [4585, 1, 50],
    [995, 233333, 20], [30750, 1, 1], [30753, 1, 1], [30756, 1, 1],
  ]);
});

test("opening a Forgotten lockbox consumes it and gives its reward", () => {
  const inventory = new Map([[30763, 1]]);
  const player = {
    message: null,
    getLocation: () => ({ getX: () => 1640, getY: () => 3700, getZ: () => 0 }), // off Entrana
    getInventory: () => ({
      contains: (id) => (inventory.get(id) ?? 0) > 0,
      delete: (id, amount) => inventory.set(id, (inventory.get(id) ?? 0) - amount),
      forceAdd: (_player, item) => inventory.set(item.id, (inventory.get(item.id) ?? 0) + item.amount),
      refreshItems() {},
    }),
    sendMessage(text) { this.message = text; },
    getDialogueManager: () => ({ startDialogues(builder) { player.box = builder.dialogues[0]; } }),
  };
  const open = hooks.item["Forgotten lockbox"].Open;
  assert.equal(open({ player, itemId: 30763 }), true);
  assert.equal(inventory.get(30763), 0, "the lockbox is consumed");
  const rewards = [...inventory.entries()].filter(([id]) => id !== 30763);
  assert.equal(rewards.length, 1, "one reward");
  const [itemId, amount] = rewards[0];
  const entry = Common.data.lockbox.entries.find((row) => row.itemId === itemId && row.amount === amount);
  assert.ok(entry, `${itemId}x${amount} is on the Wiki table`);
  // Wiki Transcript:Forgotten lockbox: an item box with the reward, not a chat line.
  assert.equal(player.message, null);
  assert.deepEqual([player.box.itemId, player.box.text], [entry.itemId, entry.message]);
  assert.equal(open({ player, itemId: 30764 }), false, "only the lockbox's own Open is handled");
});

test("Yama's specials use the Wiki's damage numbers", () => {
  const { specials, judge } = Common.data;
  const flares = { damage: Common.rules(null).flares.fullDamage };
  // The phase 1 specials are not in the Wiki: the rock 35-53 and the spike 33-50 fit 24 unprotected hits; the standard attacks' 46 is the Wiki's.
  assert.deepEqual([specials.rockfall.minHit, specials.rockfall.maxHit], [35, 53]);
  assert.deepEqual([specials.spike.minHit, specials.spike.maxHit], [33, 50]);
  assert.deepEqual(specials.meteor.byDistance, [[1, "kill"], [2, 80], [3, 40]]);
  assert.equal(specials.stomp.maxHit, 80);
  assert.deepEqual(flares.damage["1"], [42, 45]);
  assert.deepEqual(flares.damage["3"], [23, 25]);
  assert.equal(judge.surge.maxHit, 30);
});

test("the oathplate legs line is the transcript's, 1 with no x (Wiki Transcript:Forgotten lockbox)", () => {
  const legs = Common.data.lockbox.entries.find((row) => row.itemId === 30756);
  assert.equal(legs.message, "You open the forgotten lockbox and find 1 oathplate legs inside!");
});
