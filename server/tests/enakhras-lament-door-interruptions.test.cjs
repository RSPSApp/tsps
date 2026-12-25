// Run after `yarn build`: node --test tests/enakhras-lament-door-interruptions.test.cjs
//
// The four limb doors' scenes of Enakhra's Lament, broken into on every tick, as enakhras-lament-interruptions does the others.
require('./helpers/clean-hook-log.cjs');
const { after, before } = require('node:test');
const { h } = require('./helpers/enakhras-lament-exits.cjs');
const { SCENES, setup, interruptEveryTick } = require('./helpers/enakhras-lament-scenes.cjs');

before(setup);
after(() => h.teardown());

for (const name of Object.keys(SCENES)) if (name.endsWith(' door')) interruptEveryTick(name);
