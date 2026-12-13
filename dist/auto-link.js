import {meterAudit,blockedSupplyLink} from './meter-audit.js';
import {createResourcePricer,resourceLibrary,isAssemblyPriceReference} from './resource-pricing.js';
import {referencedQuantityRate} from './quantity-contract.js';
import {collapseEstimateCopies} from './library-search.js';
import {isEquipmentHaul,requestedHaul,equipmentDistances,defaultEquipmentHaul} from './haul-choice.js';
import {haulDefault,matchInput,wasteWork,nameNorm,textSimilarity,specNorm,pipeWork,compatibleUnits,compatibleWork,automaticSpecComparison,automaticSpecIssue,automaticRateMismatch,wasteMatchIssue} from './match-similarity.js';
import {norm,unitNorm,amount} from './calc.js';
import {connectionKind,learningIndex,learnedChoices,targetIdentity,getActiveLearning} from './connection-learning.js';
import {defaultTruck,matchingInput,mismatch,wasteContexts,withWasteContext,incompatibleAutoLinks,resetIncompatibleAutoLinks} from './auto-link-guard.js';
import {syncPavingMaterials,ruleMismatch} from './design-matching.js';
export {incompatibleAutoLinks,resetIncompatibleAutoLinks};

// Keep approximate matches available for individual inspection. Do not let a
// shared suffix or a missing specification authorize a charge.
function reviewReason(line,best,eligible){
 if(!best||best.blocked||best.remembered)return '';
 const a=nameNorm(line.name),b=nameNorm(best.item.name);
 if(!specNorm(line.spec)&&/폐기물상차/.test(a)&&best.item.spec)return '상차 방식 확인 필요';
 const peers=eligible.filter(r=>r!==best&&r.priority===best.priority);
 const competing=peers.some(r=>r.item.code!==best.item.code||r.item.total!==best.item.total||targetIdentity(r.item)!==targetIdentity(best.item));
 if(isEquipmentHaul(line)&&competing)return '중기운반 거리·단가 확인 필요';
 if(peers.some(r=>nameNorm(r.item.name)===b&&specNorm(r.item.spec)===specNorm(best.item.spec)&&
    (r.item.total!==best.item.total||['labor','material','expense','other'].some(k=>r.item[k]!==best.item[k]))))return '같은 규격에 단가가 여러 개 · 확인 필요';
 if(!best.exact&&peers.some(r=>Math.abs(best.score-r.score)<4&&(targetIdentity(r.item)!==targetIdentity(best.item)||r.item.total!==best.item.total)))return '비슷한 후보 여러 개 · 확인 필요';
 const consistentHistory=best.knowledge?.strong&&best.knowledge.confidence===1&&best.knowledge.rule.projectCount>=5;
 if(!best.exact&&!specNorm(line.spec)&&(!consistentHistory||a.includes('소운반'))&&competing&&peers.some(r=>nameNorm(r.item.name)===b&&specNorm(r.item.spec)!==specNorm(best.item.spec))&&!wasteWork(line))return '규격별 후보 여러 개 · 확인 필요';
 if(wasteWork(line)&&wasteWork(best.item))return '';
 if(/(?:엘보|곡관)/.test(a)&&!/(?:도|°|˚|̊)/.test(a+nameNorm(line.spec))&&/(?:도|°|˚|̊)/.test(b+nameNorm(best.item.spec)))return '곡관 각도 확인 필요';
 if(a==='레미콘'&&!specNorm(line.spec))return '레미콘 규격 확인 필요';
 if(a===b||best.knowledge?.strong)return '';
 const known=/^보도블록(?:설치|철거)$/.test(a)&&b.includes('보도블록')||
  a==='되메우기'&&b==='되메우기및다짐'||
  /^(?:아스팔트|콘크리트)(?:깨기|절단)$/.test(a)&&b===a.replace(/깨기|절단/,'포장$&')||
  a==='콘크리트포장'&&b==='콘크리트포장인력포설'&&best.dimensionMatch||
  a==='kp메커니컬접합및부설'&&b===a+'인력'||
  /^sts(?:플러그|니플|부싱)$/.test(a)&&b===a+'나사식'||
  a==='앵글밸브'&&b==='앵글밸브교체';
 return known?'':'유사 품명만 일치 · 직접 확인 필요';
}

export const lineSignature=l=>[norm(l.group),norm(l.name),norm(l.spec),unitNorm(l.unit)].join('|');
export const pendingAuto=l=>!!l.autoMatch&&!l.autoMatch.reviewed&&l.status==='confirmed';
export const retryableAuto=l=>!!l.autoMatch?.before&&!l.autoMatch.reviewed&&!l.level&&!l.exclude&&!l.surcharge&&!l.deduction;
export function resetPendingAutoLinks(project,ids=null){
 const next=structuredClone(project);for(const l of next.lines){if(!retryableAuto(l)||ids&&!ids.has(l.id))continue;const before=l.autoMatch.before;for(const k of ['name','spec','unit'])l[k]=before[k];l.factor=before.factor??1;l.rate=null;l.status='unmatched';delete l.originalExpenseRate;delete l.autoMatch;delete l.proposed;}return next;
}
export function applyReplannedLinks(project,rows,batchId){return applyAutoLinks(resetPendingAutoLinks(project,new Set(rows.filter(r=>r.rate&&!r.blocked).map(r=>r.line.id))),rows,batchId);}

// Rank by names and specifications, never by cheapest price or DB code alone.
export function preferredLibrary(project,libraries){
 const saved=project.autoLinkPriority;
 if(saved?.id==='')return '';
 return (libraries.find(l=>l.id===saved?.id)||libraries.find(l=>l.name===saved?.name)||libraries.find(l=>!l.isMain&&!l.userLibrary&&!/\d{4}-\d{2}-main\.estx$/i.test(l.name))||libraries.find(l=>l.isMain)||libraries[0])?.id||'';
}
export function planAutoLinks(project,libraries,libraryId='',priorityId='',profile=getActiveLearning()){
 const selectedLibraries=libraries.filter(l=>!libraryId||l.id===libraryId);
 const distances=new Map(selectedLibraries.map(l=>[l.id,equipmentDistances(l)]));
 // Preserve the exact unit on referenced snapshots even when search hides duplicates.
 const references=new Map();
 if(project.lines.some(l=>l.dbReference?.target))for(const lib of selectedLibraries)for(const item of lib.items){
  const key=lib.name+'|'+item.code;
  if(!references.has(key))references.set(key,[]);
  references.get(key).push({item,source:lib.name,library:lib.id});
 }
 const items=selectedLibraries.flatMap(l=>collapseEstimateCopies(l.items).map(item=>({item,identity:targetIdentity(item),name:norm(item.name),matchingName:nameNorm(item.name),spec:norm(item.spec),unit:unitNorm(item.unit),source:l.name,library:l.id})));
 const validItems=items.filter(({item,name})=>name&&['labor','material','expense','other','total'].every(k=>Number.isFinite(item[k]))&&item.total>=0&&['labor','material','expense'].every(k=>item[k]>=0));
 const byIdentity=new Map();for(const [order,entry] of validItems.entries()){entry.order=order;const list=byIdentity.get(entry.identity)||[];list.push(entry);byIdentity.set(entry.identity,list);}
 const candidatesByName=new Map();
 const localAggregate=project.lines.some(l=>l.name&&nameNorm(l.name)==='혼합골재')&&
  validItems.some(e=>e.matchingName==='혼합골재울진도착도'&&e.item.category==='자재'&&e.unit==='m3'&&specNorm(e.item.spec)===specNorm('D=40mm(기층용)'));
 const meterIssues=meterAudit(project);
 const cache=new Map(),nameScores=new Map(),learned=learningIndex(project.connectionLearningEnabled===false?{rules:[]}:profile),kind=connectionKind(project),pricer=createResourcePricer(project,libraries),contexts=wasteContexts(project);
 return project.lines.filter(l=>!l.level&&!l.exclude&&!l.surcharge&&!l.deduction&&!l.burdenDiameter&&l.status!=='confirmed').map(line=>{
  if(line.specError)return {line,reason:line.specError,blocked:true,recommended:false,exact:false,score:0};
  if(line.quantityError&&!Number.isFinite(line.qty))return {line,reason:line.quantityError,blocked:true,recommended:false,exact:false,score:0};
  const matching=matchingInput(withWasteContext(line,contexts)),haul=requestedHaul(line),signature=lineSignature(line),site=wasteWork(line)?JSON.stringify([line.sourceFile,line.location,matching.wasteContext]):'',cacheKey=JSON.stringify([signature,line.name,line.spec,line.bucket,site,matching.matchRule])+'|'+(line.specError||'')+'|'+JSON.stringify(line.dbReference||null);if(cache.has(cacheKey))return {...cache.get(cacheKey),line};
  if(localAggregate&&matching.matchRule?.type==='aggregate'){
   matching.name='혼합골재, 울진, 도착도';
   matching.matchRule={...matching.matchRule,name:matching.name,reason:'울진 도착도 우선 적용'};
  }
  const unresolved=matching.matchRule?.problem||wasteMatchIssue(matching);if(unresolved){const result={line,reason:unresolved+' · 원본 규격 확인 후 연결',recommended:false,exact:false,score:0};cache.set(cacheKey,result);return result;}
  const target=line.dbReference?.target,reference=referencedQuantityRate(line,target?references.get(target.source+'|'+target.code)||[]:[]);
  if(reference){
   if(reference.rate&&haul)reference.rate={...reference.rate,haulDistanceKm:distances.get(reference.rate.library)?.get(reference.rate.code)};
   const blocked=reference.rate&&mismatch(withWasteContext(line,contexts),reference.rate);
   if(blocked){const result={line,reason:blocked+' · 원본 규격 확인 후 연결',recommended:false,exact:false,score:0};cache.set(cacheKey,result);return result;}
   const priced=reference.rate&&pricer?pricer.reprice(reference.rate):null;
   const result={line,rate:priced?.rate||reference.rate,reason:reference.reason+(priced?' · '+(priced.ready?'기준 노임·자재·장비 재계산':'기준가격 확인 필요'):''),recommended:!!reference.rate&&priced?.ready!==false,exact:!!reference.rate,score:reference.rate?100:0};
   cache.set(cacheKey,result);return result;
  }
  const name=norm(matching.name),matchingName=nameNorm(matching.name),spec=norm(matching.spec),unit=unitNorm(line.unit),saved=project.mappings?.[signature],found=[],seen=new Set();
  if(!nameScores.has(matchingName))nameScores.set(matchingName,new Map());const scores=nameScores.get(matchingName);
  const choices=learnedChoices(matching,kind,learned),choiceMap=new Map();for(const choice of choices){if(!choiceMap.has(choice.identity)||choiceMap.get(choice.identity).bonus<choice.bonus)choiceMap.set(choice.identity,choice);}
  if(!candidatesByName.has(matchingName))candidatesByName.set(matchingName,validItems.filter(entry=>{
   let score=scores.get(entry.matchingName);if(score===undefined){score=textSimilarity(matchingName,entry.matchingName);scores.set(entry.matchingName,score);}return score>=.48||wasteWork(matching)&&wasteWork(entry.item);
  }));
  // Learned strong aliases may cross the fuzzy-name threshold. Merge them in
  // original DB order so equal-score candidates and duplicate handling agree.
  const candidates=new Set(candidatesByName.get(matchingName));
  for(const [identity,choice] of choiceMap)if(choice.strong)for(const entry of byIdentity.get(identity)||[])candidates.add(entry);
  for(const entry of [...candidates].sort((a,b)=>a.order-b.order)){
   const {item}=entry;if(!name)continue;
   const knowledge=choiceMap.get(entry.identity);
   let n=scores.get(entry.matchingName);if(n===undefined){n=textSimilarity(matchingName,entry.matchingName);scores.set(entry.matchingName,n);}if(n<0.48&&!knowledge?.strong&&!wasteWork(matching))continue;
   if(haulDefault(line)&&!defaultTruck(item))continue;
   if(ruleMismatch(matching.matchRule,item)||!compatibleWork(matching,item))continue;
   const key=JSON.stringify([entry.library,entry.source,item.code,entry.name,entry.spec,entry.unit,item.labor,item.material,item.expense,item.other]);if(seen.has(key))continue;seen.add(key);
   const km=haul?distances.get(entry.library)?.get(item.code):null;
   if(haul?.km!=null&&(!km||km!==haul.km))continue;
   const comparison=automaticSpecComparison(matching,item);
   const blocked=automaticSpecIssue(matching,item,comparison);
   const remembered=!!saved&&saved.source===item.source&&saved.code===item.code&&norm(saved.name)===entry.name&&norm(saved.spec)===entry.spec;
   const score=70*n+comparison.score+(/자재/.test(line.group)&&item.category==='자재'?4:0)+(remembered?100:0)+(knowledge?.bonus||0);
   const exact=matchingName===entry.matchingName&&specNorm(matching.spec)===specNorm(item.spec);
   found.push({item,km,score,exact,blocked,dimensionMatch:comparison.numeric===1&&!blocked,rangeMatch:comparison.rangeMatch,equivalentDiameter:comparison.equivalentDiameter,remembered,knowledge,priority:!!priorityId&&entry.library===priorityId});
  }
  // A supported association may select another DB only when that target is absent
  // from the preferred DB. Manual choices in the preferred DB still take priority.
  // Priority means the requested item exists in that DB. A different pipe
  // diameter is only a fallback when no same-name, matching size is available.
  const safe=found.filter(r=>!r.blocked),available=safe.length?safe:found;
  const exactSize=pipeWork(matching)&&available.some(r=>r.dimensionMatch&&nameNorm(r.item.name)===matchingName&&!r.equivalentDiameter);
  const eligible=exactSize?available.filter(r=>r.remembered||r.dimensionMatch&&!r.equivalentDiameter):available;
  // A title with no spec in a secondary DB is not a better match for a
  // blank spec than the designated assembly in the primary DB.
  const supported=eligible.filter(r=>r.knowledge?.strong||r.remembered);
  const supportedOrExact=eligible.filter(r=>r.exact||r.remembered||r.priority&&nameNorm(r.item.name)===matchingName&&r.dimensionMatch);
  const pool=spec&&supportedOrExact.some(r=>r.exact)?supportedOrExact:supported.length&&!haul?supported:eligible;
  pool.sort((a,b)=>Number(b.priority)-Number(a.priority)||Number(b.remembered)-Number(a.remembered)||Number(!!spec&&b.exact)-Number(!!spec&&a.exact)||b.score-a.score||Number(a.item.table==='EstMainDat')-Number(b.item.table==='EstMainDat'));
  // EST can store a transport rate both as an assembly and as an all-expense
  // estimate row. Use that estimate allocation for the same underlying code.
  const preferred=pool.filter(r=>r.priority===pool[0].priority&&!r.blocked);
  const haulChoices=haul?preferred.filter(r=>!preferred.some(s=>s!==r&&s.item.library===r.item.library&&s.item.code===r.item.code&&s.item.total===r.item.total&&s.item.table==='EstMainDat'&&r.item.table==='CostTitleDat'&&s.item.expense===s.item.total)):[];
  const byKind=haul&&haul.km==null&&!preferred.some(r=>r.remembered)&&defaultEquipmentHaul(haulChoices,project.workType||kind,pricer);
  const best=byKind||haulChoices[0]||pool[0];
  const review=byKind?'':reviewReason(matching,best,haul?haulChoices:eligible);
  const detail=!best?(matching.matchRule?.name?('지정 품목·규격 없음 · '+matching.name+' '+matching.spec):haul?.km!=null?'중기운반 해당 거리 없음 · 직접 확인':'비슷한 단가 없음 · 직접 연결'):best.blocked||review||
   (best.remembered?'이전에 직접 연결한 단가':best.km?'중기운반 '+best.km+'km · '+(byKind?((project.workType||kind)==='new'?'신규급수 낮은 단가':'긴급보수 높은 단가'):'운반 거리 일치'):
   best.equivalentDiameter?'관경 13·15·16 동일 후보 기준 적용':best.exact?'품명·규격 일치':best.rangeMatch?'관경 범위 일치':best.knowledge?.strong?'기존 연결 기준 일치':'품목·규격 대조');
  const learnedNote=haulDefault(line)&&best&&!best.blocked?'미기재 소운반 · 기본 덤프 2.5톤 · ':byKind?'':best?.knowledge?.exact?`상수도 연결 사례 ${best.knowledge.rule.projectCount}개 공사 · ${Math.round(best.knowledge.confidence*100)}% 일치 · `:best?.knowledge?'유사 규격 연결 사례 참고 · ':'';
  // A sparse history must not veto a current, unambiguous DB match. Explicit
  // name aliases can also identify a single non-dimensional work item.
  const sameName=best&&matchingName===nameNorm(best.item.name);
  const equivalentPool=best?found.filter(r=>r.priority===best.priority&&nameNorm(r.item.name)===matchingName):[];
  const uniqueAlias=sameName&&!pipeWork(matching)&&new Set(equivalentPool.map(r=>targetIdentity(r.item))).size===1;
  const conflict=!byKind&&!(haul&&best?.km)&&!best?.remembered&&!best?.exact&&!(sameName&&best.dimensionMatch)&&!uniqueAlias&&choices.some(c=>c.exact)&&!choices.some(c=>c.strong);
  const missingDiameter=!matching.matchRule?.diameterFree&&!best?.remembered&&!/\d/.test(matching.spec||'')&&/sts|pe|pvc|xl|kp|thp|밸브|계량기|수도미터|관보온|관로해빙|나사식접합|새들|플랜지|압륜|제수변|부단수|소켓|이형관/i.test(nameNorm(line.name));
  const reason=(matching.matchRule?.reason?matching.matchRule.reason+' · ':'')+(best&&priorityId?(best.priority?'1순위 DB · ':'다른 DB에서 찾음 · '):'')+learnedNote+(missingDiameter?'관경 누락 · 확인 필요 · ':'')+(conflict?'사례 부족·서로 다른 연결 있음 · 확인 필요 · ':'')+detail+
   (best&&!best.blocked&&!compatibleUnits(line,best.item)?` · 같은 품목의 DB 단위 ${best.item.unit} 적용 (수량 유지)`:'');
  const priced=best&&!best.blocked&&pricer?pricer.reprice(best.item):null;
  const selected=priced?.rate||best?.item;
  const result={line,defaultWorkType:byKind?project.workType:undefined,rate:best?.km?{...selected,haulDistanceKm:best.km}:selected,blocked:!!best?.blocked||!!review,reason:reason+(priced?' · '+(priced.ready?'기준 노임·자재 재계산':'노임·자재 확인 필요: '+priced.issues.map(i=>(i.resource?.name||'')+' '+i.reason).join(' / ')):''),recommended:!!best&&!best.blocked&&!review&&!conflict&&!missingDiameter,learning:best?.knowledge?{exact:best.knowledge.exact,strong:best.knowledge.strong,projects:best.knowledge.rule.projectCount,agreement:best.knowledge.confidence}:null,exact:best?.exact||false,score:best?Math.round(Math.min(100,best.score)):0};cache.set(cacheKey,result);return result;
  }).map(plan=>{
  const reason=blockedSupplyLink(plan.line,plan.rate,meterIssues);
  return {...plan,line:{...plan.line},...(reason?{recommended:false,blocked:true,reason}:{})};
 });
}

export function applyAutoLinks(project,rows,batchId){
 const selected=new Map(rows.filter(r=>r.rate&&!r.blocked).map(r=>[r.line.id,r]));
 const next=structuredClone(project),contexts=wasteContexts(project),meterIssues=meterAudit(project);
 next.lines=next.lines.map(line=>{
  const match=selected.get(line.id),matching=withWasteContext(line,contexts);
  // A recommendation can be stale after an edit while the selection dialog is open.
  if(match&&(['name','spec','unit','group','bucket','sourceFile'].some(k=>line[k]!==match.line[k])||
    match.defaultWorkType&&project.workType!==match.defaultWorkType))return line;
  if(!match||blockedSupplyLink(line,match.rate,meterIssues)||line.specError||line.quantityError&&!Number.isFinite(line.qty)||line.level||line.exclude||line.surcharge||line.deduction||line.status==='confirmed'||wasteMatchIssue(matchingInput(matching))||mismatch(matching,match.rate))return line;
  const before=structuredClone(line),rate=structuredClone(match.rate);
  if(matching.matchRule?.type==='aggregate'&&nameNorm(rate.name)==='혼합골재울진도착도')
   matching.matchRule={...matching.matchRule,name:rate.name,reason:'울진 도착도 우선 적용'};
  if(rate.resourcePricing?.master&&!next.resourcePriceLibrary)next.resourcePriceLibrary={id:rate.resourcePricing.masterId,name:rate.resourcePricing.master};
  const result={...line,name:rate.name,spec:rate.spec||'',unit:rate.unit||'',rate,status:rate.resourcePricing?.ready===false?'proposed':'confirmed',factor:1,autoMatch:{batchId,...(match.defaultWorkType?{defaultWorkType:match.defaultWorkType}:{}),...(matching.matchRule?{designRule:matching.matchRule}:{}),reviewed:false,reason:match.reason,score:match.score,before}};
  if(line.dbReference?.state==='unresolved'&&line.dbReference.target===null)result.note=(line.note||'').split(' / ').filter(part=>part!=='수량산출서에서 DB 품목 미선택 · 직접 확인 후 연결').join(' / ');
  delete result.autoRepair;amount(result);return result;
 });next.lines=syncPavingMaterials(next.lines);return next;
}

export function setupAutoLink(api){
 const $=id=>document.getElementById(id),esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 document.body.insertAdjacentHTML('beforeend',`<dialog id="autoLinkDialog" class="auto-link-dialog"><div class="dialog-head"><div><h2>단가 자동 연결</h2><p>상수도 연결 사례와 품명·규격을 비교하고 단위는 DB 기준으로 적용합니다. 직접 확인한 연결은 유지합니다.</p></div><button class="icon-btn" id="autoLinkClose" aria-label="자동 연결 창 닫기">×</button></div><div class="auto-link-controls"><label>산출 구성 1순위 DB <select id="autoLinkLibrary" aria-label="자동 연결 1순위 DB"></select></label><label>노임·자재 기준 DB <select id="autoResourceLibrary"></select></label><button class="button" id="autoLinkRepair">기존 오연결 해제</button><span id="autoLinkCount"></span></div><p class="auto-priority-note">검증된 연결 항목을 1순위 DB에서 먼저 찾고, 없으면 다른 DB에서 찾습니다. 재질·본체/뚜껑·시공/자재를 구분합니다. 사례가 부족하거나 서로 다른 항목에 연결된 경우에는 선택을 비워 두므로 확인 후 선택하세요.</p><div class="auto-link-controls learning-controls"><label>공사 구분 <select id="autoLearningKind"><option value="auto">공사명으로 판단</option><option value="new">신규급수</option><option value="emergency">긴급보수</option><option value="any">공통 기준</option></select></label><label><input type="checkbox" id="autoLearningEnabled" checked> 상수도 학습 기준 사용</label><label><input type="checkbox" id="autoLearningRetry"> 미검토 자동 연결도 다시 추천</label><span id="autoLearningInfo"></span></div><div class="auto-link-results"><table><thead><tr><th><input type="checkbox" id="autoLinkAll" checked aria-label="추천 항목 전체 선택" title="추천 항목만 일괄 선택합니다"></th><th>현재 품명·규격</th><th>자동 선택 단가·규격</th><th>출처 DB</th><th>비교 결과</th></tr></thead><tbody id="autoLinkRows"></tbody></table></div><p class="auto-link-note">연결 후 품명·규격·단위는 단가에서 가져오며 수량은 유지합니다. 규격이나 수량 단위가 맞지 않는 후보는 개별 단가 연결에서 확인하세요. 확정된 금액만 합계에 포함됩니다. ‘자동 연결 검토’에서 원래 규격과 비교해 수정하거나 되돌릴 수 있습니다.</p><div class="dialog-actions"><button class="button" id="autoLinkCancel">취소</button><button class="button primary" id="autoLinkApply">선택 항목 일괄 연결</button></div></dialog><dialog id="autoReviewDialog" class="auto-link-dialog"><div class="dialog-head"><div><h2>자동 연결 검토</h2><p>원래 내역과 연결 결과를 비교하고, 틀린 행만 수정하세요.</p></div><button class="icon-btn" id="autoReviewClose" aria-label="자동 연결 검토 닫기">×</button></div><div class="auto-link-results"><table><thead><tr><th>원래 품명·규격</th><th>연결 품명·규격</th><th>출처 DB</th><th>비교 결과</th><th>검토</th></tr></thead><tbody id="autoReviewRows"></tbody></table></div><div class="dialog-actions"><button class="button" id="autoReviewUndo">남은 자동 연결 되돌리기</button><button class="button primary" id="autoReviewDone">남은 항목 검토 완료</button></div></dialog>`);
 let plans=[];
 function previewProject(){const p=structuredClone(api.getProject());p.connectionLearningKind=$('autoLearningKind').value==='auto'?undefined:$('autoLearningKind').value;p.connectionLearningEnabled=$('autoLearningEnabled').checked;return $('autoLearningRetry').checked?resetPendingAutoLinks(p):p;}
 function learningInfo(){const p=previewProject(),n=getActiveLearning().rules.filter(r=>r.kind!=='any').length;$('autoLearningInfo').textContent=`기본 내장 ${n}개 연결 기준 · ${{new:'신규급수',emergency:'긴급보수',any:'공통'}[connectionKind(p)]} 적용`;}
 function count(){const n=$('autoLinkRows').querySelectorAll('[data-auto-select]:checked').length;$('autoLinkCount').textContent=`미연결 ${plans.length}행 · 연결 선택 ${n}행`;$('autoLinkApply').disabled=!n;}
 function preview(){
  try{renderCandidates();}
  catch(error){
   plans=[];
   $('autoLinkRows').innerHTML='';
   $('autoLinkAll').checked=false;
   $('autoLinkAll').indeterminate=false;
   $('autoLinkAll').disabled=$('autoLinkApply').disabled=$('autoLinkRepair').disabled=true;
   $('autoLinkCount').textContent='연결 후보를 불러오지 못했습니다. '+error.message;
   api.toast($('autoLinkCount').textContent);
  }
 }
 function renderCandidates(){const bad=incompatibleAutoLinks(api.getProject());$('autoLinkRepair').disabled=!bad.length;$('autoLinkRepair').textContent=`기존 오연결 ${bad.length}건 해제`;plans=planAutoLinks(previewProject(),api.getLibraries(),'', $('autoLinkLibrary').value);learningInfo();$('autoLinkRows').innerHTML=plans.map((r,i)=>`<tr><td><input type="checkbox" data-auto-select="${i}" ${!r.rate||r.blocked?'disabled':r.recommended?'checked':''} aria-label="${esc(r.line.name)} 자동 연결"></td><td>${esc(r.line.name)}<small>${esc(r.line.spec)} · ${esc(r.line.unit)}</small></td><td>${esc(r.rate?.name||'—')}<small>${esc(r.rate?.spec||'')} · ${esc(r.rate?.unit||'')}</small><small>${r.rate?Number(r.rate.total).toLocaleString('ko-KR')+'원':''}</small></td><td>${esc(r.rate?.source||'—')}</td><td>${esc(r.reason)}</td></tr>`).join('');const selectable=plans.filter(r=>r.rate&&!r.blocked);$('autoLinkAll').disabled=!selectable.length;$('autoLinkAll').checked=selectable.some(r=>r.recommended);$('autoLinkAll').indeterminate=false;count();}
 $('autoLinkClose').onclick=$('autoLinkCancel').onclick=()=>$('autoLinkDialog').close();
 $('autoResourceLibrary').onchange=()=>{const lib=api.getLibraries().find(l=>l.id===$('autoResourceLibrary').value);if(!lib)return;const p=structuredClone(api.getProject());p.resourcePriceLibrary={id:lib.id,name:lib.name};api.replaceProject(p);preview();};
 $('autoLinkLibrary').onchange=()=>{const id=$('autoLinkLibrary').value;api.setPriority({id,name:api.getLibraries().find(l=>l.id===id)?.name||''});preview();};$('autoLinkRows').onchange=count;
 $('autoLearningKind').onchange=$('autoLearningEnabled').onchange=$('autoLearningRetry').onchange=preview;
 $('autoLinkRepair').onclick=()=>{const count=incompatibleAutoLinks(api.getProject()).length;api.replaceProject(resetIncompatibleAutoLinks(api.getProject()));preview();api.toast(`${count}건의 잘못된 자동 연결을 해제하고 원래 품명으로 다시 찾았습니다. 수량은 유지했습니다.`);};
 $('autoLinkAll').onchange=()=>{for(const box of $('autoLinkRows').querySelectorAll('[data-auto-select]:enabled'))box.checked=$('autoLinkAll').checked&&plans[Number(box.dataset.autoSelect)].recommended;count();};
 $('autoLinkApply').onclick=()=>{try{const rows=[...$('autoLinkRows').querySelectorAll('[data-auto-select]:checked')].map(b=>plans[Number(b.dataset.autoSelect)]);const base=structuredClone(api.getProject());base.connectionLearningKind=$('autoLearningKind').value==='auto'?undefined:$('autoLearningKind').value;base.connectionLearningEnabled=$('autoLearningEnabled').checked;api.replaceProject(($('autoLearningRetry').checked?applyReplannedLinks:applyAutoLinks)(base,rows,crypto.randomUUID()));$('autoLinkDialog').close();api.toast(`${rows.length}행을 자동 연결했습니다. 표시된 행에서 틀린 연결만 수정하세요.`);}catch(e){api.toast(e.message);}};
 function review(){const lines=api.getProject().lines.filter(pendingAuto);$('autoReviewRows').innerHTML=lines.map(l=>`<tr><td>${esc(l.autoMatch.before?.name)}<small>${esc(l.autoMatch.before?.spec)} · ${esc(l.autoMatch.before?.unit)}</small></td><td>${esc(l.name)}<small>${esc(l.spec)} · ${esc(l.unit)}</small><small>${Number(l.rate.total).toLocaleString('ko-KR')}원</small></td><td>${esc(l.rate.source)}</td><td>${esc(l.autoMatch.reason)}</td><td><button class="button small" data-auto-fix="${l.id}">수정</button> <button class="button small" data-auto-done="${l.id}">맞음</button></td></tr>`).join('');if(!lines.length)$('autoReviewDialog').close();}
 function markReviewed(ids){const p=structuredClone(api.getProject());for(const l of p.lines){if(!pendingAuto(l)||!ids.has(l.id))continue;l.autoMatch.reviewed=true;p.mappings[lineSignature(l.autoMatch.before)]={source:l.rate.source,code:l.rate.code,name:l.rate.name,spec:l.rate.spec,factor:l.factor};}api.replaceProject(p);review();}
 $('autoReviewRows').onclick=e=>{const fix=e.target.closest('[data-auto-fix]'),done=e.target.closest('[data-auto-done]');if(fix){$('autoReviewDialog').close();api.openMatch(fix.dataset.autoFix);}if(done)markReviewed(new Set([done.dataset.autoDone]));};
 $('autoReviewDone').onclick=()=>markReviewed(new Set(api.getProject().lines.filter(pendingAuto).map(l=>l.id)));
 $('autoReviewUndo').onclick=()=>{const p=structuredClone(api.getProject());p.lines=p.lines.map(l=>{if(!pendingAuto(l))return l;const restored={...l};for(const k of ['name','spec','unit','rate','status','factor','proposed']){if(k in l.autoMatch.before)restored[k]=structuredClone(l.autoMatch.before[k]);else delete restored[k];}delete restored.autoMatch;return restored;});api.replaceProject(p);$('autoReviewDialog').close();api.toast('아직 검토하지 않은 자동 연결을 되돌렸습니다. 수량 수정은 유지됩니다.');};
 $('autoReviewClose').onclick=()=>$('autoReviewDialog').close();
 return {open(){const p=api.getProject();$('autoLearningKind').value=p.connectionLearningKind||'auto';$('autoLearningEnabled').checked=p.connectionLearningEnabled!==false;$('autoLearningRetry').checked=false;$('autoLearningRetry').disabled=!p.lines.some(retryableAuto);if(!api.getLibraries().length){api.toast('먼저 단가 DB를 추가하세요.');return;}$('autoLinkLibrary').innerHTML='<option value="">우선순위 없이 전체 비교</option>'+api.getLibraries().map(l=>`<option value="${esc(l.id)}">${esc(l.name)}</option>`).join('');$('autoLinkLibrary').value=preferredLibrary(api.getProject(),api.getLibraries());$('autoResourceLibrary').innerHTML='<option value="">기준 DB 선택</option>'+api.getLibraries().filter(l=>!isAssemblyPriceReference(l)).map(l=>`<option value="${esc(l.id)}">${esc(l.name)}</option>`).join('');$('autoResourceLibrary').value=resourceLibrary(api.getProject(),api.getLibraries())?.id||'';preview();$('autoLinkDialog').showModal();},review(){review();if(api.getProject().lines.some(pendingAuto))$('autoReviewDialog').showModal();}};
}
