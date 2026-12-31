"use strict";

/** The fight's facts as a player can learn them, exported to sdk.data.server.bossFight (scripts/player-sdk-data.cjs). */
const Banks = require("../Banks.Bosses");
const data = require("../data/yama.json");

const { arena, attacks, domain, fight, flares, glyphs, hazards, instance, judge, npcs, phase3, specials, voice } = data;
const CHUNK = 8;

function bossFight({ CacheDefinitions: cache }) {
  const name = (id) => cache.getObject(id).name;
  const [x, y, z] = [...arena.centre, 0];
  // What is said may come a while after the light.
  const special = ({ spot, message, hitDelay, hitTicks, warnTicks = 0 }, element) => ({ element, light: spot, says: message, saidAfter: warnTicks, lands: hitDelay ?? hitTicks });
  const xs = arena.rows.flatMap(([, ranges]) => ranges.flat());
  const ys = arena.rows.map(([row]) => row);
  return {
    npc: npcs.yama,
    restingStyle: null,
    bank: Banks.SHAYZIEN,
    // The whole of his domain: the way in, the arena and the Judge's corridor.
    lair: {
      minX: instance.sourceChunkX * CHUNK, maxX: (instance.sourceChunkX + instance.width) * CHUNK - 1,
      minY: instance.sourceChunkY * CHUNK, maxY: (instance.sourceChunkY + instance.height) * CHUNK - 1, z,
    },
    floor: { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys), z },
    centre: [x, y, z],
    entrance: { npc: "Voice of Yama", options: { public: "Travel" }, tile: [voice.respawn[0], voice.respawn[1] + 1, z] },
    exit: { object: name(domain.portal.id), option: "Leave", tile: [domain.portal.tile[0], domain.portal.tile[1] + 1, z] },
    pact: {
      yama: npcs.yama,
      throne: { npc: "Yama", option: "Challenge" },
      gate: { object: name(fight.flames.id), option: "Quick Pass" },
      rows: arena.rows,
      // His casts are told apart by the light round him, his specials by theirs or by what the game says.
      swings: attacks.magic.anim, casts: { [attacks.magic.spot]: "magic", [attacks.ranged.spot]: "ranged" },
      styles: { fire: "magic", shadow: "ranged" },
      specials: [special(specials.rockfall, "fire"), special(specials.spike, "shadow"), special(specials.meteor, "fire"), special(specials.stomp, "shadow")],
      glyphs: { size: glyphs.size, elements: { [glyphs.ids.fire]: "fire", [glyphs.ids.shadow]: "shadow" }, says: glyphs.messages.absorb, major: glyphs.major.map(([gx, gy]) => ({ x: gx, y: gy })) },
      waves: Object.values(hazards.wave.spot),
      streaks: { graphic: hazards.streak.spot, tilesPerTick: 2 },
      crash: { rock: phase3.crash.rock, lands: phase3.crash.shadowTicks, reach: phase3.crash.reach, steps: 5 },
      flares: { npc: npcs.voidFlare },
      judge: {
        npc: npcs.judge, answers: { [judge.icons.meleeRanged]: "magic", [judge.icons.rangedMagic]: "melee" },
        stone: { id: judge.stones.id, option: "Jump", reach: 3 }, platform: judge.platformY, surge: judge.surge.npc,
        fireball: { graphic: judge.fireball.warnSpot, lands: judge.fireball.hitTicks },
      },
    },
  };
}

module.exports = { bossFight };
