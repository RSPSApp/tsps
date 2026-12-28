"use strict";
// The terms of a Clan Wars battle against the cache that describes them: revision 243's enums and script 590.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { PluginManager } = require("../dist/plugins/PluginManager");
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const C = require("../plugins/minigames/clanwars/Common.ClanWars");
const Layout = require("../plugins/minigames/clanwars/Layout.ClanWars");
const Rules = require("../plugins/minigames/clanwars/Rules.ClanWars");

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  C.init(PluginManager.createApi("ClanWarsRulesTest"));
});
const enumOf = (id) => C.core.CacheDefinitions.getEnumValues(id);
const offer = (changes) => ({ ...Rules.create(), ...changes });
const lines = (changes) => Rules.summary(offer(changes)).split("<br>");

test("a new challenge allows everything, on Plateau, to the last team standing", () => {
  const rules = Rules.create();
  assert.deepEqual(Object.entries(rules).filter(([, value]) => value !== 0), [["arena", 1]]);
  assert.equal(Rules.validate(rules), true);
  assert.equal(Rules.conflict(rules), null);
});

test("each term has exactly the choices its enum lists", () => {
  const enums = { arena: 930, wincondition: 375, playercap: 2341, stragglers: 928, melee: 914, ranged: 916, magic: 918,
    specialattacks: 926, prayer: 920, food: 922, drinks: 924, leavingcc: 2337, rejoiningdelay: 2339 };
  for (const [key, id] of Object.entries(enums)) {
    assert.equal(Rules.CHOICES[key], enumOf(id).size, key);
    for (const value of enumOf(id).keys()) assert.equal(Rules.validate(offer({ [key]: value })), true, `${key} ${value}`);
    assert.equal(Rules.validate(offer({ [key]: enumOf(id).size })), false, `${key} past its last choice`);
  }
  for (const [key, label] of Object.entries({ freezing: "Ignore freezing", pjtimer: "PJ timer", singlespells: "Single Spells",
    tots: "Allow Powered Staves", vls: "Allow Blighted VLS" })) {
    assert.equal(enumOf(934).get(Rules.TOGGLES[key]), label);
    assert.equal(Rules.validate(offer({ [key]: 1 })), true, key);
    assert.equal(Rules.validate(offer({ [key]: 2 })), false, key);
  }
});

test("the setup screen's miscellaneous rows are the terms' own, top to bottom", () => {
  // Enum 931: row -> the term's key in enum 934.
  assert.deepEqual(Object.values(Rules.TOGGLES), [...enumOf(931)].sort((a, b) => a[0] - b[0]).map(([, key]) => key));
});

test("caps, kills, hill points, minutes and skull points are the numbers the setup screen states", () => {
  const caps = [100, 1, 5, 10, 15, 20, 50, 100];
  caps.forEach((cap, index) => assert.equal(Rules.teamCap(offer({ playercap: index })), cap));
  const goals = [["killTarget", 1, [25, 50, 100, 200, 500, 1000, 5000, 10000]],
    ["hillTarget", 9, [80, 250, 750, 1500, 2500, 4000, 6000]], ["skullTarget", 21, [100, 300, 500]]];
  for (const [goal, first, targets] of goals) targets.forEach((target, index) => {
    const rules = offer({ wincondition: first + index });
    assert.equal(Rules[goal](rules), target);
    assert.ok(Rules.describe(rules, "wincondition").includes(target.toLocaleString("en-US")), `mode ${first + index}`);
    for (const [other] of goals) if (other !== goal) assert.equal(Rules[other](rules), 0);
  });
  [5, 10, 20, 60, 120].forEach((minutes, index) => {
    const rules = offer({ wincondition: 16 + index });
    assert.equal(Rules.timeLimitTicks(rules), minutes * 100);
    assert.ok(Rules.describe(rules, "wincondition").includes(`after ${minutes} minutes`));
  });
});

test("only Last Team Standing keeps the defeated out, and only it can ignore five", () => {
  for (let wincondition = 0; wincondition < Rules.MODES; wincondition++) {
    assert.equal(Rules.respawns(offer({ wincondition })), wincondition !== 0);
    assert.equal(Rules.validate(offer({ wincondition, stragglers: 1 })), wincondition === 0);
  }
});

test("malformed terms are refused whole", () => {
  for (const value of [null, undefined, 0, "", [], {}]) assert.equal(Rules.validate(value), false);
  for (const key of Object.keys(Rules.OFFERED_RULES)) {
    const missing = Rules.create();
    delete missing[key];
    assert.equal(Rules.validate(missing), false, key);
    for (const value of [-1, 1.5, "0", NaN, null, 99]) assert.equal(Rules.validate(offer({ [key]: value })), false, `${key} ${value}`);
  }
  assert.equal(Rules.validate(offer({ dangerous: 1 })), false);
  assert.equal(Rules.validate(offer({ [Symbol("hidden-rule")]: 1 })), false);
  assert.equal(Rules.validate(Object.create(Rules.create())), false, "inherited terms");
  assert.equal(Rules.validate(Object.defineProperty(offer({}), "arena", { enumerable: true, get: () => 1 })), false, "computed terms");
  assert.equal(Rules.summary(offer({ arena: 99 })), null);
  assert.equal(Rules.create(8), null);
});

test("terms no battle can be fought by are refused with script 590's lines", () => {
  const refused = [
    [{ melee: 1, ranged: 1, magic: 4 }, "If you turn off all forms of combat, your battle will be mighty peculiar."],
    [{ melee: 1, ranged: 1, magic: 3 }, "You can't have a proper battle with only the Bind, Snare and Entangle spells."],
    [{ magic: 3, tots: 1 }, "Powered Staves are enabled against players, yet their spells are forbidden by the Magic restrictions."],
    [{ magic: 4, tots: 1 }, "Powered Staves are enabled against players, yet their spells are forbidden by the Magic restrictions."],
    [{ freezing: 1, magic: 3 }, "It seems odd to restrict Magic to just the binding spells when you've disabled their binding effects."],
    [{ melee: 1, vls: 1 }, "Vesta's Blighted Longsword is enabled, yet Melee is restricted."],
  ];
  for (const [changes, line] of refused) assert.equal(Rules.conflict(offer(changes)), line);
  for (const changes of [{ melee: 1, ranged: 1 }, { melee: 1, ranged: 1, magic: 2 }, { ranged: 1, magic: 4 }, { magic: 2, tots: 1 },
    { freezing: 1 }, { freezing: 1, magic: 4 }, { vls: 1 }]) assert.equal(Rules.conflict(offer(changes)), null, JSON.stringify(changes));
});

test("the four members' arenas need a members' world", (context) => {
  assert.deepEqual([...Rules.MEMBERS_ARENAS], [...enumOf(935).keys()].sort((a, b) => a - b));
  let members = true;
  context.mock.method(C.core.WorldDefinition, "isMembersWorld", () => members);
  for (let arena = 0; arena < Rules.CHOICES.arena; arena++) {
    members = true;
    assert.equal(Rules.conflict(offer({ arena })), null, `members, arena ${arena}`);
    members = false;
    assert.equal(Rules.conflict(offer({ arena })), Rules.MEMBERS_ARENAS.includes(arena) ? "That's a members-only arena." : null, `free, arena ${arena}`);
  }
});

test("the confirmation says every term in the setup screen's words", () => {
  const terms = lines({ arena: 10, wincondition: 11, playercap: 3, magic: 2, prayer: 1, food: 1, rejoiningdelay: 1, singlespells: 1, tots: 1 });
  assert.deepEqual(terms, [
    "Ethereal - A strange realm in the clouds, with teleports to use and destroy.",
    "King of the Hill: The first team to hold the hills for 750 points will win.",
    "Max team size: 10 v 10",
    "Melee combat is allowed.",
    "Ranging is allowed",
    "Only the classic standard F2P spells are allowed. (This excludes Snare)",
    "Special attacks are allowed.",
    "Prayers that use an overhead icon are forbidden. Other prayers are allowed.",
    "No food may be eaten during the battle.",
    "Drinks, such as potions, may be used during the battle.",
    "If a player leaves the chat-channel during the fight, the game will attempt to count it as a kill by the opposing team.",
    "Players must wait 60 seconds before returning to a fight.",
    "Single Spells",
    "Allow Powered Staves",
    "Death is safe: you keep your items. Food, ammunition, runes and charges you use are not given back.",
  ]);
});

test("the confirmation tells Last Team Standing when a side has lost, and the other modes how to come back", () => {
  const standing = lines({ stragglers: 1 }), kills = lines({ wincondition: 1 });
  assert.ok(standing.includes("A team will lose the battle if it has 5 fighters or fewer in the arena."));
  assert.ok(!standing.some((line) => /rejoin the fight|60 seconds/.test(line)));
  assert.ok(kills.includes("Players may rejoin the fight without a delay."));
  assert.ok(!kills.some((line) => line.startsWith("A team will lose the battle")));
});

test("every arena the setup screen offers is built", () => {
  for (const [arena, text] of enumOf(930)) {
    const layout = Layout.get(arena);
    assert.ok(layout, text);
    assert.ok(text.startsWith(layout.name), `${arena}: ${layout.name}`);
    assert.equal(layout.views.length, 5, `${layout.name} has the viewing screen's five places`);
  }
  for (const id of [14, -1, 1.5, "toString"]) assert.equal(Layout.get(id), null);
});
