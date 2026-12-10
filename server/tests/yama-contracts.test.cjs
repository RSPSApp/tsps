// node --test tests/yama-contracts.test.cjs
const assert = require("node:assert/strict");
const { test } = require("node:test");

const Common = require("../plugins/bosses/yama/Common.Yama");

const strings = [];
const events = [];
const activePrayers = new Set();
const fakeApi = {
  core: {
    Item: class { constructor(id, amount) { this.id = id; this.amount = amount; } },
    Skill: { HITPOINTS: "hitpoints", PRAYER: "prayer" },
    PrayerHandler: {
      PROTECTION_PRAYERS: [16, 17, 18],
      isActivated: (player, prayer) => activePrayers.has(prayer),
      deactivatePrayer: (player, prayer) => activePrayers.delete(prayer),
    },
    HitDamage: class { constructor(damage) { this.damage = damage; } },
    Animation: class { constructor(id) { this.id = id; } },
    Graphic: class { constructor(id) { this.id = id; } },
    DialogueChainBuilder: class { add(...entries) { this.entries = entries; return this; } },
    ItemStatementDialogue: class { constructor(index, itemId, text) { this.itemId = itemId; this.text = text; } },
    DamageFormulas: { sourceMaxHit: () => 50 },
    BonusManager: { PRAYER: 0 },
    HitMask: { RED: "red", BLUE: "blue" },
  },
  persistAttribute() {},
  onCustomEvent() {},
  emitCustomEvent(name, payload) {
    events.push([name, payload]);
    // NpcDrops' read-only description of his table, as far as the contracts read it.
    if (name === "npc-drops:describe") {
      payload.source = { table: {
        entries: [{ item_id: 30803, section: "Unique" }, { item_id: 995, section: "Other" }, { item_id: 565, section: "Runes" }],
        tertiary: [{ item_id: 12113 }],
      } };
    }
  },
};
Common.init(fakeApi);

const Hits = require("../plugins/bosses/yama/Hits.Yama");
const Flares = require("../plugins/bosses/yama/Flares.Yama");
const Attacks = require("../plugins/bosses/yama/Attacks.Yama");
const Hazards = require("../plugins/bosses/yama/Hazards.Yama");
const PhaseThree = require("../plugins/bosses/yama/PhaseThree.Yama");
const Contracts = require("../plugins/bosses/yama/Contracts.Yama");

const contracts = () => Common.data.contracts.list;

function fakeHit(...rolls) {
  const parts = rolls.map((roll) => ({ damage: roll, getDamage() { return this.damage; }, setDamage(value) { this.damage = value; } }));
  return { parts, getHits: () => parts, updateTotalDamage() {} };
}

test("a protection prayer lets a share of the roll through, rounded down", () => {
  const { penetration, maxHit } = Common.rulesFor(null);
  const through = (roll, share) => {
    const hit = fakeHit(roll);
    Hits.throughPrayer(hit, share);
    return hit.parts[0].damage;
  };
  // Wiki: 6 of a 46 swing (22 in phase 3), nothing of a cast (3 in phase 3).
  assert.equal(through(maxHit, penetration.melee[1]), 6);
  assert.equal(through(maxHit, penetration.melee[3]), 22);
  assert.equal(through(maxHit, penetration.cast[1]), 0);
  assert.equal(through(maxHit, penetration.cast[3]), 3);
  // Captured: prayed phase 3 casts hit 0, 1 or 2 far more often than a flat 0-3 would.
  assert.equal(through(20, penetration.cast[3]), 1);
  assert.equal(through(12, penetration.cast[3]), 0);
});

test("a flare's fuse is its bar's wait, its length and two ticks", () => {
  const fuse = (phase, kind) => Flares.fuse({ phase, rules: Common.rulesFor(null) }, kind);
  assert.equal(fuse(1), 26);
  assert.equal(fuse(2), 26);
  assert.equal(fuse(3), 25);
  assert.equal(fuse(3, "swing"), 17);
});

test("a hurt flare hits for 1 less per 4 hitpoints lost, and heals Yama 8/3 of the hit", (t) => {
  const rules = Common.rulesFor(null).flares;
  t.mock.method(Math, "random", () => 0.5);
  // Rolls the middle of the Wiki's ranges: 24 of 23-25, 43 of 42-45.
  assert.equal(Flares.blast(rules, "3", 71, 71), 24);
  assert.equal(Flares.blast(rules, "3", 71, 16), 11, "captured: 11 from a flare on 16 of 71");
  assert.equal(Flares.blast(rules, "1", 140, 28), 16, "captured: 16 from a flare on 28 of 140");
  assert.equal(Flares.blast(rules, "3", 71, 0), 7);
  assert.equal(Flares.healFor(24), 64);
  assert.equal(Flares.healFor(11), 29);
});

test("a contract's flare hits for 7/16 of its hitpoints and 8-17", (t) => {
  const rules = Common.rulesFor("divine-severance").flares;
  t.mock.method(Math, "random", () => 0);
  assert.equal(Flares.blast(rules, "3", 81, 81), 35 + 8);
  assert.equal(Flares.blast(rules, "3", 81, 16), 7 + 8);
  assert.equal(rules.lethal, true);
});

/** Plays `turns` phase 3 turns out of melee reach, recording what each does. */
function playTurns(t, rules, turns) {
  const log = [];
  let turn = 0;
  const note = (what) => log.push(`${turn}:${what}`);
  t.mock.method(Attacks, "adjacent", () => false);
  t.mock.method(Attacks, "cast", (fight, style, element) => note(`cast ${element}`));
  t.mock.method(Attacks, "animate", () => note("empty cast"));
  t.mock.method(Hazards, "shadowCrash", () => note("crash"));
  t.mock.method(Hazards, "wave", (fight, corner) => corner === "southEast" && note(`wave +${fight.waveOffset}`));
  t.mock.method(Flares, "spawn", (fight, count) => note(`flares ${count}`));
  const fight = { rules, phase: 3, state: "fighting", yama: {}, waveOffset: 0 };
  fight.at = (ticks, action) => { fight.waveOffset = ticks; action(); fight.waveOffset = 0; };
  PhaseThree.start(fight, "shadow");
  for (turn = 0; turn < turns; turn++) PhaseThree.beat(fight);
  return log;
}

test("phase 3: a Shadow Crash takes the cast's place on turns 0 and 7, and on 3 in the first cycle", (t) => {
  const log = playTurns(t, Common.rulesFor(null), 20);
  assert.deepEqual(log, [
    "0:empty cast", "0:crash",
    "1:cast shadow",
    "2:cast fire",
    "3:empty cast", "3:crash", "3:wave +0",
    "4:cast shadow",
    "5:cast fire",
    "6:cast shadow",
    "7:empty cast", "7:crash",
    "8:cast fire", "8:flares 2",
    "9:cast shadow",
    "10:empty cast", "10:crash",
    "11:cast fire", "11:wave +0",
    "12:cast shadow",
    "13:cast fire", "13:crash", "13:wave +0",
    "14:cast shadow", "14:wave +0",
    "15:cast fire",
    "16:cast shadow",
    "17:empty cast", "17:crash",
    "18:cast fire", "18:flares 2",
    "19:cast shadow",
  ]);
});

test("phase 3 under a contract: turn 3's crash comes beside a cast, and all three waves from the first cycle", (t) => {
  const log = playTurns(t, Common.rulesFor("catalyst-acquisition"), 5);
  assert.deepEqual(log, [
    "0:empty cast", "0:crash",
    "1:cast shadow", "1:wave +0",
    "2:cast fire",
    "3:cast shadow", "3:crash", "3:wave +1",
    "4:cast fire", "4:wave +1",
  ]);
});

test("phase 3: a swing cancels the turn's crash and summons one short-fused flare", (t) => {
  const log = [];
  t.mock.method(Attacks, "adjacent", () => true);
  t.mock.method(Attacks, "swing", () => log.push("swing"));
  t.mock.method(Hazards, "shadowCrash", () => log.push("crash"));
  t.mock.method(Flares, "spawn", (fight, count, options) => log.push(`flares ${count} ${options?.kind}`));
  const fight = { rules: Common.rulesFor(null), phase: 3, state: "fighting", yama: {}, at() {} };
  PhaseThree.start(fight, "fire");
  PhaseThree.beat(fight);
  assert.deepEqual(log, ["swing", "flares 1 swing"]);
  assert.equal(fight.phaseThree.element, "fire", "the element changes with a cast only");
});

test("a contract lays its rules over the baseline every contract shares", () => {
  const plain = Common.rulesFor(null);
  assert.deepEqual([plain.hp, plain.thresholds, plain.maxHit, plain.speed[1]], [2500, [1666, 833], 46, 8]);
  for (const key of Object.keys(contracts())) {
    const rules = Common.rulesFor(key);
    assert.equal(rules.maxHit, 53, key);
    assert.deepEqual(rules.speed, { 1: 7, 2: 7, 3: 7 }, key);
    assert.deepEqual(rules.thresholds, [Math.floor(rules.hp * 0.75), Math.floor(rules.hp * 0.5)], key);
    assert.deepEqual(rules.levels, { attack: 400, strength: 402, defence: 247, ranged: 241, magic: 275 }, key);
  }
  assert.equal(Common.rulesFor("bloodied-blows").hp, 3000);
  assert.deepEqual(Common.rulesFor("bloodied-blows").thresholds, [2250, 1500]);
  assert.equal(Common.rulesFor("glyphic-attenuation").hp, 2875);
  assert.deepEqual(Common.rulesFor("glyphic-attenuation").defence.phase3, [666, 666, 108, 666, 666]);
  assert.equal(Common.rulesFor("glyphic-attenuation").glyphs.immunityTicks, 3);
  assert.equal(Common.rulesFor("sensory-clouding").player.attackRangeShare, 0.5);
  assert.equal(Common.rulesFor("divine-severance").penetration.melee[3], 0);
  assert.equal(Common.rulesFor("catalyst-acquisition").player.restoreShare, 0.5);
  assert.equal(Common.rulesFor("catalyst-acquisition").crash.sets, 5);
  // The plain fight is untouched by the overlays.
  assert.equal(Common.rulesFor(null).flares.count, 2);
});

test("Read shows the contract's captured terms and reward on yama_contract", () => {
  const sent = [];
  const player = { getPacketSender: () => ({ sendString: (text, uid) => sent.push([uid, text]), sendInterface: (id) => sent.push(["open", id]) }) };
  assert.equal(Contracts.read({ player, itemId: contracts()["divine-severance"].item }), true);
  assert.deepEqual(sent, [
    [(915 << 16) | 10, "Some of the restraints on Yama's strength will be removed."],
    [(915 << 16) | 11, "Yama deactivates protection prayers on sight."],
    [(915 << 16) | 12, "Yama no longer penetrates prayers."],
    [(915 << 16) | 13, "Yama spawns Voidflares continuously"],
    [(915 << 16) | 14, "Voidflare explosions are lethal."],
    [(915 << 16) | 15, "Challenger must be alone."],
    [(915 << 16) | 17, "1x Purifying sigil (right)"],
    ["open", 915],
  ]);
  assert.equal(Contracts.read({ player, itemId: 4151 }), false);
  for (const [key, contract] of Object.entries(contracts())) assert.equal(contract.terms.length, 6, key);
});

const lootOf = (key, drops, choice = null) => {
  const fight = { contract: { key, choice }, rules: Common.rulesFor(key), player: {} };
  return Contracts.loot(fight, drops).map((row) => [row.itemId, row.amount]);
};

test("a contract's kill leaves its reward in place of the loot, and the contract again where the Wiki says", (t) => {
  t.mock.method(Math, "random", () => 0.5);
  const standard = [{ itemId: 995, amount: 1000 }];
  assert.deepEqual(lootOf("divine-severance", []), [[30785, 1], [30819, 1]]);
  assert.deepEqual(lootOf("forfeit-breath", []), [[30789, 1], [30822, 1]]);
  assert.deepEqual(lootOf("bloodied-blows", []), [[30787, 1], [30816, 1]]);
  assert.deepEqual(lootOf("glyphic-attenuation", []), [[30791, 1], [30810, 1]]);
  assert.deepEqual(lootOf("sensory-clouding", []), [[30783, 1], [30813, 1]]);
  assert.deepEqual(lootOf("shard-acquisition", []), [[30765, 45]]);
  assert.deepEqual(lootOf("catalyst-acquisition", []), [[30771, 2000]]);
  assert.deepEqual(lootOf("worm-acquisition", []), [[30773, 250]]);
  assert.deepEqual(lootOf("harmony-acquisition", []), [[30759, 1]]);
  assert.deepEqual(lootOf("oathplate-acquisition", [], 30756), [[30756, 1]]);
  // A unique his roll kept (below) lands beside the reward.
  assert.deepEqual(lootOf("divine-severance", [{ itemId: 30803, amount: 1 }]), [[30803, 1], [30785, 1], [30819, 1]]);
  assert.deepEqual(lootOf("familiar-acquisition", standard), [[995, 1000], [30840, 1]]);
  assert.deepEqual(Contracts.loot({ contract: null }, standard), standard, "no contract: his own loot");
});

test("Familiar Acquisition rolls Yami at 1/100 on the kill", (t) => {
  events.length = 0;
  t.mock.method(Math, "random", () => 0.0099);
  lootOf("familiar-acquisition", []);
  assert.deepEqual(events.filter(([name]) => name === "pets:award").map(([, request]) => request.itemId), [30888]);
  events.length = 0;
  t.mock.method(Math, "random", () => 0.01);
  lootOf("familiar-acquisition", []);
  assert.equal(events.filter(([name]) => name === "pets:award").length, 0);
});

test("the signing talk's 'continue' leads to the contract burning up (generated transcript)", () => {
  const dialogues = require("../data/definitions/npc-dialogues.json");
  const steps = dialogues.Yama.variants["using-items-on-yama-any-contract"];
  const tail = Contracts.burning(Array.isArray(steps) ? steps : steps.steps);
  assert.deepEqual(tail.map((step) => step.text ?? step.npc), [
    "The [contract name] burns up and Yama breathes a contented sigh...",
    "Good luck.",
    "Yama snaps his fingers and teleports off his throne.",
  ]);
  // The oathplate options the piece menu maps onto.
  const { choice } = contracts()["oathplate-acquisition"];
  assert.deepEqual(choice.map(([, option]) => option), ["Oathplate helm", "Oathplate chest", "Oathplate legs"]);
  assert.ok(JSON.stringify(steps).includes('"You picked Oathplate Legs, are you sure?"'));
});

test("Wretched Strength counts the whole percent of health missing", () => {
  const player = (now, max) => ({ getHitpoints: () => now, getSkillManager: () => ({ getMaxLevel: () => max }) });
  assert.equal(Contracts.missingPercent(player(99, 99)), 0);
  assert.equal(Contracts.missingPercent(player(50, 99)), 49);
  assert.equal(Contracts.missingPercent(player(1, 99)), 98);
  const fight = (hp) => ({ rules: Common.rulesFor("bloodied-blows"), yama: { getHitpoints: () => hp } });
  assert.equal(Attacks.wretchedPercent(fight(3000)), 0);
  assert.equal(Attacks.wretchedPercent(fight(1500)), 50);
  assert.equal(Attacks.wretchedPercent({ rules: Common.rulesFor(null), yama: { getHitpoints: () => 100 } }), 0);
});

test("a reward contract's kill keeps his unique and tertiary rolls and drops the standard ones", () => {
  const roll = () => [{ itemId: 995, amount: 1000 }, { itemId: 30803, amount: 1 }, { itemId: 565, amount: 200 }, { itemId: 12113, amount: 1 }];
  const kill = (key) => {
    const event = { npc: { __yamaFight: { contract: key && { key }, rules: Common.rulesFor(key) } }, npcId: 14176, drops: roll() };
    Contracts.noStandardLoot(event);
    return event.drops.map((row) => row.itemId);
  };
  assert.deepEqual(kill("catalyst-acquisition"), [30803, 12113]);
  assert.deepEqual(kill("sensory-clouding"), [30803, 12113]);
  assert.deepEqual(kill("familiar-acquisition"), [995, 30803, 565, 12113], "Familiar rolls his loot as usual");
  assert.deepEqual(kill(null), [995, 30803, 565, 12113], "no contract");
});

/** A contract fight's challenger, as far as the contract's own tick reads them. */
function challenger({ energy = 10000, hitpoints = 99 } = {}) {
  const player = {
    energy, hitpoints, hits: [],
    getRunEnergyUnits: () => player.energy,
    setRunEnergyUnits: (units) => { player.energy = units; },
    getHitpoints: () => player.hitpoints,
    getPacketSender: () => ({ sendRunEnergy() {} }),
    getCombat: () => ({ getHitQueue: () => ({ addPendingDamage: ([hit]) => player.hits.push(hit.damage) }) }),
  };
  return player;
}

const contractFight = (key, player) => ({ contract: { key }, rules: Common.rulesFor(key), player, tick: 0, state: "fighting", over: false });

test("Divine Severance turns a protection prayer off once it has been on for 2 ticks, however it came on", () => {
  const fight = contractFight("divine-severance", challenger());
  activePrayers.clear();
  activePrayers.add(17); // on before the contract was signed
  const tick = () => { fight.tick++; Contracts.process(fight); return activePrayers.has(17); };
  assert.deepEqual([tick(), tick(), tick()], [true, true, false]);
  // Off and on again inside the window starts the count again.
  activePrayers.add(17);
  assert.equal(tick(), true);
  activePrayers.delete(17);
  assert.equal(tick(), false);
  activePrayers.add(17);
  assert.deepEqual([tick(), tick(), tick()], [true, true, false]);
  // Another contract leaves prayers alone.
  const other = contractFight("catalyst-acquisition", challenger());
  activePrayers.add(16);
  for (let i = 0; i < 5; i++) { other.tick++; Contracts.process(other); }
  assert.equal(activePrayers.has(16), true);
  activePrayers.clear();
});

test("Forfeit Breath takes 25 run energy a tick and 100 a point of damage, and kills at none", () => {
  const player = challenger({ energy: 300 });
  const fight = contractFight("forfeit-breath", player);
  const tick = () => { fight.tick++; Contracts.process(fight); };
  tick();
  assert.equal(player.energy, 275);
  Contracts.hurt(fight, 2);
  assert.equal(player.energy, 75);
  tick(); tick();
  assert.deepEqual([player.energy, player.hits], [25, []]);
  tick();
  assert.deepEqual([player.energy, player.hits], [0, [99]]);
  // Healed before that hit lands, energy restored or not: the next tick takes what they have again.
  player.hitpoints = 20;
  player.energy = 5000;
  tick();
  assert.deepEqual(player.hits, [99, 20]);
  // Nothing drains while Yama is still being summoned, nor under another contract.
  const waiting = contractFight("forfeit-breath", challenger());
  waiting.state = "summoning";
  waiting.tick++;
  Contracts.process(waiting);
  assert.equal(waiting.player.energy, 10000);
});

test("the acquisition contracts halve all healing and prayer restoration; Familiar leaves none from food and potions only", (t) => {
  const Domain = require("../plugins/bosses/yama/Domain.Yama");
  const player = { isPlayer: () => true, hitpoints: 40, setHitpoints(value) { player.hitpoints = value; } };
  let key = "catalyst-acquisition";
  const fight = { tick: 10, stopped: false, over: false };
  t.mock.method(Domain, "sessionOf", () => ({ fight: Object.assign(fight, { contract: key && { key }, rules: Common.rulesFor(key) }) }));
  const healed = (amount) => { const heal = { player, amount }; Contracts.lessHealing(heal); return heal.amount; };
  const restored = (amount, skill = "prayer") => { const restore = { player, skill, amount }; Contracts.lessPrayer(restore); return restore.amount; };
  assert.deepEqual([healed(20), healed(21), restored(33)], [10, 10, 16]);
  assert.equal(restored(10, "attack"), 10, "only Prayer");
  Contracts.consuming({ player });
  assert.deepEqual([healed(20), restored(33)], [10, 16], "a consumable is halved like the rest");
  Contracts.consumed({ player });

  key = "familiar-acquisition";
  // Wiki: "cannot heal or restore prayer via consumables": regeneration, blood spells, the horn are left alone.
  assert.deepEqual([healed(1), healed(20), restored(33)], [1, 20, 33]);
  Contracts.consuming({ player }); // the eat or drink goes ahead (food:eating / potions:drinking)
  assert.deepEqual([healed(20), restored(33), restored(10, "attack")], [0, 0, 10]);
  Contracts.consumed({ player }); // food:eaten / potions:drunk
  assert.deepEqual([healed(20), restored(33)], [20, 33]);
  // An effect that throws before its "eaten" leaves the mark for its tick only.
  Contracts.consuming({ player });
  fight.tick++;
  assert.equal(healed(20), 20);
  // A food's later heal is taken back.
  player.hitpoints = 48;
  Contracts.delayedHeal({ player, hitpointsBefore: 40, heal: 8 });
  assert.equal(player.hitpoints, 40);

  key = "catalyst-acquisition";
  player.hitpoints = 44; // 8 halved already by stats:heal
  Contracts.delayedHeal({ player, hitpointsBefore: 40, heal: 4 });
  assert.equal(player.hitpoints, 44);
  key = "divine-severance";
  Contracts.consuming({ player });
  assert.deepEqual([healed(20), restored(33)], [20, 33]);
  key = null;
  assert.deepEqual([healed(20), restored(33)], [20, 33]);
});

test("phase 3's flares: four under the acquisition contracts, 81 hitpoints under Divine and Familiar", () => {
  assert.equal(Common.rulesFor(null).flares.phase3Count, 2);
  assert.equal(Common.rulesFor("bloodied-blows").flares.phase3Count, 2);
  for (const key of ["oathplate", "shard", "catalyst", "worm", "harmony"]) assert.equal(Common.rulesFor(`${key}-acquisition`).flares.phase3Count, 4, key);
  assert.equal(Common.rulesFor("divine-severance").flares.hitpoints[3], 81);
  assert.equal(Common.rulesFor("familiar-acquisition").flares.hitpoints[3], 81);
  assert.equal(Common.rulesFor("worm-acquisition").flares.hitpoints[3], 140);
  assert.equal(Common.rulesFor("bloodied-blows").flares.sureMaxHit, false);
  assert.equal(Common.rulesFor("catalyst-acquisition").flares.reducedHitpoints, 0.5);
  assert.equal(Common.rulesFor("familiar-acquisition").flares.continuous.phases, undefined, "the whole fight");
  assert.deepEqual(Common.rulesFor("familiar-acquisition").hazardPhase, { 1: 2, 2: 2 });
});

/** A backpack of item ids by slot, as far as the sigil reads and changes it. */
function backpack(...ids) {
  const slots = [...ids];
  return {
    slots,
    contains: (id) => slots.includes(id),
    delete(id) { const at = slots.indexOf(id); if (at >= 0) slots[at] = null; },
    setItem(slot, item) { slots[slot] = item.id; },
    refreshItems() {},
  };
}

function sigilHolder(inventory) {
  const player = {
    said: [], shown: null,
    getInventory: () => inventory,
    sendMessage: (text) => player.said.push(text),
    performAnimation: (animation) => { player.animation = animation.id; },
    performGraphic() {},
    getPacketSender: () => ({ sendSoundEffect: (id) => { player.sound = id; } }),
    getDialogueManager: () => ({ startDialogues: (chain) => { player.shown = chain.entries[0]; } }),
  };
  return player;
}

test("the five sigil pieces make the Purifying sigil in the used piece's slot, and a spare piece is kept", (t) => {
  const Hits = require("../plugins/bosses/yama/Hits.Yama");
  t.mock.method(Hits, "graphic", () => ({}));
  const [left, right, middle, top, bottom] = Common.data.contracts.sigil.pieces;
  const use = (inventory, usedSlot, withSlot) => {
    const player = sigilHolder(inventory);
    const event = { player, usedItemId: inventory.slots[usedSlot], usedItemSlot: usedSlot, usedWithItemId: inventory.slots[withSlot], usedWithItemSlot: withSlot, handled: false };
    Contracts.assembleSigil(event);
    return { player, event };
  };
  // Four pieces: refused, nothing changes.
  const four = backpack(left, right, middle, top);
  const refused = use(four, 0, 1);
  assert.equal(refused.event.handled, true);
  assert.deepEqual(four.slots, [left, right, middle, top]);
  assert.deepEqual(refused.player.said, [Common.data.contracts.sigil.missing]);
  // All five, with a spare left piece first: the used (later) copy becomes the sigil and the spare stays.
  const spare = backpack(left, right, middle, top, bottom, left);
  const made = use(spare, 5, 1);
  assert.deepEqual(spare.slots, [left, null, null, null, null, 30793]);
  assert.deepEqual([made.player.animation, made.player.sound, made.player.shown.itemId], [4462, 140, 30793]);
  assert.ok(made.player.shown.text.startsWith("The sigil stitches together as the pieces touch"));
  // Something that is not a piece is left to other handlers.
  const other = use(backpack(left, 4151), 0, 1);
  assert.equal(other.event.handled, false);
});

test("a contract's death (no run energy, a lethal explosion) takes what the challenger has every tick until they are dead", () => {
  const player = challenger({ hitpoints: 60 });
  const fight = contractFight("sensory-clouding", player);
  const tick = () => { fight.tick++; Contracts.process(fight); };
  tick();
  assert.deepEqual(player.hits, []);
  fight.lethalBlast = true; // Flares.explode under a lethal contract
  tick();
  player.hitpoints = 22; // ate as it landed
  tick();
  player.hitpoints = 0;
  tick();
  assert.deepEqual(player.hits, [60, 22]);
});

test("Wretched Strength floors the challenger's hits on Yama and his flares, not on the Judge", (t) => {
  const Domain = require("../plugins/bosses/yama/Domain.Yama");
  const session = {};
  const yama = {};
  const fight = { contract: { key: "bloodied-blows" }, rules: Common.rulesFor("bloodied-blows"), stopped: false, over: false, yama };
  session.fight = fight;
  t.mock.method(Domain, "sessionOf", () => session);
  // 50 of 99 hitpoints: 49% missing; max hit 50 (fake) -> at least 24.
  const attacker = { isPlayer: () => true, getHitpoints: () => 50, getSkillManager: () => ({ getMaxLevel: () => 99 }) };
  const hitOn = (target, rolled, accurate = true) => {
    const damage = { value: rolled, getDamage() { return this.value; }, setDamage(next) { this.value = next; } };
    Contracts.challengerDamage({ attacker, target, combatType: "melee", damage, accurate });
    return damage.value;
  };
  assert.equal(hitOn(yama, 3), 24);
  assert.equal(hitOn(yama, 40), 40);
  assert.equal(hitOn({ __yamaFlare: true, __yamaSession: session }, 0), 24);
  assert.equal(hitOn({ __yamaSession: session }, 3), 3, "the Judge");
  assert.equal(hitOn(yama, 0, false), 0, "a miss stays a miss");
});

test("Yama's loot is a chain: the first of unique table, dossier, lockbox, shards ends it, and the standard row goes", (t) => {
  const Loot = require("../plugins/bosses/yama/Loot.Yama");
  const stages = Common.data.kill.lootChain.stages;
  assert.deepEqual(stages.map((stage) => stage.chance), [[1, 120], [1, 12], [1, 30], [1, 15]]);
  const rolls = (...values) => { const queue = [...values]; return () => queue.shift(); };
  // Every stage misses.
  assert.equal(Loot.rollChain(rolls(0.99, 0.99, 0.99, 0.99)), null);
  // The dossier only: the unique table misses (0.5 of 1/120), the dossier hits.
  assert.deepEqual(Loot.rollChain(rolls(0.5, 0.01)), { itemId: 30803, amount: 1, noted: false });
  // Shards come as 12; the unique table picks by weight (the horn is 2 of 5).
  assert.deepEqual(Loot.rollChain(rolls(0.5, 0.5, 0.5, 0.01)), { itemId: 30765, amount: 12, noted: false });
  const horn = [0.001, 0.1], helm = [0.001, 0.5];
  const pickOf = (values) => { t.mock.method(Math, "random", rolls(...values)); const row = Loot.rollChain(Math.random); t.mock.restoreAll(); return row.itemId; };
  assert.equal(pickOf(horn), 30759);
  assert.equal(pickOf(helm), 30750);

  const kill = (...randoms) => {
    t.mock.method(Math, "random", rolls(...randoms));
    const event = { player: {}, npc: { __yamaFight: {} }, npcId: 14176,
      // What NpcDrops rolled on its own: a dossier beside a standard row, and a clue.
      drops: [{ itemId: 30803, amount: 1 }, { itemId: 565, amount: 400 }, { itemId: 12113, amount: 1 }] };
    Loot.orderLoot(event);
    t.mock.restoreAll();
    return event.drops.map((row) => row.itemId);
  };
  // The world's boss rare multiplier and the chance rules reach the chain's rows as the table's own: x10 turns the
  // dossier's 1/12 into 10/12 (a 0.5 roll hits) and leaves the unique table's 1/120 into 1/12 (0.5 misses); a rule by
  // name moves one row only, and a floor of 1 in 4 lifts it.
  const boost = (map) => (itemId) => map[itemId] ?? { multiplier: 1, outOf: 0 };
  const tenfold = boost({ 30759: { multiplier: 10 }, 30750: { multiplier: 10 }, 30753: { multiplier: 10 }, 30756: { multiplier: 10 }, 30803: { multiplier: 10 } });
  assert.deepEqual(Loot.rollChain(rolls(0.5, 0.5), tenfold), { itemId: 30803, amount: 1, noted: false });
  assert.equal(Loot.rollChain(rolls(0.5, 0.9, 0.99, 0.99), boost({ 30803: { multiplier: 1, outOf: 0 } })), null);
  assert.equal(Loot.rollChain(rolls(0.5, 0.2), boost({ 30803: { multiplier: 1, outOf: 4 } })).itemId, 30803, "a floor of 1 in 4: 0.2 hits");
  assert.equal(Loot.rollChain(rolls(0.5, 0.3, 0.99, 0.99), boost({ 30803: { multiplier: 1, outOf: 4 } })), null, "and 0.3 misses");
  // Through orderLoot: a boss table with the world's multiplier 10 and a rule naming the lockbox.
  const keepEmit = fakeApi.emitCustomEvent;
  fakeApi.getPluginConfig = () => 10;
  fakeApi.emitCustomEvent = (name, payload) => {
    keepEmit(name, payload);
    if (name === "npc-drops:describe") {
      payload.source.table.boss = true;
      payload.source.table.entries.push({ item_id: 30763, name: "Forgotten lockbox", section: "Unique" });
    }
    if (name === "npc-drops:chance") payload.rules.push({ pattern: /lockbox/i, multiplier: 2 });
  };
  // Stage 1 (1/12 with x10) misses at 0.95; the dossier (10/12) hits at 0.5: kept as the dossier.
  assert.deepEqual(kill(0.95, 0.5), [12113, 30803]);
  // Lockbox stage: 1/30 x10 x2 = 2/3, so a 0.6 roll hits it after the misses before it.
  assert.deepEqual(kill(0.99, 0.99, 0.6), [12113, 30763]);
  fakeApi.emitCustomEvent = keepEmit;
  delete fakeApi.getPluginConfig;
  assert.deepEqual(kill(0.5, 0.01), [12113, 30803], "a dossier replaces the standard row (blood runes), the clue stays");
  assert.deepEqual(kill(0.5, 0.5, 0.5, 0.5), [565, 12113], "no chain hit: the standard row stays, the table's own dossier roll goes");
});

test("a chain hit takes the supply drop's bonus items with the standard row", (t) => {
  const Loot = require("../plugins/bosses/yama/Loot.Yama");
  const keepEmit = fakeApi.emitCustomEvent;
  fakeApi.emitCustomEvent = (name, payload) => {
    keepEmit(name, payload);
    if (name === "npc-drops:describe") {
      payload.source.table.entries.push({ item_id: 2301, section: "Supplies", bonus_drops: [{ item_id: 139 }, { item_id: 12701 }] });
    }
  };
  const rolls = (...values) => { const queue = [...values]; return () => queue.shift(); };
  const kill = (...randoms) => {
    t.mock.method(Math, "random", rolls(...randoms));
    const event = { player: {}, npc: { __yamaFight: {} }, npcId: 14176,
      drops: [{ itemId: 2301, amount: 3 }, { itemId: 139, amount: 2 }, { itemId: 12701, amount: 1 }, { itemId: 12113, amount: 1 }] };
    Loot.orderLoot(event);
    t.mock.restoreAll();
    return event.drops.map((row) => row.itemId);
  };
  // The dossier hits: the pizza and the two potions that came with it go, the clue stays.
  assert.deepEqual(kill(0.5, 0.01), [12113, 30803]);
  // Nothing hits: the whole supply drop stays.
  assert.deepEqual(kill(0.5, 0.5, 0.5, 0.5), [2301, 139, 12701, 12113]);
  fakeApi.emitCustomEvent = keepEmit;
});
