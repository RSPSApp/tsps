"use strict";
const { NO_MODEL } = require("./CacheWidgets.QuestHelper");

/**
 * The puzzle buttons some helpers draw over themselves (`makeWidgetOverlayHint`) instead of naming them as widgets to highlight.
 * A player sees the box; a guide run without a client has no button on a screen to draw on. So the open puzzle's buttons go along
 * with a place that says which button they are, and what the helper drew there is read back as the button. Group (revision 243) ->
 * `count` components from 0 or the ones in `ids`, `children`: component -> how many children it may be drawn on, and
 * `under`: a boxed picture -> the button that lies over it, which takes the click. `model`: what the client's script draws the
 * children with, where the helper knows the puzzle by it.
 */
const DRAWN = {
  147: { count: 34 }, // Icthlarin's Little Helper's door
  253: { count: 18, under: { 13: 9, 14: 8, 15: 11, 16: 10, 17: 12 } }, // Olaf's Quest's painting wall
  305: { children: { 2: 64 } }, // Dragon Slayer II's map
  462: { count: 16, childrenOfEach: 4 }, // The Slug Menace's torn pages
  588: { count: 67 }, // King's Ransom's lock
  624: { children: { 2: 64 }, model: 36246 }, // The Forsaken Tower's power grid
  665: { children: { 32: 25 } }, // Sins of the Father's door
  838: { ids: [4], children: { 32: 64 } }, // Desert Treasure II's golem
  962: { children: { 5: 64 } }, // The Blood Moon Rises' bookcase
};
const ROW = 1000;

/** A child's row is its index and one; the button itself is on row 0. */
const place = (id, child = -1) => ({ x: id, y: (child + 1) * ROW, width: 10, height: 10 });

/** Puts the open puzzles' buttons (`isOpen(group)`) in the snapshot's widgets, on those it has already where it has them. */
function addDrawnButtons(widgets, isOpen) {
  for (const [key, { count = 0, ids = [], children = {}, childrenOfEach = 0, model = NO_MODEL }] of Object.entries(DRAWN)) {
    const group = Number(key);
    if (!isOpen(group)) continue;
    const components = new Set([...Array(count).keys(), ...ids, ...Object.keys(children).map(Number)]);
    for (const component of components) {
      const id = (group << 16) | component;
      let widget = widgets.find((each) => each.id === id);
      if (!widget) widgets.push(widget = { id });
      widget.bounds = place(id);
      const amount = children[component] ?? childrenOfEach;
      if (amount) widget.children ??= Array.from({ length: amount }, (_, index) => ({ id, index, modelId: model, bounds: place(id, index) }));
    }
  }
  return widgets;
}

/**
 * The buttons a step's drawing boxes, in the order drawn: `{ kind: "drawn", id, child? }`. Two joined by an arrow are one to drag onto
 * the other: `{ kind: "drag", id, child, to: { id, child } }`.
 */
function drawnButtons(overlays = []) {
  const out = [];
  let arrow = false;
  for (const { kind, path = [] } of overlays) {
    if (kind !== "path") continue;
    const [x, y] = path[0]?.values ?? [];
    if (path.length === 2 && path[1].op === "L") { arrow = true; continue; }
    const group = x >>> 16;
    if (!DRAWN[group] || !Number.isInteger(x) || !(y >= 0) || y % ROW !== 0) continue;
    const child = y / ROW - 1;
    const id = (group << 16) | (DRAWN[group].under?.[x & 0xffff] ?? x & 0xffff);
    if (!out.some((each) => each.id === id && (each.child ?? -1) === child)) out.push({ kind: "drawn", id, ...(child >= 0 ? { child } : {}) });
  }
  if (arrow && out.length === 2) return [{ ...out[0], kind: "drag", to: { id: out[1].id, child: out[1].child } }];
  return out;
}

module.exports = { addDrawnButtons, drawnButtons };
