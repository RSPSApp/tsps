import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { importSpawns, projectMapSpawns, loadProjectedMapAreas, untimedSpawns, staleSpawnCorrections } from "../scripts/import-osrs-ground-spawns.mjs";
const row = (extra={}) => ({page:"Fire rune",id:554,x:3304,y:3311,plane:0,members:false,
  quantity:3,infobox_respawn_ticks:100,tile_respawn_raw:null,location:"[[Al Kharid mine]]",
  unresolved_reasons:[],...extra});
const committed=()=>JSON.parse(readFileSync(new URL("../data/definitions/ground-items.json",import.meta.url),"utf8"));
const source=(rows)=>({schema:1,input_sha256:"f".repeat(64),rows});

test("adds exact ordinary spawn and preserves all legacy state/order",()=>{
 const legacy=[{id:995,location:{x:3000,y:3000,z:0},amt:5,respawn:45,extra:"untouched"}];
 const result=importSpawns(source([row()]),legacy);
 assert.deepEqual(result.definitions[0],legacy[0]);assert.equal(legacy.length,1);
 assert.deepEqual(result.definitions[1].location,{x:3304,y:3311,z:0});
 assert.equal(result.definitions[1].amt,3);assert.equal(result.definitions[1].respawn,100);
 assert.equal(result.report.counts.added,1);
 assert.deepEqual(importSpawns(source([row()]),result.definitions).definitions,result.definitions);
});
test("deduplicates exact source rows, not neighboring tiles",()=>{
 const result=importSpawns(source([row(),row(),row({x:3305})]),[]);
 assert.equal(result.definitions.length,2);
 assert.equal(result.report.counts["duplicate-source-exact"],1);
});
test("a single legacy entry on the exact tile takes the source amount, timer and membership, never a second stack",()=>{
 const old={id:554,location:{x:3304,y:3311,z:0},amt:1,respawn:0,description:"UNDIFINED",extra:"kept"};
 const result=importSpawns(source([row({members:true})]),[old]);
 assert.deepEqual(result.definitions,[{id:554,location:{x:3304,y:3311,z:0},amt:3,respawn:100,members:true,description:"UNDIFINED",extra:"kept"}]);
 assert.equal(result.report.counts["existing-source-state-reconciled"],1);
 assert.deepEqual(result.report.rows[0].previousState,{amt:1,respawn:0,members:undefined});
 assert.deepEqual(importSpawns(source([row({members:true})]),result.definitions).definitions,result.definitions);
 const f2p=importSpawns(source([row()]),[{...old,amt:3,respawn:100,members:true}]);
 assert.equal(Object.hasOwn(f2p.definitions[0],"members"),false,"an F2P source row drops a stale members flag");
 const two=[old,{...old,respawn:5}];
 const held=importSpawns(source([row()]),two);
 assert.deepEqual(held.definitions,two);assert.equal(held.report.counts["existing-exact-state-discrepancy"],1);
});
test("conflicting source amounts and possible replaced IDs need review",()=>{
 assert.equal(importSpawns(source([row(),row({quantity:5})]),[]).definitions.length,0);
 const result=importSpawns(source([row()]),[{id:555,location:{x:3304,y:3311,z:0},amt:1,respawn:100}]);
 assert.equal(result.definitions.length,1);assert.equal(result.report.counts["possible-replaced-id-review"],1);
});
test("a nearby different item is a visible warning; the same item nearby holds the row for placement review",()=>{
 const other={id:555,location:{x:3305,y:3311,z:0},amt:1,respawn:100};
 const warned=importSpawns(source([row()]),[other]);
 assert.equal(warned.definitions.length,2);assert.equal(warned.report.rows[0].nearbyPlacementWarnings.length,1);
 const same={id:554,location:{x:3306,y:3313,z:0},amt:1,respawn:100};
 const held=importSpawns(source([row()]),[same]);
 assert.deepEqual(held.definitions,[same]);
 assert.equal(held.report.counts["near-legacy-placement-review"],1);
 assert.deepEqual(held.report.rows[0].nearbyLegacy,[same]);
 const beyond={...same,location:{x:3307,y:3311,z:0}},upstairs={...same,location:{x:3304,y:3311,z:1}};
 assert.equal(importSpawns(source([row()]),[beyond,upstairs]).report.counts.added,1);
});
test("untyped overrides and missing or variable data remain visible; members rows import behind the world gate",()=>{
 const rows=[row({tile_respawn_raw:"50",unresolved_reasons:["untyped-tile-respawn"]}),
   row({quantity:null,unresolved_reasons:["unresolved-quantity"]}),row({page:"Air rune",id:556,members:true}),
   row({page:"Coins",id:995,x:1,members:null})];
 const result=importSpawns(source(rows),[]);
 assert.equal(result.report.rows.length,4);assert.equal(result.report.counts["unresolved-source"],3);
 assert.deepEqual(result.definitions.map(d=>[d.id,d.members]),[[556,true]]);
 assert.ok(result.report.rows[3].reasons.includes("unknown-world-membership"));
 assert.equal(importSpawns(source([row()]),[]).definitions[0].members,undefined);
});
test("rows listed under the Wiki's Scenery object spawns heading are never ground items",()=>{
 const scenery=row({page:"Bronze axe",id:1351,x:3097,y:3239,section:"Scenery object spawns"});
 const result=importSpawns(source([scenery,row({section:"Item spawns"}),row({x:1,section:"Spawns"})]),[]);
 assert.deepEqual(result.definitions.map(d=>d.id),[554,554]);
 assert.equal(result.report.counts["scenery-object-spawn"],1);
});
test("quest-owned tiles and instanced raid rows stay with their plugins",()=>{
 const owned=[row({page:"Death rune",id:560,x:2500,y:2967,members:true}),row({page:"Bronze axe",id:1351,x:1683,y:2975,members:true}),
  row({page:"Wine of Zamorak",id:245,x:3018,y:10353,members:true}),
  row({page:"Tinderbox",id:590,x:3280,y:5347,members:true,location:"[[Chambers of Xeric]]"})];
 const result=importSpawns(source(owned),[]);
 assert.equal(result.definitions.length,0);
 assert.equal(result.report.counts["area-owned-or-instance-integration"],4);
 assert.ok(result.report.rows.every(r=>typeof r.owner==="string"&&r.owner.length));
 assert.equal(importSpawns(source([row({page:"Saw",id:8794,x:2865,y:2327,members:true})]),[]).report.counts.added,1);
});
test("Scrambled!'s hammer, saw and second plank are world spawns the importer writes (#8550)",()=>{
 // rsprox 231/03072 (tick 452, before the quest starts at 536) and 237/01106 (tick 4485, quest at 4587) add all three
 // on zone loads, public and permanent, so they are not Scrambled.Quest.js's to lay.
 const rows=[row({page:"Hammer",id:2347,x:1207,y:3108,members:true,location:"[[Tal Teklan]]"}),
  row({page:"Saw",id:8794,x:1212,y:3093,members:true,location:"[[Tal Teklan]]"}),
  row({page:"Plank",id:960,x:1238,y:3076,members:true,location:"[[Tlati Rainforest]]"})];
 const result=importSpawns(source(rows),[]);
 assert.equal(result.report.counts.added,3);
 assert.deepEqual(result.definitions.map(d=>[d.id,d.location.x,d.location.y,d.respawn,d.members]),
  [[2347,1207,3108,100,true],[8794,1212,3093,100,true],[960,1238,3076,100,true]]);
});
test("the knife in The Final Dawn's house is a world spawn the importer writes",()=>{
 // rsprox 232/3128 (a normal world) adds it at tick 941, nobody's, at stage 11: before the quest brings the player to the house.
 const result=importSpawns(source([row({page:"Knife",id:946,x:1646,y:3095,members:true})]),[]);
 assert.deepEqual(result.definitions.map(d=>[d.id,d.location.x,d.location.y,d.respawn,d.members]),[[946,1646,3095,100,true]]);
});
test("known owners/instances deferred without banning every quest region",()=>{
 const result=importSpawns(source([row({id:560,x:2500,y:2967,page:"Death rune"}),
  row({location:"[[Hallowed Sepulchre]] - floor1"}),row({x:3305,location:"Town beside a quest start"})]),[]);
 assert.equal(result.report.counts["area-owned-or-instance-integration"],2);assert.equal(result.report.counts.added,1);
 const contradictory=importSpawns(source([row({location:"[[Hallowed Sepulchre]] - floor1"}),
  row({location:"Town beside a quest start"})]),[]);
 assert.equal(contradictory.definitions.length,0);
 assert.equal(contradictory.report.counts["conflicting-source-alias-state"],2);
});
test("CLI rejects changed source bytes before writing any data", async()=>{
 const fs=await import("node:fs");const os=await import("node:os");const path=await import("node:path");
 const {spawnSync}=await import("node:child_process");
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"ground-import-pin-"));
 try {
  const input=path.join(dir,"source.json"),output=path.join(dir,"output.json");
  fs.writeFileSync(input,JSON.stringify(source([])));
  const script=new URL("../scripts/import-osrs-ground-spawns.mjs",import.meta.url);
  const result=spawnSync(process.execPath,[fileURLToPath(script),"--source",input,"--output",output],{encoding:"utf8"});
  assert.notEqual(result.status,0);assert.match(result.stderr,/Pinned source export changed/);
  assert.equal(fs.existsSync(output),false);
 } finally {fs.rmSync(dir,{recursive:true,force:true});}
});

test("audited member tools report conflicting world policy instead of silently globalizing a row",()=>{
 const member=row({page:"Shears",id:1735,members:true,quantity:1});
 const conflicting=importSpawns(source([member,{...member,members:false}]),[]);
 assert.equal(conflicting.definitions.length,0);
 assert.equal(conflicting.report.counts["conflicting-source-alias-state"],2);
 const old={id:1735,location:{x:3304,y:3311,z:0},amt:1,respawn:100};
 const result=importSpawns(source([member]),[old]);
 assert.deepEqual(result.definitions,[{...old,members:true}]);
 assert.equal(result.report.counts["existing-source-state-reconciled"],1);
});

const easternShellTiles=[[3258,2481],[3257,2477],[3259,2469],[3261,2458],[3260,2451],
 [3256,2449],[3261,2444],[3258,2437],[3262,2435]];
const easternShell=(extra={})=>row({page:"Sea shell",id:31395,x:3258,y:2481,plane:0,
 members:true,quantity:1,infobox_respawn_ticks:50,location:"[[The Great Conch]] - eastern coast",...extra});
test("nine pinned eastern shells preserve membership, quantity, timer and legacy order",()=>{
 const legacy=[{id:995,location:{x:3000,y:3000,z:0},amt:7,respawn:20}];
 const rows=easternShellTiles.map(([x,y])=>easternShell({x,y}));
 const result=importSpawns(source(rows),legacy);
 assert.deepEqual(result.definitions.slice(0,1),legacy);
 assert.equal(result.definitions.length,10);
 assert.deepEqual(result.definitions.slice(1).map(d=>[d.location.x,d.location.y]),easternShellTiles);
 for(const d of result.definitions.slice(1)){assert.equal(d.members,true);assert.equal(d.amt,1);assert.equal(d.respawn,50);}
 assert.deepEqual(importSpawns(source(rows),result.definitions).definitions,result.definitions);
});
const memberFire = [
 {x:2768,y:3500,plane:1,quantity:2},
 {x:1450,y:10099,plane:0,quantity:1},
 {x:1421,y:10096,plane:0,quantity:1},
 {x:1419,y:10062,plane:0,quantity:1},
 {x:1454,y:10063,plane:0,quantity:1},
].map(r=>row({...r,members:true}));

test("audited member Fire rune rows retain exact quantities, floor, timer and world policy",()=>{
 const result=importSpawns(source(memberFire),[]);
 assert.equal(result.report.counts.added,5);
 assert.deepEqual(result.definitions.map(d=>[d.id,d.location.x,d.location.y,d.location.z,d.amt,d.respawn,d.members]),
  memberFire.map(r=>[554,r.x,r.y,r.plane,r.quantity,100,true]));
 assert.deepEqual(importSpawns(source(memberFire),result.definitions).definitions,result.definitions);
 const conflicting=importSpawns(source([memberFire[0],{...memberFire[0],members:false}]),[]);
 assert.equal(conflicting.definitions.length,0);
 assert.equal(conflicting.report.counts["conflicting-source-alias-state"],2);
});

test("committed member Fire rune data matches the five audited source rows only",()=>{
 const data=JSON.parse(readFileSync(new URL("../data/definitions/ground-items.json",import.meta.url),"utf8"));
 const members=data.filter(d=>d.id===554 && d.members===true);
 assert.equal(members.length,5);
 assert.deepEqual(members.map(d=>[d.location.x,d.location.y,d.location.z,d.amt,d.respawn]).sort(),
  memberFire.map(r=>[r.x,r.y,r.plane,r.quantity,100]).sort());
});

const commonTools=[
 row({page:"Hammer",id:2347,x:1373,y:2949,members:true,quantity:1,infobox_respawn_ticks:100,location:"[[Aldarin]]"}),
 row({page:"Chisel",id:1755,x:1657,y:3142,members:true,quantity:1,infobox_respawn_ticks:100,location:"[[Civitas illa Fortis]] - on a crate in the [[Fortis Blacksmith]] store"}),
 row({page:"Tinderbox",id:590,x:1625,y:3287,members:true,quantity:1,infobox_respawn_ticks:100,location:"[[Salvager Overlook]] - General Store"}),
];
test("three pinned member common tools retain source state and legacy order",()=>{
 const legacy=[{id:995,location:{x:3000,y:3000,z:0},amt:2,respawn:30}];
 const result=importSpawns(source(commonTools),legacy);assert.equal(result.definitions.length,4);
 assert.deepEqual(result.definitions[0],legacy[0]);
 for(const [i,r]of commonTools.entries())assert.deepEqual(result.definitions[i+1],{id:r.id,location:{x:r.x,y:r.y,z:r.plane},amt:1,respawn:100,members:true,description:"OSRS Wiki: "+r.page+" — "+r.location});
 assert.deepEqual(importSpawns(source(commonTools),result.definitions).definitions,result.definitions);
});
const dwarvenCoins = [{x:3003,y:9801},{x:3001,y:9798}].map(at=>row({
 ...at,page:"Coins",id:995,plane:0,quantity:1,location:"[[Dwarven Mine]]",
}));

test("committed Dwarven Mine Coins match both audited public rows without duplicate placements",()=>{
 const data=JSON.parse(readFileSync(new URL("../data/definitions/ground-items.json",import.meta.url),"utf8"));
 for(const r of dwarvenCoins){
  const matches=data.filter(d=>d.id===995 && d.location.x===r.x && d.location.y===r.y && d.location.z===0);
  assert.equal(matches.length,1);assert.equal(matches[0].amt,1);assert.equal(matches[0].respawn,100);
  assert.notEqual(matches[0].members,true);
 }
});

const varlamoreSpades=[row({page:"Spade",id:952,x:1641,y:3052,plane:0,members:true,quantity:1,infobox_respawn_ticks:100,location:"[[Outer Fortis]]"}),
 row({page:"Spade",id:952,x:1405,y:2938,plane:0,members:true,quantity:1,infobox_respawn_ticks:100,location:"[[Aldarin]]"})];
test("two pinned Varlamore spades preserve source state and legacy order",()=>{
 const legacy=[{id:952,location:{x:3120,y:3359,z:0},amt:1,respawn:100}];const result=importSpawns(source(varlamoreSpades),legacy);assert.equal(result.definitions.length,3);assert.deepEqual(result.definitions[0],legacy[0]);
 for(const[i,r]of varlamoreSpades.entries()){const d=result.definitions[i+1];assert.equal(d.id,952);assert.deepEqual(d.location,{x:r.x,y:r.y,z:0});assert.equal(d.amt,1);assert.equal(d.respawn,100);assert.equal(d.members,true);}
 assert.deepEqual(importSpawns(source(varlamoreSpades),result.definitions).definitions,result.definitions);
});
const iceDungeonCoins=[{x:2988,y:9584},{x:2987,y:9583},{x:2988,y:9582}].map(at=>row({
 ...at,page:"Coins",id:995,plane:0,quantity:1,location:"[[Asgarnian Ice Dungeon]]",
}));

test("committed Ice Dungeon Coins match all three audited public rows without duplicates",()=>{
 const data=JSON.parse(readFileSync(new URL("../data/definitions/ground-items.json",import.meta.url),"utf8"));
 for(const r of iceDungeonCoins){
  const matches=data.filter(d=>d.id===995 && d.location.x===r.x && d.location.y===r.y && d.location.z===0);
  assert.equal(matches.length,1);assert.equal(matches[0].amt,1);assert.equal(matches[0].respawn,100);assert.notEqual(matches[0].members,true);
 }
});

const herbloreTable=[row({page:"Pestle and mortar",id:233,x:1667,y:3068,plane:0,quantity:1,members:true,infobox_respawn_ticks:100,location:"[[Outer Fortis]]"}),row({page:"Vial of water",id:227,x:1668,y:3068,plane:0,quantity:1,members:true,infobox_respawn_ticks:100,location:"[[Outer Fortis]]"})];
test("a source-proven reward projection leaves only the display spawn at that tile", () => {
 const location = "Gerrant's Fishy Business";
 const reward = row({page:"White apron", name:"White apron", id:1005, x:3016, y:3229, quantity:1, location});
 const display = {...reward, page:"Hanging White apron", id:7957, infobox_respawn_ticks:10,
  pickup_replacement:{id:1005, telegrab_denial:"The apron is on a hook."}};
 const legacy = [
  {id:1005, location:{x:3016,y:3229,z:0}, amt:1, respawn:100},
  {id:1005, location:{x:3009,y:3204,z:0}, amt:1, respawn:100},
  {id:7957, location:{x:3016,y:3229,z:0}, amt:1, respawn:10},
 ];
 const pinned = source([reward, display]);
 const first = importSpawns(pinned, legacy);
 assert.deepEqual(first.definitions, [legacy[1], {...legacy[2],
  pickupReplacement:{id:1005, telegrabDenial:"The apron is on a hook."}}]);
 assert.equal(first.report.counts["pickup-reward-projection"],1);
 assert.deepEqual(importSpawns(pinned, first.definitions).definitions, first.definitions);
 assert.deepEqual(importSpawns(source([reward, {...display, location:"Different source"}]), legacy).definitions, legacy);
});

const staffRow = (extra={}) => row({page:"Staff of Armadyl",name:"Staff of Armadyl",id:84,
 x:2638,y:9906,plane:0,members:true,quantity:1,infobox_respawn_ticks:100,
 location:"[[Temple of Ikov (dungeon)|Temple of Ikov]]",...extra});

test("audited quest stock reconciles only its exact legacy state from source and preserves neighbors",()=>{
 const legacy={id:84,location:{x:2638,y:9906,z:0},amt:1,respawn:0,description:"UNDIFINED"};
 const neighbor={id:995,location:{x:2638,y:9905,z:0},amt:7,respawn:45,extra:"untouched"};
 const input=[neighbor,legacy], before=structuredClone(input);
 const result=importSpawns(source([staffRow()]),input);
 assert.deepEqual(input,before);
 assert.equal(result.definitions.length,2);assert.deepEqual(result.definitions[0],neighbor);
 assert.deepEqual(result.definitions[1],{...legacy,respawn:100,members:true});
 assert.equal(result.report.counts["existing-audited-source-state-reconciled"],1);
 assert.deepEqual(importSpawns(source([staffRow()]),result.definitions).definitions,result.definitions);
 assert.equal(JSON.stringify(importSpawns(source([staffRow()]),input)),JSON.stringify(result));
});

test("quest stock aliases never create a second stack and conflicting alias state stays held",()=>{
 const aliases=[staffRow(),staffRow({page:"Staff of armadyl",name:"Staff of armadyl"})];
 const added=importSpawns(source(aliases),[]);
 assert.equal(added.definitions.length,1);assert.equal(added.definitions[0].respawn,100);
 assert.equal(added.report.counts.added,1);assert.equal(added.report.counts["duplicate-source-exact"],1);
 const legacy={id:84,location:{x:2638,y:9906,z:0},amt:1,respawn:0};
 const conflict=importSpawns(source([aliases[0],staffRow({page:"Staff of armadyl",infobox_respawn_ticks:50})]),[legacy]);
 assert.deepEqual(conflict.definitions,[legacy]);
 assert.equal(conflict.report.counts["conflicting-source-alias-state"],2);
 const unresolved=importSpawns(source([staffRow({unresolved_reasons:["conflicting-source-alias-state"]})]),[legacy]);
 assert.deepEqual(unresolved.definitions,[legacy]);assert.equal(unresolved.report.counts["unresolved-source"],1);
});

test("quest stock audit refuses untyped timers, other tiles and unaudited legacy discrepancies",()=>{
 const legacy={id:84,location:{x:2638,y:9906,z:0},amt:1,respawn:20};
 const result=importSpawns(source([staffRow()]),[legacy]);
 // Any single legacy entry on the tile now takes the source state, not only the audited one.
 assert.deepEqual(result.definitions,[{...legacy,respawn:100,members:true}]);
 assert.equal(result.report.counts["existing-source-state-reconciled"],1);
 const duplicate=importSpawns(source([staffRow()]),[legacy,{...legacy,respawn:0}]);
 assert.equal(duplicate.definitions.length,2);assert.deepEqual(duplicate.definitions,[legacy,{...legacy,respawn:0}]);
 const differentTile=importSpawns(source([staffRow({x:2639})]),[]);
 // Another tile is an ordinary new spawn: added, never reconciled into the audited legacy stock.
 assert.equal(differentTile.report.counts.added,1);assert.equal(differentTile.definitions[0].location.x,2639);
 assert.throws(()=>importSpawns(source([staffRow({tile_respawn_raw:"100"})]),[]),/Invalid source-complete row/);
});

test("valid quest alias cannot escape an unresolved or member-conflicting sibling before eligibility",()=>{
 const legacy={id:84,location:{x:2638,y:9906,z:0},amt:1,respawn:0};
 const alternatives=[
  staffRow({page:"Staff of armadyl",unresolved_reasons:["untyped-tile-respawn"],tile_respawn_raw:"100"}),
  staffRow({page:"Staff of armadyl",members:false}),
  staffRow({page:"Staff of armadyl",id:null,candidate_ids:[84,85],unresolved_reasons:["ambiguous-item-version"]}),
 ];
 for (const sibling of alternatives) for (const existing of [[],[legacy]]) {
  const before=structuredClone(existing), result=importSpawns(source([staffRow(),sibling]),existing);
  assert.deepEqual(existing,before);assert.deepEqual(result.definitions,before);
  assert.equal(result.report.counts["conflicting-source-alias-state"],2);
  assert.ok(result.report.rows.every(row=>row.reasons.includes("conflicting-source-alias-state")));
 }
 const distinct=importSpawns(source([staffRow(),staffRow({page:"Staff of armadyl",x:2639,members:false})]),[]);
 assert.deepEqual(distinct.definitions.map(d=>[d.location.x,d.members]),[[2638,true],[2639,undefined]]);
});

test("audited legacy reconciliation rejects unknown field representations and accepts only audited defaults",()=>{
 const canonical={id:84,location:{x:2638,y:9906,z:0},amt:1,respawn:0};
 for (const extra of [{amt:null},{amt:"1"},{amt:0},{amt:true},{members:"true"},{members:null},{members:0},{members:1}]) {
  const legacy={...canonical,...extra}, result=importSpawns(source([staffRow()]),[legacy]);
  assert.deepEqual(result.definitions,[legacy]);
  assert.equal(result.report.counts["existing-exact-state-discrepancy"],1);
 }
 for (const legacy of [canonical,{...canonical,members:false},
  {id:84,location:{x:2638,y:9906,z:0},respawn:0}]) {
  const result=importSpawns(source([staffRow()]),[legacy]);
  assert.equal(result.report.counts["existing-audited-source-state-reconciled"],1);
  assert.equal(result.definitions[0].respawn,100);assert.equal(result.definitions[0].amt,1);
  assert.equal(result.definitions[0].members,true);
 }
});

test("a capture-confirmed second spawn beside a same-item legacy spawn is added; others stay held",()=>{
 const legacy={id:1511,location:{x:2958,y:3205,z:0},amt:1,respawn:100};
 const logs=row({page:"Logs",id:1511,x:2959,y:3205});
 const result=importSpawns(source([logs]),[legacy]);
 assert.equal(result.report.counts.added,1);assert.deepEqual(result.definitions[1].location,{x:2959,y:3205,z:0});
 const other=importSpawns(source([row({page:"Logs",id:1511,x:2959,y:3206})]),[legacy]);
 assert.equal(other.report.counts["near-legacy-placement-review"],1);
});

test("a row with an empty coordinate names no tile and holds no other row of the item",()=>{
 const placed=row({page:"Beer glass",id:1919,x:1380,y:2932,quantity:1,members:true});
 const blank=row({page:"Beer glass",id:1919,x:null,y:null,quantity:1,members:true,coordinate_raw:"",
  unresolved_reasons:["unparsed-coordinate"]});
 const result=importSpawns(source([placed,blank]),[]);
 assert.deepEqual(result.report.rows.map(r=>r.status),["added","unresolved-source"]);
 // A coordinate that was written but could not be read may still be any tile.
 const garbled=importSpawns(source([placed,{...blank,coordinate_raw:"x:?"}]),[]);
 assert.equal(garbled.definitions.length,0);
 assert.equal(garbled.report.counts["conflicting-source-alias-state"],2);
});

test("a capture-confirmed untyped respawn tile takes the infobox timer; others stay held",()=>{
 const chaos=extra=>row({page:"Chaos rune",id:562,x:3021,y:3640,quantity:5,infobox_respawn_ticks:200,
  tile_respawn_raw:"50",unresolved_reasons:["untyped-tile-respawn"],...extra});
 const result=importSpawns(source([chaos()]),[]);
 assert.deepEqual(result.definitions.map(d=>[d.amt,d.respawn]),[[5,200]]);
 assert.deepEqual(importSpawns(source([chaos()]),result.definitions).definitions,result.definitions);
 assert.equal(importSpawns(source([chaos({x:3022})]),[]).definitions.length,0);
 const second=chaos({unresolved_reasons:["untyped-tile-respawn","coordinate-condition-or-unknown-qualifier"]});
 assert.equal(importSpawns(source([second]),[]).definitions.length,0);
});

test("a capture-confirmed tile swaps its legacy item in place; other occupants stay held",()=>{
 const candle=extra=>row({page:"Candle",id:33,x:2547,y:3114,quantity:1,members:true,...extra});
 const legacy={id:36,location:{x:2547,y:3114,z:0},amt:1,respawn:100,description:"UNDIFINED"};
 const neighbor={id:995,location:{x:3000,y:3000,z:0},amt:1,respawn:100};
 const result=importSpawns(source([candle()]),[legacy,neighbor]);
 assert.deepEqual(result.definitions,[{...legacy,id:33,members:true},neighbor]);
 assert.equal(result.report.counts["replaced-capture-confirmed-id"],1);
 assert.deepEqual(importSpawns(source([candle()]),result.definitions).definitions,result.definitions);
 for (const held of [[{...legacy,id:34}],[legacy,{...legacy,id:34}]]) {
  const kept=importSpawns(source([candle()]),held);
  assert.deepEqual(kept.definitions,held);
  assert.equal(kept.report.counts["possible-replaced-id-review"],1);
 }
 const axe={id:1351,location:{x:3368,y:3238,z:0},amt:1,respawn:100};
 const coins=importSpawns(source([row({page:"Coins",id:995,x:3368,y:3238,quantity:1})]),[axe]);
 assert.deepEqual(coins.definitions,[axe]);
});

test("a row the Wiki leaves open between versions takes the version recordings show; others stay held",()=>{
 const sled=(extra={})=>row({page:"Sled",name:"Sled",id:null,x:2804,y:3785,quantity:1,members:true,infobox_respawn_ticks:null,
  location:"[[Trollweiss Mountain]] - first slide down",candidate_ids:[4083,4084],
  item_versions:[{version:"1",id:4083,respawn_raw:"30"},{version:"2",id:4084,respawn_raw:"30"}],
  unresolved_reasons:["ambiguous-item-id","missing-positive-infobox-respawn"],...extra});
 const legacy={id:4083,location:{x:2804,y:3785,z:0},amt:1,respawn:30,description:"Trollweiss Mountain"};
 const result=importSpawns(source([sled()]),[legacy]);
 assert.deepEqual(result.definitions,[{...legacy,id:4084,members:true}]);
 assert.equal(result.report.counts["replaced-capture-confirmed-id"],1);
 assert.deepEqual(importSpawns(source([sled()]),result.definitions).definitions,result.definitions);
 for (const held of [sled({x:2805}),sled({page:"Metal spade"}),sled({item_versions:[]}),
  sled({unresolved_reasons:["ambiguous-item-id","unparsed-coordinate"]})]) {
  const kept=importSpawns(source([held]),[legacy]);
  assert.deepEqual(kept.definitions,[legacy]);
  assert.equal(kept.report.counts["unresolved-source"],1);
 }
});

test("committed Trollweiss Mountain sled is the waxed one the recordings show",()=>{
 const data=JSON.parse(readFileSync(new URL("../data/definitions/ground-items.json",import.meta.url),"utf8"));
 assert.deepEqual(data.filter(d=>d.location.x===2804&&d.location.y===3785).map(d=>[d.id,d.amt,d.respawn]),[[4084,1,30]]);
});

test("a capture-measured respawn replaces the infobox timer on its own row only",()=>{
 const blue=row({page:"Blue cog",id:22,x:2574,y:9633,quantity:1,members:true,location:"[[Clock Tower Dungeon]]"});
 const red=row({page:"Red cog",id:23,x:2583,y:9613,quantity:1,members:true,location:"[[Clock Tower Dungeon]]"});
 const legacy=(id,x,y)=>({id,location:{x,y,z:0},amt:1,respawn:100,members:true,description:"UNDIFINED"});
 const result=importSpawns(source([blue,red]),[legacy(22,2574,9633),legacy(23,2583,9613)]);
 assert.deepEqual(result.definitions.map(d=>d.respawn),[91,100]);
 assert.deepEqual(importSpawns(source([blue,red]),result.definitions).definitions,result.definitions);
});

test("committed blue cog and rat poison respawn in the measured 91 ticks, and the black cog in the blue one's number (inferred)",()=>{
 const data=JSON.parse(readFileSync(new URL("../data/definitions/ground-items.json",import.meta.url),"utf8"));
 const at=(id,x,y)=>data.filter(d=>d.id===id&&d.location.x===x&&d.location.y===y&&d.location.z===0);
 assert.deepEqual(at(22,2574,9633).map(d=>d.respawn),[91]);
 assert.deepEqual(at(24,2564,9662).map(d=>d.respawn),[91]);
 assert.deepEqual(at(21,2613,9639).map(d=>d.respawn),[91]);
 assert.deepEqual([[20,2577,9655],[23,2583,9613]].flatMap(([i,x,y])=>at(i,x,y).map(d=>d.respawn)),[100,100]);
});

test("a capture-confirmed tile moves the source row and its legacy spawn together, once",()=>{
 const white=row({page:"White cog",id:20,x:2578,y:9655,quantity:1,members:true,location:"[[Clock Tower Dungeon]]"});
 const legacy={id:20,location:{x:2578,y:9655,z:0},amt:1,respawn:100,members:true,description:"UNDIFINED"};
 const result=importSpawns(source([white]),[legacy]);
 assert.deepEqual(result.definitions,[{...legacy,location:{x:2577,y:9655,z:0}}]);
 assert.equal(result.report.counts["existing-exact"],1);
 assert.deepEqual(importSpawns(source([white]),result.definitions).definitions,result.definitions);
 const elsewhere={...legacy,location:{x:2600,y:9655,z:0}};
 assert.deepEqual(importSpawns(source([white]),[elsewhere]).definitions.find(d=>d.location.x===2600),elsewhere,"another tile is not moved");
});

test("the Eagles' Peak cave's journal and coins move to plane 3, the source row and its legacy spawn together",()=>{
 const tiles=[[10179,2004,4983,"Feathered journal"],[995,2017,4949,"Coins"],[995,2020,4948,"Coins"]];
 const rows=source(tiles.map(([id,x,y,page])=>row({page,id,x,y,quantity:1,members:true,location:"[[Eagles' Peak Dungeon]]"})));
 const legacy=tiles.map(([id,x,y])=>({id,location:{x,y,z:0},amt:1,respawn:100,members:true,description:"kept"}));
 const moved=legacy.map(d=>({...d,location:{...d.location,z:3}}));
 const result=importSpawns(rows,legacy);
 assert.deepEqual(result.definitions,moved);
 assert.equal(result.report.counts["existing-exact"],3);
 assert.deepEqual(importSpawns(rows,moved).definitions,moved,"a second run changes nothing");
 assert.deepEqual(importSpawns(rows,[]).definitions.map(d=>[d.id,d.location.x,d.location.y,d.location.z]),tiles.map(([id,x,y])=>[id,x,y,3]));
 for (const [id,x,y] of tiles) assert.deepEqual(committed().filter(d=>d.id===id&&d.location.x===x&&d.location.y===y).map(d=>d.location.z),[3]);
});

test("committed white cog spawns where the recordings add it",()=>{
 const data=JSON.parse(readFileSync(new URL("../data/definitions/ground-items.json",import.meta.url),"utf8"));
 assert.deepEqual(data.filter(d=>d.id===20).map(d=>d.location),[{x:2577,y:9655,z:0}]);
});

test("committed swapped tiles hold only the item the captures show",()=>{
 const data=JSON.parse(readFileSync(new URL("../data/definitions/ground-items.json",import.meta.url),"utf8"));
 const at=(x,y,z=0)=>data.filter(d=>d.location.x===x&&d.location.y===y&&d.location.z===z).map(d=>d.id);
 for (const [x,y,z] of [[1500,3431,0],[2547,3114,0],[2598,3211,0],[3208,3395,1],[3644,3360,0],[3698,3339,1],[3715,3302,0],[3750,3339,1]])
  assert.deepEqual(at(x,y,z),[33]);
 assert.deepEqual(at(2691,3203),[1895]);
 assert.deepEqual(at(2691,3218),[1895]);
 assert.deepEqual(at(3042,3952),[2333]);
});

test("committed Kalphite Hive cactus sits at 3470,9502 as recording 224/01511 shows, not 9500",()=>{
 const data=JSON.parse(readFileSync(new URL("../data/definitions/ground-items.json",import.meta.url),"utf8"));
 const at=(x,y,z=0)=>data.filter(d=>d.location.x===x&&d.location.y===y&&d.location.z===z).map(d=>d.id);
 assert.deepEqual(at(3470,9502),[3138]);
 assert.deepEqual(at(3470,9500),[]);
});


test("audited dungeon display coordinates project before legacy matching, without duplicate spawns", () => {
 const r=row({id:3138,x:3172,y:9484,plane:0,row_parameters:[{name:"mapID",value:"42"}]});
 const ordinary=row();
 const legacy=[{id:3138,location:{x:3172,y:9484,z:0},amt:1,respawn:100,members:true},
   {id:995,location:{x:3000,y:3000,z:0},amt:5,respawn:45}];
 const areas=new Map([[42,{coord:(x,y)=>({x:x+288,y,plane:2})}]]);
 const projected=projectMapSpawns(source([r,ordinary]),legacy,areas);
 assert.deepEqual(projected.source.rows[0],{...r,x:3460,plane:2});
 assert.deepEqual(projected.source.rows[1],ordinary);
 assert.deepEqual(projected.definitions[0],{...legacy[0],location:{x:3460,y:9484,z:2}});
 assert.deepEqual(projected.definitions[1],legacy[1]);
 assert.equal(legacy[0].location.x,3172,"inputs remain unchanged");
 const twice=projectMapSpawns(source([r,ordinary]),projected.definitions,areas);
 assert.deepEqual(twice.definitions,projected.definitions,"repeat projection is idempotent");
 assert.throws(()=>projectMapSpawns(source([r]),legacy,new Map()),/Missing audited map/);
 assert.throws(()=>projectMapSpawns(source([r]),legacy,new Map([[42,{coord:()=>undefined}]])),/Unmapped/);
});


test("rev242 map42 projects all eight Wiki potato cactus positions onto the Hive's real floors (3470,9502 per recording 224/01511)",async()=>{
 const areas=await loadProjectedMapAreas();
 const display=[[3179,9421],[3182,9428],[3186,9437],[3191,9411],[3198,9445],[3172,9484],[3173,9480],[3177,9477]];
 const rows=display.map(([x,y])=>row({id:3138,x,y,plane:0,members:true,row_parameters:[{name:"mapID",value:"42"}]}));
 const result=projectMapSpawns(source(rows),[],areas);
 assert.deepEqual(result.source.rows.map(r=>[r.x,r.y,r.plane]),[
  [3467,9493,0],[3470,9502,0],[3474,9509,0],[3479,9483,0],[3486,9517,0],
  [3460,9484,2],[3461,9480,2],[3465,9477,2]]);
});
// The King Black Dragon's public lair as rsprox 242/900155 (tick 1114) adds it on arrival: [id, x, y, amount].
const LAIR=[[995,2260,4698,1],[995,2261,4689,1],[995,2262,4704,1],[995,2265,4684,1],[995,2267,4699,1],[995,2268,4696,1],[995,2269,4701,2],
 [995,2270,4702,1],[995,2272,4695,1],[995,2273,4698,3],[995,2273,4699,1],[995,2273,4701,7],[995,2274,4687,1],[995,2274,4696,1],[995,2274,4706,1],
 [995,2280,4692,1],[995,2280,4705,1],[995,2283,4698,1],[995,2284,4687,1],[1623,2270,4696,1],[1635,2267,4700,1]];
test("committed King Black Dragon lair holds the 21 recorded floor items, and nothing lies at its place on the world map (#11293)",()=>{
 const within=(x0,x1,y0,y1)=>committed().filter(({location:l})=>l.x>=x0&&l.x<=x1&&l.y>=y0&&l.y<=y1);
 const lair=within(2240,2303,4672,4735);
 const order=(a,b)=>a[0]-b[0]||a[1]-b[1]||a[2]-b[2];
 assert.deepEqual(lair.map(d=>[d.id,d.location.x,d.location.y,d.amt]).sort(order),[...LAIR].sort(order));
 assert.ok(lair.every(d=>d.location.z===0&&d.respawn>0));
 assert.deepEqual(within(3100,3124,10252,10274),[]);
});
test("the world map's dungeon rows land where recordings have them, and their spawns with them",async()=>{
 const areas=await loadProjectedMapAreas();
 // [map, id, the Wiki's x and y, the recorded tile]
 const cases=[[26,1635,3107,10268,[2267,4700,0]],[26,995,3124,10255,[2284,4687,0]],
  [14,590,3405,9937,[3405,9937,3]],[14,22428,3726,9780,[3726,9780,1]],[14,1985,3717,9706,[3733,9682,0]],
  [31,243,1927,8990,[1927,8990,1]],[31,2309,2023,8994,[2023,8994,1]]];
 const rows=cases.map(([map,id,x,y])=>row({id,x,y,quantity:1,row_parameters:[{name:"mapID",value:String(map)}]}));
 const legacy=cases.map(([,id,x,y])=>({id,location:{x,y,z:0},amt:1,respawn:100}));
 const {source:moved,definitions}=projectMapSpawns(source(rows),legacy,areas);
 assert.deepEqual(moved.rows.map(r=>[r.x,r.y,r.plane]),cases.map(c=>c[4]));
 assert.deepEqual(definitions.map(d=>[d.location.x,d.location.y,d.location.z]),cases.map(c=>c[4]));
 for (const [,id,x,y,tile] of cases) {
  const spots=committed().filter(d=>d.id===id).map(d=>[d.location.x,d.location.y,d.location.z].join());
  assert.ok(spots.includes(tile.join()),id+" lies on "+tile);assert.ok(!spots.includes([x,y,0].join()),id+" left "+[x,y,0]);
 }
});
test("the Daeyalt mine's pickaxe, Yanille's lockpick and Corsair Cove Dungeon's lit lamp take their recorded tiles, once",()=>{
 const lamp=row({page:"Oil lamp",id:null,x:2030,y:9005,quantity:1,infobox_respawn_ticks:null,
  unresolved_reasons:["ambiguous-item-id","missing-positive-infobox-respawn"]});
 const rows=source([row({id:1269,x:3670,y:9772,quantity:1}),row({id:1523,x:2631,y:9480,quantity:1}),lamp]);
 const legacy=[[1269,3670,9772],[1523,2631,9480],[4522,2030,9005]].map(([id,x,y])=>({id,location:{x,y,z:0},amt:1,respawn:100}));
 const recorded=[[1269,3670,9772,2],[1523,2615,9571,0],[4524,2030,9005,1]];
 const at=list=>list.map(d=>[d.id,d.location.x,d.location.y,d.location.z]);
 const result=importSpawns(rows,legacy);
 assert.deepEqual(at(result.definitions),recorded);
 assert.deepEqual(importSpawns(rows,result.definitions).definitions,result.definitions,"a second run changes nothing");
 assert.deepEqual(at(importSpawns(rows,[]).definitions),recorded);
 for (const [id,x,y,z] of recorded) assert.equal(committed().filter(d=>d.id===id&&d.location.x===x&&d.location.y===y&&d.location.z===z).length,1);
});
test("the importer keeps the recorded timers of the Witch's House items and the ancestral key, and no worm beside Molch's scenery",()=>{
 const timers=[[2407,2935,3460,92],[2408,2903,3471,22],[6792,3432,2928,3]];
 const worm=row({id:2162,x:1365,y:3632,quantity:1});
 const result=importSpawns(source([...timers.map(([id,x,y])=>row({id,x,y,quantity:1})),worm]),[]);
 assert.deepEqual(result.definitions.map(d=>[d.id,d.location.x,d.location.y,d.respawn]),timers);
 for (const [id,x,y,respawn] of timers) assert.deepEqual(committed().filter(d=>d.id===id&&d.location.x===x&&d.location.y===y).map(d=>d.respawn),[respawn]);
});
test("drops the walkway barrel's inventory form a live recording never shows on the ground",()=>{
 const barrel=(id)=>({id,location:{x:2710,y:10157,z:0},amt:1,respawn:0});
 assert.deepEqual(importSpawns(source([]),[barrel(11045),barrel(11044)]).definitions,[barrel(11044)]);
});
test("the Brine Rat Cavern rope piles hold only the ground form, though the Wiki lists the ordinary rope there too",()=>{
 const rope=(id,respawn)=>({id,location:{x:2700,y:10163,z:0},amt:1,respawn});
 const listed=row({page:"Rope",id:954,x:2700,y:10163,quantity:1,members:true,location:"[[Brine Rat Cavern]] - [[Rope (Olaf's Quest)|special]] spawn"});
 const result=importSpawns(source([listed]),[rope(954,100),rope(11046,0)]);
 assert.deepEqual(result.definitions,[rope(11046,0)]);
 assert.equal(result.report.counts["possible-replaced-id-review"],1);
 const at=(id)=>committed().filter(d=>d.id===id&&d.location.y>10100&&d.location.y<10230&&d.location.x>2690&&d.location.x<2740)
  .map(d=>[d.location.x,d.location.y]);
 assert.deepEqual(at(954),[[2728,10220],[2731,10202]],"the polar eagle lair keeps its ordinary ropes");
 assert.deepEqual(at(11046),[[2700,10163],[2703,10155],[2718,10163]]);
});
test("Trouble Brewing's guides are the display copies, the two in its arena included",()=>{
 const guide=(extra={})=>row({page:"Brewin' guide (unobtainable item)",id:null,x:3811,y:2953,quantity:1,members:true,infobox_respawn_ticks:null,
  location:"[[Trouble Brewing]]",candidate_ids:[],item_versions:[],unresolved_reasons:["ambiguous-item-id","missing-positive-infobox-respawn"],...extra});
 const result=importSpawns(source([guide(),guide({x:3812})]),[]);
 assert.deepEqual(result.definitions.map(d=>[d.id,d.location.x,d.members]),[[8990,3811,true]],"a tile no recording shows stays held");
 assert.deepEqual(importSpawns(source([guide()]),result.definitions).definitions,result.definitions);
 assert.deepEqual(committed().filter(d=>d.id===8989),[]);
 assert.deepEqual(committed().filter(d=>d.id===8990).map(d=>[d.location.x,d.location.y]),
  [[3804,3010],[3812,3017],[3818,3010],[3813,3014],[3823,3001],[3818,2998],[3817,2953],[3811,2953]]);
});
test("Meiyerditch's buckets take the ids recordings show, in place and once; other buckets keep theirs",()=>{
 const bucket=(extra={})=>row({page:"Bucket",id:1925,x:3624,y:3211,quantity:1,members:true,location:"[[Meiyerditch]] - all around the city",...extra});
 const legacy=(id,x)=>({id,location:{x,y:3211,z:0},amt:1,respawn:100,members:true,description:"Meiyerditch"});
 const result=importSpawns(source([bucket(),bucket({x:3700})]),[legacy(1925,3624),legacy(1925,3700)]);
 assert.deepEqual(result.definitions,[legacy(9660,3624),legacy(1925,3700)]);
 assert.equal(result.report.counts["existing-exact"],2);
 assert.deepEqual(importSpawns(source([bucket(),bucket({x:3700})]),result.definitions).definitions,result.definitions);
 const inCity=(id)=>committed().filter(d=>d.id===id&&d.location.x>=3590&&d.location.x<3640&&d.location.y>=3190&&d.location.y<3324).length;
 // The one ordinary bucket left, 3604,3320, has no recording and no Wiki row.
 assert.deepEqual([9660,9659,1925,1929].map(inCity),[18,20,1,0]);
});
test("the candle lantern near the Twilight Temple is the unlit one with a white candle",()=>{
 const lantern=row({page:"Candle lantern",id:null,x:1700,y:3272,quantity:1,members:true,infobox_respawn_ticks:null,location:"North-east of [[Twilight Temple]]",
  candidate_ids:[4529,4531,4532,4534],item_versions:[4529,4531,4532,4534].map(id=>({id,respawn_raw:id===4529?"100":"No"})),
  unresolved_reasons:["ambiguous-item-id","missing-positive-infobox-respawn"]});
 assert.deepEqual(importSpawns(source([lantern]),[]).definitions.map(d=>[d.id,d.respawn,d.members]),[[4529,100,true]]);
 assert.deepEqual(committed().filter(d=>d.location.x===1700&&d.location.y===3272).map(d=>[d.id,d.respawn,d.location.z]),[[4529,100,0]]);
});
test("the Overlook's cabbage and potato and the Palace's papyrus and bread each have their recorded tile",()=>{
 const cabbage=row({page:"Cabbage",id:null,x:1645,y:3285,quantity:1,members:true,infobox_respawn_ticks:null,candidate_ids:[],item_versions:[],
  unresolved_reasons:["ambiguous-item-id","missing-positive-infobox-respawn"]});
 const rows=source([cabbage,row({page:"Potato",id:1942,x:1645,y:3284,quantity:1,members:true})]);
 const potato={id:1942,location:{x:1645,y:3284,z:0},amt:1,respawn:100,members:true,description:"kept"};
 const result=importSpawns(rows,[potato]);
 assert.deepEqual(result.definitions.map(d=>[d.id,d.location.x,d.location.y,d.description==="kept"]),[[1942,1646,3284,true],[1965,1645,3284,false]]);
 assert.deepEqual(importSpawns(rows,result.definitions).definitions,result.definitions,"a second run changes nothing");
 const at=(x,y,z)=>committed().filter(d=>d.location.x===x&&d.location.y===y&&d.location.z===z).map(d=>d.id);
 assert.deepEqual([at(1645,3284,0),at(1646,3284,0),at(1645,3285,0)],[[1965],[1942],[]]);
 assert.deepEqual([at(1671,3159,1),at(1672,3159,1)],[[970],[2309]]);
});

test("a legacy spawn with no respawn timer takes its listed one, and any other comes back as untimed",()=>{
 const legacy=[{id:10010,location:{x:1500,y:3423,z:0},amt:1,respawn:0,description:"Lands End"},
   {id:5586,location:{x:2473,y:4941,z:0},amt:1,respawn:0},{id:995,location:{x:3000,y:3000,z:0},amt:5,respawn:0}];
 const result=importSpawns(source([]),legacy);
 assert.deepEqual(result.definitions.map(d=>d.respawn),[100,7,0],"an entry in the list is timed, and only a 0 is replaced");
 assert.deepEqual(untimedSpawns(result.definitions).map(d=>d.id),[995]);
 assert.deepEqual(importSpawns(source([]),result.definitions).definitions,result.definitions,"a second run changes nothing");
 const kept=importSpawns(source([]),[{...legacy[0],respawn:45}]);
 assert.equal(kept.definitions[0].respawn,45,"a timer already there stays");
 assert.deepEqual(staleSpawnCorrections([]).length>0,true,"every listed correction needs a definition");
});
test("the committed spawns all come back after a pickup, bar the ones a plugin keeps in place",()=>{
 const definitions=committed();
 assert.deepEqual(untimedSpawns(definitions),[]);
 assert.deepEqual(staleSpawnCorrections(definitions),[]);
 assert.equal(definitions.some(d=>d.location.y>20000),false,"no tile runs two coordinates together");
});
test("the Summer Shore's keepsakes are imported without a Wiki timer; other rows without one stay held",()=>{
 const keepsake=(extra={})=>row({page:"Broken hasta (tortugan)",id:31251,x:3172,y:2428,quantity:1,members:true,infobox_respawn_ticks:null,unresolved_reasons:["missing-positive-infobox-respawn"],...extra});
 const result=importSpawns(source([keepsake(),keepsake({x:3173})]),[]);
 assert.deepEqual(result.definitions.map(d=>[d.id,d.location.x,d.amt,d.respawn,d.members]),[[31251,3172,1,100,true]]);
 assert.equal(result.report.counts["unresolved-source"],1);
 assert.deepEqual(committed().filter(d=>d.id>=31251&&d.id<=31254).map(d=>[d.id,d.location.x,d.location.y,d.location.z]).sort((a,b)=>a[0]-b[0]),
  [[31251,3172,2428,0],[31252,3167,2423,0],[31253,3168,2399,0],[31254,3133,2413,1]]);
});
