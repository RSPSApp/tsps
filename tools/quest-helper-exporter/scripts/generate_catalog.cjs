const fs=require('node:fs'),path=require('node:path');
// Run from the repository: node tools/quest-helper-exporter/scripts/generate_catalog.cjs
const root=path.resolve(__dirname,'../../..');
const upstream=process.env.QUEST_HELPER_SOURCE||path.join(__dirname,'..','quest-helper-upstream');
const text=fs.readFileSync(path.join(root,'server/plugins/quests/Quests.plugin.js'),'utf8');
const keys=[...text.split('const QUESTS = [')[1].split(']')[0].matchAll(/"([A-Za-z0-9]+)"/g)].map(x=>x[1]);
// Miniquests that a content plugin registers, not a file of plugins/quests/quests.
const elsewhere={MageArenaI:'minigames/magearena/MageArenaI.MageArena.js',MageArenaII:'minigames/magearena/MageArenaII.MageArena.js',EnchantedKey:'quests/makinghistory/EnchantedKey.MakingHistory.js'};
keys.push(...Object.keys(elsewhere));
const src=fs.readFileSync(path.join(upstream,'src/main/java/com/questhelper/questinfo/QuestHelperQuest.java'),'utf8');
const imports=Object.fromEntries([...src.matchAll(/import (com\.questhelper\.helpers\.[\w.]+);/g)].map(x=>[x[1].split('.').at(-1),x[1]]));
const sourceRoot=path.join(upstream,'src/main/java');
for(const rel of fs.readdirSync(sourceRoot,{recursive:true}))if(rel.endsWith('.java')){const full=rel.replaceAll(path.sep,'.').replaceAll('/','.').slice(0,-5);const name=full.split('.').at(-1);if(!imports[name])imports[name]=full;}
const routes=[...src.matchAll(/^\s*([A-Z][A-Z_0-9]+)\(new (\w+)\(/gm)].map(x=>({helperVariant:x[1],helperClass:imports[x[2]]||x[2]}));
function norm(x){return x.toLowerCase().replace(/[^a-z0-9]/g,'').replace(/^the/,'').replace(/^a/,'');}
const aliases={BlackKnightsFortress:'BlackKnightFortress',FairytaleIGrowingPains:'FairytaleI',FairytaleIICureAQueen:'FairytaleII',PerilousMoons:'PerilousMoon',TwilightPromise:'TwilightsPromise',DesertTreasureI:'DesertTreasure',RibbitingTale:'TheRibbitingTaleOfALilyPadLabourDispute'};
const explicit={RecipeForDisaster:'recipe_for_disaster',RibbitingTale:'the_ribbiting_tale_of_a_lily_pad_labour_dispute',TheHeartOfDarkness:'the_heart_of_darkness'};
// The key a quest registers: its first `key:`, read through the constant it names (in the file, or in one of the quest's own modules).
const constant=(name,text)=>text.match(new RegExp('\\b'+name+'\\s*[=:]\\s*["\']([^"\']+)["\']'))?.[1];
function questKeyOf(questKey){
 if(explicit[questKey])return explicit[questKey];
 const file=path.join(root,'server/plugins',elsewhere[questKey]||'quests/quests/'+questKey+'.Quest.js'),text=fs.readFileSync(file,'utf8');
 const key=text.match(/(?:registerQuest\(api,\s*|\bQUEST_DEFINITION\s*=\s*(?:Object\.freeze\()?)\{[\s\S]*?\bkey:\s*(?:["']([^"']+)["']|([\w.]+))/);
 if(key?.[1])return key[1];
 const name=key?.[2]?.split('.').at(-1);
 const modules=[...text.matchAll(/require\(["'](\.[^"']+)["']\)/g)].map(m=>path.resolve(path.dirname(file),m[1])).map(p=>p.endsWith('.js')?p:p+'.js').filter(p=>fs.existsSync(p));
 const found=name&&[text,...modules.map(p=>fs.readFileSync(p,'utf8'))].map(t=>constant(name,t)).find(Boolean);
 if(!found)throw Error('NO_CANONICAL '+questKey);
 return found;
}
const all=keys.map(questKey=>{let variants=routes.filter(r=>norm(r.helperClass.split('.').at(-1))===norm(aliases[questKey]||questKey));if(questKey==='RecipeForDisaster')variants=routes.filter(r=>r.helperVariant.startsWith('RECIPE_FOR_DISASTER_'));if(questKey==='ShieldOfArrav')variants=routes.filter(r=>r.helperVariant.startsWith('SHIELD_OF_ARRAV_'));return{questKey:questKeyOf(questKey),sourceKey:questKey,variants,native:questKey==='LearningTheRopes'};});
// Upstream has no helper for these: they get no row, and the server says so ("supported": false).
for(const c of all)if(!c.native&&!c.variants.length)console.log('UNMAPPED',c.questKey);
const catalog=all.filter(c=>c.native||c.variants.length);
fs.writeFileSync(path.join(__dirname,'..','src/main/resources/catalog.json'),JSON.stringify(catalog,null,2)+'\n');console.log(all.length,'keys',catalog.length,'mapped');


