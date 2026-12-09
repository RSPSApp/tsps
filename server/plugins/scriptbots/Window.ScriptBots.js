"use strict";

// The ScriptBots window (::sbot with nothing after it): three tabs over ScriptBots' control
// surface. Bots: every ScriptBots bot, to hold, release or log out. Scripts: deploy bots on a
// script where you stand. Services: turn the Living World (and any other service) on and off.
// Its own interface and code; the PlayerBots ::bots window is separate and unchanged.

const { FLAG_OP1, TYPE_GRAPHIC, TYPE_RECTANGLE, TYPE_TEXT, createWidgetGroup } = require("../interface/widgetGroup");

const GROUP_ID = 30126;
const MAIN_MODAL_UID = (161 << 16) | 16;
const C = {
  ROOT: 0, FRAME: 1, SEARCH_BOX: 3, SEARCH_INPUT: 4, STATUS: 5, DATA: 6, LIST_VIEW: 7, LIST_SCROLLBAR: 8,
  PANEL: 9, PANEL_TITLE: 10, PANEL_SUBTITLE: 11, PANEL_DESCRIPTION: 12, LAYOUT: 17,
  BUTTON_START: 13, // three buttons: box 13/15/18, label 14/16/19 (below)
  TAB_START: 20, TAB_LABEL_START: 30, ROW_BACKGROUND_START: 40, ROW_ICON_START: 60, ROW_LABEL_START: 80,
};
const BUTTONS = [[13, 14], [15, 16], [18, 19]];
const TABS = ["Bots", "Scripts", "Services"];
const TAB = { BOTS: 0, SCRIPTS: 1, SERVICES: 2 };
const ROW_SLOTS = 10;
const ROW_HEIGHT = 26;
const TAB_WIDTH = 132;
const TAB_STEP = 142;
const ROW_ACTIONS = ["Select"];
const uid = (component) => (GROUP_ID << 16) | component;
const TAB_UIDS = TABS.map((_, index) => uid(C.TAB_START + index));
const ROW_UIDS = [C.ROW_LABEL_START, C.ROW_BACKGROUND_START, C.ROW_ICON_START]
  .flatMap((start) => Array.from({ length: ROW_SLOTS }, (_, slot) => uid(start + slot)));
const BUTTON_UIDS = BUTTONS.flat().map(uid);

function text(x, y, width, height, overrides = {}) {
  return { type: TYPE_TEXT, rawX: x, rawY: y, rawWidth: width, rawHeight: height, width, height,
    text: "", fontId: 494, textColor: 0xe8ded0, textShadowed: true, ...overrides };
}
function box(x, y, width, height, overrides = {}) {
  return { type: TYPE_RECTANGLE, rawX: x, rawY: y, rawWidth: width, rawHeight: height, width, height,
    filled: true, color: 0x211b16, opacity: 32, mouseOverColor: 0x3a3125, ...overrides };
}

function buildInterface() {
  const { widgets, add } = createWidgetGroup(GROUP_ID);
  const root = add(C.ROOT, -1, { rawWidth: 18, rawHeight: 18, widthMode: 1, heightMode: 1, width: 494, height: 316, xPositionMode: 1, yPositionMode: 1 });
  add(C.FRAME, root, { widthMode: 1, heightMode: 1, width: 494, height: 316 });
  TABS.forEach((_, index) => {
    const x = 18 + index * TAB_STEP;
    add(C.TAB_START + index, root, box(x, 32, TAB_WIDTH, 20, { color: 0x2b241b, mouseOverColor: 0x3a3125, actions: ["Open"], flags: FLAG_OP1 }));
    add(C.TAB_LABEL_START + index, root, text(x, 32, TAB_WIDTH, 20, { textColor: 0xffd27f, xTextAlignment: 1, yTextAlignment: 1 }));
  });
  add(C.SEARCH_BOX, root, box(18, 56, 274, 20, { color: 0x2b241b, actions: ["Search"], flags: FLAG_OP1 }));
  add(C.SEARCH_INPUT, root, text(24, 56, 262, 20, { yTextAlignment: 1, actions: ["Search"], flags: FLAG_OP1 }));
  add(C.STATUS, root, text(18, 78, 274, 16, { textColor: 0xffd27f, yTextAlignment: 1 }));
  add(C.DATA, root, { type: TYPE_TEXT, hidden: true, isHidden: true });
  add(C.LAYOUT, root, { type: TYPE_TEXT, hidden: true, isHidden: true });
  const list = add(C.LIST_VIEW, root, { rawX: 18, rawY: 96, rawWidth: 258, rawHeight: 204, width: 258, height: 204, scrollWidth: 258, scrollHeight: ROW_SLOTS * ROW_HEIGHT });
  add(C.LIST_SCROLLBAR, root, { rawX: 276, rawY: 96, rawWidth: 16, rawHeight: 204, width: 16, height: 204, noClickThrough: true });
  for (let slot = 0; slot < ROW_SLOTS; slot++) {
    const y = slot * ROW_HEIGHT;
    add(C.ROW_BACKGROUND_START + slot, list, box(0, y, 256, ROW_HEIGHT - 1, { mouseOverColor: 0x3a3125, actions: ROW_ACTIONS, flags: FLAG_OP1 }));
    add(C.ROW_ICON_START + slot, list, { type: TYPE_GRAPHIC, rawX: 3, rawY: y + 1, rawWidth: 24, rawHeight: 22, width: 24, height: 22, itemQuantityMode: 0 });
    add(C.ROW_LABEL_START + slot, list, text(8, y, 246, ROW_HEIGHT - 1, { yTextAlignment: 1, actions: ROW_ACTIONS, flags: FLAG_OP1 }));
  }
  add(C.PANEL, root, box(298, 56, 178, 244));
  add(C.PANEL_TITLE, root, text(304, 62, 166, 20, { fontId: 496, textColor: 0xff981f }));
  add(C.PANEL_SUBTITLE, root, text(304, 84, 166, 16, { textColor: 0xb8ab94 }));
  add(C.PANEL_DESCRIPTION, root, text(304, 104, 166, 100, { textColor: 0xd0c6b4 }));
  BUTTONS.forEach(([button, label], index) => {
    const y = 210 + index * 30;
    add(button, root, box(304, y, 166, 24, { color: 0x3b2f20, mouseOverColor: 0x54432c, actions: ["Choose"], flags: FLAG_OP1, hidden: true, isHidden: true }));
    add(label, root, text(304, y, 166, 24, { textColor: 0xffd27f, xTextAlignment: 1, yTextAlignment: 1, actions: ["Choose"], flags: FLAG_OP1, hidden: true, isHidden: true }));
  });
  return {
    groupId: GROUP_ID, widgets,
    search: {
      inputComponent: C.SEARCH_INPUT, backgroundComponent: C.SEARCH_BOX, dataComponent: C.DATA, maxLength: 60,
      placeholder: "<col=8f7f66>Search...</col>", caret: "|", textTemplate: "%s", focusColor: 0x3a3125, blurColor: 0x2b241b,
    },
    list: {
      viewComponent: C.LIST_VIEW, scrollbarComponent: C.LIST_SCROLLBAR, slotCount: ROW_SLOTS, columns: 1, rowHeight: ROW_HEIGHT,
      backgroundStart: C.ROW_BACKGROUND_START, iconStart: C.ROW_ICON_START, labelStart: C.ROW_LABEL_START,
      itemLabel: "%name<col=9b9384>  %detail</col>", headerLabel: "<col=ff981f>%name</col>", textOnly: true, clickable: true,
    },
    status: { component: C.STATUS, matches: "Results: %total", empty: "Nothing here yet." },
    tabs: {
      components: TAB_UIDS.map((id) => id & 0xffff), labelComponents: TABS.map((_, index) => C.TAB_LABEL_START + index),
      labels: TABS, activeTemplate: "<col=ffffff>%s</col>", inactiveTemplate: "<col=ffd27f>%s</col>",
      layoutComponent: C.LAYOUT, clearQuery: true,
    },
  };
}

const INTERFACE = buildInterface();
const sessions = new WeakMap();
const brief = (value, max = 200) => (value.length <= max ? value : `${value.slice(0, max - 3).trimEnd()}...`);

/**
 * `control(action, args)` is ScriptBots' control surface (Control.actions). Each row carries the
 * panel it shows and up to three buttons: `{ label, run() -> message }`.
 */
function rowsFor(control, player) {
  const rows = [];
  const tabs = [[], [], []];
  const add = (tab, row) => {
    const id = rows.length + 1;
    rows.push({ id, ...row });
    tabs[tab].push(id);
  };
  for (const bot of control("list")) {
    const params = Object.keys(bot.script.params ?? {}).length ? ` ${JSON.stringify(bot.script.params)}` : "";
    add(TAB.BOTS, {
      name: bot.name, detail: bot.script.id, terms: `${bot.script.id} ${bot.deployedVia ?? ""}`,
      panel: {
        title: bot.name, subtitle: `${bot.script.id} · ${bot.state}`,
        description: brief(`At ${bot.at.x}, ${bot.at.y}, ${bot.at.z}. Deployed via ${bot.deployedVia ?? "?"}.${params ? ` Parameters:${params}.` : ""}${bot.lastError ? ` Last error: ${bot.lastError}` : ""}`),
      },
      buttons: [
        bot.takeover
          ? { label: "Release", run: () => (control("release", { username: bot.username }), `${bot.name} carries on with ${bot.script.id}`) }
          : { label: "Hold", run: () => (control("hold", { username: bot.username }), `${bot.name} holds still`) },
        { label: "Log out", run: () => (control("remove", { username: bot.username }), `Logged ${bot.name} out`) },
        { label: "Log all out", run: () => `Logged out ${control("removeall").removed.length} bots` },
      ],
    });
  }
  const at = player.getLocation();
  const here = { x: at.getX(), y: at.getY(), z: at.getZ() };
  for (const script of control("scripts")) {
    const params = Object.entries(script.params ?? {}).map(([name, spec]) => `${name}${spec?.default !== undefined ? `=${JSON.stringify(spec.default)}` : ""}`).join(", ");
    const deploy = (count) => ({
      label: `Deploy ${count} here`,
      run: () => `Logged in ${control("deploy", { script: script.id, count, location: here, source: "window" }).spawned.length} on ${script.id}`,
    });
    add(TAB.SCRIPTS, {
      name: script.id, detail: script.name && script.name !== script.id ? script.name : "", terms: script.description ?? "",
      panel: {
        title: script.id, subtitle: script.name ?? "Bot script",
        description: brief(`${script.description ?? ""}${params ? ` Parameters: ${params}. Change them with ::sbot params or the MCP.` : ""}`.trim() || "No parameters."),
      },
      buttons: [deploy(1), deploy(5), deploy(10)],
    });
  }
  for (const service of control("services")) {
    add(TAB.SERVICES, {
      name: service.name, detail: service.running ? "on" : "off", terms: service.id,
      panel: {
        title: service.name, subtitle: service.running ? "On" : "Off",
        description: brief(`${service.summary || service.description}${service.command ? ` More with ::${service.command}.` : ""}`),
      },
      buttons: [
        service.running
          ? { label: "Turn off", run: () => `${control("service", { id: service.id, op: "stop" }).name} off` }
          : { label: "Turn on", run: () => `${control("service", { id: service.id, op: "start" }).name} on` },
      ],
    });
  }
  return { rows, tabs };
}

function sendString(player, value, component) {
  player.getPacketSender().sendString(String(value ?? ""), uid(component));
}

function showPanel(player, row) {
  sendString(player, row?.panel.title ?? "ScriptBots", C.PANEL_TITLE);
  sendString(player, row?.panel.subtitle ?? "Bots that play through client clicks", C.PANEL_SUBTITLE);
  sendString(player, row?.panel.description ?? "Choose a bot, a script or a service.", C.PANEL_DESCRIPTION);
  BUTTONS.forEach(([button, label], index) => {
    const action = row?.buttons[index];
    sendString(player, action?.label ?? "", label);
    for (const component of [button, label]) player.getPacketSender().sendInterfaceDisplayState?.(uid(component), !action);
  });
}

function render(player, state) {
  const { rows, tabs } = rowsFor(state.control, player);
  state.rows = new Map(rows.map((row) => [row.id, row]));
  state.tabs = tabs;
  if (state.selected) state.selected = rows.find((row) => row.panel.title === state.selected.panel.title && tabs[state.tab].includes(row.id)) ?? null;
  sendString(player, JSON.stringify(rows.map(({ id, name, detail, terms }) => ({ id, name, detail, terms }))), C.DATA);
  sendString(player, JSON.stringify({ active: state.tab, tabs }), C.LAYOUT);
  showPanel(player, state.selected);
}

function open(player, control, tab = TAB.BOTS) {
  const state = { control, tab, selected: null };
  sessions.set(player, state);
  player.setInterfaceId(GROUP_ID);
  player.getPacketSender().sendSubInterface(MAIN_MODAL_UID, GROUP_ID, 0, {
    postScripts: [{ scriptId: 227, args: [uid(C.FRAME), "ScriptBots"] }],
  });
  render(player, state);
  sendString(player, "", C.SEARCH_INPUT);
  return true;
}

const sessionOf = (player) => (player.getInterfaceId?.() === GROUP_ID ? sessions.get(player) : null);

function clickTab({ player, buttonId }) {
  const state = sessionOf(player);
  const index = TAB_UIDS.indexOf(buttonId);
  if (!state || index < 0) return false;
  state.tab = index;
  state.selected = null;
  sendString(player, "", C.SEARCH_INPUT);
  showPanel(player, null);
  return true;
}

function clickRow({ player, slot }) {
  const state = sessionOf(player);
  if (!state) return false;
  const row = state.rows.get(slot | 0);
  state.selected = row && state.tabs[state.tab].includes(row.id) ? row : state.selected;
  showPanel(player, state.selected);
  return true;
}

function clickButton({ player, buttonId }) {
  const state = sessionOf(player);
  if (!state) return false;
  const index = BUTTONS.findIndex((pair) => pair.some((component) => uid(component) === buttonId));
  const action = state.selected?.buttons[index];
  if (!action) return true;
  try {
    player.sendMessage(String(action.run()).slice(0, 240));
  } catch (error) {
    player.sendMessage(String(error.message).slice(0, 240));
  }
  render(player, state);
  return true;
}

/** Registers the window and its clicks; `control` is ScriptBots' control surface. */
function registerWindow(api, control) {
  if (typeof api.registerCustomInterface !== "function") return null; // a test's plugin API
  api.registerCustomInterface(INTERFACE);
  api.onInterfaceActionButton(TAB_UIDS, clickTab);
  api.onInterfaceActionButton(ROW_UIDS, clickRow);
  api.onInterfaceActionButton(BUTTON_UIDS, clickButton);
  return (player, tab) => open(player, control, tab);
}

module.exports = { registerWindow, rowsFor, open, clickTab, clickRow, clickButton, GROUP_ID, TAB, TAB_UIDS, BUTTONS, uid, C, INTERFACE };
