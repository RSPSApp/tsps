"use strict";
const {VARIANTS} = require('./RecipeForDisaster.QuestHelper');
const guides = require('./native/guides.json');
const {selectStep} = require('./native/Evaluate');
const {present} = require('./native/Present');

const sourceCommit = Object.values(guides)[0].sourceCommit;
const quests = Object.values(guides).map(g => ({
  questKey:g.quest, name:g.name, questId:g.questId, helperVariant:g.variant, helperClass:g.helper,
  supported:true, requiredVarbits:[...new Set(g.nodes.flatMap(n => [n.varbitID,n.varbitId]).filter(id => id >= 0 && Number.isInteger(id)))],
}));
quests.push({questKey:'learning_the_ropes',name:'Tutorial Island',supported:true});

quests.push({
  questKey:'recipe_for_disaster', name:'Recipe for Disaster', supported:true,
  variants:VARIANTS.map(helperVariant => ({helperVariant,helperClass:'RecipeForDisaster'})),
});

function evaluateLocal(request,state,player,fillRequests) {
  const {session,sequence,questKey,helperVariant,events} = request;
  const graph = guides[questKey];
  const empty = {protocol:1,sourceCommit,session,sequence,questKey,activeStep:null,panels:[],diagnostics:[]};
  if (!Object.hasOwn(guides,questKey)) return {...empty,status:'unsupported'};
  if (helperVariant !== undefined && helperVariant !== graph.variant) throw new Error('Unknown helper variant');
  let {snapshot} = request;
  if (snapshot.questStates[questKey] === 'FINISHED') return {...empty,status:'complete'};
  const vars = quests.find(q => q.questKey === questKey).requiredVarbits;
  const missing = vars.filter(id => snapshot.varbits[id] == null).map(id => ({kind:'varbit',id}));
  if (missing.length) snapshot = fillRequests?.(player,missing,snapshot)?.snapshot ?? snapshot;
  const stage = graph.varbit != null ? snapshot.varbits[graph.varbit] : snapshot.varps[graph.varp];
  // Runtime rotates the engine session on every selection, including reselecting the same guide.
  if (state.guide?.session !== session) state.guide = {session};
  const index = selectStep(graph,stage,snapshot,state.guide,events);
  const result = index == null ? null : present(graph,index,{...request,snapshot},state.guide);
  return result ?? {...empty,status:'unavailable'};
}

module.exports = {
  async catalog(){return {protocol:1,sourceCommit,quests,diagnostics:[]};},
  evaluateLocal,
  async close(){}, // All mutable state belongs to the existing player or headless session.
};
