"use strict";

// The ::bots window's layout: one custom IF3 group in the stock Settings style (group 134,
// "Language B" of the custom interface guide): bare stone inside the steelborder frame (CS2 227),
// CS2 715 hairline wells, black bands at 200/220, riveted stone buttons (CS2 134: 297 + 913..920),
// the Settings checkboxes (2849/2850), the star (3222) and the rev-242 fonts 494/495/496. It uses
// the expanded main modal (script 917 [-1, -3]): 700x444 when the client has room for it.
//
//   +--------------------------------------------------------------------------+
//   | Bots                                                                   X |
//   | [Bot plans][Running]             | Skilling                                 |
//   | [ Search...            ] | Cut oak trees and bank them (2 lines)         |
//   | +--------------------+   | +-------------------------------------------+ |
//   | | FAVOURITES         |   | | Run on                           New bots | |
//   | | * Skilling   skil..|   | | How many                                1 | |
//   | | SKILLING           |   | | Routine                         oak trees | |
//   | |   Gather     gath..|   | | Bank when full                        [x] | |
//   | +--------------------+   | +-------------------------------------------+ |
//   | status line                                                              |
//   | [Run][Stop][Star][Save][Save as][Rename][Delete]                          |
//   +--------------------------------------------------------------------------+
//
// Two tabs: Bot plans and Running (every run of a plan, waiting ones too, with Stop and
// Stop all). Each has a searchable list (plans in sections, favourites first, then their categories)
// and an inspector whose rows are what you set before a button acts. Everything that changes is text (sendString) or a pre-built variant shown or hidden
// (sendInterfaceDisplayState): no sprite or colour changes at runtime.

const { FLAG_OP1, TYPE_GRAPHIC, TYPE_RECTANGLE, TYPE_TEXT, createWidgetGroup } = require("../../interface/widgetGroup");

const FLAG_OP2 = 1 << 2;

const GROUP_ID = 30127;
const MAIN_MODAL_UID = (161 << 16) | 16;
const FRAME_SCRIPT = 227;

// The expanded main modal (script 917 [-1, -3]) like the Bestiary and the admin panel: the window is
// this big when the client has room for it, and the root never grows past it.
const PANEL = { width: 700, height: 444 };

// Stock colours and fonts (custom interface guide, Language B).
const C = Object.freeze({
  LINE_OUTER: 0x0e0e0c, LINE_INNER: 0x474745, BAND: 0x000000,
  WHITE: 0xffffff, ORANGE: 0xff981f, DESC: 0x9f9f9f,
});
const FONT = Object.freeze({ SMALL: 494, BODY: 495, BOLD: 496 });
const SPRITE = Object.freeze({
  STONE: 297,
  RIVET: { TL: 913, TR: 914, BL: 915, BR: 916, L: 917, T: 918, R: 919, B: 920 },
  CHECK_OFF: 2849, CHECK_ON: 2850, STAR: 3222,
});

const TABS = Object.freeze(["Bot plans", "Running"]);
const TAB = Object.freeze({ PLANS: 0, RUNNING: 1 });

// Geometry inside the panel. Content clears the frame's title bar (y 39) and border.
const TAB_BOX = { x: 12, y: 42, width: 150, height: 26, step: 154 };
const SEARCH = { x: 12, y: 74, width: 300, height: 22 };
// Whole rows only: the view is a multiple of the row height.
const ROW = { height: 22, slots: 64, visible: 12, labelX: 20, labelWidth: 160, detailX: 184, detailWidth: 90 };
const LIST = { x: 12, width: 300, wellY: 102 };
LIST.view = { x: LIST.x + 2, y: LIST.wellY + 2, width: 280, height: ROW.height * ROW.visible };
LIST.scrollbar = { x: LIST.view.x + LIST.view.width, y: LIST.view.y, width: 16, height: LIST.view.height };
LIST.wellHeight = LIST.view.height + 4;
const INSPECT = { x: 324, y: 42, width: 364 };
INSPECT.wellY = LIST.wellY;
INSPECT.view = { x: INSPECT.x + 2, y: INSPECT.wellY + 2, width: 344, height: LIST.view.height };
INSPECT.scrollbar = { x: INSPECT.view.x + INSPECT.view.width, y: INSPECT.view.y, width: 16, height: INSPECT.view.height };
INSPECT.wellHeight = INSPECT.view.height + 4;
// The description under the title: three lines fit above the well, never more (the window cuts it).
INSPECT.subtitle = { y: INSPECT.y + 19, height: 39, lines: 3, lineHeight: 13 };
// Enough fields for a plan with several rows, each with its script's parameters (the view scrolls).
const FIELD = { height: 22, slots: 48, labelWidth: 150, valueX: 154, valueWidth: 184 };
const STATUS = { x: 12, y: LIST.wellY + LIST.wellHeight + 6, width: PANEL.width - 24, height: 16 };
const FOOTER = { y: STATUS.y + 22, height: 34 };
const BUTTONS = Object.freeze(Array.from({ length: 7 }, (_, index) => ({ x: 12 + index * 98, width: 92 })));

// Each tab's footer buttons (slot -> label variants); a slot with two variants shows one of them.
const PAGE_BUTTONS = Object.freeze({
  [TAB.PLANS]: [["Run"], ["Stop"], ["Star", "Unstar"], ["Save"], ["Save as"], ["Rename"], ["Delete"]],
  [TAB.RUNNING]: [["Stop"], ["Stop all", "Sure?"], ["Reload"], [], [], [], []],
});

// Component ids, ascending in painter order (backgrounds, then text, then what sits on top).
const COMPONENT = (() => {
  let next = 0;
  const one = () => next++;
  const many = (count) => {
    const start = next;
    next += count;
    return Array.from({ length: count }, (_, index) => start + index);
  };
  const ids = {
    ROOT: one(), PANEL: one(), FRAME: one(),
    // Tabs: riveted buttons (9 pieces each), the pressed band of the active one, idle and active labels.
    TAB_PIECES: TABS.map(() => many(9)),
    TAB_ACTIVE_BAND: many(TABS.length),
    TAB_LABEL: many(TABS.length),
    TAB_LABEL_ACTIVE: many(TABS.length),
    // The search box above the list.
    SEARCH_WELL: many(2), SEARCH_TEXT: one(), SEARCH_REQUEST: one(), SEARCH_RESPONSE: one(), SEARCH_SESSION: one(),
    // The list.
    LIST_WELL: many(2), LIST_VIEW: one(), LIST_SCROLLBAR: one(), LIST_HEIGHT: one(),
    ROW_BAND: many(ROW.slots), ROW_SELECTED: many(ROW.slots), ROW_HEADER: many(ROW.slots), ROW_STAR: many(ROW.slots),
    ROW_LABEL: many(ROW.slots), ROW_DETAIL: many(ROW.slots),
    // The inspector.
    TITLE: one(), SUBTITLE: one(), INSPECT_WELL: many(2), INSPECT_VIEW: one(), INSPECT_SCROLLBAR: one(), INSPECT_HEIGHT: one(),
    FIELD_BAND: many(FIELD.slots), FIELD_CHECK_OFF: many(FIELD.slots), FIELD_CHECK_ON: many(FIELD.slots),
    FIELD_LABEL: many(FIELD.slots), FIELD_VALUE: many(FIELD.slots),
    // The footer: the status line, riveted buttons and every tab's labels on them.
    STATUS: one(),
    BUTTON_PIECES: BUTTONS.map(() => many(9)),
  };
  ids.BUTTON_LABEL = {};
  for (const [page, slots] of Object.entries(PAGE_BUTTONS)) {
    ids.BUTTON_LABEL[page] = slots.map((variants) => variants.map(() => one()));
  }
  ids.LAST = next - 1;
  return Object.freeze(ids);
})();

const uid = (component) => (GROUP_ID << 16) | component;

/** Rev-242 bitmap font advances (ASCII 32..126), from the custom interface guide. */
const ADVANCES = Object.freeze({
  494: [3,3,5,13,8,11,11,4,4,4,9,7,4,6,3,6,8,6,8,7,7,7,8,7,8,8,3,4,6,8,6,8,13,8,7,7,7,6,6,8,7,3,7,7,6,9,8,8,7,8,7,7,5,8,7,9,7,7,7,5,6,5,8,9,4,7,7,6,7,7,6,7,7,3,6,6,3,9,7,7,7,7,5,7,5,7,7,7,7,7,7,5,3,5,11],
  495: [3,3,5,13,8,11,11,4,4,4,9,7,4,6,3,6,8,6,8,7,7,7,8,7,8,8,3,4,6,8,6,8,13,8,7,7,7,6,6,8,7,3,7,7,6,9,8,8,7,8,7,7,5,8,7,9,7,7,7,5,6,5,8,9,4,7,7,6,7,7,6,7,7,3,6,6,3,9,7,7,7,7,5,7,5,7,7,7,7,7,7,5,3,5,11],
  496: [4,4,7,14,9,12,12,4,5,5,10,8,4,8,4,7,9,7,9,8,8,8,9,7,9,9,4,5,7,9,7,9,14,9,8,8,8,7,7,9,8,4,8,8,7,10,9,9,8,9,8,8,6,9,8,10,8,8,8,6,7,6,9,10,5,8,8,7,8,8,7,8,8,4,7,7,4,10,8,8,8,8,6,8,6,8,8,9,8,8,8,6,4,6,12],
});
const plain = (text) => String(text ?? "").replace(/<[^>]*>/g, "");
const textWidth = (fontId, text) => [...plain(text)].reduce((width, ch) => width + (ADVANCES[fontId][ch.charCodeAt(0) - 32] ?? 0), 0);

/**
 * `text` with its tags removed, cut to fit `width` in `fontId`, with "..." when it had to be cut. Plan and run names
 * are typed by the admin, so a `<col>`/`<img>`/`<br>` in one is dropped instead of recolouring the text, drawing an icon
 * or breaking the line.
 */
function fit(fontId, text, width) {
  const value = plain(text);
  if (textWidth(fontId, value) <= width) return value;
  let cut = value;
  while (cut.length && textWidth(fontId, `${cut}...`) > width) cut = cut.slice(0, -1);
  return `${cut.trimEnd()}...`;
}

/** `text` without tags, cut to at most `lines` lines of `width` in `fontId` (the client wraps at spaces), "..." when cut. */
function clampLines(fontId, text, width, lines) {
  const value = plain(text);
  if (lineCount(fontId, value, width) <= lines) return value;
  const words = value.split(" ");
  while (words.length > 1 && lineCount(fontId, `${words.join(" ")}...`, width) > lines) words.pop();
  return `${words.join(" ").replace(/[,.;:\s]+$/, "")}...`;
}

function lineCount(fontId, text, width) {
  const space = textWidth(fontId, " ");
  let lines = 1;
  let used = 0;
  for (const word of plain(text).split(" ")) {
    const wordWidth = textWidth(fontId, word);
    if (used > 0 && used + space + wordWidth > width) {
      lines++;
      used = wordWidth;
    } else used += (used > 0 ? space : 0) + wordWidth;
  }
  return lines;
}

const hidden = { hidden: true, isHidden: true };

function rect(x, y, width, height, overrides = {}) {
  return { type: TYPE_RECTANGLE, rawX: x, rawY: y, rawWidth: width, rawHeight: height, width, height, filled: true, color: C.BAND, ...overrides };
}
function sprite(x, y, width, height, spriteId, overrides = {}) {
  return { type: TYPE_GRAPHIC, rawX: x, rawY: y, rawWidth: width, rawHeight: height, width, height, spriteId, ...overrides };
}
function text(x, y, width, height, overrides = {}) {
  return {
    type: TYPE_TEXT, rawX: x, rawY: y, rawWidth: width, rawHeight: height, width, height,
    text: "", fontId: FONT.BODY, textColor: C.ORANGE, textShadowed: true, yTextAlignment: 1, ...overrides,
  };
}

/** CS2 715 hairline: the 2px well border (two unfilled rectangles). */
function hairline(add, parent, [outer, inner], x, y, width, height) {
  add(outer, parent, rect(x, y, width, height, { filled: false, color: C.LINE_OUTER }));
  add(inner, parent, rect(x + 1, y + 1, width - 2, height - 2, { filled: false, color: C.LINE_INNER }));
}

/** CS2 134 riveted stone button: tiled 297 face, 9x9 corners at native size, tiled edges. */
function rivetButton(add, parent, pieces, x, y, width, height) {
  const c = 9;
  const tiled = { spriteTiling: true };
  const [face, tl, tr, bl, br, left, top, right, bottom] = pieces;
  add(face, parent, sprite(x + 1, y + 1, width - 2, height - 2, SPRITE.STONE, tiled));
  add(tl, parent, sprite(x, y, c, c, SPRITE.RIVET.TL));
  add(tr, parent, sprite(x + width - c, y, c, c, SPRITE.RIVET.TR));
  add(bl, parent, sprite(x, y + height - c, c, c, SPRITE.RIVET.BL));
  add(br, parent, sprite(x + width - c, y + height - c, c, c, SPRITE.RIVET.BR));
  add(left, parent, sprite(x, y + c, c, height - c * 2, SPRITE.RIVET.L, tiled));
  add(top, parent, sprite(x + c, y, width - c * 2, c, SPRITE.RIVET.T, tiled));
  add(right, parent, sprite(x + width - c, y + c, c, height - c * 2, SPRITE.RIVET.R, tiled));
  add(bottom, parent, sprite(x + c, y + height - c, width - c * 2, c, SPRITE.RIVET.B, tiled));
}

function buildInterface() {
  const { widgets, add } = createWidgetGroup(GROUP_ID);
  const K = COMPONENT;
  // The expanded modal's root, as the Bestiary has it: the modal minus its border, never bigger than the design.
  const root = add(K.ROOT, -1, {
    rawWidth: 18, rawHeight: 18, widthMode: 1, heightMode: 1, width: PANEL.width, height: PANEL.height,
    maxWidth: PANEL.width, maxHeight: PANEL.height, xPositionMode: 1, yPositionMode: 1, noClickThrough: true, suppressHoverText: true,
  });
  const panel = add(K.PANEL, root, {
    rawWidth: PANEL.width, rawHeight: PANEL.height, width: PANEL.width, height: PANEL.height, noClickThrough: true,
  });
  add(K.FRAME, panel, { rawWidth: PANEL.width, rawHeight: PANEL.height, width: PANEL.width, height: PANEL.height });

  // Tabs, side by side above the list.
  TABS.forEach((name, index) => {
    rivetButton(add, panel, K.TAB_PIECES[index], TAB_BOX.x + index * TAB_BOX.step, TAB_BOX.y, TAB_BOX.width, TAB_BOX.height);
  });
  TABS.forEach((_, index) => {
    add(K.TAB_ACTIVE_BAND[index], panel, rect(TAB_BOX.x + index * TAB_BOX.step + 3, TAB_BOX.y + 3, TAB_BOX.width - 6, TAB_BOX.height - 6, { opacity: 200, ...(index === 0 ? {} : hidden) }));
  });
  TABS.forEach((name, index) => {
    add(K.TAB_LABEL[index], panel, text(TAB_BOX.x + index * TAB_BOX.step, TAB_BOX.y, TAB_BOX.width, TAB_BOX.height, {
      text: name, fontId: FONT.BOLD, xTextAlignment: 1, mouseOverColor: C.WHITE, actions: [name], flags: FLAG_OP1, ...(index === 0 ? hidden : {}),
    }));
  });
  TABS.forEach((name, index) => {
    add(K.TAB_LABEL_ACTIVE[index], panel, text(TAB_BOX.x + index * TAB_BOX.step, TAB_BOX.y, TAB_BOX.width, TAB_BOX.height, {
      text: name, fontId: FONT.BOLD, xTextAlignment: 1, textColor: C.WHITE, ...(index === 0 ? {} : hidden),
    }));
  });

  // The search box: click it and type; the client keeps the text and tells the server as it changes
  // (the custom interface runtime's search socket), so the list narrows with every key.
  hairline(add, panel, K.SEARCH_WELL, SEARCH.x, SEARCH.y, SEARCH.width, SEARCH.height);
  add(K.SEARCH_TEXT, panel, text(SEARCH.x + 6, SEARCH.y, SEARCH.width - 12, SEARCH.height, {
    text: "", mouseOverColor: C.WHITE, actions: ["Search"], flags: FLAG_OP1,
  }));
  // The socket's three hidden strings: the client's request, the server's reply (unused) and the session.
  for (const component of [K.SEARCH_REQUEST, K.SEARCH_RESPONSE, K.SEARCH_SESSION]) {
    add(component, panel, { type: TYPE_TEXT, flags: FLAG_OP1, actions: ["Search"], ...hidden });
  }

  // The list.
  hairline(add, panel, K.LIST_WELL, LIST.x, LIST.wellY, LIST.width, LIST.wellHeight);
  const list = add(K.LIST_VIEW, panel, {
    rawX: LIST.view.x, rawY: LIST.view.y, rawWidth: LIST.view.width, rawHeight: LIST.view.height,
    width: LIST.view.width, height: LIST.view.height, scrollWidth: LIST.view.width, scrollHeight: LIST.view.height,
  });
  add(K.LIST_SCROLLBAR, panel, { ...LIST.scrollbar, rawX: LIST.scrollbar.x, rawY: LIST.scrollbar.y, rawWidth: 16, rawHeight: LIST.scrollbar.height, noClickThrough: true });
  add(K.LIST_HEIGHT, panel, { type: TYPE_TEXT, ...hidden });
  for (let slot = 0; slot < ROW.slots; slot++) {
    add(K.ROW_BAND[slot], list, rect(0, slot * ROW.height, LIST.view.width, ROW.height, {
      opacity: slot % 2 ? 200 : 220, actions: ["Select"], flags: FLAG_OP1, ...hidden,
    }));
  }
  for (let slot = 0; slot < ROW.slots; slot++) {
    add(K.ROW_SELECTED[slot], list, rect(0, slot * ROW.height, LIST.view.width, ROW.height, { color: C.WHITE, opacity: 230, ...hidden }));
  }
  for (let slot = 0; slot < ROW.slots; slot++) {
    add(K.ROW_HEADER[slot], list, text(4, slot * ROW.height, LIST.view.width - 8, ROW.height, { fontId: FONT.BOLD, textColor: C.WHITE, ...hidden }));
  }
  for (let slot = 0; slot < ROW.slots; slot++) {
    add(K.ROW_STAR[slot], list, sprite(4, slot * ROW.height + 3, 13, 13, SPRITE.STAR, hidden));
  }
  for (let slot = 0; slot < ROW.slots; slot++) {
    add(K.ROW_LABEL[slot], list, text(ROW.labelX, slot * ROW.height, ROW.labelWidth, ROW.height, { ...hidden }));
  }
  for (let slot = 0; slot < ROW.slots; slot++) {
    add(K.ROW_DETAIL[slot], list, text(ROW.detailX, slot * ROW.height, ROW.detailWidth, ROW.height, { fontId: FONT.SMALL, textColor: C.DESC, xTextAlignment: 2, ...hidden }));
  }

  // The inspector.
  add(K.TITLE, panel, text(INSPECT.x, INSPECT.y, INSPECT.width, 18, { fontId: FONT.BOLD, textColor: C.WHITE }));
  add(K.SUBTITLE, panel, text(INSPECT.x, INSPECT.subtitle.y, INSPECT.width, INSPECT.subtitle.height, { textColor: C.DESC, yTextAlignment: 0, lineHeight: INSPECT.subtitle.lineHeight }));
  hairline(add, panel, K.INSPECT_WELL, INSPECT.x, INSPECT.wellY, INSPECT.width, INSPECT.wellHeight);
  const fields = add(K.INSPECT_VIEW, panel, {
    rawX: INSPECT.view.x, rawY: INSPECT.view.y, rawWidth: INSPECT.view.width, rawHeight: INSPECT.view.height,
    width: INSPECT.view.width, height: INSPECT.view.height, scrollWidth: INSPECT.view.width, scrollHeight: INSPECT.view.height,
  });
  add(K.INSPECT_SCROLLBAR, panel, { rawX: INSPECT.scrollbar.x, rawY: INSPECT.scrollbar.y, rawWidth: 16, rawHeight: INSPECT.scrollbar.height, width: 16, height: INSPECT.scrollbar.height, noClickThrough: true });
  add(K.INSPECT_HEIGHT, panel, { type: TYPE_TEXT, ...hidden });
  for (let slot = 0; slot < FIELD.slots; slot++) {
    add(K.FIELD_BAND[slot], fields, rect(0, slot * FIELD.height, INSPECT.view.width, FIELD.height, {
      opacity: slot % 2 ? 200 : 220, actions: ["Change", "Reset"], flags: FLAG_OP1 | FLAG_OP2, ...hidden,
    }));
  }
  for (let slot = 0; slot < FIELD.slots; slot++) {
    add(K.FIELD_CHECK_OFF[slot], fields, sprite(INSPECT.view.width - 22, slot * FIELD.height + 2, 18, 18, SPRITE.CHECK_OFF, hidden));
  }
  for (let slot = 0; slot < FIELD.slots; slot++) {
    add(K.FIELD_CHECK_ON[slot], fields, sprite(INSPECT.view.width - 22, slot * FIELD.height + 2, 18, 18, SPRITE.CHECK_ON, hidden));
  }
  for (let slot = 0; slot < FIELD.slots; slot++) {
    add(K.FIELD_LABEL[slot], fields, text(4, slot * FIELD.height, FIELD.labelWidth, FIELD.height, hidden));
  }
  for (let slot = 0; slot < FIELD.slots; slot++) {
    add(K.FIELD_VALUE[slot], fields, text(FIELD.valueX, slot * FIELD.height, FIELD.valueWidth, FIELD.height, { textColor: C.WHITE, xTextAlignment: 2, ...hidden }));
  }

  // The footer.
  add(K.STATUS, panel, text(STATUS.x, STATUS.y, STATUS.width, STATUS.height, { textColor: C.DESC }));
  BUTTONS.forEach((button, index) => rivetButton(add, panel, K.BUTTON_PIECES[index], button.x, FOOTER.y, button.width, FOOTER.height));
  for (const [page, slots] of Object.entries(PAGE_BUTTONS)) {
    slots.forEach((variants, slot) => variants.forEach((label, variant) => {
      const button = BUTTONS[slot];
      const shown = Number(page) === TAB.PLANS && variant === 0;
      add(K.BUTTON_LABEL[page][slot][variant], panel, text(button.x, FOOTER.y, button.width, FOOTER.height, {
        text: label, fontId: FONT.BOLD, xTextAlignment: 1, mouseOverColor: C.WHITE, actions: [label], flags: FLAG_OP1,
        ...(shown ? {} : hidden),
      }));
    }));
  }

  return {
    groupId: GROUP_ID,
    widgets,
    // A row's Select names the plan or run it shows ("Select Oak trees"): the server sends each
    // shown row's full name to its band, which the client keeps as the band's menu target.
    targetComponents: K.ROW_BAND,
    search: {
      inputComponent: K.SEARCH_TEXT, backgroundComponent: K.SEARCH_WELL[1], maxLength: 40, placeholder: "<col=9f9f9f>Type to search</col>",
      caret: "|", textTemplate: "%s", focusColor: C.ORANGE, blurColor: C.LINE_INNER, focusOnOpen: false,
      socket: { requestComponent: K.SEARCH_REQUEST, responseComponent: K.SEARCH_RESPONSE, sessionComponent: K.SEARCH_SESSION },
    },
    scroll: [
      { viewComponent: K.LIST_VIEW, scrollbarComponent: K.LIST_SCROLLBAR, contentHeightComponent: K.LIST_HEIGHT },
      { viewComponent: K.INSPECT_VIEW, scrollbarComponent: K.INSPECT_SCROLLBAR, contentHeightComponent: K.INSPECT_HEIGHT },
    ],
  };
}

module.exports = {
  GROUP_ID, MAIN_MODAL_UID, FRAME_SCRIPT, PANEL, C, FONT, SPRITE, TABS, TAB, TAB_BOX, SEARCH, LIST, ROW, INSPECT, FIELD, STATUS, FOOTER,
  BUTTONS, PAGE_BUTTONS, COMPONENT, uid, textWidth, lineCount, plain, fit, clampLines, buildInterface,
};
