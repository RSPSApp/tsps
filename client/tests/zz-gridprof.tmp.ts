const { vm, scripts } = require('../scripts/cache/cs2-sweep').createCacheVm();
const wm = vm.context.widgetManager;
const v = vm.context.varManager; v.setVarbit(18034,4); v.setVarbit(18036,1); v.setVarp(4920, 1<<3);
vm.context.dbRepository.getTables();
const onLoad = wm.findWidget(926, 0).onLoad;
const script:any = scripts.load(onLoad[0]);
const ints = new Array(script.intArgCount).fill(0).map((_:any,i:number)=>typeof onLoad[i+1]==='number'?onLoad[i+1]:0);
let q=0, qt=0; const h=vm.handlers.get(211); const w=(c:any,a:any,b:any)=>{const t=performance.now(); q++; try{return h(c,a,b);}finally{qt+=performance.now()-t;}}; vm.handlers.set(211,w); vm.handlerArray[211]=w;
let err="none"; vm.logError=(e:any)=>{err=String(e?.message??e).split("\n")[0];};
const out:string[]=[];
for (let pass=1; pass<=6; pass++){ q=0; qt=0; const t=performance.now(); vm.intStackSize=vm.stringStackSize=0; vm.execute(script, ints, new Array(script.objArgCount ?? 0).fill(""), 5_000_000); out.push(`${Math.round(performance.now()-t)}ms (if_query ${q}x ${qt.toFixed(1)}ms)`); }
console.error("passes: " + out.join(" | ") + " err=" + err);
