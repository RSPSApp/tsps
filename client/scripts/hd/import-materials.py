"""Refresh the 117 HD plugin materials: python3 import-materials.py /path/to/RLHD."""
import json
import shutil
import sys
from pathlib import Path

from rlhd_materials import DEFAULT_STATE, SEASONAL_STATES, Materials, compile_model_materials

source = Path(sys.argv[1])
scene = source / 'src/main/resources/rs117/hd/scene'
target = Path(__file__).resolve().parents[4] / 'tsps-client-plugins/plugins/hd'
materials = Materials(scene)
_, _, slots = compile_model_materials(scene, materials)

imports = {}
displacements = {}
def asset(name):
    if not name:
        return None
    for extension in ['png', 'jpg']:
        path = scene / 'textures' / (name.lower() + '.' + extension)
        if path.exists():
            imports[name.lower()] = path
            return name.lower()
    return None

def referenced_asset(name):
    return asset(materials.owner(name)['name']) if name else None


def entry(name, id, authored=False):
    m = materials.inherited(name)
    owner = materials.owner(name)
    file = asset(owner['name'])
    normal = referenced_asset(m.get('normalMap')) if file or authored else None
    height_map = None
    displacement_scale = m.get('displacementScale', 0.1)
    if displacement_scale > 0:
        height = referenced_asset(m.get('displacementMap'))
        if height:
            height_map = {'file': height, 'scale': displacement_scale}
            if file and not authored:
                displacements[file] = height, displacement_scale
    scale = m.get('textureScale', [1, 1, 1])
    specular = m.get('specularStrength', 0)
    # Dry natural surfaces have no broad sheen. Keep polished/glass/metal
    # materials reflective, and only a faint highlight on rough architecture.
    # Wooden roofs use SIMPLE_GRAIN_WOOD (cache texture 16), rather than a
    # material with ROOF in its name. Even weak reflections wash out this wood.
    if m['name'] in {'GRASS_1', 'DIRT_1', 'SAND_1', 'GRAVEL', 'ROCK_1', 'CARPET', 'HD_HAY', 'HD_SIMPLE_GRAIN_WOOD'} or 'ROOF' in m['name']:
        specular = 0
    elif m['name'] in {'SNOW_1', 'HD_WOOD_PLANKS_1', 'HD_CRATE',
                       'HD_BRICK', 'HD_BRICK_BROWN', 'HD_CONCRETE', 'HD_SAND_BRICK',
                       'HD_STONE_PATTERN', 'WORN_TILES', 'FALADOR_PATH_BRICK', 'JAGGED_STONE_TILE'}:
        specular = min(specular, 0.04)
    row = {'id': id, 'file': file, 'normal': normal,
           'params': [specular, m.get('specularGloss', 1), scale[0], scale[1]],
           'unlit': m.get('unlit', False), 'worldUv': False, 'brightness': m.get('brightness', 1)}
    if authored:
        if 'vanillaTextureIndex' in owner:
            row['stockTextureId'] = owner['vanillaTextureIndex']
        if m.get('overrideBaseColor'):
            row['overrideBaseColor'] = True
        if height_map:
            row['displacementMap'] = height_map
    return row

# Preserve cache UVs and animation for materials without a replacement. Water
# remains owned by the existing water renderer, including water on models.
water = {1, 24, 25, 52, 53, 54, 57}
entries = []
for texture_id, name in materials.stock.items():
    if texture_id in water:
        continue
    item = entry(materials.resolve(name, *DEFAULT_STATE), texture_id)
    if item['file'] or item['unlit'] or item['params'] != [0, 1, 1, 1] or item['brightness'] != 1:
        entries.append(item)

def variants(name):
    previous = {season: materials.resolve(name, *DEFAULT_STATE) for season, _ in SEASONAL_STATES}
    for season, foliage in SEASONAL_STATES:
        selected = materials.resolve(name, season, foliage)
        if selected != previous[season]:
            if selected == 'NONE':
                raise ValueError(f"Seasonal material {name!r} disappears in {season}")
            yield season, foliage, selected
            previous[season] = selected


seasonal = []
for texture_id, name in materials.stock.items():
    if texture_id in water:
        continue
    for season, foliage, selected in variants(name):
        item = entry(selected, texture_id)
        if materials.inherited(selected).get('seasonalFoliage'):
            item['seasonalFoliage'] = True
        seasonal.append([season, foliage, item])


def authored_entry(id, name, projection, force):
    row = entry(name, id, authored=True)
    if force or materials.preserves_stock(name):
        row['alwaysApply'] = True
    if projection:
        row['worldProjection'] = projection
    return row


authored = []
authored_variants = []
for id, (kind, name, projection, force) in enumerate(slots[1:], 1):
    if kind != "material":
        row = authored_entry(id, 'NONE', projection, True)
        row['stockUvOnly' if kind == "stock_uv" else 'suppressTexture'] = True
        authored.append((kind.upper(), row))
        continue
    selected = materials.resolve(name, *DEFAULT_STATE)
    if selected != 'NONE':
        authored.append((name, authored_entry(id, selected, projection, force)))
    for season, foliage, selected in variants(name):
        authored_variants.append((name, season, foliage, authored_entry(id, selected, projection, force)))

# This order matches HdGroundMaterial. Untextured terrain encodes the ID in U.
ground = [entry(name, i + 1) for i, name in enumerate([
    'GRASS_1', 'DIRT_1', 'SAND_1', 'GRAVEL', 'ROCK_1', 'SNOW_1', 'HD_WOOD_PLANKS_1',
    'CARPET', 'HD_BRICK', 'HD_BRICK_BROWN', 'MARBLE_4', 'TILES_2X2_2',
    'HD_STONE_PATTERN', 'HD_CONCRETE', 'HD_SAND_BRICK', 'WORN_TILES',
    'FALADOR_PATH_BRICK', 'JAGGED_STONE_TILE', 'SNOW_2',
])]
lines = ['// Generated from 117HD/RLHD scene/materials.json. See textures/000_licenses.txt.',
         '// Uses upstream colour, normal and displacement maps without local replacements.']
all_rows = [*entries, *ground, *(row[2] for row in seasonal),
            *(row[1] for row in authored), *(row[3] for row in authored_variants)]
used = {row[key] for row in all_rows for key in ['file', 'normal'] if row[key]}
used.update(row['displacementMap']['file'] for row in all_rows if 'displacementMap' in row)
used.update(height for height, _ in displacements.values())
for name, path in sorted(imports.items()):
    if name not in used:
        continue
    shutil.copyfile(path, target / 'textures' / path.name)
    relative = Path('textures') / path.name
    lines.append(f'import {name} from "./{relative}";')
lines.append('export const HD_DETAIL_TEXTURES: string[] = [];')
lines.append('export const HD_DISPLACEMENT_MAPS = new Map<string, { file: string; scale: number }>([')
for material, (height, scale) in sorted(displacements.items()):
    lines.append(f'    [{material}, {{ file: {height}, scale: {scale} }}],')
lines.append(']);')
lines.extend(['export interface HdMaterial {',
    '    id: number;',
    '    file: string | null;',
    '    normal: string | null;',
    '    params: number[];',
    '    unlit: boolean;',
    '    worldUv: boolean;',
    '    brightness: number;',
    '    seasonalFoliage?: boolean;',
    '    stockTextureId?: number;',
    '    overrideBaseColor?: boolean;',
    '    alwaysApply?: boolean;',
    '    suppressTexture?: boolean;',
    '    stockUvOnly?: boolean;',
    '    worldProjection?: readonly [axis: 1 | 2 | 3, divisor: number];',
    '    displacementMap?: { file: string; scale: number };',
    '}'])

def serialize(row):
    fields = []
    for key, value in row.items():
        if key in ('file', 'normal') and value:
            literal = value
        elif key == 'displacementMap':
            literal = f'{{ file: {value["file"]}, scale: {value["scale"]} }}'
        else:
            literal = json.dumps(value)
        fields.append(f'{key}: {literal}')
    return '{ ' + ', '.join(fields) + ' }'


def emit(name, rows):
    lines.append(f'export const {name}: HdMaterial[] = [')
    for row in rows:
        lines.append(f'    {serialize(row)},')
    lines.append('];')

emit('HD_MATERIALS', entries)
emit('HD_GROUND_MATERIALS', ground)
lines.append('export const HD_SEASONAL_MODEL_MATERIALS = [')
for season, foliage, material in seasonal:
    lines.append(f'    [{json.dumps(season)}, {json.dumps(foliage)}, {serialize(material)}],')
lines.append('] satisfies Array<["AUTUMN" | "WINTER", boolean, HdMaterial]>;')
lines.append('export const HD_AUTHORED_MATERIALS: HdMaterial[] = [')
for name, row in authored:
    lines.append(f'    {serialize(row)}, // {name}')
lines.append('];')
lines.append('export const HD_AUTHORED_MATERIAL_VARIANTS: Array<["AUTUMN" | "WINTER", boolean, HdMaterial]> = [')
for name, season, foliage, row in authored_variants:
    lines.append(f'    [{json.dumps(season)}, {json.dumps(foliage)}, {serialize(row)}], // {name}')
lines.append('];')
(target / 'HdMaterialData.ts').write_text('\n'.join(lines) + '\n')
shutil.copyfile(scene / 'textures/000_licenses.txt', target / 'textures/000_licenses.txt')
shutil.copyfile(source / 'LICENSE', target / 'textures/LICENSE-117HD.txt')
print(f'Imported {len(entries)} cache materials, {len(ground)} ground materials and {len(used)} textures')
print(f'Imported {len(slots) - 1} authored material slots with {len(authored_variants)} seasonal variants')
