"""Refresh the 117 HD sky data with `python3 import-sky-data.py /path/to/RLHD`."""

import json
import re
import shutil
import sys
from pathlib import Path

from rlhd_areas import area_resolvers

source = Path(sys.argv[1]) / 'src/main/resources/rs117/hd/scene'
client = Path(__file__).resolve().parents[2]
target = client / 'game/plugins/hd'
source_areas = json.loads((source / 'areas.json').read_text())
boxes, area_boxes, expand_aabbs = area_resolvers(source_areas)


def intersects(a, b):
    return a[0] <= b[2] and a[2] >= b[0] and a[1] <= b[3] and a[3] >= b[1] and a[4] <= b[5] and a[5] >= b[4]


def ids(kind):
    path = client / f'runelite/api/gameval/{kind}ID.ts'
    return {name: int(value) for name, value in re.findall(r'export const ([A-Z_0-9]+) = (\d+);', path.read_text())}


# Cache rev 242 names which postdate the bundled RuneLite gameval table.
varbits = {**ids('Varbit'), 'CRAB_PUT_BACK_IN_INSTANCE': 15868, 'CRAB_BASS': 15887}
varps = ids('VarPlayer')
flipped = {'==': '==', '!=': '!=', '<': '>', '>': '<', '<=': '>=', '>=': '<='}


def compile_condition(expression, names, kind):
    for clause in expression.split('&&'):
        clause = clause.strip()
        boolean = re.fullmatch(r'(!?)([A-Z_0-9]+)', clause)
        if boolean:
            negated, name = boolean.groups()
            yield [kind, names[name], '==' if negated else '!=', 0]
            continue
        comparison = re.fullmatch(r'(\w+)\s*(==|!=|<=|>=|<|>)\s*(\w+)', clause)
        if not comparison:
            raise ValueError(f'Unrecognized environment condition: {clause}')
        left, op, right = comparison.groups()
        if left.isdigit():
            yield [kind, names[right], flipped[op], int(left)]
        else:
            yield [kind, names[left], op, int(right)]


def rgb(value):
    if isinstance(value, str):
        packed = int(value.removeprefix('#'), 16)
        value = [(packed >> shift) & 255 for shift in (16, 8, 0)]
    return [channel / 255 for channel in value]


def environment_values(env):
    result = {}
    for upstream, local in [('ambientStrength', 'ambient'), ('directionalStrength', 'lightStrength'),
                            ('fogDepth', 'fogDepth'), ('groundFogStart', 'groundFogStart'),
                            ('groundFogEnd', 'groundFogEnd'), ('groundFogOpacity', 'groundFogOpacity'),
                            ('waterCausticsStrength', 'waterCausticsStrength'), ('underglowStrength', 'underglowStrength')]:
        if upstream in env:
            result[local] = env[upstream]
    for name in ('ambientColor', 'directionalColor', 'fogColor', 'waterColor', 'waterCausticsColor', 'underglowColor'):
        if name in env:
            result[name] = rgb(env[name])
    wind_fields = {'speed': 15, 'strength': 0, 'angle': 0, 'ceiling': 1280}
    if any('wind' + field.title() in env for field in wind_fields):
        result['wind'] = {field: env.get('wind' + field.title(), default)
                          for field, default in wind_fields.items()}
    if 'shadowAngles' in env:
        altitude, azimuth = env['shadowAngles']
        result.update(lightPitch=-altitude, lightYaw=azimuth)
    if 'allowRoofShadows' in env:
        result['allowRoofShadows'] = env['allowRoofShadows']
    if 'isUnderwater' in env:
        result['isUnderwater'] = env['isUnderwater']
    if 'voidShader' in env:
        result['voidShader'] = env['voidShader']
    return result


mainland = boxes('OVERWORLD')
rows = []
environments = json.loads((source / 'environments.json').read_text())
for env in environments:
    name = env.get('area')
    if not name:
        continue
    bounds = boxes(name)
    is_overworld = any(intersects(a, b) for a in mainland for b in bounds)
    row = {'name': name, 'hasSky': bool('sky' in env or is_overworld), 'isOverworld': is_overworld, 'bounds': bounds}
    for upstream, local in [('sky', 'profile'), ('nightExposure', 'nightExposure'),
                            ('hideVanillaSkyboxes', 'hiddenVanillaSkybox'), ('isPohTheme', 'pohTheme'),
                            ('isLegacyTob', 'legacyTob'), ('allowSkyOverride', 'allowSkyOverride'),
                            ('instantTransition', 'instantTransition'), ('force', 'forceLighting'),
                            ('lightningEffects', 'lightningEffects')]:
        if upstream in env:
            row[local] = env[upstream]
    conditions = [*compile_condition(env['varbitCondition'], varbits, 'bit')] if 'varbitCondition' in env else []
    if 'varpCondition' in env:
        conditions.extend(compile_condition(env['varpCondition'], varps, 'varp'))
    if conditions:
        row['conditions'] = conditions
    row['environment'] = environment_values(env)
    rows.append(row)

(target / 'skyAreas.json').write_text('[\n' + ',\n'.join(json.dumps(row, separators=(',', ':')) for row in rows) + '\n]\n')
shutil.copyfile(source / 'sky_presets.json', target / 'skyPresets.json')
seasonal = {env['key']: environment_values(env) for env in environments if 'key' in env}
(target / 'seasonalEnvironments.json').write_text(json.dumps(seasonal, indent=2) + '\n')
print(f'Imported {len(rows)} ordered 117 HD sky areas')

# Preserve AreaManager's order. Unhide boxes extend rendering only and must never select an area.
hidden_areas = []
for area in source_areas:
    if not area.get('hideOtherAreas'):
        continue
    unhide = expand_aabbs(area.get('unhideAreas', []))
    hidden_areas.append([area['name'], area_boxes(area), unhide] + ([True] if area.get('fillGaps') else []))

(target / 'areaHiding.json').write_text('[\n' + ',\n'.join(json.dumps(row, separators=(',', ':')) for row in hidden_areas) + '\n]\n')
print(f'Imported {len(hidden_areas)} ordered 117 HD area masks')

# Tile-color inheritance is defined in the model overrides, including face selectors.
model_overrides = json.loads((source / 'model_overrides.json').read_text())
gamevals = (source / 'gamevals.json').read_text()
object_ids = json.loads(gamevals[gamevals.index('{'):])['objects']
inherit_modes = {'NONE': 0, 'UNDERLAY': 1, 'OVERLAY': 2}


def inherit_mode(row):
    return inherit_modes[row.get('inheritTileColorType', 'NONE')]


def inherits_tile(row):
    return inherit_mode(row) or any(inherit_mode(face) for face in row.get('colorOverrides', []))


def inherit_selector(expression):
    result = []
    for term in expression.split('||'):
        group = []
        for clause in term.split('&&'):
            comparison = re.fullmatch(r'\s*([hsla])\s*(==|!=|<=|>=|<|>)\s*(\d+)\s*', clause)
            if not comparison:
                raise ValueError(f'Unrecognized ground object color condition: {clause}')
            variable, operator, value = comparison.groups()
            group.append(['hsla'.index(variable), ['==', '!=', '<', '>', '<=', '>='].index(operator), int(value)])
        result.append(group)
    return result


def numeric_obj(loc):
    return loc if isinstance(loc, int) else object_ids[loc]


matching_loc_ids = {numeric_obj(loc) for row in model_overrides if inherits_tile(row) for loc in row.get('objectIds', [])}
ground_rules = []
for row in model_overrides:
    locs = [numeric_obj(loc) for loc in row.get('objectIds', [])]
    locs = sorted(set(locs) & matching_loc_ids)
    if not locs or row.get('isGenerated') or row.get('seasonalTheme') not in (None, 'WINTER'):
        continue
    bounds = expand_aabbs(row.get('areas', []))
    faces = [[inherit_selector(face['colors']), inherit_mode(face) != 0] for face in row.get('colorOverrides', [])] if inherits_tile(row) else []
    mode = inherit_mode(row) or next((inherit_mode(face) for face in row.get('colorOverrides', []) if inherit_mode(face)), 0)
    ground_rules.append([locs, bounds, row.get('seasonalTheme') == 'WINTER', mode, inherit_mode(row) != 0, faces])
    if row.get('hideInAreas'):
        hidden = expand_aabbs(row['hideInAreas'])
        ground_rules.append([locs, hidden, row.get('seasonalTheme') == 'WINTER', 0, False, []])

(target / 'groundObjectColors.json').write_text('[\n' + ',\n'.join(json.dumps(row, separators=(',', ':')) for row in ground_rules) + '\n]\n')
print(f'Imported ground color rules for {len(matching_loc_ids)} objects')

# The Ocellus and reward room star material has textured and vertex-colored variants.
names = json.loads(gamevals[gamevals.index('{'):])
materials = {row['name']: row for row in json.loads((source / 'materials.json').read_text())}
void = {
    'textureId': materials['TFA_VOID']['vanillaTextureIndex'],
    'denseDensity': materials['TFA_VOID_DENSE']['voidStarDensity'],
    'objects': [],
    'npcs': [],
    'untexturedNpcs': [],
}
for row in model_overrides:
    texture = row.get('materialOverrides', {}).get('TFA_VOID', {})
    if texture.get('textureMaterial') == 'TFA_VOID_DENSE':
        void['objects'].extend(numeric_obj(loc) for loc in row.get('objectIds', []))
        void['npcs'].extend(names['npcs'][npc] if isinstance(npc, str) else npc for npc in row.get('npcIds', []))
    for face in row.get('colorOverrides', []):
        if face.get('baseMaterial') != 'TFA_VOID_DENSE':
            continue
        if inherit_selector(face['colors']) != [[[0, 0, 63], [1, 3, 0]]]:
            raise ValueError('The TFA void NPC color selector has changed')
        void['untexturedNpcs'].extend(names['npcs'][npc] if isinstance(npc, str) else npc for npc in row.get('npcIds', []))
for key in ('objects', 'npcs', 'untexturedNpcs'):
    void[key] = sorted(set(void[key]))
(target / 'voidMaterials.json').write_text(json.dumps(void, indent=2) + '\n')
