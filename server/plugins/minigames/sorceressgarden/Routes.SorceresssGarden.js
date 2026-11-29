"use strict";

/**
 * The elementals' patrol loops, read tile by tile from rsprox captures 227/01842, 227/01843
 * and 227/01863. Each walks one tile a tick round its loop; the lists hold the corners, in
 * walking order, and consecutive corners are joined by a straight (or diagonal) line.
 * The captures show two departures, neither copied here: 1801 and 1802 turn back on a player
 * who ran onto their tile (1802 for one step, 1801 also chasing off its loop).
 */
const ROUTES = Object.freeze({
  // Winter
  5796: [[2897, 5466], [2897, 5468], [2899, 5468], [2899, 5466], [2899, 5468], [2897, 5468]],
  5797: [[2891, 5470], [2897, 5470]],
  5798: [[2897, 5471], [2899, 5471], [2899, 5478], [2897, 5478]],
  5799: [[2896, 5481], [2896, 5483], [2900, 5483], [2900, 5480], [2898, 5480], [2897, 5481]],
  5800: [[2891, 5481], [2891, 5483], [2896, 5483], [2896, 5481]],
  5801: [[2889, 5485], [2900, 5485]],
  // Spring
  2956: [[2922, 5459], [2922, 5471]],
  2957: [[2924, 5461], [2924, 5463], [2928, 5463], [2928, 5461]],
  2958: [[2924, 5458], [2924, 5461], [2926, 5461], [2926, 5458]],
  2959: [[2928, 5458], [2928, 5460], [2934, 5460], [2934, 5458]],
  2960: [[2935, 5461], [2935, 5468]],
  2961: [[2928, 5469], [2935, 5469]],
  2962: [[2925, 5464], [2925, 5475]],
  2963: [[2931, 5470], [2931, 5477]],
  // Autumn
  5802: [[2898, 5460], [2908, 5460]],
  5803: [[2900, 5450], [2900, 5455]],
  5804: [[2899, 5449], [2905, 5449]],
  5805: [[2903, 5451], [2903, 5455], [2905, 5455], [2905, 5451]],
  5806: [[2904, 5457], [2917, 5457]],
  5807: [[2908, 5455], [2917, 5455]],
  // Summer
  1801: [[2907, 5483], [2907, 5488]],
  1802: [[2907, 5490], [2907, 5495]],
  1803: [[2910, 5487], [2910, 5493]],
  // A figure of eight.
  1804: [[2912, 5483], [2912, 5485], [2915, 5485], [2915, 5483], [2918, 5483], [2918, 5485], [2915, 5485], [2915, 5483]],
  1805: [[2921, 5486], [2923, 5486], [2923, 5490], [2923, 5486]],
  1806: [[2921, 5491], [2923, 5491], [2923, 5495], [2921, 5495]],
});

/** Every tile of one lap, one entry per tick; null for an id without a route. */
function routeTiles(npcId) {
  const corners = ROUTES[npcId];
  if (!corners) return null;
  const tiles = [];
  corners.forEach((from, index) => {
    const to = corners[(index + 1) % corners.length];
    let [x, y] = from;
    while (x !== to[0] || y !== to[1]) {
      tiles.push([x, y]);
      x += Math.sign(to[0] - x);
      y += Math.sign(to[1] - y);
    }
  });
  return tiles;
}

module.exports = { ROUTES, routeTiles };
