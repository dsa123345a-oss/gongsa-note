import {amount,bidPercent,synchronizeLinkedCosts,totals,truncateProduct,unitNorm} from './calc.js';
import {aggregateCalculation,manualCalculation} from './calculation-modes.js';
import {nameNorm,specNorm} from './match-similarity.js';
import {meterAudit} from './meter-audit.js';
import {hasBurden} from './supply-burden.js';

const money=v=>Number(v).toLocaleString('ko-KR')+'원';
const keys=['labor','material','expense','other','total'];
const sameAmounts=(a,b)=>keys.every(k=>(a[k]??0)===(b[k]??0));
const marker=l=>[l.name,l.spec].filter(Boolean).join(' ');

import {pavingContexts} from './design-matching.js';
import {profitAlert,estMode} from './est-revision.js';
function auditTotals(p,t,report){
 if(p.estImport?.modeVersion&&!p.estImport.originalCostRows)report('error','원가계산서','일치하는 원가계산서가 없어 제경비와 부가세 적용 여부를 확인해야 합니다.',null,'grand');
 let cumulative=0;
 const seen=new Set();
 for(const c of t.charges){
  if(seen.has(c.key)&&c.key==='vat')report('error','부가세','부가가치세가 두 번 계상되었습니다.',null,c.key);
  const alert=profitAlert(c)||c.estUnresolved;
  if(alert)report('error',alert,c.name+' · '+money(c.amount)+' · '+alert+' · 원본과 적용 기준을 확인하세요.',null,'charge:'+c.key);
  if(c.key==='profit'&&(c.roundingReleased||c.estRevised&&c.base==='profitBase'))
   report('info','설계변경','이윤 '+c.rate+'% 재계산 · 필요한 경우 도급액 자리맞춤을 다시 적용하세요.',null,'charge:profit');
  seen.add(c.key);
  const base=t.direct+cumulative,vatBase=base+t.waste;
  if(c.key==='vat'){
   const expected=truncateProduct(vatBase,10,.01)+(c.reverseVatRounding?.delta||0);
   if(c.amount!==expected)report('review','부가세','폐기물 포함 공급가액 '+money(vatBase)+'의 10% 기준 '+money(expected)+' · 현재 '+money(c.amount),null,c.key);
   else if(c.reverseVatRounding)report('info','역산','목표 도급액에 맞춘 부가세 1원 조정을 확인했습니다.',null,c.key);
  }
  if(c.key==='management'&&c.base==='net'&&!c.formula&&c.baseValue!==base)report('error','일반관리비','제경비 기준금액이 순공사원가와 다릅니다.',null,c.key);
  if(c.base==='fixed'&&c.fixed&&!c.adjustment&&!c.link&&!c.bidOriginal)
   report('review','정액',c.name+' '+money(c.amount)+(c.estSource?' · EST에서 가져온 정액':' · 직접 설정 금액')+' · 수량 변경 시 확인하세요.',null,c.key);
  const target=c.adjustment?.target??(c.link?.type==='target'?c.link.target:null);
  if(target!=null&&target!==t.contract)report('error','역산','목표 '+money(target)+' · 현재 '+money(t.contract)+' · 차이 '+money(t.contract-target),null,c.key);
  cumulative+=c.amount;
 }
 if(!seen.has('vat')&&t.direct)report('review','부가세','부가가치세 항목이 없습니다. 적용 범위를 확인하세요.',null,'grand');
 if(t.contract!==t.direct+t.waste+cumulative||t.grand!==t.contract+t.government+t.fees)
  report('review','합산 범위',t.totalScope?'EST 원본의 별도 합산 범위를 사용합니다.':'폐기물·관급·수수료 합산 범위를 확인하세요.',null,'grand');
 if(p.workType==='emergency'&&t.contract>=(p.contractLimit||5000000))
  report('review','한도','도급액이 긴급보수 기준 '+money(p.contractLimit||5000000)+' 이상입니다.',null,'contract');
}

export function inspectDesign(p,t,suggestions=new Map()){
 const issues=[],seen=new Set(),comparisons=[],revised=estMode(p)==='revision';
 function report(level,category,message,id=null,costId=null){
  const key=JSON.stringify([level,category,message,id,costId]);
  if(!seen.has(key)){seen.add(key);issues.push({level,category,message,id,costId});}
 }
 const result={issues,comparisons,checked:0,totals:t,output:null};
 if(p.burdenPending&&!p.contractorCopy&&!hasBurden(p.lines))report('error','원인자부담금',p.burdenPending);
 const byId=new Map(p.lines.map(l=>[l.id,l]));
 function pendingReason(l){
  if(l.estSource?.emptyCandidate&&l.qty==null)return '미사용 후보 · EST 수량 공란, 저장 0원. EST 원본에서 미사용을 확인하거나 수량을 입력하세요.';
  return (l.qty==null&&l.quantityError)||l.specError||(l.qty==null&&l.estSource?.missingReason)||(l.qty==null?'수량을 입력하세요.':suggestions.get(l.id)||(l.rate?'단가와 산출근거를 확인하세요.':'연결된 단가가 없습니다.'));
 }
 const meterIssues=meterAudit(p);
 const paving=pavingContexts(p.lines);
 for(const l of p.lines){
  if(l.pavingExcluded)report('info','자재 중복 방지','인력비빔에 시멘트·모래·자갈 포함 · 별도 레미콘 '+l.qty+' '+l.unit+' 제외',l.id);
  else if(!l.exclude&&l.qty>0&&nameNorm(l.name)==='레미콘'&&paving.get(l.id)?.manual&&paving.get(l.id)?.otherPour)
   report('review','레미콘 용도','인력비빔과 다른 타설 작업이 있습니다. 별도 레미콘 수량이 타설 작업용인지 확인하세요.',l.id);
 }
 const positions=new Map(),bases=new Map(),missingBasis=new Set(),angles=new Map();
 let section='',trade='';
 for(const l of p.lines){
  if(l.level>=2){section=l.id;trade='';}
  if(l.level===1)trade=l.id;
  if(l.level||!aggregateCalculation(l))continue;
  result.checked++;
  if(meterIssues.has(l.id))report('error','관급자재',marker(l)+' · '+meterIssues.get(l.id),l.id);
  else if(l.bucket==='direct'&&l.rate?.government)
   report('error','관급자재',marker(l)+' · 직접공사비에 관급 단가가 연결되어 낙찰률이 적용되지 않습니다. 계상 구분과 단가를 확인하세요.',l.id);
  const a=amount(l),scope=section+'|'+(trade||l.group);
  if(l.surcharge){
   if(!a||l.adjustmentWarning){
    for(const id of l.pendingBasisIds||[]){
     missingBasis.add(id);
     report('error','할증 기준',l.name+' 계산에 필요한 '+marker(byId.get(id))+' · '+pendingReason(byId.get(id)),id);
    }
    report('error','할증',l.adjustmentWarning||'할증 기준 금액을 확인하세요.',l.id);
    continue;
   }
   const s=l.surcharge,ids=s.resolvedSourceIds||[];
   if(!s.kpAllowance){
    const base=ids.reduce((sum,id)=>sum+(amount(byId.get(id))?.[s.basis]||0),0);
    if(a.total!==truncateProduct(base,l.qty,.01))report('error','할증','기준 '+money(base)+'와 할증률 '+l.qty+'%의 계산 결과가 다릅니다.',l.id);
    for(const id of ids){
     const key=JSON.stringify([id,s.basis,s.target,nameNorm(l.name)]);
     if(bases.has(key))report('review','중복 할증',marker(byId.get(id))+'에 같은 할증이 겹칩니다.',l.id);
     bases.set(key,l.id);
    }
   }
   continue;
  }
  if(!a){
   report('error',l.autoRepair?'자동 연결':'미확정',l.autoRepair?.reason||pendingReason(l),l.id);
   continue;
  }
  if(l.estSource?.input&&manualCalculation(l)&&revised&&l.estSource.amount?.total)
   report('error','원본 정액',l.name+' · 수량과 단가가 바뀌어도 원본 금액을 유지하는 행입니다. 산출근거를 확인하세요.',l.id);
  if(l.qty===0||(!a.total&&l.qty>0))report('review','수량·단가','수량 또는 적용 금액이 0입니다.',l.id);
  if(l.rate?.resourcePricing?.changes?.some(v=>v.category==='자재'&&v.source!==l.rate.resourcePricing.master))
   report('info','추가 DB 자재',l.rate.resourcePricing.changes.filter(v=>v.category==='자재'&&v.source!==l.rate.resourcePricing.master).map(v=>v.name+' '+v.spec+' '+money(v.after)).join(' / '),l.id);
  if(l.autoMatch?.designRule)report('info','적용 기준',l.autoMatch.designRule.reason,l.id);
  if(l.rate?.evidenceBid?.percent!=null&&l.rate.evidenceBid.percent!==100&&(l.bidPercent??100)!==100)
   report('error','낙찰률','산출근거와 내역 행에 낙찰률이 동시에 설정되었습니다.',l.id);
  if((l.bucket==='government'||l.rate?.government)&&(bidPercent(l)!==100||(l.rate?.evidenceBid?.percent??100)!==100))
   report('review','낙찰률','관급자재에 낙찰률이 적용되었습니다.',l.id);
  if(manualCalculation(l))report('review','정액','직접 입력한 '+money(a.total)+'은 수량과 별도로 유지됩니다.',l.id);
  if(l.estSource?.amount&&!sameAmounts(a,l.estSource.amount))report(revised?'info':'review','EST 변경','원본 '+money(l.estSource.amount.total)+' · 현재 '+money(a.total)+' · 비목별 금액 확인',l.id);
  if(l.rate&&!manualCalculation(l)&&keys.slice(0,4).reduce((s,k)=>s+(l.rate[k]||0),0)!==l.rate.total)
   report('error','단가','노무비·재료비·경비·기타 합계가 단가와 다릅니다.',l.id);
  if(!l.deduction&&l.qty>0){
   if(/앵글밸브/.test(nameNorm(l.name))){
    const key=section+'|'+specNorm(l.spec),pair=angles.get(key)||{};
    if(/교체|자재포함/.test(nameNorm(l.name))&&a.material>0&&a.labor>0)pair.work=l.id;
    if(l.rate?.category==='자재'||(!a.labor&&a.material>0&&/자재/.test(l.group)))pair.material=l.id;
    angles.set(key,pair);
   }
   const key=JSON.stringify([scope,l.bucket||'direct',nameNorm(l.name),specNorm(l.spec),unitNorm(l.unit),l.qty,a.total]);
   if(positions.has(key))report('review','중복 의심','같은 공종에 품명·규격·수량·금액이 같은 행이 있습니다. 분할 시공 여부를 확인하세요.',l.id);
   else positions.set(key,l.id);
  }
 }
 for(const {work,material} of angles.values())if(work&&material)report('review','중복 자재','같은 공구에 자재 포함 앵글밸브 교체와 별도 앵글밸브 자재비가 있습니다.',material);
 if(!result.checked)report('review','빈 내역','검증할 내역 행이 없습니다.');
 auditTotals(p,t,report);
 for(const c of t.charges)if(Number.isFinite(c.estSource?.amount)&&c.estSource.amount!==c.amount)
  report(revised?'info':'review','EST 비목',c.name+' 원본 '+money(c.estSource.amount)+' · 현재 '+money(c.amount),null,'charge:'+c.key);
 for(const message of t.warnings||[])if(!p.lines.some(l=>l.adjustmentWarning&&message.endsWith(l.adjustmentWarning)))report('error','계산',message);
 for(const c of p.estImport?.comparisons||[]){
  const key=({'직접공사비':'direct','도급예정액':'contract','총공사비':'grand','관급자재대':'government'})[c.name];
  const current=key?t[key]:t.separateGroups.filter(g=>nameNorm(g.name)===nameNorm(c.name)).reduce((n,g)=>n+g.amount,0);
  comparisons.push({name:c.name,original:c.original,current,difference:current-c.original});
  if(c.original!==current)report(!c.difference&&revised?'info':'review','EST 대조',c.name+' 원본 대비 '+money(current-c.original)+' 차이',null,key||'grand');
 }
 for(const note of p.estImport?.differenceNotes||[])report('review','EST 가져오기 당시',note,null,'grand');
 for(const s of p.estImport?.sourceIssues||[])report('review','EST 소계',s.name+' 원본 저장 소계 '+money(s.stored?.TC)+' · 하위 내역 '+money(s.calculated?.TC),p.lines.find(l=>l.estSource?.record===s.record)?.id);
 result.issues=issues.filter(x=>x.category!=='미확정'||!missingBasis.has(x.id));
 return result;
}

export function appendEvidenceIssues(graph,report){
  for(const message of graph.mixedRates||[])report('review','원본 단가 혼용',message);
  for(const [id,node] of graph.lineNodes){
   const visited=new Set();
   function visit(n){
    if(visited.has(n))return;visited.add(n);
    if(n.integrityIssue)report('error','구성 단가',n.rate.name+' · '+n.integrityIssue,id);
    if(n.machineDiscrepancy)report('error','장비 단가 차이',n.rate.name+' '+(n.rate.spec||'')+' · '+n.machineDiscrepancy+' · '+(n.rate.formulaSource||'적용한 단가산출식을 확인하세요.'),id);
    else if(!n.integrityIssue&&n.issues?.length)report(n.verified===false?'error':'review','산출근거',n.rate.name+' · '+n.issues.join(' / '),id);
    if(n.verified===false&&!n.issues?.length)report('review','산출근거',n.rate.name+'의 구성과 금액을 확인하세요.',id);
    for(const child of n.children?.values()||[])visit(child);
   }
   visit(node);
  }
}
