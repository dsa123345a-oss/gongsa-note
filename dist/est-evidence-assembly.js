import {editableAssembly} from './est-edit.js';
import {costKeys} from './estimate-core.js';

// Verify the whole source before projecting one component or booking
// the entire calculation as an expense. Never replace an applied rate.
export function evidenceAssembly(rate,rows,items){
 const title=rows.find(r=>r.TitleCode&&r.TitleCode===rate.code);
 if(title&&!rate.components&&!rate.manual&&!rate.evidenceBid){
  const full={labor:title.NC??0,material:title.GC??0,expense:title.JC??0,other:title.SC??0};
  const total=costKeys.reduce((s,k)=>s+full[k],0);
  const projection=rate.sourceComponent;
  const machine=rate.table==='MachTitleDat'||rate.category==='장비'||
   (rate.table==='EstMainDat'&&/^E/.test(rate.code)&&items.some(r=>r.code===rate.code&&r.table==='MachTitleDat'));
  const component=machine&&(!projection||costKeys.includes(projection))||
    rate.table==='CostTitleDat'&&costKeys.includes(projection)&&rate[projection]===full[projection];
  const expense=!projection&&rate.table==='EstMainDat'&&(/^D/.test(rate.code)||(/^U/.test(rate.code)&&title.Name?.replace(/\s/g,'')===rate.name?.replace(/\s/g,'')&&rate.name?.replace(/\s/g,'')==='현장점검비'))&&rate.expense===total&&
   !rate.labor&&!rate.material&&!rate.other&&full.expense!==total;
  if((component||expense)&&total===title.TC&&total>0){
   const editable=editableAssembly({...rate,...full,total,...(machine?{category:'장비'}:{})},rows,items);
   return {editable,expense};
  }
 }
 return {editable:editableAssembly(rate,rows,items),expense:false};
}
