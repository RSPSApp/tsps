// The multi-combat zones of world.json against live OSRS. Captured tiles come from rsprox recordings of
// multiway_indicator (varbit 4605): a tile where it was on and, where one was walked within 6 tiles,
// the nearest tile outside the zone where it was off. "Wiki map only" tiles are inside the Wiki's
// multicombat map (Module:DeadmanAnnihilationMulticombatZones.json, revision 15119386) and in no capture.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

process.chdir(path.join(__dirname, '..'));
const { AreaManager } = require('../dist/game/model/areas/AreaManager');
const { Location } = require('../dist/game/model/Location');
const { Boundary } = require('../dist/game/model/Boundary');
const { WORLD_ZONE_BOUNDARIES, isMultiCombatZone } = require('../dist/game/definition/WorldDefinition');

const inMulti = (x, y, z) => {
  const location = new Location(x, y, z);
  return AreaManager.inMulti({ getArea: () => null, getLocation: () => location });
};
const check = (samples) => assert.deepEqual(
  samples.filter(([x, y, z, multi]) => inMulti(x, y, z) !== multi), [], 'x, y, plane, multi on live, place');

// [x, y, plane, multi, place]
const SAMPLES = [
  [1194, 3452, 0, true, "The Stranglewood"],
  [1212, 3402, 1, true, "The Stranglewood, upper floor"], // Wiki map only
  [1235, 3395, 2, true, "The Stranglewood, upper floor"], // Wiki map only
  [1260, 3489, 0, true, "Mountain trolls, Mount Quidamortem"],
  [1261, 3488, 0, false, "Mountain trolls, Mount Quidamortem"],
  [1242, 3069, 0, true, "Tlati Rainforest, around the Gemstone Crab's south mine"],
  [1242, 3070, 0, false, "Tlati Rainforest, around the Gemstone Crab's south mine"],
  [1247, 3044, 1, true, "Tlati Rainforest, around the Gemstone Crab's south mine, upper floor"], // Wiki map only
  [1247, 3044, 2, true, "Tlati Rainforest, around the Gemstone Crab's south mine, upper floor"], // Wiki map only
  [1412, 2889, 0, true, "Aldarin"],
  [1412, 2891, 0, false, "Aldarin"],
  [1388, 2861, 1, true, "Aldarin, upper floor"], // Wiki map only
  [1381, 2863, 2, true, "Aldarin, upper floor"], // Wiki map only
  [1411, 3535, 0, true, "Lizardmen and Shayzien soldiers, west of Shayzien"],
  [1412, 3535, 0, false, "Lizardmen and Shayzien soldiers, west of Shayzien"],
  [1410, 3542, 1, true, "Lizardmen and Shayzien soldiers, west of Shayzien, upper floor"], // Wiki map only
  [1410, 3542, 2, true, "Lizardmen and Shayzien soldiers, west of Shayzien, upper floor"], // Wiki map only
  [1410, 3534, 3, true, "Lizardmen and Shayzien soldiers, west of Shayzien, upper floor"], // Wiki map only
  [1435, 3651, 0, true, "West of Shayzien"],
  [1435, 3652, 0, false, "West of Shayzien"],
  [1436, 3711, 0, true, "Lizardman Canyon"], // Wiki map only
  [1428, 3189, 0, true, "Ralos' Rise"],
  [1428, 3191, 0, false, "Ralos' Rise"],
  [1451, 3184, 1, true, "Ralos' Rise, upper floor"], // Wiki map only
  [1451, 3184, 2, true, "Ralos' Rise, upper floor"], // Wiki map only
  [1447, 3180, 3, true, "Ralos' Rise, upper floor"], // Wiki map only
  [1440, 3597, 0, true, "Shayzien graveyard"],
  [1440, 3599, 0, false, "Shayzien graveyard"],
  [1440, 3590, 1, true, "Shayzien graveyard, upper floor"], // Wiki map only
  [1475, 3557, 0, true, "Shayzien"],
  [1474, 3557, 0, false, "Shayzien"],
  [1496, 3551, 1, true, "Shayzien, upper floor"], // Wiki map only
  [1497, 3553, 2, true, "Shayzien, upper floor"], // Wiki map only
  [1516, 3562, 3, true, "Shayzien, upper floor"], // Wiki map only
  [1471, 3687, 0, true, "Lizardmen, north of Shayzien"],
  [1470, 3687, 0, false, "Lizardmen, north of Shayzien"],
  [1504, 3409, 0, true, "Land's End"],
  [1505, 3408, 0, false, "Land's End"],
  [1508, 3415, 1, true, "Land's End, upper floor"], // Wiki map only
  [1513, 2972, 0, true, "Sunset Coast"],
  [1514, 2971, 0, false, "Sunset Coast"],
  [1514, 2968, 1, true, "Sunset Coast, upper floor"],
  [1517, 2989, 2, true, "Sunset Coast, upper floor"], // Wiki map only
  [1507, 2989, 3, true, "Sunset Coast, upper floor"], // Wiki map only
  [1509, 3123, 0, true, "Dire wolves, Varlamore"],
  [1511, 3124, 0, false, "Dire wolves, Varlamore"],
  [1506, 3761, 0, true, "Lovakengj, south-west"], // Wiki map only
  [1506, 3770, 1, true, "Lovakengj, south-west, upper floor"], // Wiki map only
  [1517, 3278, 0, true, "The Hueycoatl's mountain"], // Wiki map only
  [1516, 3833, 0, true, "Lovakengj, north-west"], // Wiki map only
  [1517, 3833, 1, true, "Lovakengj, north-west, upper floor"], // Wiki map only
  [1593, 3913, 0, true, "Ice giants, south-west of the Wintertodt"],
  [1594, 3914, 0, false, "Ice giants, south-west of the Wintertodt"],
  [1555, 3783, 0, true, "Lovakengj"], // Wiki map only
  [1556, 3783, 1, true, "Lovakengj, upper floor"], // Wiki map only
  [1562, 3759, 0, true, "Lovakengj, south-east"],
  [1560, 3759, 0, false, "Lovakengj, south-east"],
  [1567, 3758, 1, true, "Lovakengj, south-east, upper floor"], // Wiki map only
  [1720, 3510, 0, true, "Woodcutting Guild and the woods around it"],
  [1720, 3509, 0, false, "Woodcutting Guild and the woods around it"],
  [1574, 3493, 1, true, "Woodcutting Guild and the woods around it, upper floor"],
  [1571, 3487, 2, true, "Woodcutting Guild and the woods around it, upper floor"], // Wiki map only
  [1579, 3819, 0, true, "Arceuus, Tower of Magic"], // Wiki map only
  [1579, 3819, 1, true, "Arceuus, Tower of Magic, upper floor"], // Wiki map only
  [1579, 3819, 2, true, "Arceuus, Tower of Magic, upper floor"], // Wiki map only
  [1579, 3819, 3, true, "Arceuus, Tower of Magic, upper floor"], // Wiki map only
  [1583, 3595, 0, true, "Bandits, south-west of Kourend Castle"], // Wiki map only
  [1586, 3594, 1, true, "Bandits, south-west of Kourend Castle, upper floor"], // Wiki map only
  [1581, 3433, 0, true, "Barbarians, south of the Woodcutting Guild"], // Wiki map only
  [1747, 2939, 0, true, "Varlamore's south coast"],
  [1749, 2940, 0, false, "Varlamore's south coast"],
  [1680, 2919, 1, true, "Varlamore's south coast, upper floor"], // Wiki map only
  [1636, 2919, 2, true, "Varlamore's south coast, upper floor"], // Wiki map only
  [1633, 2919, 3, true, "Varlamore's south coast, upper floor"], // Wiki map only
  [1628, 3658, 0, true, "Kourend Castle"],
  [1628, 3657, 0, false, "Kourend Castle"],
  [1614, 3680, 1, true, "Kourend Castle, upper floor"],
  [1616, 3686, 2, true, "Kourend Castle, upper floor"],
  [1624, 3673, 3, true, "Kourend Castle, upper floor"], // Wiki map only
  [1650, 3782, 0, true, "Arceuus"],
  [1649, 3782, 0, false, "Arceuus"],
  [1685, 3785, 1, true, "Arceuus, upper floor"],
  [1686, 3757, 2, true, "Arceuus, upper floor"], // Wiki map only
  [1697, 3793, 3, true, "Arceuus, upper floor"], // Wiki map only
  [1639, 3243, 0, true, "Twilight Emissaries, Varlamore"],
  [1638, 3244, 0, false, "Twilight Emissaries, Varlamore"],
  [1668, 3245, 1, true, "Twilight Emissaries, Varlamore, upper floor"], // Wiki map only
  [1665, 3234, 2, true, "Twilight Emissaries, Varlamore, upper floor"], // Wiki map only
  [1662, 3233, 3, true, "Twilight Emissaries, Varlamore, upper floor"], // Wiki map only
  [1681, 3127, 0, true, "Civitas illa Fortis"],
  [1681, 3126, 0, false, "Civitas illa Fortis"],
  [1639, 3155, 1, true, "Civitas illa Fortis, upper floor"],
  [1650, 3156, 2, true, "Civitas illa Fortis, upper floor"],
  [1681, 3160, 3, true, "Civitas illa Fortis, upper floor"], // Wiki map only
  [1640, 3609, 0, true, "South of Kourend Castle"], // Wiki map only
  [1863, 3490, 2, true, "Hosidius sand crab coast, upper floor"], // Wiki map only
  [1756, 3495, 0, true, "Hosidius, south"],
  [1757, 3496, 0, false, "Hosidius, south"],
  [1747, 3495, 1, true, "Hosidius, south, upper floor"], // Wiki map only
  [1740, 3615, 0, true, "Hosidius farm, north"],
  [1739, 3616, 0, false, "Hosidius farm, north"],
  [1742, 3616, 1, true, "Hosidius farm, north, upper floor"], // Wiki map only
  [1788, 3687, 0, true, "Port Piscarilius"],
  [1788, 3688, 0, false, "Port Piscarilius"],
  [1776, 3700, 1, true, "Port Piscarilius, upper floor"], // Wiki map only
  [1802, 3736, 2, true, "Port Piscarilius, upper floor"], // Wiki map only
  [1771, 3700, 3, true, "Port Piscarilius, upper floor"], // Wiki map only
  [1766, 3639, 0, true, "Hosidius cow pen"],
  [1767, 3640, 0, false, "Hosidius cow pen"],
  [1752, 3523, 0, true, "Hosidius, centre south"], // Wiki map only
  [1746, 3552, 0, true, "Hosidius, centre"],
  [1745, 3551, 0, false, "Hosidius, centre"],
  [1755, 3601, 0, true, "Hosidius, town square"],
  [1754, 3600, 0, false, "Hosidius, town square"],
  [1767, 3598, 1, true, "Hosidius, town square, upper floor"], // Wiki map only
  [1776, 3513, 0, true, "Hosidius goblins"],
  [1777, 3513, 0, false, "Hosidius goblins"],
  [1824, 3106, 0, true, "Eastern Varlamore"], // Wiki map only
  [1825, 3106, 1, true, "Eastern Varlamore, upper floor"], // Wiki map only
  [2135, 3862, 0, true, "Lunar Isle"],
  [2134, 3863, 0, false, "Lunar Isle"],
  [2126, 3893, 1, true, "Lunar Isle, upper floor"],
  [2130, 3899, 2, true, "Lunar Isle, upper floor"],
  [2140, 3900, 3, true, "Lunar Isle, upper floor"], // Wiki map only
  [2208, 2911, 0, true, "South of Tirannwen"], // Wiki map only
  [2209, 2912, 1, true, "South of Tirannwen, upper floor"], // Wiki map only
  [2195, 2988, 0, true, "South-west Tirannwen"], // Wiki map only
  [2225, 3809, 0, true, "Pirates' Cove"],
  [2214, 3802, 1, true, "Pirates' Cove, upper floor"],
  [2214, 3798, 2, true, "Pirates' Cove, upper floor"],
  [2221, 3792, 3, true, "Pirates' Cove, upper floor"],
  [2224, 3294, 0, true, "Western Tirannwen"], // Wiki map only
  [2268, 3073, 0, true, "Southern Tirannwen"], // Wiki map only
  [2263, 3073, 1, true, "Southern Tirannwen, upper floor"], // Wiki map only
  [2279, 3092, 0, true, "Southern Tirannwen, by Lady Carys Hefin"],
  [2283, 3095, 1, true, "Southern Tirannwen, by Lady Carys Hefin, upper floor"], // Wiki map only
  [2303, 3095, 2, true, "Southern Tirannwen, by Lady Carys Hefin, upper floor"], // Wiki map only
  [2303, 3095, 3, true, "Southern Tirannwen, by Lady Carys Hefin, upper floor"], // Wiki map only
  [2290, 3361, 0, true, "Northern Tirannwen"], // Wiki map only
  [2335, 3359, 0, true, "North-east Tirannwen"], // Wiki map only
  [2343, 3649, 0, true, "Piscatoris Fishing Colony"],
  [2341, 3647, 0, false, "Piscatoris Fishing Colony"],
  [2317, 3832, 0, true, "Jatizso and Neitiznot"],
  [2317, 3831, 0, false, "Jatizso and Neitiznot"],
  [2378, 3848, 0, true, "Neitiznot, north"],
  [2464, 3516, 0, true, "Gnome Stronghold, north"], // Wiki map only
  [2486, 3046, 0, true, "Jiggig"],
  [2485, 3045, 0, false, "Jiggig"],
  [2483, 3051, 1, true, "Jiggig, upper floor"], // Wiki map only
  [2479, 3045, 2, true, "Jiggig, upper floor"], // Wiki map only
  [2500, 3896, 0, true, "Penguins, Miscellania"],
  [2520, 3208, 0, true, "Battlefield, south of West Ardougne"],
  [2520, 3207, 0, false, "Battlefield, south of West Ardougne"],
  [2650, 2962, 0, true, "Feldip Hills, by Rantz"], // Wiki map only
  [2661, 3447, 0, true, "Ranging Guild"],
  [2662, 3448, 0, false, "Ranging Guild"],
  [2668, 3428, 2, true, "Ranging Guild, upper floor"], // Wiki map only
  [2664, 3228, 0, true, "Necromancer Tower"],
  [2662, 3227, 0, false, "Necromancer Tower"],
  [2669, 3243, 1, true, "Necromancer Tower, upper floor"], // Wiki map only
  [2721, 2767, 0, true, "Ape Atoll"],
  [2798, 2798, 1, true, "Ape Atoll, upper floor"],
  [2745, 2750, 2, true, "Ape Atoll, upper floor"], // Wiki map only
  [2750, 2751, 3, true, "Ape Atoll, upper floor"], // Wiki map only
  [2797, 2937, 0, true, "Kharazi Jungle"],
  [2798, 2939, 0, false, "Kharazi Jungle"],
  [2811, 2916, 1, true, "Kharazi Jungle, upper floor"], // Wiki map only
  [2811, 2915, 2, true, "Kharazi Jungle, upper floor"], // Wiki map only
  [2821, 2914, 3, true, "Kharazi Jungle, upper floor"], // Wiki map only
  [2816, 3463, 0, true, "White Wolf Mountain"],
  [2815, 3462, 0, false, "White Wolf Mountain"],
  [2817, 3487, 1, true, "White Wolf Mountain, upper floor"], // Wiki map only
  [2816, 3487, 2, true, "White Wolf Mountain, upper floor"], // Wiki map only
  [2816, 3487, 3, true, "White Wolf Mountain, upper floor"], // Wiki map only
  [2852, 3936, 0, true, "Weiss"],
  [2850, 3936, 0, false, "Weiss"],
  [2939, 3814, 0, true, "West of the western Wilderness Chaos Temple"],
  [2940, 3824, 1, true, "West of the western Wilderness Chaos Temple, upper floor"], // Wiki map only
  [2929, 3519, 0, true, "Chaos Temple, Asgarnia"],
  [2928, 3520, 0, false, "Chaos Temple, Asgarnia"],
  [2939, 3517, 1, true, "Chaos Temple, Asgarnia, upper floor"],
  [3031, 3313, 0, true, "Falador and the farm south of it"],
  [3032, 3314, 0, false, "Falador and the farm south of it"],
  [2945, 3041, 0, true, "Ship Yard, Karamja"],
  [2944, 3041, 0, false, "Ship Yard, Karamja"],
  [2998, 3032, 1, true, "Ship Yard, Karamja, upper floor"],
  [3114, 3173, 0, true, "Wizards' Tower"],
  [3114, 3174, 0, false, "Wizards' Tower"],
  [3104, 3161, 1, true, "Wizards' Tower, upper floor"],
  [3104, 3161, 2, true, "Wizards' Tower, upper floor"],
  [3107, 3160, 3, true, "Wizards' Tower, upper floor"], // Wiki map only
  [3102, 3250, 0, true, "Draynor jail"],
  [3101, 3250, 0, false, "Draynor jail"],
  [3124, 3240, 1, true, "Draynor jail, upper floor"], // Wiki map only
  [3116, 3245, 3, true, "Draynor jail, upper floor"], // Wiki map only
  [3175, 3005, 0, true, "Bandit Camp, Kharidian Desert"],
  [3175, 3006, 0, false, "Bandit Camp, Kharidian Desert"],
  [3172, 2979, 1, true, "Bandit Camp, Kharidian Desert, upper floor"], // Wiki map only
  [3172, 2982, 2, true, "Bandit Camp, Kharidian Desert, upper floor"], // Wiki map only
  [3281, 3199, 0, true, "Al Kharid, the palace and south"],
  [3282, 3200, 0, false, "Al Kharid, the palace and south"],
  [3286, 3191, 1, true, "Al Kharid, the palace and south, upper floor"],
  [3286, 3191, 2, true, "Al Kharid, the palace and south, upper floor"],
  [3295, 3175, 3, true, "Al Kharid, the palace and south, upper floor"], // Wiki map only
  [3489, 3391, 0, true, "Mort Myre Swamp"],
  [3488, 3392, 0, false, "Mort Myre Swamp"],
  [3519, 3358, 1, true, "Mort Myre Swamp, upper floor"], // Wiki map only
  [3519, 3358, 2, true, "Mort Myre Swamp, upper floor"], // Wiki map only
  [3512, 3234, 0, true, "Burgh de Rott"],
  [3511, 3234, 0, false, "Burgh de Rott"],
  [3513, 3239, 2, true, "Burgh de Rott, upper floor"],
  [3594, 3421, 0, true, "Mort Myre, east"], // Wiki map only
  [3633, 3455, 0, true, "Mort Myre, north-east"],
  [3633, 3456, 0, false, "Mort Myre, north-east"],
  [3615, 3421, 1, true, "Mort Myre, north-east, upper floor"], // Wiki map only
  [3692, 3441, 0, true, "Mort Myre, far east"], // Wiki map only
  [3260, 6051, 0, true, "Prifddinas, the Gladiators' ring"],
  [3262, 6050, 0, false, "Prifddinas, the Gladiators' ring"],
  [1752, 5237, 0, true, "Mole Hole"],
  [1890, 4409, 0, true, "Waterbirth Island Dungeon, above the Dagannoth Kings"],
  [1862, 4406, 1, true, "Waterbirth Island Dungeon, above the Dagannoth Kings"],
  [1810, 4405, 2, true, "Waterbirth Island Dungeon, above the Dagannoth Kings"],
  [1799, 4406, 3, true, "Waterbirth Island Dungeon, above the Dagannoth Kings"],
  [2391, 4238, 0, true, "Sophanem Dungeon, lower floor"],
  [2166, 4409, 2, true, "Sophanem Dungeon, upper floor"],
  [2297, 4298, 0, true, "Contact!, Osman's cave"],
  [1935, 4425, 3, true, "Pyramid antechamber, Sophanem"],
  [2400, 4835, 0, true, "Nature Altar"],
  [2580, 4845, 0, true, "Fire Altar"],
  [2656, 4829, 0, true, "Earth Altar"],
  [2842, 4831, 0, true, "Air Altar"],
  [2445, 5180, 0, true, "Mor Ul Rek"],
  [2539, 4712, 0, true, "Mage Arena bank"],
  [2509, 4689, 0, true, "Mage Arena, god statues"],
  [2515, 10001, 0, true, "Lighthouse Dungeon"],
  [2516, 4624, 0, true, "Lighthouse Dungeon, the Dagannoth mother's cave"],
  [2515, 4622, 0, false, "Lighthouse Dungeon, the Dagannoth mother's cave"],
  [2648, 9856, 0, true, "Temple of Ikov, north"],
  [2648, 9855, 0, false, "Temple of Ikov, north"],
  [2716, 9888, 0, true, "Elemental Workshop"],
  [2728, 5072, 0, true, "Shadow Dungeon, east"],
  [2727, 5072, 0, false, "Shadow Dungeon, east"],
  [2800, 4429, 0, true, "Haunted Mine, boss and crystal rooms"],
  [2838, 10124, 0, true, "Keldagrim, river mines"],
  [2843, 10340, 0, true, "Weiss salt mine, east"],
  [2841, 10340, 0, false, "Weiss salt mine, east"],
  [2981, 9591, 0, true, "Asgarnian Ice Dungeon"],
  [2982, 9591, 0, false, "Asgarnian Ice Dungeon"],
  [2975, 9811, 0, true, "Dwarven Mine, Hammerspike's hideout"],
  [2976, 9810, 0, false, "Dwarven Mine, Hammerspike's hideout"],
  [3039, 4835, 0, true, "Abyss"],
  [3296, 6428, 0, true, "Ancient Vault"],
  [3312, 9612, 0, true, "Dorgeshuun Mine, by Mistag"],
  [3311, 9613, 0, false, "Dorgeshuun Mine, by Mistag"],
  [3438, 9254, 0, true, "Ruins of Ullek tomb, lower floor"],
  [3445, 9248, 2, true, "Ruins of Ullek tomb, upper floor"],
  [3490, 9631, 0, true, "Burgh de Rott inn basement"],
  [3506, 9833, 0, true, "Myreque tunnel, Mort Myre"],
  [3507, 9832, 0, false, "Myreque tunnel, Mort Myre"],
  [3577, 4604, 0, true, "Zemouregal's Fort"],
  [3618, 9473, 0, true, "Guardians of the Rift"],
  [3611, 9730, 0, true, "Meiyerditch Laboratories, east"],
  [3611, 9729, 0, false, "Meiyerditch Laboratories, east"],
  [3693, 9848, 0, true, "Morytania Spider Cave"],
  [3692, 9851, 0, false, "Morytania Spider Cave"],
  [3917, 4916, 0, true, "Varrock during Defender of Varrock"],
  [3908, 4969, 1, true, "Varrock Palace during Defender of Varrock"],
  [3908, 4969, 2, true, "Varrock Palace during Defender of Varrock"],
  [4106, 4681, 1, true, "While Guthix Sleeps, Black Knight catacombs"],
  [4104, 4798, 2, true, "While Guthix Sleeps, Black Knight catacombs"],
  [4113, 4842, 1, true, "While Guthix Sleeps, Lucien's dark squall base"],
  [4142, 4854, 2, true, "While Guthix Sleeps, Lucien's dark squall base"],
  [2441, 9163, 1, true, "Monkey Madness II, maniacal monkey caves"],
  [2572, 9168, 1, true, "Monkey Madness II, maze"],
  [2837, 8922, 1, true, "Deep-sea dive with the giant lobster"],
  [1311, 9552, 0, true, "Doom of Mokhaiotl's entrance cave"],
  [1311, 9430, 2, true, "Crypt of Tonali"],
  [3148, 7584, 0, true, "Castle Drakan, dungeon"],
  [3166, 7711, 0, true, "Castle Drakan, halls"],
  [3182, 7469, 0, true, "Castle Drakan, laboratory"],
  [3116, 7473, 2, true, "Ivandis' tomb tunnel"],
  [1766, 3620, 1, true, "Hosidius, house upstairs"],
  [2084, 2730, 0, true, "Shipyard"],
  [2590, 2220, 0, true, "Wyrmscraig"],
  [2589, 2220, 0, false, "Wyrmscraig"],
  [2133, 3900, 2, true, "Lunar Isle, the pirate ship's upper deck"],
  [2880, 3757, 0, true, "Trollheim, the ice wolves' pass"],
  [2879, 3757, 0, false, "Trollheim, the ice wolves' pass"],
  [2886, 3727, 0, true, "Trollheim, south of the ice wolves"],
  [2885, 3728, 0, false, "Trollheim, south of the ice wolves"],
  [3693, 9850, 0, true, "Morytania Spider Cave, the passage south"],
  [3692, 9851, 0, false, "Morytania Spider Cave, the passage south"],
  [3887, 6382, 1, true, "Deep-sea dive, the diving bell"],
  [2536, 10143, 0, true, "Waterbirth Island Dungeon, the ladder room"],
  [2545, 10151, 0, true, "Waterbirth Island Dungeon, the ladder room"],
  [2535, 10143, 0, false, "Waterbirth Island Dungeon, the ladder room"],
  [2545, 10152, 0, false, "Waterbirth Island Dungeon, the ladder room"],
  [1886, 4380, 0, true, "Waterbirth Island Dungeon, lower floors"],
  [1957, 4370, 0, true, "Waterbirth Island Dungeon, lower floors"],
  [1797, 4376, 1, true, "Waterbirth Island Dungeon, lower floors"],
  [1957, 4374, 1, true, "Waterbirth Island Dungeon, lower floors"],
  [1797, 4383, 2, true, "Waterbirth Island Dungeon, lower floors"],
  [1960, 4391, 2, true, "Waterbirth Island Dungeon, lower floors"],
  [1799, 4406, 3, true, "Waterbirth Island Dungeon, lower floors"],
  [1975, 4407, 3, true, "Waterbirth Island Dungeon, lower floors"],
  [1924, 4432, 0, true, "Pyramid Plunder"],
  [1979, 4458, 0, true, "Pyramid Plunder"],
  [1934, 4450, 2, true, "Pyramid Plunder"],
  [1968, 4420, 2, true, "Pyramid Plunder"],
  [1932, 4428, 3, true, "Pyramid Plunder"],
  [1968, 4450, 3, true, "Pyramid Plunder"],
  [3015, 5583, 0, true, "Ourania Cave"],
  [3064, 5600, 0, true, "Ourania Cave"],
  [3023, 4515, 0, true, "Enchanted Valley"],
  [3044, 4532, 0, true, "Enchanted Valley"],
  [2902, 10337, 0, true, "Ghorrock Dungeon"],
  [2927, 10353, 0, true, "Ghorrock Dungeon"],
  [3018, 6427, 0, true, "Ghorrock Prison"],
  [3039, 6432, 0, true, "Ghorrock Prison"],
  [2012, 6435, 0, true, "The Scar"],
  [2064, 6436, 0, true, "The Scar"],
  [1283, 9496, 1, true, "The ruins before the Doom of Mokhaiotl's entrance"],
  [1312, 9483, 1, true, "The ruins before the Doom of Mokhaiotl's entrance"],
  [2409, 4715, 0, true, "Viyeldi caves"],
  [2412, 4714, 0, true, "Viyeldi caves"],
  [3096, 3432, 1, true, "Barbarian Village, the tower's upper floors"],
  [3097, 3432, 1, true, "Barbarian Village, the tower's upper floors"],
  [3094, 3428, 2, true, "Barbarian Village, the tower's upper floors"],
  [3098, 3427, 2, true, "Barbarian Village, the tower's upper floors"],
  [3369, 9318, 0, true, "Genie's cave, Nardah"],
  [3374, 9307, 0, true, "Genie's cave, Nardah"],
  [2384, 10259, 1, true, "Ice Troll Caves, the Ice Troll King's lair"],
  [2397, 10258, 1, true, "Ice Troll Caves, the Ice Troll King's lair"],
  [2385, 10263, 1, true, "Ice Troll Caves, the Ice Troll King's lair"],
  [1829, 9972, 0, true, "Forthos Dungeon, the temple"],
  [1831, 9975, 0, true, "Forthos Dungeon, the temple"],
  [2960, 4780, 0, true, "Abyssal Nexus, south-west chamber"],
  [3006, 4786, 0, true, "Abyssal Nexus, south-west chamber"],
  [3010, 4783, 0, false, "Abyssal Nexus, south-west chamber"],
  [3075, 4759, 0, true, "Abyssal Nexus, south-east chamber"],
  [3120, 4770, 0, true, "Abyssal Nexus, south-east chamber"],
  [3070, 4765, 0, false, "Abyssal Nexus, south-east chamber"],
];

test('multi-combat zones follow the captured indicator and the Wiki map', () => check(SAMPLES));

test('the places #7969 reported are multi-combat', () => check([
  [3034, 3305, 0, true, 'the dairy cows south of Falador'],
  [3109, 3164, 0, true, "Wizards' Tower"],
  [3109, 3161, 1, true, "Wizards' Tower, first floor"],
  [3125, 3242, 0, true, 'Draynor jail'],
  [2667, 3427, 0, true, 'the Ranging Guild'],
  [2750, 2780, 0, true, 'Ape Atoll'],
]));

test('single-way ground once listed as multi-combat', () => check([
  [2906, 3611, 0, false, 'between Death Plateau and Trollheim'], // rsprox local 1001676, 1001997
  [2916, 3620, 0, false, 'between Death Plateau and Trollheim'],
  [2860, 3604, 0, true, "Death Plateau's thrower trolls"],
  [1350, 3098, 0, false, 'south of the Gemstone Crab east mine'], // off in 7 recordings
  [1352, 3115, 0, true, 'the Gemstone Crab east mine'],
]));

test("each Gryphon Cave is multi-combat in its southern room only", () => check([
  // Wiki (Gryphon, Gryphon Caves); no source has the edges, so these are tiles well inside each room.
  [3110, 8850, 0, true, 'north-western cave, southern room'],
  [3112, 8857, 0, true, 'north-western cave, southern room, by the passages'],
  [3092, 8870, 0, false, 'north-western cave, western room'],
  [3117, 8872, 0, false, 'north-western cave, eastern room'], // off in a local recording, x 3117-3125
  [3125, 8880, 0, false, 'north-western cave, the entrance'], // off in the same recording
  [3214, 8848, 0, true, 'south-eastern cave, south-western room'],
  [3219, 8854, 0, true, 'south-eastern cave, south-western room, by the passage'],
  [3220, 8870, 0, false, 'south-eastern cave, north-western room'],
  [3240, 8861, 0, false, 'south-eastern cave, eastern room'],
  [3237, 8882, 0, false, 'south-eastern cave, the entrance'],
]));

test("Kruk's Dungeon and the Ape Atoll Dungeon are multi-combat, bar the trapdoor's and exit rope's rooms", () => check([
  // rsprox.net recording 1156 (Leagues VI) through varp 1021.
  [2509, 9173, 1, false, "under the trapdoor"], [2511, 9179, 1, false, "under the trapdoor, north"],
  [2509, 9169, 1, false, "the last single-way tile captured"], [2509, 9167, 1, true, "the first multi-combat one"],
  [2508, 9165, 1, true, "towards the first hole"], [2316, 9158, 1, true, "the lower floor, by the first rope"],
  [2371, 9155, 1, true, "the lower floor, among the maniacal monkeys"], [2360, 9150, 1, true, "where it teleported out"],
  // The Wiki's "the tunnels are all multi-combat"; in no capture.
  [2380, 9210, 1, true, "the lower floor, the archers' cave"], [2350, 9250, 1, true, "the lower floor, north"],
  [2640, 9060, 1, true, "the tanking route, south-east"], [2658, 9175, 1, true, "the tanking route, east"],
  [2580, 9265, 1, true, "the northern corridor"],
  [2637, 9114, 0, true, "the tanking route, down the steps in the east"], [2653, 9119, 1, true, "up those steps"],
  [2504, 9064, 0, true, "down the steps in the south-west"], [2675, 9038, 0, true, "down the steps in the south-east"],
  [2631, 9265, 0, true, "down the steps in the north"], [2455, 9163, 1, true, "the lower floor, its eastern end"],
  // Ours: live fights Kruk in an instance, and nothing shows the exit rope's room, left single-way.
  [2530, 9215, 1, true, "Kruk's room"], [2510, 9208, 1, false, "the exit rope's room"],
  // rsprox c083e0bca0444119b7e065a14d8b64d3 through the Ape Atoll Dungeon.
  [2764, 9103, 0, true, "the Ape Atoll Dungeon, by its entrance"], [2700, 9120, 0, true, "its western end"],
]));

test('the Wilderness is multi-combat only where the captures show it', () => {
  check([
    [3100, 3630, 0, false, 'west of Ferox Enclave'], // off in 136 recordings from here to x 3186
    [3155, 3634, 0, false, 'east of Ferox Enclave'],
    [3190, 3680, 0, false, 'the west edge by the Graveyard of Shadows'], [3192, 3680, 0, true, 'inside that edge'],
    [3160, 3519, 0, false, 'south of the ditch'],
    [2998, 3950, 0, false, 'the Wilderness Agility Course'], [2998, 3916, 0, true, "the course's southern strip"],
    [2986, 3920, 0, true, "west of the course's entrance"],
    [3060, 3870, 0, false, 'north of the Lava Maze approach'],
    [3160, 3800, 0, true, 'west of the Graveyard of Shadows'],
    [3290, 3935, 1, true, "Rogues' Castle, upper floor"],
    [2950, 3820, 1, true, 'the western Chaos Temple, upper floor'],
    [3040, 3650, 0, true, "the Dark Warriors' Fortress"], [3250, 3900, 0, true, 'the Demonic Ruins side'],
  ]);
  // Only multi-combat changed there: the ground is as attackable as before.
  const { Wilderness } = require('../dist/game/content/wilderness/Wilderness');
  for (const [x, y] of [[3100, 3630], [2998, 3950], [3160, 3800], [3060, 3870]]) {
    assert.equal(Wilderness.isPvpArea(new Location(x, y, 0)), true, `${x},${y}`);
  }
});

test('the multi-combat index answers as a scan of the zones does', () => {
  const zones = WORLD_ZONE_BOUNDARIES['multi-combat'];
  const scan = (location) => zones.some((zone) => zone.inside(location));
  for (const zone of zones) {
    for (const x of [zone.getX() - 1, zone.getX(), zone.getX2(), zone.getX2() + 1]) {
      for (const y of [zone.getY() - 1, zone.getY(), zone.getY2(), zone.getY2() + 1]) {
        const location = new Location(x, y, zone.height);
        assert.equal(isMultiCombatZone(location), scan(location), `${x},${y},${zone.height}`);
      }
    }
  }
  // A zone added at runtime counts at once, and stops counting when removed.
  const added = new Boundary(3200, 3210, 3200, 3210, 0);
  assert.equal(inMulti(3205, 3205, 0), false);
  zones.push(added);
  assert.equal(inMulti(3205, 3205, 0), true);
  zones.splice(zones.indexOf(added), 1);
  assert.equal(inMulti(3205, 3205, 0), false);
});

// Wiki (Jormungand's Prison): the dagannoth are in multi-combat, the basilisks' part is single-way. The sign stays off from
// the landing at 2461,10417 down to the basilisk knights (rsprox 227/1862 ticks 9647-9673).
test("Jormungand's Prison: the dagannoth are in multi-combat, the way in and the basilisks are not", () => {
  const data = require('../data/definitions/npc-spawns.json');
  const spawns = (data.spawns ?? data).filter(({ x, y }) => x >= 2390 && x <= 2500 && y >= 10360 && y <= 10480);
  const tiles = (multi, ...ids) => spawns.filter(({ id }) => ids.includes(id)).map(({ x, y }) => [x, y, 0, multi, "Jormungand's Prison"]);
  const dagannoth = tiles(true, 7259, 7260), basilisks = tiles(false, 417, 9293);
  assert.deepEqual([dagannoth.length, basilisks.length], [62, 32]);
  const wayIn = [[2461, 10417], [2457, 10415], [2455, 10405], [2447, 10402], [2454, 10393], [2456, 10385]];
  // The caves go on below the spawns: a dagannoth walks out of the central one's mouth (rsprox 227/1862 ticks 9647-9655).
  const lowerEnds = [[2452, 10425], [2452, 10426], [2452, 10427], [2480, 10424]].map(([x, y]) => [x, y, 0, true, "Jormungand's Prison, a cave's lower end"]);
  check([...dagannoth, ...lowerEnds, ...basilisks, ...wayIn.map(([x, y]) => [x, y, 0, false, "Jormungand's Prison, the way in"])]);
});
