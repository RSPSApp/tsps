const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const { JSDOM } = require(require.resolve("jsdom", { paths: [path.resolve(__dirname, "../../client")] }));
const panel = path.resolve(__dirname, "../plugins/tools/worldadmin/panel");

function fixture(t) {
  const dom = new JSDOM("<main></main>", { runScripts: "outside-only", url: "http://localhost:49606/host" });
  t.after(() => dom.window.close());
  dom.window.eval(fs.readFileSync(path.join(panel, "panel.js"), "utf8"));
  dom.window.eval(fs.readFileSync(path.join(panel, "Players.WorldAdmin.js"), "utf8"));
  const container = dom.window.document.querySelector("main");
  return { window: dom.window, container, table: dom.window.LocalRankTable.mount(container, dom.window.LocalPluginPanel.el) };
}

const ranks = [
  { id: 0, name: "Player", permissionLevel: 0 },
  { id: 50, name: "Supporter", permissionLevel: 0, crown: { kind: "sprite", id: 2000000 } },
  { id: 1, name: "Moderator", permissionLevel: 1, crown: { kind: "mod-icon", id: 0 } },
];
const alice = { id: "alice", username: "Alice", rankId: 50, rights: 0, online: true, combat: 3, total: 32 };
const bob = { id: "bob", username: "Bob", rankId: 1, rights: 1, online: false, combat: 10, total: 50 };

test("local host uses JSON ranks and shared sprite crowns without turning rank ids into permission levels", t => {
  const { window, container, table } = fixture(t);
  let change;
  table.render({ players: [alice, bob], ranks, query: "", sort: { key: "username", desc: false }, ranksDisabled: false,
    onSort() {}, onSelect() {}, onRank: (player, rankId) => { change = { player, rankId }; } });
  const select = container.querySelector('select[aria-label="Rank for Alice"]');
  assert.equal(select.value, "50");
  assert.match(select.textContent, /Supporter \(level 0\)/);
  assert.equal(container.querySelector("img").getAttribute("src"), "/api/sprites?id=2000000");
  assert.equal(container.querySelectorAll("img")[1].getAttribute("src"), "/panel/silver-crown.png");
  select.value = "1";
  select.dispatchEvent(new window.Event("change", { bubbles: true }));
  assert.deepEqual(change, { player: alice, rankId: 1 });
});

test("local host keeps filtering, keyboard sorting, unknown ranks and offline restrictions", t => {
  const { window, container, table } = fixture(t);
  let sorted;
  const props = { players: [alice, { ...bob, rankId: 999 }], ranks, query: "bob", sort: { key: "rank", desc: false },
    ranksDisabled: true, onSelect() {}, onRank() {}, onSort: key => { sorted = key; } };
  table.render(props);
  assert.equal(container.querySelectorAll("tbody tr").length, 1);
  assert.equal(container.querySelector("select").disabled, true);
  assert.equal(container.querySelector("select").value, "999");
  assert.match(container.querySelector("select").title, /ordinary player access/);
  container.querySelector("th").dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  assert.equal(sorted, "username");
  table.render({ ...props, query: "missing" });
  assert.equal(container.textContent, "No players match that search.");
});

test("Players tab loads the rank catalog and submits a rank assignment", async t => {
  const { window, container } = fixture(t);
  const calls = [];
  const api = async (url, body) => {
    calls.push({ url, body });
    if (url === "/panel/skill-icons.json") return { ok: true, body: { skills: [] } };
    return { ok: true, body: { players: [alice], ranks } };
  };
  const mounted = window.LocalPlayers.mount(container, window.LocalPluginPanel.el, api, () => {});
  mounted.setOnline(true);
  await mounted.refresh();
  const select = container.querySelector("select");
  assert.equal(select.value, "50");
  select.value = "0";
  select.dispatchEvent(new window.Event("change", { bubbles: true }));
  await new Promise(resolve => setImmediate(resolve));
  const assignment = calls.find(call => call.url.startsWith("/api/players/action"));
  assert.equal(assignment.url, "/api/players/action?name=alice");
  assert.equal(JSON.stringify(assignment.body), JSON.stringify({ action: "rank", rankId: 0 }));
});
