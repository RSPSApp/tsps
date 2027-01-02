const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const { JSDOM } = require(require.resolve("jsdom", { paths: [path.resolve(__dirname, "../../client")] }));
const panel = path.resolve(__dirname, "../plugins/tools/worldadmin/panel");

async function waitFor(read, description) {
  const deadline = performance.now() + 2000;
  do {
    const value = read();
    if (value) return value;
    await new Promise(resolve => setImmediate(resolve));
  } while (performance.now() < deadline);
  assert.fail(`Timed out waiting for ${description}`);
}

function fixture(t, legacy = true) {
  const dom = new JSDOM("<main></main>", { runScripts: "outside-only", url: "http://localhost:49606/host" });
  t.after(() => dom.window.close());
  dom.window.eval(fs.readFileSync(path.join(panel, "panel.js"), "utf8"));
  if (legacy) dom.window.eval(fs.readFileSync(path.join(panel, "Players.WorldAdmin.js"), "utf8"));
  const container = dom.window.document.querySelector("main");
  return { window: dom.window, container, table: legacy ? dom.window.LocalRankTable.mount(container, dom.window.LocalPluginPanel.el) : null };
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
  const select = await waitFor(() => container.querySelector('select[aria-label="Rank for Alice"]'), "Alice's rank picker");
  assert.equal(select.value, "50");
  select.value = "0";
  select.dispatchEvent(new window.Event("change", { bubbles: true }));
  const assignment = await waitFor(() => calls.find(call => call.url.startsWith("/api/players/action")), "the rank assignment request");
  assert.equal(assignment.url, "/api/players/action?name=alice");
  assert.equal(JSON.stringify(assignment.body), JSON.stringify({ action: "rank", rankId: 0 }));
});


test("the actual Players preview retains Sailing and the enabled player tools", async t => {
  const { window, container } = fixture(t, false);
  if (fs.existsSync(path.join(panel, "PlayerTools.WorldAdmin.js"))) window.eval(fs.readFileSync(path.join(panel, "PlayerTools.WorldAdmin.js"), "utf8"));
  const api = async url => ({ ok: true, body: url === "/panel/skill-icons.json" ? { skills: [] }
    : url.startsWith("/api/players/save") ? { player: alice, save: { skills: { maxLevel: Array.from({ length: 24 }, (_, i) => i + 1) } },
      tools: { enabled: true, destinations: [], skills: [{ name: "Sailing", minimum: 1, maximum: 99, current: 24, level: 24, experience: 0 }], quests: [] } }
    : { players: [alice], ranks } });
  const mounted = window.LocalPlayers.mount(container, window.LocalPluginPanel.el, api, () => {});
  mounted.setOnline(true);
  await mounted.refresh();
  const playerButton = await waitFor(() => container.querySelector(".host-player-name"), "the player row");
  playerButton.click();
  await waitFor(() => container.querySelector('[title="Sailing"] strong')?.textContent === "24", "the Sailing preview");
  assert.equal(container.querySelector('[title="Sailing"] strong').textContent, "24");
  assert.match(container.textContent, /Manage Alice/);
});

test("Edit quests can unlock or reset every quest once acknowledged", async t => {
  const { window, container } = fixture(t, false);
  window.eval(fs.readFileSync(path.join(panel, "PlayerTools.WorldAdmin.js"), "utf8"));
  const sent = [];
  const api = async (url, body) => {
    if (url.startsWith("/api/players/action")) sent.push(body);
    return { ok: true, body: url === "/panel/skill-icons.json" ? { skills: [] }
      : url.startsWith("/api/players/save") ? { player: alice, save: { skills: { maxLevel: [] } },
        tools: { enabled: true, destinations: [], skills: [{ name: "Attack", minimum: 1, maximum: 99, current: 1, level: 1, experience: 0 }],
          quests: [{ key: "cook", name: "Cook's Assistant", stage: 0, complete: false }] } }
      : { players: [alice], ranks } };
  };
  const mounted = window.LocalPlayers.mount(container, window.LocalPluginPanel.el, api, () => {});
  mounted.setOnline(true);
  await mounted.refresh();
  (await waitFor(() => container.querySelector(".host-player-name"), "the player row")).click();
  const mode = await waitFor(() => container.querySelector('select[aria-label="All quests action"]'), "the all-quests form");
  const form = mode.closest("form");
  mode.value = "reset-all";
  form.dispatchEvent(new window.Event("submit", { cancelable: true }));
  assert.equal(sent.length, 0, "not without the acknowledgement");
  form.querySelector('input[type="checkbox"]').checked = true;
  form.dispatchEvent(new window.Event("submit", { cancelable: true }));
  await waitFor(() => sent.length, "the request");
  assert.equal(JSON.stringify(sent), JSON.stringify([{ action: "quest-bulk", mode: "reset-all" }]));
});

test("Reset password asks first, then shows an offline player's new password, with or without player tools", async t => {
  for (const tools of [{ enabled: false }, { enabled: true, destinations: [], quests: [],
    skills: [{ name: "Attack", minimum: 1, maximum: 99, current: 1, level: 1, experience: 0 }] }]) {
    const { window, container } = fixture(t, false);
    window.eval(fs.readFileSync(path.join(panel, "PlayerTools.WorldAdmin.js"), "utf8"));
    const sent = [];
    const api = async (url, body) => {
      if (url.startsWith("/api/players/action")) { sent.push({ url, body }); return { ok: true, body: { ok: true, password: "abc123def4" } }; }
      return { ok: true, body: url === "/panel/skill-icons.json" ? { skills: [] }
        : url.startsWith("/api/players/save") ? { player: bob, save: { skills: { maxLevel: [] } }, tools } : { players: [bob], ranks } };
    };
    const mounted = window.LocalPlayers.mount(container, window.LocalPluginPanel.el, api, () => {});
    mounted.setOnline(true);
    await mounted.refresh();
    (await waitFor(() => container.querySelector(".host-player-name"), "the player row")).click();
    const button = await waitFor(() => [...container.querySelectorAll("button")].find(el => el.textContent === "Reset password"), "the reset button");
    assert.equal(button.matches(":disabled"), false, "offline is fine");
    window.confirm = () => false;
    button.click();
    assert.equal(sent.length, 0, "not without the confirmation");
    window.confirm = () => true;
    button.click();
    await waitFor(() => container.textContent.includes("abc123def4"), "the new password");
    assert.equal(JSON.stringify(sent), JSON.stringify([{ url: "/api/players/action?name=bob", body: { action: "reset-password" } }]));
  }
});

test("the Players preview shows the bundled cache icon on every skill tile, Sailing included", async t => {
  const { window, container } = fixture(t, false);
  const icons = JSON.parse(fs.readFileSync(path.join(panel, "skill-icons.json"), "utf8"));
  const api = async url => ({ ok: true, body: url === "/panel/skill-icons.json" ? icons
    : url.startsWith("/api/players/save") ? { player: alice, save: { skills: { maxLevel: Array.from({ length: 24 }, (_, i) => i + 1) } } }
    : { players: [alice], ranks } });
  const mounted = window.LocalPlayers.mount(container, window.LocalPluginPanel.el, api, () => {});
  mounted.setOnline(true);
  await mounted.refresh();
  (await waitFor(() => container.querySelector(".host-player-name"), "the player row")).click();
  const tiles = await waitFor(() => {
    const found = [...container.querySelectorAll(".local-skill-tile")];
    return found.length === 24 && found.every(tile => tile.querySelector("img")) && found;
  }, "24 skill tiles with icons");
  // Sailing is skill id 23: its tile carries the cache's 25x25 skill sprite (archive 228), not the bare name.
  const sailing = tiles.find(tile => tile.title === "Sailing");
  assert.equal(sailing.querySelector("img").getAttribute("alt"), "Sailing");
  assert.equal(sailing.querySelector("img").getAttribute("src"), icons.skills[23]);
  assert.match(icons.skills[23], /^data:image\/png;base64,/);
  const png = Buffer.from(icons.skills[23].split(",")[1], "base64");
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [25, 25]);
  // The save's maxLevel and skill-icons.json are both in saved order (Skill.getIndex: Construction 21, Hunter 22);
  // only the client stat id differs (enum 255: Hunter is stat 21, sprite 220). Each tile's name, level and icon agree.
  for (const [saved, name] of [[21, "Construction"], [22, "Hunter"]]) {
    const tile = tiles.find(found => found.title === name);
    assert.equal(tile.querySelector("strong").textContent, String(saved + 1), `${name}'s saved level`);
    assert.equal(tile.querySelector("img").getAttribute("src"), icons.skills[saved], `${name}'s icon`);
    assert.equal(tile.querySelector("img").getAttribute("alt"), name);
  }
  // Pin the picture: skills[22] is the Hunter paw, cache sprite 220 (enum 255 maps stat 21, Hunter, to it).
  const sha = index => require("node:crypto").createHash("sha256").update(Buffer.from(icons.skills[index].split(",")[1], "base64")).digest("hex");
  assert.equal(sha(22), "b084e49a2f2938a8a9c68baed19ffd6971fa635d7601f5b4a5a28128b7f0baaa", "skills[22] is the Hunter sprite 220");
  // The skills tab grid: Construction ends the first column, Hunter the second.
  assert.equal(tiles[7].title, "Construction");
  assert.equal(tiles[15].title, "Hunter");
});

test("the React Players tab keeps custom crowns, unknown ranks and rank-name sorting", async t => {
  const { window, container } = fixture(t, false);
  const unknown = { ...bob, id: "charlie", username: "Charlie", rankId: 999 };
  const api = async url => ({ ok: true, body: url === "/panel/skill-icons.json" ? { skills: [] } : { players: [alice, bob, unknown], ranks } });
  const mounted = window.LocalPlayers.mount(container, window.LocalPluginPanel.el, api, () => {});
  await mounted.refresh();
  await waitFor(() => container.querySelector('select[aria-label="Rank for Charlie"]')?.value === "999", "the unknown-rank picker");
  assert.equal(container.querySelector('select[aria-label="Rank for Alice"]').value, "50");
  assert.equal(container.querySelector('select[aria-label="Rank for Alice"]').disabled, true);
  const unknownPicker = container.querySelector('select[aria-label="Rank for Charlie"]');
  assert.equal(unknownPicker.value, "999");
  assert.match(unknownPicker.title, /ordinary player access/);
  assert.equal(container.querySelector("img").getAttribute("src"), "/api/sprites?id=2000000");
  assert.equal(container.querySelectorAll("img")[1].getAttribute("src"), "/panel/silver-crown.png");
  [...container.querySelectorAll("th")].find(th => th.textContent.startsWith("Rank")).click();
  const playerNames = () => [...container.querySelectorAll(".host-player-name")].map(el => el.textContent.replace(/^(Online|Offline): /, ""));
  await waitFor(() => playerNames().join(",") === "Charlie,Bob,Alice", "rank-name sorting");
  assert.deepEqual(playerNames(), ["Charlie", "Bob", "Alice"]);
});
