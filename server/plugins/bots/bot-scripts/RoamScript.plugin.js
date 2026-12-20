"use strict";

// Bot script: hang around a place, as players do in a town or at a bank: a few steps to a tile near
// the spot, a pause, again. Every step is a walk click. A tick script: it decides once per turn of
// the bot, and walks only when it stands still.

const roam = {
  id: "roam",
  name: "Roam a place",
  description: "Hangs around a place: walks to a tile near it now and then, pausing between walks. With no area, where it stands.",
  style: "tick",
  params: {
    area: { type: "tile", label: "The place (x y plane); empty for where it stands" },
    radius: { type: "number", label: "Tiles from the place it wanders", default: 6, min: 0, max: 30 },
    pause: { type: "number", label: "Longest pause between walks (seconds)", default: 12, min: 1, max: 120 },
  },
  // Standing about is what it is for: never a stall.
  progress: () => true,
  onStart(ctx) {
    const S = ctx.sdk;
    const at = S.client.read.location(S.client.read.self());
    const home = ctx.params.area ? { x: ctx.params.area.x, y: ctx.params.area.y, z: ctx.params.area.z ?? at.z } : at;
    ctx.roam = { home, nextAt: (ctx.nowMs ?? Date.now()) + Math.random() * 3000 };
  },
  tick(ctx) {
    const S = ctx.sdk;
    const bot = S.client.read.self();
    const nowMs = ctx.nowMs ?? Date.now();
    const roaming = ctx.roam;
    if (nowMs < roaming.nextAt || S.client.read.busy(bot) || S.client.read.moving(bot)) return undefined;
    const at = S.client.read.location(bot);
    const { home } = roaming;
    const radius = Math.max(0, Math.floor(ctx.params.radius));
    roaming.nextAt = nowMs + 1500 + Math.random() * ctx.params.pause * 1000;
    if (at.z !== home.z) return undefined;
    // Far from its place (it walked in from elsewhere): back towards it first.
    const far = Math.max(Math.abs(at.x - home.x), Math.abs(at.y - home.y)) > radius + 10;
    const x = far ? home.x : home.x + Math.round((Math.random() * 2 - 1) * radius);
    const y = far ? home.y : home.y + Math.round((Math.random() * 2 - 1) * radius);
    if (x === at.x && y === at.y) return undefined;
    ctx.sdk.client.write.walk(x, y, false);
    return undefined;
  },
};

function registerScript(event) {
  event.register(roam);
}

module.exports = {
  name: "RoamScript",
  description: "Bot script: hang around a place, walking about it now and then.",
  script: roam,
  register(api) {
    api.onCustomEvent("sdk:collect-scripts", registerScript);
  },
};
