"""Import RLHD's scoped model face rules and Legacy TzHaar reskin."""

import json
import sys
from pathlib import Path

from rlhd_areas import area_resolvers
from rlhd_colors import alternatives
from rlhd_materials import Materials, compile_model_materials, material_slots_with_flag, stock_texture_fallbacks

scene = Path(sys.argv[1]) / "src/main/resources/rs117/hd/scene"
target = Path(__file__).resolve().parents[2] / "game/plugins/hd/hdFaceOverrides.json"
gamevals = (scene / "gamevals.json").read_text()
gamevals = json.loads(gamevals[gamevals.index("{"):])
materials = Materials(scene)
overrides, authored_profiles, authored_slots = compile_model_materials(scene, materials)
_, _, expand_aabbs = area_resolvers(json.loads((scene / "areas.json").read_text()))

def flags(override, import_flat_normals):
    return (
        int(override.get("hideAsWaterEffect", False))
        | (int(override.get("hideVanillaShadows", False) and not override.get("retainVanillaShadowsInPvm")) << 1)
        | (int(override.get("retainVanillaShadowsInPvm", False) and override.get("hideHdShadowsInPvm", False)) << 2)
        | (int(not override.get("undoVanillaShading", True)) << 3)
        | (int(import_flat_normals and override.get("flatNormals", False)) << 4)
        | (int(override.get("doubleSidedFaces", False)) << 6)
    )


kinds = {
    "loc": ("objectIds", "objects"),
    "npc": ("npcIds", "npcs"),
    "gfx": ("graphicsObjectIds", "spotanims"),
    "projectile": ("projectileIds", "spotanims"),
}
MODEL_HIDDEN = 1 << 5
models = {kind: {} for kind in kinds}
area_models = {kind: {} for kind in kinds}
winter_profiles = []
for override, authored in zip(overrides, authored_profiles, strict=True):
    if override.get("seasonalTheme"):
        if override["seasonalTheme"] == "WINTER":
            winter_profiles.append(override)
        continue
    # The face shading tuple stores base flags and color rules. Nested
    # texture or custom face sidedness needs a matching rule in that tuple.
    textured = override.get("materialOverrides", {})
    ordered = override.get("materials", [])
    if (textured or ordered) and (override.get("doubleSidedFaces") or
            any(rule.get("doubleSidedFaces") for rule in (*textured.values(), *ordered))):
        raise ValueError(f"Model sidedness needs a nested face rule: {override['description']}")
    # The current renderer carries normals for characters, so only import NPC rules.
    import_flat_normals = bool(override.get("npcIds"))
    base = flags(override, import_flat_normals)
    colors = override.get("colorOverrides") or []
    applies = base or any(flags(color, import_flat_normals) for color in colors)
    shading = [[flags(color, import_flat_normals), alternatives(color.get("colors"))] for color in colors] if applies else []
    profile = [base, shading] if applies or authored is not None else None
    if authored is not None:
        profile.append(authored)
    scopes = override.get("areas") or []
    hidden_scopes = override.get("hideInAreas") or []
    hidden_profile = [base | MODEL_HIDDEN, *(profile[1:] if profile else [shading])]
    for kind, (key, gamevals_key) in kinds.items():
        selected = hidden_profile if kind == "loc" and override.get("hide") else profile
        for entity in override.get(key, []):
            entity_id = entity if isinstance(entity, int) else gamevals[gamevals_key][entity]
            if scopes:
                area_models[kind].setdefault(entity_id, []).append((scopes, selected))
            elif selected is not None:
                models[kind][entity_id] = selected
            else:
                models[kind].pop(entity_id, None)
            if hidden_scopes:
                # Upstream appends a hidden copy with the original color overrides.
                area_models[kind].setdefault(entity_id, []).append(
                    (hidden_scopes, hidden_profile if kind == "loc" else selected))


def is_hidden(profile):
    return profile is not None and (profile[0] & MODEL_HIDDEN) != 0


hide_locs = {entity_id for entity_id, profile in models["loc"].items() if is_hidden(profile)}
hide_locs.update(entity_id for entity_id, scoped in area_models["loc"].items()
                 if any(is_hidden(profile) for _, profile in scoped))
winter_locs = set()
for override in winter_profiles:
    ids = {entity if isinstance(entity, int) else gamevals["objects"][entity]
           for entity in override.get("objectIds", [])} & hide_locs
    if ids and (override.get("areas") or override.get("hide") or override.get("hideInAreas")):
        raise ValueError(f"Seasonal loc hiding needs a conditional profile: {override['description']}")
    # A global seasonal profile replaces the ordinary model and its area scopes.
    winter_locs.update(ids)

# Most variants of a model share the same profile.
profiles = []
profile_indices = {}


def profile_index(profile):
    if profile is None:
        return -1
    key = json.dumps(profile, separators=(",", ":"))
    if key not in profile_indices:
        profile_indices[key] = len(profiles)
        profiles.append(profile)
    return profile_indices[key]


area_bounds = []
bounds_indices = {}


def bounds_index(bounds):
    aabbs = expand_aabbs(bounds)
    key = tuple(map(tuple, aabbs))
    if key not in bounds_indices:
        bounds_indices[key] = len(area_bounds)
        area_bounds.append(aabbs)
    return bounds_indices[key]


for kind, entries in models.items():
    models[kind] = {entity_id: profile_index(profile) for entity_id, profile in sorted(entries.items())}
for kind, entries in area_models.items():
    # A neutral area can clear the default or win against a later overlapping area.
    area_models[kind] = {
        entity_id: [[bounds_index(bounds), profile_index(profile)] for bounds, profile in scoped]
        for entity_id, scoped in sorted(entries.items())
        if entity_id in models[kind] or any(profile is not None for _, profile in scoped)
    }

data = {
    "profiles": profiles, "models": models, "areas": area_models, "areaBounds": area_bounds,
    "winterLocs": sorted(winter_locs),
    "stockTextures": stock_texture_fallbacks(materials, authored_slots),
    "transparentMaterials": material_slots_with_flag(materials, authored_slots, "hasTransparency"),
    "doubleSidedMaterials": material_slots_with_flag(materials, authored_slots, "doubleSidedFaces"),
    "doubleSidedTextures": sorted(texture for texture, name in materials.stock.items()
                                  if materials.ever_has_flag(name, "doubleSidedFaces")),
}
target.write_text(json.dumps(data, separators=(",", ":"), sort_keys=True) + "\n")
print(f"Imported {len(profiles)} face profiles for {sum(map(len, models.values()))} default and "
      f"{sum(map(len, area_models.values()))} area-scoped entity IDs.")
print(f"Imported whole-model hide for {len(hide_locs)} loc IDs with {len(winter_locs)} winter exceptions.")

tzhaar_modes = {"NONE": 0, "GRADIENT": 1, "HUE_SHIFT": 2}
tzhaar_rules = []
for override in overrides:
    mode = tzhaar_modes[override.get("tzHaarRecolorType", "NONE")]
    if not mode:
        continue
    if override.get("areas") or override.get("seasonalTheme"):
        raise ValueError(f"Scoped TzHaar rule needs a location selector: {override['description']}")
    ids = sorted(entity if isinstance(entity, int) else gamevals["objects"][entity]
                 for entity in override["objectIds"])
    colors = [[tzhaar_modes[color.get("tzHaarRecolorType", "NONE")], alternatives(color.get("colors"))]
              for color in override.get("colorOverrides", [])]
    tzhaar_rules.append([ids, mode, colors])

target.with_name("tzHaarReskin.json").write_text(json.dumps(tzhaar_rules, separators=(",", ":")) + "\n")
print(f"Imported {len(tzhaar_rules)} Legacy TzHaar rules for {sum(len(rule[0]) for rule in tzhaar_rules)} loc IDs.")
