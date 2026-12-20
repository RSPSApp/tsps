const float PRIORITY_LAYER_EPSILON = 0.015;
const float TOP_PRIORITY_EXTRA_BIAS = 0.01;
// A worn item's decal group (a helm's visor) carries its rank over the item's base as vertex alpha
// 255 - rank (decalRankAlpha). It stays at the item's layer, so it keeps tying with the kits and the
// cape around it, and lifts one layer step per rank over its own base.
const float DECAL_RANK_BIAS = 0.015;

uint decalRankFromAlpha(uint alphaByte) {
    uint rank = 255u - alphaByte;
    return rank >= 1u && rank <= 3u ? rank : 0u;
}

void applyPriorityDepthBias(inout vec4 viewPos, uint priority) {
    uint priorityBand = priority & 0x7u;
    if (priorityBand == 0u) {
        return;
    }

    float layer = float(priorityBand);
    if (priorityBand == 7u) {
        layer += TOP_PRIORITY_EXTRA_BIAS / PRIORITY_LAYER_EPSILON;
    }

    viewPos.z += layer * PRIORITY_LAYER_EPSILON;
}
