// Run after `yarn build`: node --test tests/giant-dwarf-journal.test.cjs
// The Giant Dwarf's journal at each stage and part-step: every line Quest Helper looks for (letter for letter, as the
// journal sends it) is there when its part-step is reached and not before, and finished lines are struck out.
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before, after } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const Runtime = require("../plugins/quests/QuestRuntime");

let core, quest, next = 9960;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
  quest = Runtime.getRegisteredQuests().find((q) => q.key === "giant_dwarf");
});
after(() => PM.emitServerShutdown({}));

const BLUE = "<col=000080>", RED = "<col=800000>";
/** Quest Helper's own lines (TheGiantDwarf.java), in the order the player reaches them. */
const HELPER = {
  vermundi: `${BLUE}I should speak to the ${RED}librarian${BLUE} in Keldagrim-West. He`,
  librarian: `${BLUE}library of Keldagrim-West. I should `,
  book: `${BLUE}with the ${RED}book on dwarven costumes${BLUE} that I got from the`,
  bookGiven: `${BLUE}I must get ${RED}coal${BLUE} and ${RED}logs${BLUE}.`,
  loaded: `${BLUE}I have to start up the dwarven ${RED}spinning machine${BLUE} in the`,
  lit: `${BLUE}I should ask ${RED}Vermundi${BLUE}, the owner of the ${RED}clothes stall${BLUE} in the`,
  clothes: `${BLUE}I have the ${RED}exquisite clothes${BLUE} that the ${RED}sculptor${BLUE} needs. Now I`,
  saro: `${BLUE}I should seek out the ${RED}eccentric old dwarf${BLUE} in ${RED}Keldagrim-`,
  dromund: `${BLUE}I must find some way to get the ${RED}pair of boots${BLUE} from the`,
  oneBoot: "<str>I have sneakily stolen one boots from the old dwarf.",
  boots: `${BLUE}I have the ${RED}exquisite pair of boots${BLUE} that the ${RED}sculptor${BLUE} needs.`,
  axe: `${BLUE}I must give the ${RED}restored battleaxe${BLUE} to ${RED}Riki${BLUE}, the ${RED}sculptor's`,
};

function player(stage, attributes = {}, items = []) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++); p.setUsername("gdjournal" + next); p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(2865, 10200, 0)); p.needsPlacement = false;
  quest.setStage(p, stage);
  for (const [name, value] of Object.entries(attributes)) p.setAttribute(`quest.giant_dwarf.${name}`, value);
  for (const item of items) p.getInventory().adds(item, 1);
  return p;
}
/** The lines as the journal's interface carries them, and as Quest Helper reads them. */
const lines = (p) => Runtime.journalWidgets(quest, p)[1].staticChildren.map((line) => line.text);
const helperLines = (p) => {
  const sent = lines(p);
  return Object.keys(HELPER).filter((key) => sent.some((line) => line.includes(HELPER[key])));
};
const text = (p) => lines(p).join("\n");

test("each part-step of the three items has its Quest Helper line, and no other", () => {
  const cases = [
    [{}, [], []],
    [{ clothes: 1 }, [], ["vermundi"]],
    [{ clothes: 1, librarian: true }, [], ["librarian"]],
    [{ clothes: 1, librarian: true }, [5065], ["book"]],
    [{ clothes: 2 }, [], ["bookGiven"]],
    [{ clothes: 2, machine: 1 }, [], ["loaded"]],
    [{ clothes: 2, machine: 2 }, [], ["lit"]],
    [{ clothes: 5 }, [5067], ["clothes"]],
    [{ boots: 1 }, [], ["saro"]],
    [{ boots: 2 }, [], ["dromund"]],
    [{ boots: 2 }, [5062], ["oneBoot"]],
    [{ boots: 2, pair: true }, [5064], ["boots"]],
    [{ "axe-started": true }, [5056], []],
    [{ "axe-started": true, "axe-repaired": true }, [5057], []],
    [{ "axe-started": true, "fixed-axe": true }, [5059], ["axe"]],
    [{ model: 7 }, [], []],
  ];
  for (const [attributes, items, expected] of cases) {
    assert.equal(helperLines(player(20, attributes, items)).join(), expected.join(), JSON.stringify([attributes, items]));
  }
});

test("the battleaxe's lines follow Hugi, Reldo, Thurgo and the sapphires", () => {
  const axe = (attributes, item) => text(player(20, { "axe-started": true, ...attributes }, [item]));
  assert.match(axe({}, 5056), /Keldagrim-West library/);
  assert.match(axe({ "axe-librarian": true }, 5056), /Varrock Palace library/);
  assert.match(axe({ "axe-librarian": true, "axe-reldo": true }, 5056), /redberry pie/);
  const pie = axe({ "axe-librarian": true, "axe-reldo": true, pie: true }, 5058);
  assert.match(pie, /<str>I have placed some sapphires on the hilt of the battleaxe/);
  assert.match(pie, /iron bar/);
  assert.doesNotMatch(pie, /three sapphires|redberry pie/);
  assert.match(axe({ "axe-repaired": true }, 5057), /<str>An Imcando dwarf has sharpened[^]*three sapphires/);
});

test("the other stages strike out what is done and leave one task open", () => {
  const open = (stage, attributes) => lines(player(stage, attributes)).filter((line) => line && !line.startsWith("<str>")).join(" ");
  assert.match(open(0), /Dwarven Boatman/);
  assert.match(open(5), /^<col=000080>I must speak to <col=800000>Commander Veldaban/);
  assert.match(open(10), /^<col=000080>I must speak to <col=800000>Blasidar/);
  assert.match(open(20, { model: 7 }), /^<col=000080>Now that the <col=800000>model<col=000080> has all his props/);
  assert.match(open(30), /^<col=000080><col=800000>Blasidar/);
  assert.match(open(40), /^<col=000080>I should go into the <col=800000>Consortium meeting/);
  assert.equal(open(50), "<col=ff0000>QUEST COMPLETE!</col>");
});
