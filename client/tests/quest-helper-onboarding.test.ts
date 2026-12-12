import { strict as assert } from "node:assert";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QuestHelperSession } from "../game/plugins/questhelper/QuestHelperSession";
import { QuestHelperPanel, defaultSettings, enumLabel } from "../game/plugins/questhelper/QuestHelperPanel";
import { FILTER_SKILLS } from "../game/plugins/questhelper/QuestHelperOrdering";

const quests: any[] = [
    {questKey:"learning_the_ropes",name:"Tutorial Island",supported:true,status:"IN_PROGRESS"},
    {questKey:"cooks_assistant",name:"Cook's Assistant",supported:true,status:"NOT_STARTED"},
    {questKey:"sheep_shearer",name:"Sheep Shearer",supported:true,status:"FINISHED"},
    {questKey:"rune_mysteries",name:"Rune Mysteries",supported:true,status:"NOT_STARTED"},
    {questKey:"other",name:"Existing adventure",supported:true,status:"IN_PROGRESS"},
];
for(const quest of quests)quest.eligibility={known:true,eligible:true,missing:[],recommendedMissing:[],difficulty:0,length:1};
const sent: any[]=[];let generation=0;
const session=new QuestHelperSession(data=>sent.push(data),()=>`new-${++generation}`);
session.update("NewPlayer");
const catalog=()=>({protocol:1,session:sent.filter(m=>m.type==="catalog").at(-1).session,sourceCommit:"abc",quests,diagnostics:[]});
assert.ok(session.acceptCatalog(catalog()));
assert.equal(session.getState().selected,"learning_the_ropes","new account immediately receives tutorial guidance");
session.update("NewPlayer");
assert.ok(sent.some(m=>m.type==="select"&&m.questKey==="learning_the_ropes"));
session.select("");session.update("NewPlayer");session.acceptCatalog(catalog());
assert.equal(session.getState().selected,"","Stop helping is respected when the catalog refreshes");
session.select("cooks_assistant");session.update("NewPlayer");session.acceptCatalog(catalog());
assert.equal(session.getState().selected,"cooks_assistant","manual selection is respected");
const state:any={selected:"",status:"Choose a quest.",catalog:{quests,sourceCommit:"abc"},result:null};
const plugin:any={getState:()=>state,subscribe:()=>()=>{},selectQuest(){},retry(){}};
let html=renderToStaticMarkup(createElement(QuestHelperPanel,{plugin}));
// QuestHelperPanel's list: no recommendations, only QuestSelectPanel rows (name + start button) under section headers.
assert.ok(!/Recommended|Continue guide|Start guide/.test(html),"RuneLite has no recommended section");
assert.match(html,/aria-label="Start Tutorial Island"/);
assert.ok(!/Requirements met|Complete<|rl-qh-quest-detail/.test(html),"rows carry no detail text");
assert.match(html,/class="rl-qh-section-title">Quests</);
const full:any={...plugin,getConfig:()=>({...defaultSettings(),showCompletedQuests:true}),setConfig(){},filteredSkills:()=>new Set(["Cooking"]),setSkillFiltered(){}};
html=renderToStaticMarkup(createElement(QuestHelperPanel,{plugin:full}));
const at=(text:string)=>{const k=html.indexOf(text);assert.ok(k>=0,text);return k;};
assert.ok(at(">Filters<")<at(">Difficulty<")&&at(">Difficulty<")<at(">Ordering<")&&at(">Ordering<")<at(">Skill filtering<")&&at(">Skill filtering<")<at('aria-label="Search quests"'),"filters sit above the search bar, as allDropdownSections does");
for(const label of ["Show All","Show Meets Reqs","Free To Play","Player Made Quests","Achievement Diary","Grandmaster","A To Z","Optimal Ironman","Quest Points Asc"])at(`>${label}</option>`);
assert.ok(!html.includes('type="checkbox"'),"Show completed quests is config only");
assert.match(html,/quest_helper_collapsed\.png/);
assert.ok(!html.includes('aria-label="Skill filters"'),"the skill grid starts collapsed");
assert.match(html,/style="color:#[0-9a-f]{6}">Sheep Shearer/,"a finished quest is drawn in the pass colour");
assert.equal(enumLabel("SHOW_MEETS_REQS"),"Show Meets Reqs");
assert.deepEqual([...FILTER_SKILLS],["Attack","Defence","Strength","Hitpoints","Ranged","Prayer","Magic","Cooking","Woodcutting","Fletching","Fishing","Firemaking","Crafting","Smithing","Mining","Herblore","Agility","Thieving","Slayer","Farming","Runecraft","Hunter","Construction","Sailing"],"Skill.values() order");
state.catalog.quests=quests.map(q=>q.questKey==="learning_the_ropes"?{...q,status:"FINISHED"}:q);
const completedMessages:any[]=[];
const completed=new QuestHelperSession(data=>completedMessages.push(data),()=>"finished-session");
completed.select("cooks_assistant");completed.update("Experienced");
completed.acceptCatalog({protocol:1,session:"finished-session",sourceCommit:"abc",quests:state.catalog.quests,diagnostics:[]});
completed.update("Experienced",{tick:1} as any);
const evaluation=completedMessages.find(m=>m.type==="evaluate");
assert.ok(completed.accept({protocol:1,session:evaluation.session,sequence:evaluation.sequence,questKey:"cooks_assistant",sourceCommit:"abc",status:"complete",activeStep:null,panels:[],diagnostics:[]}));
assert.equal(completed.getState().catalog?.quests.find(q=>q.questKey==="cooks_assistant")?.status,"FINISHED","suggestions update immediately after completion");
const freshMessages:any[]=[];
const fresh=new QuestHelperSession(data=>freshMessages.push(data),()=>"fresh-session");
fresh.update("AfterTutorial");fresh.acceptCatalog({protocol:1,session:"fresh-session",sourceCommit:"abc",quests:state.catalog.quests,diagnostics:[]});
assert.equal(fresh.getState().selected,"","completed tutorial is never automatically restarted");
console.log("Quest Helper first-login guidance and RuneLite quest list passed");
