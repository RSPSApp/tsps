const {
  FLAG_OP1, TYPE_GRAPHIC, TYPE_RECTANGLE, TYPE_TEXT, createWidgetGroup,
} = require("../../interface/widgetGroup");
const { CLASSES } = require("./Catalog.CharacterClasses");

const GROUP_ID = 30028;
const MAIN_MODAL_UID = (161 << 16) | 16;
// toplevel_mainmodal_background uses the usual modal width and fills the resizable pane's height.
const MAIN_MODAL_EXPANSION = { scriptId: 917, args: [-1, -2] };
const PANEL = { width: 494, height: 316, maxHeight: 468, margin: 9 };
const OP_HOVER = 69;
const STONE = 297;
const IDLE_BUTTON = [1141, 1142, 1143, 1144, 1145, 1146, 1147, 1148, 1149];
const ACTIVE_BUTTON = [1150, 1151, 1152, 1153, 1154, 1155, 1156, 1157, 1158];
const ORANGE = 0xff981f;
const PARCHMENT = 0xe8dfd0;
const MUTED = 0xb8afa0;
const SHADOW = 0x383023;
const HIGHLIGHT = 0x5a5245;
const ROSTER = { x: 14, y: 82, width: 214, height: 133, minRowHeight: 22, maxRowHeight: 36 };
const ADVENTURER_ROW = { y: 218, height: 27 };
const SCROLLBAR_WIDTH = 16;
const COMPONENT = {
  ROOT: 0, PANEL: 1,
  DETAIL_NAME: 71, DETAIL_CATEGORY: 72, DESCRIPTION: 73,
  PERKS_LABEL: 74, PERKS: 75, STATUS: 76,
  REVIEW: 77, BACK: 78, CONFIRM: 79,
  EXPERIENCE_LABEL: 80, EXPERIENCE: 81,
  GROUP_START: 100, GROUP_STRIDE: 20,
  CLASS_START: 1000, CLASS_ROW: 10,
};
const C = COMPONENT;
const uid = (component) => (GROUP_ID << 16) | component;
const rows = CLASSES.map((entry, index) => {
  const row = C.CLASS_START + index * C.CLASS_ROW;
  return { entry, row, active: row + 3, label: row + 5, button: uid(row + 6), detailIcon: row + 7 };
});
const adventurer = rows.find(({ entry }) => entry.category === null);
const grouped = new Map();
for (const row of rows) {
  const category = row.entry.category;
  if (!category) continue;
  if (!grouped.has(category)) grouped.set(category, []);
  grouped.get(category).push(row);
}
const groups = [...grouped].map(([name, entries], index) => {
  const start = C.GROUP_START + index * C.GROUP_STRIDE;
  const columns = entries.length * ROSTER.minRowHeight <= ROSTER.height ? 1 : 2;
  const rowCount = Math.ceil(entries.length / columns);
  const rowHeight = Math.min(ROSTER.maxRowHeight, Math.max(ROSTER.minRowHeight, Math.floor(ROSTER.height / rowCount)));
  const height = rowCount * rowHeight;
  return {
    name, rows: entries, start, view: start + 14,
    scrollbar: height > ROSTER.height ? start + 15 : undefined, tab: uid(start + 13),
    active: start + 8, columns, rowCount, rowHeight, height,
  };
});

function positioned(rawX, rawY, width, height) {
  return { rawX, rawY, rawWidth: width, rawHeight: height, width, height };
}

function stretchHeight(widget, parentHeight = PANEL.height) {
  return { ...widget, rawHeight: parentHeight - widget.rawHeight, heightMode: 1 };
}

function anchorBottom(widget) {
  return { ...widget, rawY: PANEL.height - widget.rawY - widget.rawHeight, yPositionMode: 2 };
}

function box(x, y, width, height, color, extra = {}) {
  return { ...positioned(x, y, width, height), type: TYPE_RECTANGLE, filled: true, color, ...extra };
}

function sprite(x, y, width, height, spriteId, extra = {}) {
  return { ...positioned(x, y, width, height), type: TYPE_GRAPHIC, spriteId, ...extra };
}

function classIcon(x, y, size, { icon }, extra) {
  if (icon.itemId === undefined) return sprite(x, y, size, size, icon.spriteId, extra);
  const width = Math.round(size * 36 / 32);
  return {
    ...positioned(x, y, width, size), type: TYPE_GRAPHIC, itemId: icon.itemId,
    itemQuantity: 1, itemQuantityMode: 0, borderType: 1, ...extra,
  };
}

function text(x, y, width, height, value, extra = {}) {
  return {
    ...positioned(x, y, width, height), type: TYPE_TEXT, text: value, fontId: 494,
    textColor: PARCHMENT, textShadowed: true, yTextAlignment: 1, ...extra,
  };
}

const hidden = { hidden: true, isHidden: true };
const hover = (component) => ({ onMouseOver: [OP_HOVER, 0, uid(component)], onMouseLeave: [OP_HOVER, 1, uid(component)] });

function addEtchedBox(add, parent, component, x, y, width, height, align) {
  add(component, parent, align(box(x, y, width, height, SHADOW, { filled: false })));
  add(component + 1, parent, align(box(x + 1, y + 1, width - 2, height - 2, HIGHLIGHT, { filled: false })));
  add(component + 2, parent, align(box(x + 2, y + 2, width - 4, height - 4, 0x1e1913, { opacity: 195 })));
}

function tabArt(add, parent, component, width, cap, middle) {
  add(component, parent, sprite(0, 0, 20, 21, cap));
  add(component + 1, parent, sprite(20, 0, width - 40, 21, middle, { spriteTiling: true }));
  add(component + 2, parent, sprite(width - 20, 0, 20, 21, cap, { flippedH: true, horizontalFlip: true }));
}

function addTab(add, panel, group, index) {
  const { start, active, name } = group;
  const available = 216 - (groups.length - 1) * 2;
  const left = Math.floor(index * available / groups.length);
  const width = Math.floor((index + 1) * available / groups.length) - left;
  const tab = add(start, panel, positioned(13 + left + index * 2, 59, width, 21));
  tabArt(add, tab, start + 1, width, 2279, 2280);
  const hoverLayer = add(start + 4, tab, { ...positioned(0, 0, width, 21), ...hidden });
  tabArt(add, hoverLayer, start + 5, width, 2281, 2282);
  const selectedLayer = add(active, tab, { ...positioned(0, 0, width, 21), ...hidden });
  tabArt(add, selectedLayer, start + 9, width, 2277, 2278);
  add(start + 12, tab, text(0, 0, width, 21, name, { fontId: 495, textColor: ORANGE, xTextAlignment: 1 }));
  add(start + 13, tab, box(0, 0, width, 21, PARCHMENT, {
    opacity: 254, flags: FLAG_OP1, actions: [`Browse ${name.toLowerCase()} classes`], ...hover(start + 4),
  }));
}

function rosterRow(x, index, width, group) {
  const position = positioned(x, index * group.rowHeight, width, group.rowHeight);
  if (group.rowCount === 1 || group.scrollbar !== undefined) return position;
  return {
    ...position,
    rawY: Math.floor(index * 16384 / group.rowCount),
    rawHeight: Math.floor(16384 / group.rowCount),
    yPositionMode: 3,
    heightMode: 2,
  };
}

function addClassRow(add, container, row, position, rowHeight, stripe) {
  const width = position.width;
  const parent = add(row.row, container, position);
  const rowFill = (widget) => stretchHeight(widget, rowHeight);
  add(row.row + 1, parent, rowFill(box(0, 0, width, rowHeight, stripe, { opacity: 175 })));
  add(row.row + 2, parent, rowFill(box(0, 0, width, rowHeight, 0xffffff, { opacity: 228, ...hidden })));
  add(row.active, parent, rowFill(box(0, 0, width, rowHeight, 0x5c1a14, { opacity: 75, ...hidden })));
  add(row.row + 4, parent, classIcon(3, 0, 18, row.entry, { yPositionMode: 1 }));
  add(row.label, parent, rowFill(text(24, 0, width - 27, rowHeight, row.entry.name)));
  add(row.row + 6, parent, rowFill(box(0, 0, width, rowHeight, PARCHMENT, {
    opacity: 254, flags: FLAG_OP1, actions: ["Inspect"], dataText: row.entry.name, ...hover(row.row + 2),
  })));
}

function addRoster(add, panel, group) {
  const scrolls = group.scrollbar !== undefined;
  const width = ROSTER.width - (scrolls ? SCROLLBAR_WIDTH : 0);
  const { columns, rowHeight } = group;
  const cellWidth = width / columns;
  const view = add(group.view, panel, stretchHeight({
    ...positioned(ROSTER.x, ROSTER.y, width, ROSTER.height), scrollHeight: scrolls ? group.height : 0, ...hidden,
  }));
  if (scrolls) {
    add(group.scrollbar, panel, stretchHeight({
      ...positioned(ROSTER.x + width, ROSTER.y, SCROLLBAR_WIDTH, ROSTER.height),
      noClickThrough: true, ...hidden,
    }));
  }
  for (const [index, row] of group.rows.entries()) {
    const rowIndex = Math.floor(index / columns);
    const x = index % columns * cellWidth;
    const stripe = rowIndex % 2 === 0 ? 0x3a3228 : 0x2b251d;
    addClassRow(add, view, row, rosterRow(x, rowIndex, cellWidth, group), rowHeight, stripe);
  }
  if (!scrolls) return null;
  return { viewComponent: group.view, scrollbarComponent: group.scrollbar, contentHeight: group.height };
}

function addButton(add, panel, component, x, width, label, sprites) {
  const height = 36;
  const corner = 6;
  const parent = add(component, panel, anchorBottom({ ...positioned(x, 261, width, height), ...hidden }));
  const parts = [0, corner, width - corner];
  const tops = [0, corner, height - corner];
  const widths = [corner, width - 2 * corner, corner];
  const heights = [corner, height - 2 * corner, corner];
  const first = 250 + (component - C.REVIEW) * 20;
  sprites.forEach((id, index) => {
    const col = index % 3;
    const row = Math.floor(index / 3);
    add(first + index, parent, sprite(parts[col], tops[row], widths[col], heights[row], id, {
      spriteTiling: col === 1 || row === 1,
    }));
  });
  add(first + 9, parent, box(2, 2, width - 4, height - 4, 0xffffff, { opacity: 228, ...hidden }));
  add(first + 10, parent, text(0, 0, width, height, label, { fontId: 495, textColor: ORANGE, xTextAlignment: 1 }));
  const button = first + 11;
  add(button, parent, box(0, 0, width, height, PARCHMENT, {
    opacity: 254, flags: FLAG_OP1, actions: [label], ...hover(first + 9),
  }));
  return uid(button);
}

const { widgets, add } = createWidgetGroup(GROUP_ID);
const root = add(C.ROOT, -1, { widthMode: 1, heightMode: 1 });
const panel = add(C.PANEL, root, {
  ...positioned(0, 0, PANEL.width, PANEL.height),
  rawHeight: PANEL.margin * 2, heightMode: 1, maxHeight: PANEL.maxHeight,
  xPositionMode: 1, yPositionMode: 1, noClickThrough: true,
});
// The mandatory creation screen uses the trade backing and an etched frame with no dismiss button.
add(3, panel, stretchHeight(sprite(2, 2, 490, 312, STONE, { spriteTiling: true })));
add(4, panel, stretchHeight(box(0, 0, 494, 316, SHADOW, { filled: false })));
add(5, panel, stretchHeight(box(1, 1, 492, 314, HIGHLIGHT, { filled: false })));
add(6, panel, box(2, 2, 490, 32, 0x16120d, { opacity: 100 }));
add(7, panel, box(2, 34, 490, 1, SHADOW));
add(8, panel, box(2, 35, 490, 1, HIGHLIGHT));
add(26, panel, text(12, 4, 470, 28, "Choose your class", {
  fontId: 496, textColor: ORANGE, xTextAlignment: 1,
}));
add(9, panel, text(12, 38, 470, 16, "Class perks apply in the main game.", { xTextAlignment: 1 }));

addEtchedBox(add, panel, 10, 12, 80, 218, 167, stretchHeight);
addEtchedBox(add, panel, 13, 236, 57, 246, 190, stretchHeight);
addEtchedBox(add, panel, 16, 12, 253, 470, 52, anchorBottom);
const scroll = [];
for (const [index, group] of groups.entries()) {
  addTab(add, panel, group, index);
  const region = addRoster(add, panel, group);
  if (region) scroll.push(region);
}
add(22, panel, anchorBottom(box(ROSTER.x, ADVENTURER_ROW.y - 2, ROSTER.width, 1, SHADOW)));
add(23, panel, anchorBottom(box(ROSTER.x, ADVENTURER_ROW.y - 1, ROSTER.width, 1, HIGHLIGHT)));
addClassRow(add, panel, adventurer,
  anchorBottom(positioned(ROSTER.x, ADVENTURER_ROW.y, ROSTER.width, ADVENTURER_ROW.height)),
  ADVENTURER_ROW.height, 0x3a3228);

add(24, panel, box(249, 104, 220, 1, SHADOW));
add(25, panel, box(249, 105, 220, 1, HIGHLIGHT));
for (const row of rows) add(row.detailIcon, panel, classIcon(247, 69, 24, row.entry, hidden));
add(C.DETAIL_NAME, panel, text(277, 65, 192, 20, "Class details", { fontId: 496, textColor: ORANGE }));
add(C.DETAIL_CATEGORY, panel, text(277, 85, 192, 15, "", { textColor: MUTED }));
add(C.DESCRIPTION, panel, text(249, 111, 220, 28, "Select a class on the left.", { yTextAlignment: 0 }));
add(C.EXPERIENCE_LABEL, panel, text(249, 109, 220, 16, "Experience", { fontId: 495, textColor: ORANGE, ...hidden }));
add(C.EXPERIENCE, panel, text(249, 126, 220, 44, "", { yTextAlignment: 0, lineHeight: 11 }));
add(C.PERKS_LABEL, panel, text(249, 172, 220, 16, "Gameplay", { fontId: 495, textColor: ORANGE, ...hidden }));
add(C.PERKS, panel, stretchHeight(text(249, 189, 220, 54, "", { yTextAlignment: 0, lineHeight: 10 })));
add(C.STATUS, panel, anchorBottom(text(24, 260, 190, 38, "Your class is permanent across this account.", { textColor: PARCHMENT })));

const reviewButton = addButton(add, panel, C.REVIEW, 348, 122, "Review choice", IDLE_BUTTON);
const backButton = addButton(add, panel, C.BACK, 226, 116, "Keep browsing", IDLE_BUTTON);
const confirmButton = addButton(add, panel, C.CONFIRM, 348, 122, "Confirm class", ACTIVE_BUTTON);

module.exports = {
  GROUP_ID, MAIN_MODAL_UID, MAIN_MODAL_EXPANSION, C, uid, groups, rows, adventurer, reviewButton, backButton, confirmButton,
  definition: { groupId: GROUP_ID, widgets, scroll },
};
