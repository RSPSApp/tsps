// Run after `yarn build`: node --test tests/chat-text-layout.test.cjs
//
// Issue 3976: the chatbox's line breaks and pages. Live breaks chat_left/chat_right/objectbox text
// in font 497 at 380 pixels and fills four lines a page (Plague City capture 20261110T113734-5ab63b4,
// the if_settext <br>s); a 53-character wrap split Bravek's four-line box (tick 630) into two pages.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { ChatTextLayout } = require("../dist/game/model/dialogues/ChatTextLayout");

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
});

/** Captured lines, as the client was sent them (<br> where live broke). */
const CAPTURED = [
  "I can't possibly speak to you with my head spinning like<br>this... I went a bit heavy on the drink again last night.<br>Curse my herbalist, she made the best hang over cures.<br>Darn inconvenient of her catching the plague.",
  "Really, would you? I've been working on a plan to get<br>into West Ardougne, but I'm too old and tired to carry<br>it through. But you on the other hand, you should have<br>no problem.",
  "I've tied a rope to the grill over there, will you help me<br>pull it off?",
  "I'm a friend of Jethick's, I have come to return a book<br>he borrowed.",
  "Thank you, thank you! Elena beat you back by<br>minutes. Now I said I'd give you a reward. What can<br>I give you as a reward I wonder? Here take this magic<br>scroll, I have little use for it but it may help you.",
  "You give Bravek the hangover cure. Bravek gulps down<br>the foul-looking liquid.",
];

test("lines break where live breaks them", () => {
  for (const live of CAPTURED) {
    assert.deepEqual(ChatTextLayout.wrap(live.split("<br>").join(" ")), live.split("<br>"));
  }
});

test("a four-line box is one page, a fifth line starts another", () => {
  const bravek = CAPTURED[0].split("<br>").join(" ");
  assert.equal(ChatTextLayout.pages(bravek).length, 1, "tick 630 is one box");
  assert.equal(ChatTextLayout.pages(`${bravek} ${bravek}`).length, 2);
});

test("an explicit break is kept and tags draw nothing", () => {
  assert.deepEqual(ChatTextLayout.pages("You pour water onto the soil.<br>The soil softens slightly."),
    ["You pour water onto the soil.<br>The soil softens slightly."]);
  assert.equal(ChatTextLayout.width("<col=800000>Edmond</col>"), ChatTextLayout.width("Edmond"));
});

// ClientText.ts sends these as plain characters, so the client wraps and draws those.
test("dashes, curly quotes and the ellipsis are measured and broken as the client draws them", () => {
  const typed = "Wait\u2014what\u2019s that\u2026 \u201cMovario\u2019s notes\u201d \u2013 ";
  const plain = "Wait-what's that... \"Movario's notes\" - ";
  assert.equal(ChatTextLayout.width(typed), ChatTextLayout.width(plain));
  assert.equal(ChatTextLayout.lineCount(typed.repeat(9), 380), ChatTextLayout.lineCount(plain.repeat(9), 380));
  assert.deepEqual(ChatTextLayout.colouredLines(typed.repeat(9), 300, 495), ChatTextLayout.colouredLines(plain.repeat(9), 300, 495));
  const pages = ChatTextLayout.pages(typed.repeat(9));
  assert.deepEqual(pages, ChatTextLayout.pages(plain.repeat(9)));
  assert.ok(pages.length > 1);
  for (const page of pages) assert.ok(ChatTextLayout.lineCount(page, ChatTextLayout.WIDTH) <= 4, page);
});

test("plugins get it through api.core", () => {
  const { PluginManager } = require("../dist/plugins/PluginManager");
  assert.equal(PluginManager.getCoreApi().ChatTextLayout, ChatTextLayout);
});

test("a colour open at a line break starts the next line again, as live sends it", () => {
  // Client of Kourend's possessed Veos (rsprox local 1001998 tick 2121): live opens <col=000080> on
  // each of the three lines; a page is a new chatbox, so it gets the tag too.
  const live = "<col=000080>Now, time to release this mind back to consciousness...<br><col=000080>Don't worry, I'll make sure he rewards you. After all,<br><col=000080>you've been very useful to me...";
  const text = "<col=000080>Now, time to release this mind back to consciousness... Don't worry, I'll make sure he rewards you. After all, you've been very useful to me...</col>";
  assert.deepEqual(ChatTextLayout.pages(text), [`${live.split("<br>").join(" ")}</col>`]);
  const long = `<col=000080>${"Knowledge can be a curse. ".repeat(14).trim()}</col> Plain.`;
  const pages = ChatTextLayout.pages(long);
  assert.ok(pages.length > 1);
  assert.ok(pages[1].startsWith("<col=000080>"), pages[1]);
  // Closed colours stay as written.
  assert.deepEqual(ChatTextLayout.pages("<col=0000ff>Your wish has been granted!</col><br>You have been awarded 500 Slayer experience!"),
    ["<col=0000ff>Your wish has been granted!</col><br>You have been awarded 500 Slayer experience!"]);
});
