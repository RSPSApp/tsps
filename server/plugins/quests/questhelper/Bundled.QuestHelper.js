"use strict";
const {VARIANTS} = require('./RecipeForDisaster.QuestHelper');
const {evaluate,guides,guideFor,sourceCommit} = require('./native/Guide');

const quests = [];
for (const guide of guides) {
  const first = quests.find(q => q.questKey === guide.questKey);
  if (!first) quests.push({...guide});
  else (first.variants ??= [{...first}]).push(guide);
}
quests.push({questKey:'learning_the_ropes',name:'Tutorial Island',supported:true});

quests.push({
  questKey:'recipe_for_disaster', name:'Recipe for Disaster', supported:true,
  variants:VARIANTS.map(helperVariant => ({helperVariant,helperClass:'RecipeForDisaster'})),
});

function evaluateLocal(request,state,player,fillRequests) {
  const {session,sequence,questKey,helperVariant,events} = request;
  const graph = guideFor(questKey);
  const empty = {protocol:1,sourceCommit,session,sequence,questKey,activeStep:null,panels:[],diagnostics:[]};
  if (!graph) return {...empty,status:'unsupported'};
  if (!guideFor(questKey,helperVariant)) throw new Error('Unknown helper variant');
  let {snapshot} = request;
  if (snapshot.questStates[questKey] === 'FINISHED') return {...empty,status:'complete'};
  const vars = guides.find(q => q.helperVariant === (helperVariant ?? graph.variant)).requiredVarbits;
  const missing = vars.filter(id => snapshot.varbits[id] == null).map(id => ({kind:'varbit',id}));
  if (missing.length) snapshot = fillRequests?.(player,missing,snapshot)?.snapshot ?? snapshot;
  // Runtime rotates the engine session on every selection, including reselecting the same guide.
  if (state.guide?.session !== session) state.guide = {session};
  return evaluate({...request,snapshot,events},state.guide);
}

module.exports = {
  async catalog(){return {protocol:1,sourceCommit,quests,diagnostics:[]};},
  evaluateLocal,
  async close(){}, // All mutable state belongs to the existing player or headless session.
};
