// Run from server/: node --test tests/player-sdk-spellbook.test.cjs
// The player's spellbook by name, all four of them, as the client was last told of it (varbit 4070: 0 to 3).
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { scenario } = require("./helpers/scenario.cjs");
const { MagicSpellbook } = require("../dist/game/model/MagicSpellbook");
const { World } = require("../dist/game/World");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { BotPlayerSession } = require("../dist/net/BotPlayerSession");
const View = require("../plugins/player-sdk/client/mirror/ClientView.PlayerSdk");

const NAMES = ["normal", "ancient", "lunar", "arceuus"];

test("read.spellbook names the book the client was sent, and the one a player had before anything was recorded", async (t) => {
  const bot = await scenario(t, { at: [3222, 3218, 0] });
  const { read } = bot.sdk.client, me = read.self();
  const named = NAMES.map((_, value) => { bot.player.getPacketSender().sendVarbit(4070, value); return read.spellbook(me); });
  assert.deepEqual(named, NAMES);
  const books = [MagicSpellbook.NORMAL, MagicSpellbook.ANCIENT, MagicSpellbook.LUNAR, MagicSpellbook.ARCEUUS];
  const held = books.map((book) => { const player = new Player(new BotPlayerSession()); player.setSpellbook(book); return View.track(player, World).widgets.vars.varbits[4070]; });
  assert.deepEqual(held, [0, 1, 2, 3]);
});
