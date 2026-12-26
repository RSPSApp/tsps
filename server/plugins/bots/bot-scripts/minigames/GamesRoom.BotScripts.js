"use strict";

// Runesquares in the Burthorpe Games Room, played as a player plays it: it sits in the room, takes any challenge, and challenges whoever
// else is there; on its turn it closes a square when it can, else draws an edge that gives none away, and when all do, the one that gives
// the fewest. The board is read from what the client is sent, and where that is, is `sdk.data`'s (bossFight("Burthorpe Games Room")).

const { inBox, nearest, talk } = require("./Rounds.BotScripts");

const ACTIVITY = "Burthorpe Games Room";
const TRAVEL_TICKS = 3000;
const ROOM_RADIUS = 10;
const ANSWER_TICKS = 10;
/** It waits so long before it asks someone, so that two do not keep asking each other at once and the last result is read first, and so long for an answer. */
const PATIENCE = [20, 50];
const UNANSWERED_TICKS = 50;
/** As one thinks: a moment, not at once. */
const THINK = [1, 3];

const between = ([min, max]) => min + Math.floor(Math.random() * (max - min + 1));
const until = (sdk, condition, ticks) => sdk.client.actions.waitForCondition(condition, ticks).then(() => true, () => false);

/** The edges round each square, and which squares each edge borders. The board's rim is drawn from the start. */
function gridOf({ rows, columns }) {
  const across = (rows - 1) * columns;
  const edges = Array.from({ length: across + rows * (columns - 1) }, (_, edge) => {
    if (edge < across) return [edge, edge + columns];
    const [row, column] = [Math.floor((edge - across) / (columns - 1)), (edge - across) % (columns - 1)];
    return [row * columns + column, row * columns + column + 1];
  });
  const squares = Array.from({ length: rows * columns }, () => []);
  edges.forEach((sides, edge) => sides.forEach((square) => squares[square].push(edge)));
  return { edges, squares, across };
}

const openRound = (grid, drawn, square) => grid.squares[square].filter((edge) => !drawn[edge]);

/** How many squares the other takes in a row once this edge is drawn. */
function givesAway(grid, drawn, edge) {
  const after = [...drawn];
  after[edge] = true;
  let taken = 0;
  for (let square = grid.squares.findIndex((_, one) => openRound(grid, after, one).length === 1); square >= 0; square = grid.squares.findIndex((_, one) => openRound(grid, after, one).length === 1)) {
    const [last] = openRound(grid, after, square);
    after[last] = true;
    taken += grid.edges[last].filter((side) => openRound(grid, after, side).length === 0).length;
  }
  return taken;
}

/** The edge to draw: one that closes a square, else one that gives the fewest away. `pick` chooses among equals. */
function choose(grid, drawn, pick = (list) => list[Math.floor(Math.random() * list.length)]) {
  const open = drawn.flatMap((done, edge) => (done ? [] : [edge]));
  const closing = open.filter((edge) => grid.edges[edge].some((square) => openRound(grid, drawn, square).length === 1));
  if (closing.length) return pick(closing);
  const safe = open.filter((edge) => grid.edges[edge].every((square) => openRound(grid, drawn, square).length > 2));
  if (safe.length) return pick(safe);
  const costs = open.map((edge) => ({ edge, cost: givesAway(grid, drawn, edge) }));
  const least = Math.min(...costs.map(({ cost }) => cost));
  return pick(costs.filter(({ cost }) => cost === least).map(({ edge }) => edge));
}

/** Which edges are drawn, as the board's varps say. */
function drawnOn(sdk, { acrossDrawn, downDrawn, across, down }) {
  const bits = (varps, count) => Array.from({ length: count }, (_, edge) => ((sdk.client.read.getVarp(varps[edge >> 5]) >>> (edge & 31)) & 1) === 1);
  return [...bits(acrossDrawn, across.length), ...bits(downDrawn, down.length)];
}

const myTurn = (sdk, { board }) => sdk.client.read.getWidgetText(board.turn) === sdk.client.read.getPlayer().name;

const gamesRoom = {
  id: "games_room",
  name: "Games Room",
  description: "Plays Runesquares in the Burthorpe Games Room with whoever challenges it, and challenges whoever is there.",
  members: true,
  answersPlayers: true,
  params: {
    games: { type: "number", label: "Games to play (0 = until stopped)", default: 0, min: 0 },
  },
  onStart({ sdk, state }) {
    const facts = sdk.data.server.bossFight(ACTIVITY);
    Object.assign(state, { facts, grid: gridOf(facts.board), games: 0, won: 0, askAt: null, askedUntil: 0 });
  },
  tasks: [
    {
      name: "play",
      when: ({ sdk, state }) => sdk.client.read.getVarbit(state.facts.playing) > 0,
      async run({ sdk, state }) {
        const { read, write, actions } = sdk.client;
        const { board, playing } = state.facts;
        state.askAt = null;
        if (!myTurn(sdk, state.facts)) return void (await actions.waitForTicks(1));
        await actions.waitForTicks(between(THINK));
        if (read.getVarbit(playing) === 0 || !myTurn(sdk, state.facts)) return;
        const drawn = drawnOn(sdk, board);
        const edge = choose(state.grid, drawn);
        write.clickComponent(edge < state.grid.across ? board.across[edge] : board.down[edge - state.grid.across]);
        await until(sdk, () => read.getVarbit(playing) === 0 || drawnOn(sdk, board)[edge], ANSWER_TICKS);
      },
    },
    {
      name: "read the result",
      when: ({ sdk, state }) => sdk.client.read.isInterfaceOpen(state.facts.board.group),
      async run({ sdk, state, log }) {
        const { read, write } = sdk.client;
        const { board } = state.facts;
        const result = read.getWidgetText(board.winner) ?? "";
        state.games += 1;
        if (result.startsWith(`${read.getPlayer().name} wins`)) state.won += 1;
        log(`Game ${state.games}: ${result} ${read.getWidgetText(board.score) ?? ""}`.trim());
        write.clickComponent(board.close);
        await until(sdk, () => !read.isInterfaceOpen(board.group), ANSWER_TICKS);
      },
    },
    {
      name: "done",
      when: ({ params, state }) => params.games > 0 && state.games >= params.games,
      run: ({ state, log }) => {
        log(`Won ${state.won} of ${state.games}`);
        return "stop";
      },
    },
    {
      name: "send or take the challenge",
      when: ({ sdk, state }) => sdk.client.read.isInterfaceOpen(state.facts.options.group),
      async run({ sdk, state }) {
        const { read, write } = sdk.client;
        write.clickComponent(state.facts.options.send);
        state.askedUntil = read.tick() + UNANSWERED_TICKS;
        await until(sdk, () => !read.isInterfaceOpen(state.facts.options.group), ANSWER_TICKS);
      },
    },
    {
      name: "take a challenge",
      when: ({ sdk, state }) => sdk.client.read.getDialog()?.options?.includes(state.facts.challenge.accept) === true,
      async run({ sdk, state }) {
        await talk(sdk, [state.facts.challenge.accept], () => sdk.client.read.isInterfaceOpen(state.facts.options.group), ANSWER_TICKS);
      },
    },
    {
      name: "go to the room",
      when: ({ sdk, state }) => !inBox(sdk.client.read.getPlayer(), state.facts.room),
      async run({ sdk, state }) {
        const [x, y, z] = state.facts.start;
        const walked = await sdk.client.actions.walkTo(x, y, 1, { z, teleports: true, timeoutTicks: TRAVEL_TICKS });
        if (!walked.success) throw new Error(`Could not reach the Games Room: ${walked.message}`);
      },
    },
    {
      name: "challenge someone",
      async run({ sdk, state }) {
        const { read, write, actions } = sdk.client;
        const tick = read.tick();
        const other = nearest(read.getPlayer(), read.getNearbyPlayers({ radius: ROOM_RADIUS }).filter((player) => inBox(player, state.facts.room)));
        if (!other) state.askAt = null;
        else state.askAt ??= tick + between(PATIENCE);
        if (!other || tick < Math.max(state.askAt, state.askedUntil)) return void (await actions.waitForTicks(1));
        state.askAt = null;
        write.interactPlayer(other.index, state.facts.challenge.slot);
        await until(sdk, () => read.isInterfaceOpen(state.facts.options.group), ANSWER_TICKS);
      },
    },
  ],
};

module.exports = { gamesRoom, gridOf, choose };
