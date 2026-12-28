const assert=require('node:assert/strict');
const {test}=require('node:test');
const Dialogue=require('../plugins/world/seasonal/Dialogue.ChristmasDinner');
const Actors=require('../plugins/world/seasonal/Actors.ChristmasDinner');
const {interact}=require('../plugins/world/seasonal/Npcs.ChristmasDinner');

const COOK=2895;
/** Talk-to on the Blue Moon Inn's Cook, the event on: what the event's own dialogue was started with, and whether it took the click. */
function talk(t,attributes){
  const started=[];
  t.mock.method(Dialogue,'start',(_api,{variant})=>{started.push(variant);return true;});
  t.mock.method(Actors,'role',()=>null);
  const api={core:{CacheDefinitions:{getNpcId:name=>name==='fai_varrock_bluemoon_chef'?COOK:-1,getArchivedId:()=>null}}};
  const player={isRegistered:()=>true,getHitpoints:()=>10,busy:()=>false,getAttribute:key=>attributes[key],
    getInventory:()=>({getAmount:()=>0,contains:()=>false}),getBank:()=>null};
  const npc={getCurrentDefinition:()=>({getId:()=>COOK,getActions:()=>['Talk-to']}),getId:()=>COOK};
  const event={player,npc,clickType:1};
  interact(api,event);
  return {started,handled:event.handled===true};
}

test('the Cook gives the steak sandwich recipe to a player Marley sent, event or not (Below Ice Mountain)',t=>{
  // 1 is the same errand in an old save (memberState in BelowIceMountain.Quest.js).
  for(const marley of [5,'5',1])assert.deepEqual(talk(t,{'quest.below_ice_mountain.marley':marley}),{started:[],handled:false},String(marley));
});

test('everyone else, and a player who has the recipe, gets the event',t=>{
  for(const attributes of [{},{'quest.below_ice_mountain.marley':10},{'quest.below_ice_mountain.marley':40},
    {'quest.below_ice_mountain.marley':1,'quest.below_ice_mountain.cook-talked':1},{'quest.below_ice_mountain.marley':2}]){
    const event=talk(t,attributes);
    assert.equal(event.handled,true);assert.equal(event.started.length,1);
  }
});
