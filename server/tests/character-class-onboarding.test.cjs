const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");
require("ts-node/register/transpile-only");
const { Accounts } = require("../src/main/typescript/elvarg/game/entity/impl/player/Accounts");
const attach = require("../plugins/accounts/classes/Onboarding.CharacterClasses");
const Layout = require("../plugins/accounts/classes/Layout.CharacterClasses");
const { CLASS_ATTRIBUTE } = require("../plugins/accounts/classes/Catalog.CharacterClasses");

const flush = () => new Promise((resolve) => setImmediate(resolve));
const NATIVE_CLIENT = "native-client";

function player(interfaceId = -1) {
  const attributes = new Map();
  const strings = new Map();
  const hidden = new Map();
  const scripts = [];
  let chatbox = -1;
  let chatboxOwner;
  let pendingOwner;
  let prompt;
  let statement;
  let statementIndex;
  const sender = {
    sendSubInterface(_target, group, _type, options) {
      assert.equal(group, Layout.GROUP_ID);
      assert.deepEqual(options.postScripts, [Layout.MAIN_MODAL_EXPANSION]);
    },
    sendInterfaceScript(id, args) { scripts.push({ id, args }); },
    sendString(value, id) { strings.set(id, value); },
    sendInterfaceColour() {},
    sendInterfaceDisplayState(id, hide) { hidden.set(id, hide); },
    sendInterfaceRemoval() { interfaceId = -1; },
    getChatboxGroupId: () => chatbox,
    getChatboxOwner: () => chatboxOwner,
    isChatboxInterface: (group) => chatbox === group,
    withChatboxOwner(owner, open) {
      pendingOwner = owner;
      open();
      pendingOwner = undefined;
    },
    closeChatboxFor(owner) {
      if (owner !== chatboxOwner) return;
      chatbox = -1;
      chatboxOwner = undefined;
      prompt = undefined;
      statement = undefined;
    },
  };
  return {
    strings,
    hidden,
    scripts,
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    isRegistered: () => true,
    getInterfaceId: () => interfaceId,
    setInterfaceId: (value) => { interfaceId = value; },
    getPacketSender: () => sender,
    getDialogueManager: () => ({
      startDialogues(chain, owner) {
        statement = chain.entries;
        statementIndex = 0;
        chatbox = 229;
        chatboxOwner = owner;
      },
    }),
    prompt: () => prompt,
    showPrompt(title, pairs) {
      assert.ok(pairs.length <= 10, "the cache only supports five options");
      prompt = { title, pairs };
      chatbox = 219;
      chatboxOwner = pendingOwner;
    },
    statement: () => statement[statementIndex].text,
    continueStatement: () => statement[++statementIndex].action?.execute(),
    sendMessage() {},
  };
}

test("class selection resumes after restart and account characters inherit the confirmed choice", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tsps-class-onboarding-"));
  const accountFile = path.join(dir, "accounts.json");
  const oldAccountFile = process.env.TSPS_ACCOUNTS_FILE;
  process.env.TSPS_ACCOUNTS_FILE = accountFile;
  Accounts.reset();
  t.after(() => {
    Accounts.reset();
    if (oldAccountFile === undefined) delete process.env.TSPS_ACCOUNTS_FILE;
    else process.env.TSPS_ACCOUNTS_FILE = oldAccountFile;
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const events = new Map();
  let login;
  let disconnect;
  let click;
  let flushed = false;
  const emit = (name, event) => events.get(name)?.(event);
  attach({
    core: {
      Accounts,
      NATIVE_CLIENT_ATTRIBUTE: NATIVE_CLIENT,
      GameConstants: { PLAYER_PERSISTENCE: {
        requestSave() { flushed = false; },
        async flush() {
          await flush();
          flushed = true;
        },
      } },
      DialogueChainBuilder: class {
        add(...entries) { this.entries = entries; return this; }
      },
      StatementDialogue: class {
        constructor(_index, text) { this.text = text; }
      },
      ActionDialogue: class {
        constructor(_index, action) { this.action = action; }
      },
    },
    persistAttribute() {},
    registerCustomInterface(definition) {
      const ids = definition.widgets.map(({ fileId }) => fileId);
      assert.equal(new Set(ids).size, ids.length);
    },
    onInterfaceActionButton(_ids, handler) { click = handler; },
    onPlayerLogin(handler) { login = handler; },
    onPlayerLogout() {},
    onPlayerDisconnect(handler) { disconnect = handler; },
    onCustomEvent(name, handler) { events.set(name, handler); },
    emitCustomEvent: emit,
    onCommand() {},
    log() {},
    sendMultiChatboxPrompt(player, title, ...pairs) { player.showPrompt(title, pairs); },
  });

  const accountName = "New Class";
  const original = player(679);
  login({ player: original, accountName, isNewLoginAccount: true, profile: "main" });
  await flush();
  assert.equal(original.getInterfaceId(), 679, "the appearance designer goes first");
  const walk = { player: original, handled: false };
  emit("player:world-input", walk);
  assert.equal(walk.handled, true);
  const keyboard = { player: original, packet: { active: true } };
  emit("player:before-movement-input", keyboard);
  assert.equal(keyboard.packet.active, false);
  original.setInterfaceId(-1);
  emit("interface:closed", { player: original });
  await flush();
  assert.equal(original.getInterfaceId(), Layout.GROUP_ID);
  disconnect({ player: original });
  Accounts.reset();

  const resumed = player();
  login({ player: resumed, accountName, isNewLoginAccount: false, profile: "main" });
  await flush();
  assert.equal(resumed.getInterfaceId(), Layout.GROUP_ID, "a pending existing save gets the picker back");
  resumed.setInterfaceId(-1);
  emit("interface:closed", { player: resumed, interfaceId: Layout.GROUP_ID });
  await flush();
  assert.equal(resumed.getInterfaceId(), Layout.GROUP_ID, "closing the Web picker reopens required onboarding");
  assert.deepEqual(resumed.scripts.map(({ args }) => args), [Layout.MAIN_MODAL_EXPANSION.args, Layout.MAIN_MODAL_EXPANSION.args],
    "an Esc reopen retains the expanded mount");
  const { adventurer, groups: [combat, skiller] } = Layout;
  assert.deepEqual(Layout.groups.map(({ name }) => name), ["Combat", "Skiller"]);
  const [first, second] = combat.rows;
  const press = (buttonId, opId = 1) => click({ player: resumed, buttonId, opId });
  assert.equal(resumed.hidden.get(Layout.uid(combat.view)), false, "the Combat tab opens first");
  assert.equal(resumed.hidden.get(Layout.uid(Layout.C.REVIEW)), true, "a class still needs an explicit selection");
  press(skiller.rows.at(-1).button);
  assert.equal(resumed.strings.get(Layout.uid(Layout.C.DETAIL_NAME)), "Class details", "off-tab clicks cannot select a class");
  for (const group of Layout.groups) {
    press(group.tab);
    assert.equal(resumed.hidden.get(Layout.uid(group.view)), false);
    for (const row of group.rows) {
      press(row.button);
      assert.equal(resumed.strings.get(Layout.uid(Layout.C.DETAIL_NAME)), row.entry.name);
      assert.equal(resumed.strings.get(Layout.uid(Layout.C.EXPERIENCE)), row.entry.experience.join("<br>"));
      assert.equal(resumed.strings.get(Layout.uid(Layout.C.PERKS)), row.entry.gameplay.join("<br>"));
    }
  }
  press(adventurer.button);
  assert.equal(resumed.strings.get(Layout.uid(Layout.C.DETAIL_NAME)), "Adventurer");
  assert.equal(resumed.strings.get(Layout.uid(Layout.C.DESCRIPTION)), "Standard XP rates and gameplay.");
  assert.equal(resumed.hidden.get(Layout.uid(Layout.C.DESCRIPTION)), false);
  for (const label of [Layout.C.EXPERIENCE_LABEL, Layout.C.PERKS_LABEL]) {
    assert.equal(resumed.hidden.get(Layout.uid(label)), true, "Adventurer has no perk headings");
  }
  for (const body of [Layout.C.EXPERIENCE, Layout.C.PERKS]) {
    assert.equal(resumed.strings.get(Layout.uid(body)), "", "details from the previous class are cleared");
  }
  press(combat.tab);
  assert.equal(resumed.hidden.get(Layout.uid(skiller.view)), true);
  press(Layout.confirmButton);
  press(first.button);
  press(Layout.confirmButton);
  assert.equal(resumed.getAttribute(CLASS_ATTRIBUTE), undefined, "a class needs review and confirmation");
  press(Layout.reviewButton);
  press(skiller.tab);
  assert.equal(resumed.hidden.get(Layout.uid(combat.view)), false, "tabs cannot change the reviewed choice");
  press(second.button);
  press(Layout.confirmButton, 2);
  assert.equal(resumed.getAttribute(CLASS_ATTRIBUTE), undefined, "only the confirm button's first op applies");

  fs.mkdirSync(`${accountFile}.tmp`);
  press(Layout.confirmButton);
  resumed.setInterfaceId(-1);
  emit("interface:closed", { player: resumed, interfaceId: Layout.GROUP_ID });
  await flush();
  assert.equal(resumed.getInterfaceId(), Layout.GROUP_ID, "a failed account write reopens a dismissed picker");
  assert.equal(resumed.strings.get(Layout.uid(Layout.C.STATUS)), "Your choice could not be saved. Try confirming again.");
  assert.equal(resumed.getAttribute(CLASS_ATTRIBUTE), undefined, "perks wait until the write succeeds");
  fs.rmdirSync(`${accountFile}.tmp`);
  press(Layout.confirmButton);
  assert.equal(Accounts.getAttribute(accountName, CLASS_ATTRIBUTE), "pending", "the class waits for the credential save");
  await flush();
  assert.equal(flushed, true);
  assert.equal(resumed.getInterfaceId(), -1);
  assert.deepEqual(resumed.scripts.at(-1), { id: Layout.MAIN_MODAL_EXPANSION.scriptId, args: [-1, -1] },
    "confirming restores the normal mount before the next onboarding modal");
  assert.equal(resumed.getAttribute(CLASS_ATTRIBUTE), first.entry.id, "a hidden row click cannot replace the reviewed class");
  press(second.button);
  press(Layout.reviewButton);
  press(Layout.confirmButton);
  assert.equal(Accounts.getAttribute(accountName, CLASS_ATTRIBUTE), first.entry.id);
  assert.equal(Accounts.compareAndSetAttribute(accountName, CLASS_ATTRIBUTE, "pending", second.entry.id), false);

  Accounts.reset();
  const alternate = player();
  login({ player: alternate, accountName, isNewLoginAccount: false, profile: "main" });
  assert.equal(alternate.getAttribute(CLASS_ATTRIBUTE), first.entry.id);
  assert.equal(alternate.getInterfaceId(), -1);

  const standardAccountName = "Standard Class";
  const standard = player();
  login({ player: standard, accountName: standardAccountName, isNewLoginAccount: true, profile: "main" });
  await flush();
  const standardPress = (buttonId) => click({ player: standard, buttonId, opId: 1 });
  standardPress(adventurer.button);
  standardPress(Layout.reviewButton);
  assert.equal(Accounts.getAttribute(standardAccountName, CLASS_ATTRIBUTE), "pending");
  standardPress(Layout.confirmButton);
  await flush();
  assert.equal(standard.getAttribute(CLASS_ATTRIBUTE), "adventurer");
  assert.equal(standard.getInterfaceId(), -1);
  Accounts.reset();
  const standardRelog = player();
  login({ player: standardRelog, accountName: standardAccountName, isNewLoginAccount: false, profile: "main" });
  assert.equal(standardRelog.getAttribute(CLASS_ATTRIBUTE), "adventurer", "the neutral choice is saved as a class");
  assert.equal(standardRelog.getInterfaceId(), -1);

  const competitive = player();
  login({ player: competitive, accountName, isNewLoginAccount: false, profile: "league" });
  assert.equal(competitive.getAttribute(CLASS_ATTRIBUTE), undefined);
  assert.equal(competitive.getInterfaceId(), -1);

  const seasonalName = "Seasonal";
  const seasonal = player();
  login({ player: seasonal, accountName: seasonalName, isNewLoginAccount: true, profile: "league" });
  assert.equal(seasonal.getInterfaceId(), -1);
  assert.equal(Accounts.getAttribute(seasonalName, CLASS_ATTRIBUTE), "pending");
  const main = player();
  login({ player: main, accountName: seasonalName, isNewLoginAccount: false, profile: "main" });
  await flush();
  assert.equal(main.getInterfaceId(), Layout.GROUP_ID);
  emit("account:skip-onboarding", { player: main });
  assert.equal(main.getInterfaceId(), -1);
  assert.equal(Accounts.getAttribute(seasonalName, CLASS_ATTRIBUTE), "pending");

  Accounts.ensure("Legacy Player");
  const legacy = player();
  login({ player: legacy, accountName: "Legacy Player", isNewLoginAccount: false, profile: "main" });
  await flush();
  assert.equal(legacy.getInterfaceId(), -1);
  assert.equal(legacy.getAttribute(CLASS_ATTRIBUTE), undefined);

  const nativeName = "Native Class";
  const native = player();
  native.setAttribute(NATIVE_CLIENT, true);
  login({ player: native, accountName: nativeName, isNewLoginAccount: true, profile: "main" });
  await flush();
  assert.equal(native.getInterfaceId(), -1, "native clients use cache chatbox groups");
  assert.deepEqual(native.scripts, [], "the native dialog has no main-modal expansion");
  assert.equal(native.prompt().title, "Choose your class");
  const nativeSender = native.getPacketSender();
  function nativeClose() {
    const interfaceId = nativeSender.getChatboxGroupId();
    nativeSender.closeChatboxFor(nativeSender.getChatboxOwner());
    emit("interface:closed", { player: native, interfaceId });
  }
  function nativeOptions() {
    return native.prompt().pairs.filter((_value, index) => index % 2 === 0);
  }
  function nativeChoose(option) {
    const index = typeof option === "number" ? option : nativeOptions().indexOf(option);
    const callback = native.prompt().pairs[index * 2 + 1];
    assert.equal(typeof callback, "function", `native option ${option} is available`);
    nativeClose();
    callback();
  }
  nativeClose();
  await flush();
  assert.equal(native.prompt().title, "Choose your class", "closing the chatbox reopens required onboarding");
  assert.deepEqual(nativeOptions(), ["Adventurer", "Combat classes", "Skiller classes"]);
  nativeChoose("Adventurer");
  assert.ok(native.statement().includes("Standard XP rates and gameplay."));
  native.continueStatement();
  assert.equal(native.prompt().title, "Lock in Adventurer permanently?", "Adventurer has one review page");
  nativeChoose("Keep browsing");
  assert.equal(native.prompt().title, "Choose your class");
  let nativeChoice;
  for (const group of Layout.groups) {
    nativeChoose(`${group.name} classes`);
    const classNames = new Set(group.rows.map(({ entry }) => entry.name));
    const seen = [];
    for (;;) {
      const options = nativeOptions();
      seen.push(...options.filter((option) => classNames.has(option)));
      if (!options.includes("Next page")) break;
      nativeChoose("Next page");
    }
    assert.deepEqual(seen, [...classNames], "every class appears on a native page");
    if (group !== skiller) nativeChoose(nativeOptions().includes("Back") ? "Back" : "Back to categories");
    else nativeChoice = group.rows.at(-1).entry;
  }
  const lastPage = native.prompt().title;
  nativeChoose("Previous page");
  assert.notEqual(native.prompt().title, lastPage);
  nativeChoose("Next page");
  nativeChoose(nativeChoice.name);
  assert.ok(nativeChoice.experience.every((perk) => native.statement().includes(perk)), "the native review shows both XP modifiers");
  native.continueStatement();
  assert.ok(nativeChoice.gameplay.every((perk) => native.statement().includes(perk)), "the native review shows both gameplay interactions");
  native.continueStatement();
  assert.equal(native.prompt().title, `Lock in ${nativeChoice.name} permanently?`);
  nativeChoose("Keep browsing");
  assert.equal(native.prompt().title, lastPage, "review returns to the same page");
  assert.equal(Accounts.getAttribute(nativeName, CLASS_ATTRIBUTE), "pending", "browsing does not confirm a native choice");
  nativeChoose(nativeChoice.name);
  native.continueStatement();
  native.continueStatement();
  nativeChoose(`Choose ${nativeChoice.name}`);
  await flush();
  assert.equal(Accounts.getAttribute(nativeName, CLASS_ATTRIBUTE), nativeChoice.id);
  assert.equal(native.getAttribute(CLASS_ATTRIBUTE), nativeChoice.id);
  assert.equal(nativeSender.getChatboxGroupId(), -1);

  const hostMode = ["BROWSER_HOST", "BROWSER_HOST_ACCOUNT_PERSISTENCE"];
  const previous = hostMode.map((key) => process.env[key]);
  t.after(() => hostMode.forEach((key, index) => {
    if (previous[index] === undefined) delete process.env[key];
    else process.env[key] = previous[index];
  }));
  process.env.BROWSER_HOST = "1";
  delete process.env.BROWSER_HOST_ACCOUNT_PERSISTENCE;
  const browser = player();
  login({ player: browser, accountName: "Browser User", isNewLoginAccount: true, profile: "main" });
  await flush();
  assert.equal(browser.getInterfaceId(), -1);
  assert.equal(Accounts.getAttribute("Browser User", CLASS_ATTRIBUTE), undefined, "hosts without account checkpoints don't offer a class");
});
