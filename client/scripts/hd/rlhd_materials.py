"""Resolve material inheritance and replacements as in RLHD's MaterialManager."""

import json
from functools import cache

from rlhd_colors import alternatives


# Mode, axes and numbering agree with the renderer's authored UV channels.
WORLD_AXES = {"WORLD_XY": 1, "WORLD_XZ": 2, "WORLD_YZ": 3}
UV_TYPES = {
    "VANILLA", "GEOMETRY", "BOX", *WORLD_AXES,
    *(f"MODEL_{axis}{mirror}" for axis in ("XY", "XZ", "YZ") for mirror in ("", "_MIRROR_A", "_MIRROR_B")),
}
MAX_AUTHORED_MATERIAL = 1023
MAX_FACE_COUNT = 8192

DEFAULT_STATE = ("SUMMER", False)
SEASONAL_STATES = (("AUTUMN", False), ("AUTUMN", True), ("WINTER", False), ("WINTER", True))


class Materials:
    def __init__(self, scene):
        materials = json.loads((scene / "materials.json").read_text())
        self.definitions = {material["name"]: material for material in [
            {"name": "NONE"}, {"name": "UNLIT", "parent": "NONE", "unlit": True}, *materials,
        ]}
        if len(self.definitions) != len(materials) + 2:
            raise ValueError("Duplicate RLHD material name")
        self.replacements = [self.inherited(name) for name in self.definitions
                             if self.inherited(name).get("replacementCondition")]
        self.stock = {}
        for name in self.definitions:
            material = self.inherited(name)
            texture = material.get("vanillaTextureIndex", -1)
            parent_texture = self.inherited(material["parent"]).get("vanillaTextureIndex", -1) if material.get("parent") else -1
            if texture >= 0 and texture != parent_texture:
                if texture in self.stock:
                    raise ValueError(f"Duplicate raw cache texture {texture}: {self.stock[texture]}, {name}")
                self.stock[texture] = name

    @cache
    def inherited(self, name):
        material = self.definitions[name]
        parent = material.get("parent")
        return {**(self.inherited(parent) if parent else {}), **material}

    @cache
    def owner(self, name):
        parent = self.definitions[name].get("parent")
        return self.owner(parent) if parent else self.definitions[name]

    @staticmethod
    def active(material, season, foliage, model_textures=True, cape="HD"):
        condition = material.get("replacementCondition")
        match condition:
            case None:
                return True
            case "modelTextures":
                return model_textures
            case "!modelTextures":
                return not model_textures
            case "hdInfernalCape":
                return cape == "HD"
            case "legacyInfernalCape":
                return cape == "LEGACY"
            case "season == SeasonalTheme.WINTER":
                return season == "WINTER"
            case "seasonalFoliage && season == SeasonalTheme.AUTUMN":
                return foliage and season == "AUTUMN"
            case "seasonalFoliage && season == SeasonalTheme.WINTER":
                return foliage and season == "WINTER"
            case _:
                raise ValueError(f"Unsupported RLHD material condition: {condition}")

    @cache
    def resolve(self, name, season, foliage, model_textures=True, cape="HD"):
        if not self.active(self.inherited(name), season, foliage, model_textures, cape):
            return "NONE"
        # Traverse once in authored order. A later entry can replace an earlier replacement.
        for material in self.replacements:
            if name in material.get("materialsToReplace", ()) and self.active(material, season, foliage, model_textures, cape):
                name = material["name"]
        return name

    def preserves_stock(self, name):
        material = self.inherited(name)
        owner = self.owner(name)
        maps = ("normalMap", "displacementMap", "roughnessMap", "ambientOcclusionMap", "flowMap", "shadowAlphaMap")
        return (
            material.get("seasonalFoliage", False)
            or ((owner["name"] == "NONE" or "vanillaTextureIndex" in owner)
                and not any(material.get(field) for field in maps))
        )

    def ever_has_flag(self, name, flag):
        return any(
            self.inherited(self.resolve(name, *state, model_textures)).get(flag, False)
            for state in (DEFAULT_STATE, *SEASONAL_STATES)
            for model_textures in (True, False)
        )


class AuthoredMaterials:
    def __init__(self, materials):
        self.materials = materials
        # Index zero is the no-override sentinel. Slot one explicitly removes a texture.
        self.slots = [None, ("suppress", None, None, False)]
        self.indices = {self.slots[1]: 1}

    def slot(self, name, rule, *, force=False, stock_uv=False):
        if name == "NONE" and not stock_uv:
            return 0
        uv_type = rule.get("uvType", "VANILLA")
        divisor = rule.get("uvScale", 1)
        if uv_type not in UV_TYPES or divisor <= 0:
            raise ValueError(f"Invalid RLHD UV projection: {uv_type}, {divisor}")
        axis = WORLD_AXES.get(uv_type)
        key = ("stock_uv" if stock_uv else "material", name, (axis, divisor) if axis else None, force)
        if key not in self.indices:
            if len(self.slots) > MAX_AUTHORED_MATERIAL:
                raise ValueError("RLHD authored materials exceed the 10-bit vertex slot limit")
            self.indices[key] = len(self.slots)
            self.slots.append(key)
        return self.indices[key]

    def rule(self, override, source, *, ordered=False, force=False):
        uv_type = override.get("uvType", "VANILLA")
        uv_scale = override.get("uvScale", 1)
        if uv_type not in UV_TYPES or uv_scale <= 0:
            raise ValueError(f"Invalid RLHD UV projection in {source!r}: {uv_type}, {uv_scale}")
        local_force = override.get("forceMaterialChanges", False)
        base = self.slot(override.get("material", override.get("baseMaterial", "NONE")), override,
                         force=local_force or force)
        texture = self.slot(override.get("textureMaterial", "NONE"), override, force=local_force or force)
        return [base or int(ordered), texture, uv_type, uv_scale,
                *(override.get(field, 0) for field in ("uvOrientation", "uvOrientationX", "uvOrientationY", "uvOrientationZ")),
                override.get("retainVanillaUvs", True), local_force or force]

    @cache
    def texture_ids(self, name):
        # A material override key resolves through the same replacements as the raw cache face.
        states = (DEFAULT_STATE, *SEASONAL_STATES)
        return tuple(
            texture for texture, stock in self.materials.stock.items()
            if any((selected := self.materials.resolve(name, *state, model_textures)) != "NONE"
                   and self.materials.resolve(stock, *state, model_textures) == selected
                   for state in states for model_textures in (True, False))
        )

    def profile(self, override):
        source = override["description"]
        base = self.rule(override, source)
        colors = [[self.rule(color, source), alternatives(color.get("colors"))]
                  for color in override.get("colorOverrides", [])]
        textures = {}
        for name, replacement in override.get("materialOverrides", {}).items():
            rule = self.rule(replacement, source, force=base[9])
            if rule[1] == 0:
                rule[1] = 1
            for texture in self.texture_ids(name):
                if texture in textures and textures[texture] != rule:
                    raise ValueError(f"Ambiguous cache face texture {texture} in {source!r}")
                textures[texture] = rule

        ordered = []
        for replacement in override.get("materials", []):
            rule = self.rule(replacement, source, ordered=True)
            for face_range in replacement["faces"]:
                ends = str(face_range).split("-")
                first = int(ends[0])
                last = int(ends[-1])
                if len(ends) > 2 or not 0 <= first <= last < MAX_FACE_COUNT:
                    raise ValueError(f"Invalid custom face range {face_range!r} in {source!r}")
                ordered.extend([None] * max(0, last + 1 - len(ordered)))
                for face in range(first, last + 1):
                    if ordered[face] is not None:
                        raise ValueError(f"Duplicate custom face {face} in {source!r}")
                    ordered[face] = rule

        uvs = override.get("uvs")
        if uvs is not None and (not uvs or len(uvs) % 6):
            raise ValueError(f"Custom UVs must have six coordinates for each face: {source!r}")
        stock_uv = 0
        if not base[1] and (uvs or (not base[8] and base[2] != "VANILLA")):
            stock_uv = self.slot("NONE", override, force=base[9], stock_uv=True)
        if not (base[0] or base[1] or any(rule[0] for rule, _ in colors) or textures or ordered or stock_uv):
            return None
        profile = [base, colors, textures]
        if uvs or ordered or stock_uv:
            profile.extend([uvs, ordered or None, stock_uv])
        return profile


def compile_model_materials(scene, materials):
    overrides = json.loads((scene / "model_overrides.json").read_text())
    authored = AuthoredMaterials(materials)
    profiles = [authored.profile(override) if not override.get("seasonalTheme") else None for override in overrides]
    return overrides, profiles, authored.slots


def stock_texture_fallbacks(materials, slots):
    result = {}
    for slot, (kind, name, _, _) in enumerate(slots[1:], 1):
        if kind != "material":
            continue
        texture_ids = {
            texture_id for state in (DEFAULT_STATE, *SEASONAL_STATES)
            if (texture_id := materials.owner(materials.resolve(name, *state)).get("vanillaTextureIndex")) is not None
        }
        if texture_ids:
            result[slot] = sorted(texture_ids)
    return result


def material_slots_with_flag(materials, slots, flag):
    # Scene geometry is shared across the model-texture and season settings.
    return [
        slot for slot, (kind, name, _, _) in enumerate(slots[1:], 1)
        if kind == "material" and materials.ever_has_flag(name, flag)
    ]
