"use strict";

/**
 * The runedoku (interface 292, roguetrader_sudoku): a sudoku of runes that opens a rune casket. The small casket's is 4x4
 * with the four elemental runes, the large one's 9x9 with nine runes.
 *
 * rsprox 3170 (rev 232) t344-481 and the local recording 1003246 (rev 243) t866-1227: the server sends varbits 12161 (puzzle id),
 * 934 (transpose), 12163 (difficulty: 0 small, 1 large) and 12162 (the selected rune, 1), then the board in the varps
 * 2980-2990 (roguetrader_temp1-11, zeroed first): 4 bits a cell, row-major, least significant bit first across the varps,
 * 0 for an empty cell. A click on the runes row (292:9, sub k) is answered with varbit 12162 = k, and a click on a cell
 * (292:14, sub = row * size + column) with the varp that now holds the rune. Rune 0 is the eraser. A given cell does not change.
 *
 * Open (292:10): synth 2402 on an unsolved board. On a solved one "You hear the locking mechanism click open!", synth 1227
 * and jingle 25; three ticks later the puzzle closes and the casket's offer comes up.
 *
 * `transpose` turns the runes round: puzzle 6 was recorded at transpose 8 and at 2, and every cell of the two boards is one base
 * board with (rune + transpose) mod 9. The base boards below are the three recorded puzzles turned back to 0. Ours: which
 * puzzle and transpose come up is even odds, and the small board turns by the same rule (recorded at 0 only).
 */

const INTERFACE = "roguetrader_sudoku";
const VARBIT = { puzzle: 12161, transpose: 934, difficulty: 12163, rune: 12162 };
const FIRST_VARP = 2980, VARPS = 11;
const OPEN_SOUND = 1227, LOCKED_SOUND = 2402, SOLVED_JINGLE = 25;
const CLOSE_TICKS = 3;
const OPEN_UI_SOUND = 52, MAINMODAL_OPEN_SCRIPT = 2524;
const PUZZLES = {
  small: { size: 4, difficulty: 0, boards: [{ id: 5, base: "4001000000003002" }] },
  large: {
    size: 9,
    difficulty: 1,
    boards: [
      { id: 6, base: "640503010102040080000090060000906200000000000009702000080050000010060905050201046" },
      { id: 8, base: "005200760062000030370048000400007300009000600006300002000590076080000420097002500" },
    ],
  },
};
const SESSION = new WeakMap();

/** A base board at `transpose`: every rune moved on by that many. */
const turned = (base, transpose, size) => base.split("").map((cell) => (cell === "0" ? 0 : ((Number(cell) - 1 + transpose) % size) + 1));

/** The varp values for a grid: 4 bits a cell, LSB first, as signed 32-bit ints. */
function pack(grid) {
  const values = new Array(VARPS).fill(0);
  grid.forEach((rune, cell) => { values[cell >> 3] |= (rune & 15) << ((cell & 7) * 4); });
  return values.map((value) => value | 0);
}

/** Any complete grid with each rune once a row, column and box (the small board has more than one answer). */
function solved(grid, size) {
  const box = Math.sqrt(size);
  const whole = (cellAt) => {
    const seen = new Set();
    for (let k = 0; k < size; k++) seen.add(grid[cellAt(k)]);
    return seen.size === size && !seen.has(0);
  };
  for (let i = 0; i < size; i++) {
    const corner = Math.floor(i / box) * box * size + (i % box) * box;
    if (!whole((k) => i * size + k) || !whole((k) => k * size + i)
      || !whole((k) => corner + Math.floor(k / box) * size + (k % box))) return false;
  }
  return true;
}

function attach(api, hooks) {
  const core = () => api.core;

  /** Opens the puzzle for `kind` ("small" or "large"); `hooks.clicked(player)` runs as the lock gives and `hooks.opened(player, kind)` once the puzzle has closed. */
  function open(player, kind) {
    const { size, difficulty, boards } = PUZZLES[kind];
    const puzzle = boards[Math.min(boards.length - 1, Math.floor(Math.random() * boards.length))];
    const transpose = Math.min(size - 1, Math.floor(Math.random() * size));
    const grid = turned(puzzle.base, transpose, size);
    const sender = player.getPacketSender();
    sender.sendInterfaceRemoval();
    SESSION.set(player, { kind, size, grid, given: grid.map((rune) => rune !== 0), rune: 1 });
    sender.sendVarbit(VARBIT.puzzle, puzzle.id);
    sender.sendVarbit(VARBIT.transpose, transpose);
    sender.sendVarbit(VARBIT.difficulty, difficulty);
    sender.sendVarbit(VARBIT.rune, 1);
    for (let i = VARPS - 1; i >= 0; i--) sender.sendConfig(FIRST_VARP + i, 0);
    pack(grid).forEach((value, i) => sender.sendConfig(FIRST_VARP + i, value));
    const id = core().CacheDefinitions.getInterfaceId(INTERFACE);
    // 3170 t344: synth 52, script 2524 (toplevel_mainmodal_open, -1, -1), then the interface.
    sender.sendSound(OPEN_UI_SOUND, 1, 0);
    sender.sendClientScript(MAINMODAL_OPEN_SCRIPT, -1, -1);
    sender.sendInterface(id);
    sender.sendInterfaceFlagsRange(core().CacheDefinitions.getComponentId(`${INTERFACE}:runes`), 0, size === 4 ? 5 : 9, 1 << 1);
    sender.sendInterfaceFlagsRange(core().CacheDefinitions.getComponentId(`${INTERFACE}:game_clickzones`), 0, size * size - 1, 1 << 1);
  }

  function click(event) {
    const { player } = event;
    const id = core().CacheDefinitions.getInterfaceId(INTERFACE);
    if (event.groupId !== id) return;
    const session = SESSION.get(player);
    if (!session || player.getInterfaceId() !== id) return;
    event.handled = true;
    const child = event.childId, slot = Number(event.slot);
    if (child === (core().CacheDefinitions.getComponentId(`${INTERFACE}:runes`) & 65535)) {
      if (Number.isInteger(slot) && slot >= 0 && slot <= session.size) {
        session.rune = slot;
        player.getPacketSender().sendVarbit(VARBIT.rune, slot);
      }
    } else if (child === (core().CacheDefinitions.getComponentId(`${INTERFACE}:game_clickzones`) & 65535)) {
      if (Number.isInteger(slot) && slot >= 0 && slot < session.grid.length && !session.given[slot]) {
        session.grid[slot] = session.rune;
        player.getPacketSender().sendConfig(FIRST_VARP + (slot >> 3), pack(session.grid)[slot >> 3]);
      }
    } else if (child === (core().CacheDefinitions.getComponentId(`${INTERFACE}:btn_opencasket`) & 65535)) {
      if (solved(session.grid, session.size)) unlock(player, session.kind);
      else player.getPacketSender().sendSound(LOCKED_SOUND, 1, 0);
    }
  }

  /** The lock gives: the click, then the puzzle closes on its own. Closing it first loses nothing. */
  function unlock(player, kind) {
    const { Task, TaskManager } = core();
    SESSION.delete(player);
    const from = player.getLocation().clone();
    hooks.clicked(player, kind);
    player.getPacketSender().sendSound(OPEN_SOUND, 1, 0);
    player.getPacketSender().sendJingle(SOLVED_JINGLE);
    TaskManager.submit(new (class extends Task {
      constructor() { super(CLOSE_TICKS, null, false); }
      execute() {
        this.stop();
        if (player.isRegistered?.() !== true) return;
        const id = core().CacheDefinitions.getInterfaceId(INTERFACE);
        if (player.getInterfaceId() === id) player.getPacketSender().sendInterfaceRemoval();
        hooks.opened(player, kind, from);
      }
    })());
  }

  const forget = ({ player }) => SESSION.delete(player);
  api.onInterfaceActionClick(click);
  api.onCustomEvent("interface:closed", ({ player, interfaceId }) => {
    if (interfaceId === core().CacheDefinitions.getInterfaceId(INTERFACE)) SESSION.delete(player);
  });
  api.onPlayerLogout(forget);
  api.onPlayerDeath(forget);
  return { open };
}

module.exports = { attach, pack, solved, turned, PUZZLES };
