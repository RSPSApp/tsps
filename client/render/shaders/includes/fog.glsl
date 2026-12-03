#include "fog-height.glsl";

// Finite-height fog forms a ring in the horizontal plane. Unlimited fog retains the
// rounded-square scene boundary used by the stock client and older 117 HD settings.
float sceneFogFactor(vec3 worldPosition) {
    if (u_renderDistance < 0.0) return 0.0;
    float fogStart = min(u_fogDepth, u_renderDistance);
    float fogEnd = max(u_renderDistance, fogStart + 0.0001);
    vec2 playerOffset = worldPosition.xz - u_playerPos;
    if (u_fogHeight > 0.0) {
        return clamp((length(playerOffset) - fogStart) / (fogEnd - fogStart), 0.0, 1.0) * sceneFogHeight(worldPosition.y);
    }
    float rounding = min(FOG_CORNER_ROUNDING, fogEnd);
    vec2 q = abs(playerOffset) - fogEnd + rounding;
    float signedDistance = min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - rounding;
    return clamp(signedDistance / (fogEnd - fogStart) + 1.0, 0.0, 1.0);
}
