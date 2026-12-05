/** Shared by authoring previews and exported server plugins. Only finite quest actions are supported. */
export function createQuestLogic(project,adapter) {
    const compare=(a,b,op='eq')=>({eq:()=>a===b,ne:()=>a!==b,gt:()=>a>b,gte:()=>a>=b,lt:()=>a<b,lte:()=>a<=b}[op]?.()??false);
    function evaluate(c,trace=[]) {
        if(!c)return true;
        let passed;
        if(c.op==='all')passed=c.conditions.map(v=>evaluate(v,trace)).every(Boolean);
        else if(c.op==='any')passed=c.conditions.map(v=>evaluate(v,trace)).some(Boolean);
        else if(c.op==='not')passed=!c.conditions.map(v=>evaluate(v,trace)).some(Boolean);
        else if(c.op==='stage')passed=compare(adapter.stage(),c.stageId,c.comparison);
        else if(c.op==='flag')passed=compare(adapter.flag(c.flagId),c.value,c.comparison);
        else if(c.op==='item'||c.op==='equipped')passed=adapter.item(c.itemRef||c.itemId,c.op==='equipped')>=c.amount;
        else if(c.op==='skill')passed=adapter.skill(c.skill)>=c.level;
        else if(c.op==='quest')passed=adapter.questComplete(c.questKey);
        else if(c.op==='location')passed=adapter.inside(c.areaId);
        else if(c.op==='kills')passed=(adapter.kills?.(c.entityId)??0)>=c.amount;
        else if(c.op==='chance')passed=(adapter.random?.()??Math.random())*100<c.percent;
        else passed=false;
        if(!['all','any','not'].includes(c.op))trace.push({condition:c,passed});
        return passed;
    }
    async function actions(list,context={}) {
        for(const action of list){if(context.effect?.done?.includes(action.id))continue;adapter.assertActive?.(context);adapter.trace?.({type:'action',action:action.type,id:action.id});if(action.type==='parallel'){const results=await Promise.allSettled(action.actions.map(a=>actions([a],context)));const failed=results.find(result=>result.status==='rejected');if(failed)throw failed.reason;}else {await adapter.action(action,context);if(['start','advance','stage','complete','flag','increment','give','remove','spawn','despawn','teleport','damage','heal'].includes(action.type))context.committed=true;}if(context.effect&&!context.effect.done.includes(action.id))context.effect.done.push(action.id);}
    }
    const running=new Set();
    function plan(type,context={}) {
        const candidates=[],initialStage=adapter.stage();
        for(const event of project.events){
            const t=event.trigger;if(!event.enabled||t.type!==type||context.onlyEventId&&event.id!==context.onlyEventId||type==='timer'&&context.eventId&&event.id!==context.eventId)continue;
            if(t.entityId&&t.entityId!==context.entityId||t.areaId&&t.areaId!==context.areaId||t.stageId&&t.stageId!==initialStage||t.dialogueId&&t.dialogueId!==context.dialogueId||t.choiceId&&t.choiceId!==context.choiceId||t.cutsceneId&&t.cutsceneId!==context.cutsceneId||t.option&&t.option.toLowerCase()!==String(context.option??'').toLowerCase()||(t.itemRef||t.itemId)&&String(t.itemRef||t.itemId)!==String(context.itemRef||context.itemId))continue;
            const key=event.repeat==='per-stage'?`${event.id}:${initialStage}`:event.id;
            if(running.has(key)||event.repeat!=='always'&&adapter.done(key))continue;
            const checks=[],passed=evaluate(event.conditions,checks);candidates.push({event,key,checks,passed});
        }
        return candidates;
    }
    async function fire(type,context={},planned){
        const results=[];
        for(const {event,key,checks,passed} of planned??plan(type,context)){
            adapter.trace?.({type:'event',id:event.id,name:event.name,passed,checks});results.push({id:event.id,passed,checks});if(!passed||running.has(key)||event.repeat!=='always'&&adapter.done(key))continue;
            running.add(key);const runContext={...context,eventId:event.id,committed:false};
            try{await actions(event.actions,runContext);if(event.repeat!=='always')adapter.markDone(key);}
            catch(error){if(runContext.committed&&event.repeat!=='always')adapter.markDone(key);if(!error.questDenied){adapter.trace?.({type:'error',id:event.id,message:error.message});adapter.error?.(error,event);}}
            finally{running.delete(key);}
        }
        return results;
    }
    return {evaluate,actions,plan,fire};
}
