/*
 * Home bounds and hotspot material data adapted from RuneLite Mahogany Homes,
 * Copyright (c) 2020–2022, TheStonedTurtle. BSD 2-Clause, see LICENSE.
 */
type Hotspot = readonly [id: number, buildPlanks: number, steelRepair?: true];
type Home = {
    npc: number;
    bounds: readonly [x: number, y: number, width: number, height: number];
    hotspots: readonly Hotspot[];
};

// Each position in hotspots matches the corresponding shared display varbit.
export const HOMES: Record<string, Home> = {
    Bob: { npc: 10414, bounds: [3234, 3482, 10, 10], hotspots: [[39981, 4], [39982, 0], [39983, 2], [39984, 2], [39985, 2], [39986, 2], [39987, 2], [39988, 2]] },
    Jeff: { npc: 10415, bounds: [3235, 3445, 10, 12], hotspots: [[39989, 3], [39990, 2], [39991, 2], [39992, 3], [39993, 2], [39994, 2], [39995, 0], [39996, 1]] },
    Sarah: { npc: 10416, bounds: [3232, 3381, 8, 7], hotspots: [[39997, 3], [39998, 2], [39999, 2], [40000, 2], [40286, 0, true], [40001, 2]] },
    Tau: { npc: 10417, bounds: [3043, 3340, 10, 11], hotspots: [[40083, 0, true], [40084, 3], [40085, 3], [40086, 2], [40087, 2], [40088, 2], [40295, 0]] },
    Norman: { npc: 3266, bounds: [3034, 3341, 8, 8], hotspots: [[40296, 0, true], [40089, 0], [40090, 3], [40091, 3], [40092, 2], [40093, 2], [40094, 2]] },
    Larry: { npc: 10418, bounds: [3033, 3360, 10, 9], hotspots: [[40297, 0, true], [40095, 2], [40096, 2], [40097, 3], [40298, 0], [40098, 3], [40099, 0]] },
    Noella: { npc: 10419, bounds: [2652, 3317, 15, 8], hotspots: [[40156, 2], [40157, 2], [40158, 0], [40159, 0], [40160, 2], [40161, 3], [40162, 3], [40163, 0]] },
    Ross: { npc: 10420, bounds: [2609, 3313, 11, 9], hotspots: [[40164, 0, true], [40165, 2], [40166, 2], [40167, 3], [40168, 0], [40169, 2], [40170, 0]] },
    Jess: { npc: 10421, bounds: [2611, 3290, 14, 7], hotspots: [[40171, 2], [40172, 2], [40173, 2], [40174, 2], [40175, 3], [40176, 3], [40177, 0], [40299, 0, true]] },
    Mariah: { npc: 10422, bounds: [1762, 3618, 10, 7], hotspots: [[40002, 3], [40287, 0, true], [40003, 2], [40288, 2], [40004, 2], [40005, 2], [40006, 2], [40289, 0]] },
    Leela: { npc: 10423, bounds: [1781, 3589, 9, 8], hotspots: [[40007, 2], [40008, 2], [40290, 0, true], [40291, 3], [40009, 3], [40010, 0], [40292, 2]] },
    Barbara: { npc: 10424, bounds: [1746, 3531, 10, 11], hotspots: [[40011, 0], [40293, 0, true], [40012, 3], [40294, 2], [40013, 2], [40014, 1], [40015, 1]] },
};
