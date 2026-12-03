"""Import authored RLHD loc wind settings from a local upstream checkout."""

import json
import sys
from pathlib import Path

scene = Path(sys.argv[1]) / 'src/main/resources/rs117/hd/scene'
target = Path(__file__).resolve().parents[2] / 'game/plugins/hd/hdWindProfiles.json'
gamevals = (scene / 'gamevals.json').read_text()
loc_ids = json.loads(gamevals[gamevals.index('{'):])['objects']
models = json.loads((scene / 'model_overrides.json').read_text())
modes = ['DISABLED', 'OBJECT', 'OBJECT_NO_GROUND_DISPLACEMENT', 'VERTEX',
         'VERTEX_WITH_HEMISPHERE_BLEND', 'VERTEX_JIGGLE']
profiles = {}
scoped = 0
for model in models:
    if not model.get('objectIds'):
        continue
    if model.get('areas') or model.get('seasonalTheme'):
        scoped += int(bool(model.get('windDisplacementMode')))
        continue
    mode = modes.index(model.get('windDisplacementMode') or 'DISABLED')
    modifier = max(-3, min(3, model.get('windDisplacementModifier', 0))) + 3
    inverted = int(bool(model.get('invertDisplacementStrength')))
    for loc in model['objectIds']:
        loc_id = loc if isinstance(loc, int) else loc_ids[loc]
        if mode:
            profiles[loc_id] = mode | (modifier << 3) | (inverted << 6)
        else:
            profiles.pop(loc_id, None)

target.write_text(json.dumps(profiles, sort_keys=True, separators=(',', ':')) + '\n')
print(f'Imported {len(profiles)} loc wind profiles. {scoped} conditional override rules need area or season predicates.')
