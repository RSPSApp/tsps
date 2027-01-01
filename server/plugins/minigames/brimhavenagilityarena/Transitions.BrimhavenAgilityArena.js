"use strict";

/**
 * The ladder animation and the chatbox closing before Jackie's shop each cost a tick. Each way on has its own check for
 * that tick. Other windows, a step or a new animation do not end it: the player would be left with a climb that did nothing.
 */
const Shared = require("./Shared.BrimhavenAgilityArena");
const { staying } = require("../../world/Landing");
const { gone } = require("../../world/ScopedTalks");
const { isThere } = require("../../world/LastClick");

const pending = new WeakMap();

function unavailable(player) {
  const channel = player.getSession?.().getChannel();
  const connected = typeof channel?.isOpen === "function" ? channel.isOpen() : channel?.isOpen;
  return gone(player) || player.isLeavingWorld?.() || connected === false;
}

/** The transcript supplies its original tile, including the copy of the map it belongs to. */
function stillTalking({ player, startedOn }) {
  return !unavailable(player) && (!startedOn || isThere(player, { from: startedOn }));
}

/** For a way on that a death, a teleport, a forced move or a lost connection ends: entering then would only spend the fee. */
function stillComing(player) {
  const there = staying(player);
  return () => there() && !unavailable(player);
}

/** Runs `finish` next tick if `may` still holds. A second click replaces the first. */
function nextTick(player, may, finish) {
  const { Task, TaskManager } = Shared.core();
  const start = {};
  pending.set(player, start);
  TaskManager.submit(new (class extends Task {
    constructor() {
      super(1);
    }
    execute() {
      this.stop();
      if (pending.get(player) !== start) return;
      pending.delete(player);
      if (may()) finish();
    }
  })());
}

module.exports = { nextTick, stillComing, stillTalking };
