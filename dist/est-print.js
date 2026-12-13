import {materialQuote} from './est-metadata.js';
const displayNumber = new Intl.NumberFormat('ko-KR',{maximumFractionDigits:6});
import {nativeEstimateSheets} from './est-excel-native.js';
import {layoutNativeSheet,prepareNativeSheets} from './native-print-layout.js';
import {printTypography,measurePrintText,spacedTextWidth,fitPrintFontSize,wrapPrintText,printRowHeight} from './print-typography.js';
import {sectionCaption} from './project-labels.js';
import {separateSectionLabel} from './cost-scopes.js';
import {amount,appliedRate,totals,synchronizeLinkedCosts,resolvedSubtotal} from './calc.js';
import {originalProfitRate} from './est-revision.js';
import {inspectDesign} from './design-audit.js';
import {outputReference,verifyOutput,closingReference} from './output-check.js';
import {costSheet} from './cost-sheet.js';
import {defaultChargeFormula} from './cost-formula.js';
import {hierarchyTotals} from './estimate-core.js';
import {collectPrintEvidence} from './print-evidence.js';
import {evidenceCategory} from './evidence-workspace.js';
import {machineBasisRows} from './machine-basis-print.js';
import {machineInputPrintRows} from './machine-input-print.js';
import {priceBasisLabel} from './price-basis-label.js';
import {estFormulaDisplay} from './est-formula-display.js';
import {estRemarkText} from './est-memo.js';
export const printDocuments={summary:'원가계산서',groups:'내역서총괄표',estimate:'내역서',unitSummary:'일위대가총괄표',units:'일위대가',formulaSummary:'단가산출총괄표',formulas:'단가산출',machineBasis:'기계경비적용기준',machineSummary:'기계경비총괄표',machines:'기계경비산출근거',materials:'자재단가',labor:'노임단가'};
export const defaultPrintDocuments=['summary','groups','estimate','units','formulas','machines','materials','labor'];
const mm=72/25.4;
const num=v=>v==null?'':displayNumber.format(Number(v));
const nz=v=>v?num(v):'';
const text=v=>String(v??'').replace(/[\u0000-\u0008\u000b-\u001f]/g,'');
const cell=(value,align='left',span=1)=>({value:text(value),align,span});
const itemRemark=(value={},raw=null)=>estRemarkText({...value,rowBigo:undefined},raw);
// References embedded in EST notes use the source book's numbering. Only
// renumber dedicated reference lines, never free-form notes or the source.
export function numberedRemark(rate,category,index){
 const kind=category==='일위대가'?'일위':category==='단가산출'?'단산':null;
 const note=itemRemark(rate);
 if(!kind)return note;
 const reference=new RegExp('^'+kind+'\\d+참조(?:(?:일위|단산)\\d+참조)*$');
 let numbered=false;
 return note.split(/\r?\n/).filter(line=>{
  if(!reference.test(line.replace(/\s/g,'')))return true;
  if(numbered)return false;
  numbered=true;return true;
 }).map(line=>reference.test(line.replace(/\s/g,''))?kind+(index+1)+'참조':line).join('\n');
}
// A component's row note belongs to that particular calculation. It must not
// become the occupation/material note in a separate resource table, nor should
// the resource's own note replace an empty original calculation-row note.
const componentRemark=(value={})=>Object.hasOwn(value,'rowBigo')?estRemarkText({bigo:value.rowBigo}):value.originalRecord!=null?estRemarkText({Bigo:value.Bigo,Remark:value.Remark}):estRemarkText(value);
const money=v=>({...cell(nz(v),'right'),fit:true});
const row=(cells,extra={})=>({cells:cells.map(c=>c&&typeof c==='object'?c:cell(c)),...extra});
const costs=r=>[r.total,r.labor,r.material,(r.expense||0)+(r.other||0)];
const detailWidths=[4.4,14.35,14.15,4.4,2.4,6.5,7.5,6.5,7.5,6.5,7.5,6.5,7.5,4.3];
const detailHead=[[cell('공종','center'),cell('품 명','center'),cell('규 격','center'),cell('수량','center'),cell('단위','center'),...['합 계','노무비','재료비','경 비'].map(x=>cell(x,'center',2)),cell('비 고','center')],['','','','','',...Array.from({length:4},()=>['단 가','금 액']).flat(),''].map(x=>cell(x,'center'))];
const summaryHead=['공종','품 명','규 격','수량','단위','합 계','노무비','재료비','경 비','비 고'];
const summaryWidths=[5,17,17,6,5,12,10,10,10,8];
function machineFormula(n,p){
 if(!n.verified||!n.calc)return '원본 저장액 · 산식 확인 필요';
 if(p.kind==='percent')return num(p.raw.basisValue)+' × '+num(p.qty)+'%';
 const meta=p.raw.machineOwnership,vars=n.calc.variables||[];
 const expr=String(p.formula??p.qty??'');
 const fx=vars.find(v=>v.name===meta?.fxVariable);
 if(meta&&fx&&expr===meta.coefficient+'*'+fx.name+'/10000000'){
  const currency=fx.value===1?'':' × '+num(fx.value);
  return num(p.raw.expense)+currency+' × '+num(meta.coefficient)+' × 10^(-7)';
 }
 const expanded=expr.replace(/\b[A-Za-z_][A-Za-z_0-9]*\b/g,k=>{
  const v=vars.find(v=>v.name===k);return v?'('+v.expression+')':k;
 }).replace(/\*/g,'×');
 return num(p.units[0])+' × '+(/^[\d.]+$/.test(expanded)?expanded:'('+expanded+')');
}
export function makePrintDocuments(project,libraries=[]){
 project=synchronizeLinkedCosts(project);
 const result={},t=totals(project.lines,project.charges),hier=hierarchyTotals(project.lines),graph=collectPrintEvidence(project,libraries),lines=project.lines.filter(l=>!l.exclude);
 if(t.warnings?.length)throw Error(t.warnings.join(' '));
 const reviewReasons=[];
 const inspection=inspectDesign(project,t).issues;
 if(inspection.some(x=>x.category==='중복 자재'||x.category==='레미콘 용도'))reviewReasons.push('중복 자재 확인 필요');
 const errors=inspection.filter(x=>x.level==='error'&&x.category!=='미확정');
 if(errors.length)reviewReasons.push('설계 검증 오류 '+errors.length+'건 · '+[...new Set(errors.map(x=>x.category))].join(', '));
 if(graph.mixedRates.length)reviewReasons.push('원본 단가 혼용');
 if(project.estImport?.sourceIssues?.length)reviewReasons.push('EST 저장 소계 차이');
 if(project.estImport?.comparisons?.some(c=>c.difference))reviewReasons.push('EST 원본 합계 차이');
 if(graph.nodes.some(n=>n.kind==='장비'&&!n.verified&&(n.raw.length||n.parts?.length||n.machine)))reviewReasons.push('장비 근거 불일치');
 if(graph.nodes.some(n=>n.raw.length&&['단가산출','일위대가'].includes(n.kind)&&!n.verified))reviewReasons.push('산출근거 확인 필요');
 if(project.estImport&&graph.nodes.some(n=>n.rate.total>0&&n.rate.code&&!n.raw.length&&n.sheet<2&&!n.verified&&!n.rate.manual&&!n.rate.machineInputs))reviewReasons.push('단가 구성 근거 없음');
 if(t.missing)reviewReasons.unshift('미확정 '+t.missing+'건 제외 부분합');
 if(graph.nodes.some(n=>n.integrityIssue))reviewReasons.push('구성 단가 오류');
 if(graph.nodes.some(n=>n.verified===false&&n.parts?.length&&!n.raw.length&&!n.machineDiscrepancy))reviewReasons.push('구성 합계 불일치');
 const reviewLabel=reviewReasons.length?'검토용 · '+reviewReasons.join(' · '):'';
 const projectTitle=(reviewLabel?`[${reviewLabel}] `:'')+(project.title||'공사명');
 const add=(key,rows,widths,headers,extra={})=>result[key]={key,title:printDocuments[key],projectTitle,singleLine:key!=='formulas',orientation:['summary','formulas'].includes(key)?'portrait':'landscape',rows,widths,headers:headers.map(r=>r.map(c=>typeof c==='object'?c:cell(c,'center'))),...extra};
 const cs=costSheet(project).rows.filter(r=>r.visible);
 const simpleBasis={materialSum:'(1 + 2 + 3)',laborSum:'(4 + 5)',expenseSum:'(6 : '+Math.max(6,...cs.filter(r=>r.group==='경비'&&/^\d+$/.test(r.code)).map(r=>Number(r.code)))+')',net:'(A + B + C)',beforeVat:'(D + E + F)',contract:'(G + H + I)',grand:cs.find(r=>r.id==='grand')?.basis||'(J + K)'};
 if(t.totalScope)simpleBasis.contract=cs.find(r=>r.id==='contract').basis;
 add('summary',cs.map(r=>{let basis=simpleBasis[r.id]||'',rate='';if(r.charge&&r.amount){rate=r.rate==='정액'?'':r.rate;basis=defaultChargeFormula(r.charge,project.charges).replace(/\[|\]/g,'').replace(/\bR\b/g,String(Number((r.charge.rate/100).toPrecision(15)))).replace(/\*/g,'×');if(r.charge.estVatBase!=null)basis='EST 원본 부가세 · 공급가액 '+num(r.charge.estVatBase)+'원';if(r.profitRate!==undefined)basis=(originalProfitRate(r.charge)!=null?'EST 원본 저장 이윤 · ':'도급액 자리맞춤 역산 · ')+num(r.amount)+'원';}
  return row([...(r.group?[cell(''),cell(''),{...cell(r.name,'center'),fit:true,distribute:true}]:[{...cell(r.name,'center',3),fit:true,distribute:true}]),cell(r.code,'center'),money(r.amount),cell(rate,'right'),basis],{subtotal:r.subtotal,group:r.group,costId:r.id});
 }),[3.5,3.7,21.7,5.2,18.2,6.2,41.5],[[cell('비 목','center',3),'구분','금 액','요율','산 출 근 거']],{cost:true,verticalOnly:true});
 const detailRows=[];let section=0;
 for(const [index,l] of lines.entries()){
  if((l.bucket||'direct')!=='direct')continue;
  if(l.level){if(l.level>=2)section++;const a=hier.get(l.id)||{};detailRows.push(row([...(l.level>=2?[{...cell(l.sectionLabel||(l.sectionNumber||section)+'공구','center'),keepFont:true,fontSize:9},{...cell(sectionCaption(l),'left',2),readable:true,fontSize:9}]:[cell(''),cell(l.name),cell(l.spec||'')]),'','',...costs(a).flatMap(v=>['',money(v)]),''],{bold:true,group:l.name,sectionStart:true,lineIndex:index+1}));continue;}
  const a=amount(l),u=appliedRate(l);detailRows.push(row(['',l.name,l.spec||'',cell(num(l.qty),'right'),cell(l.unit,'center'),...costs(u||{}).flatMap((v,i)=>[money(v),money(a?costs(a)[i]:null)]),l.rate?.code?.startsWith('U')?'일위 참조':l.rate?.code?.startsWith('D')?'단산 참조':''],{lineIndex:index+1,lineId:l.id}));
 }
 const sumRows=[];
 const directLines=lines.filter(l=>(l.bucket||'direct')==='direct');
 const headings=directLines.filter(l=>l.level>=2);const groups=headings.length?headings:directLines.filter(l=>l.level===1);
 if(groups.length)groups.forEach((l,i)=>{const a=hier.get(l.id)||{};sumRows.push(row([...(headings.length?[{...cell(l.sectionLabel||(l.sectionNumber||i+1)+'공구','center'),keepFont:true,fontSize:9},{...cell(sectionCaption(l),'left',2),readable:true,fontSize:9}]:[cell(''),cell(l.name),cell(l.spec||'')]),'','',...costs(a).map(money),''],{bold:true}));});
 else for(const g of [...new Set(directLines.map(l=>l.group))]){const v=resolvedSubtotal(directLines.filter(l=>l.group===g));sumRows.push(row(['',g,'','','',...costs({...v,total:v.direct}).map(money),''],{bold:true}));}
 const tail=[row(['','순 공 사 비','','','',...costs({...t,total:t.direct}).map(money),''],{bold:true})];
 for(const r of cs.filter(r=>r.charge&&r.amount||(['net','beforeVat','waste','contract','government','fees','grand'].includes(r.id)||r.id.startsWith('separate:'))&&r.amount))tail.push(row(['',r.name,'',cell(r.rate&&r.rate!=='정액'?r.rate.replace('%',''):'' ,'right'),r.rate&&r.rate!=='정액'?'%':'',money(r.amount),'','','',''],{bold:r.subtotal}));
 add('groups',[...sumRows,...tail],summaryWidths,[summaryHead],{singleLine:true});
 detailRows.push(row(Array(14).fill('')));
 detailRows.push(row(['','순 공 사 비','','','',...costs({...t,total:t.direct}).flatMap(v=>['',money(v)]),''],{bold:true}));
 for(const group of t.separateGroups){
  const selected=lines.filter(l=>group.lineIds.includes(l.id)),a={total:0,labor:0,material:0,expense:0,other:0};
  for(const l of selected){const value=amount(l);if(value)for(const k of Object.keys(a))a[k]+=value[k];}
  detailRows.push(row(Array(14).fill('')));
  detailRows.push(row(['',group.name,'','','',...costs(a).flatMap(v=>['',money(v)]),''],{bold:true,sectionStart:true}));
  selected.sort((a,b)=>(Number(separateSectionLabel(a).match(/\d+/)?.[0])||0)-(Number(separateSectionLabel(b).match(/\d+/)?.[0])||0));
  for(const l of selected){const a=amount(l),u=appliedRate(l);detailRows.push(row([separateSectionLabel(l),l.name,l.spec||'',cell(num(l.qty),'right'),cell(l.unit,'center'),...costs(u||{}).flatMap((v,i)=>[money(v),money(a?costs(a)[i]:null)]),l.rate?.code?.startsWith('U')?'일위 참조':l.rate?.code?.startsWith('D')?'단산 참조':''],{lineId:l.id}));}
 }
 add('estimate',detailRows,detailWidths,detailHead,{singleLine:true});
 const sourceOrder=n=>{if(n.sourceOrder!=null)return n.sourceOrder;const lib=libraries.find(l=>l.id===n.rate.library||l.name===n.rate.source);return lib?.items.find(i=>i.code===n.rate.code&&i.table!=='EstMainDat')?.record??n.rate.record??999999;};const nodes=category=>graph.nodes.filter(n=>evidenceCategory(n)===category).sort((a,b)=>sourceOrder(a)-sourceOrder(b));
 const basisRate=n=>n.expenseAllocation&&n.verified?n.calc.result:n.rate;
 const summaryNodes=(key,category)=>add(key,nodes(category).map((n,i)=>row([String(i+1),n.rate.name,n.rate.spec||'','',n.rate.unit,...costs(basisRate(n)).map(money),numberedRemark(n.rate,category,i)])),summaryWidths,[summaryHead]);
 summaryNodes('unitSummary','일위대가');summaryNodes('formulaSummary','단가산출');summaryNodes('machineSummary','장비');

 const componentRows=n=>n.verified&&n.calc?n.calc.rows.map(p=>({name:p.unit==='인'?String(p.name||p.kind).replace(/\s/g,''):p.name||p.kind,spec:p.spec||'',qty:p.kind?p.percent??p.qty:p.qty,unit:p.unit||(p.kind==='percent'?'%':''),units:p.kind==='percent'?[p.basisValue,...costs(p).slice(1)]:costs(p),amounts:costs(p.amount),formula:p.qtyExpression??p.qty,kind:p.kind,basis:p.basis,raw:p})):n.raw.filter(r=>!r.TitleCode&&(r.Name||r.LineData||r.Code)).map(r=>({name:text(r.Name||r.LineData||r.Code),spec:r.Size||'',qty:r.GN,unit:r.Unite||'',units:[r.TU,r.NU,r.GU,r.JU],amounts:[r.TC,r.NC,r.GC,(r.JC||0)+(r.SC||0)],formula:text(r.LineData||''),raw:r}));
 const unitRows=[];
 nodes('일위대가').forEach((n,i)=>{unitRows.push(row(['제'+(i+1)+'호표',n.rate.name,n.rate.spec||'','',n.rate.unit,...costs(basisRate(n)).flatMap(v=>['',money(v)]),numberedRemark(n.rate,'일위대가',i)],{bold:true,itemStart:true}));const parts=componentRows(n);for(const p of parts)unitRows.push(row(['',p.name,p.spec,cell(num(p.qty),'right'),cell(p.unit,'center'),...p.units.flatMap((v,i)=>[money(v),money(p.amounts[i])]),componentRemark(p.raw)]));if(n.expenseAllocation&&n.verified)unitRows.push(row([cell('내역서 계상 · 위 일위 합계를 경비로 반영','left',14)],{note:true}));if(!parts.length)unitRows.push(row([cell('구성 근거 없음 · 현재 적용 단가','left',14)]));if(n.issues?.length)unitRows.push(row([{...cell([...new Set(n.issues)].join(' / '),'left',14),readable:true,fontSize:9}],{note:true}));unitRows.push(row(Array(14).fill('')));});
 const unitHead=detailHead.map(r=>r.map(c=>({...c})));unitHead[0][0]=cell('호 표','center');
 add('units',unitRows,detailWidths,unitHead);
 const formulaRows=[];
 nodes('단가산출').forEach((n,i)=>{
  formulaRows.push(row([`${i+1}. ${n.rate.name} (${n.rate.spec||''}) [${n.rate.unit||''}]`,...costs(basisRate(n)).map(money)],{bold:true,itemStart:true}));
  for(const child of new Set(n.children?.values()||[]))if(child.machineDiscrepancy)
   formulaRows.push(row([{...cell(child.rate.name+' · '+child.machineDiscrepancy,'left',5),readable:true,fontSize:9}],{note:true}));
  const display=estFormulaDisplay(n);
  for(const p of display.rows)formulaRows.push(row([{...cell(p.text),preserveSpace:!!p.preserveSpace},...(p.amount?costs(p.amount).map(money):['','','',''])],{height:3.4,bold:!!p.bold,breakBefore:!!p.breakBefore,formulaBlock:p.blockId?`${i}:${p.blockId}`:undefined,formulaKind:p.kind,originalRecord:p.originalRecord}));
  const warnings=[...new Set([...(n.issues||[]),...display.warnings])];
  if(warnings.length)formulaRows.push(row([cell(warnings.join(' / '),'left',5)],{note:true}));formulaRows.push(row(Array(5).fill('')));
 });
 add('formulas',formulaRows,[67,9,8,8,8],[['산 출 근 거','합 계','노무비','재료비','경 비']],{verticalOnly:true});
 const machineRows=[];
 nodes('장비').forEach((n,i)=>{machineRows.push(row([`${i+1}. ${n.rate.name}`,n.rate.spec||'','',...costs(n.rate).map(money),itemRemark(n.rate)],{bold:true,itemStart:true}));
  if(n.machineDiscrepancy){
   const uses=[...n.uses].map(s=>s.replace(/^P\d+\s+/,'')).join(', ');
   machineRows.push(row([{...cell('산식 확인 필요 · '+n.machineDiscrepancy+' · 아래는 원본 참고식', 'left',8),readable:true,fontSize:9}],{note:true}));
   machineRows.push(row([{...cell('단가산출 적용처 · '+uses+' · '+String(n.rate.formulaSource||'').trim(),'left',8),readable:true,fontSize:9}],{note:true}));
  }
  const active=raw=>{
   const kept=Object.fromEntries(['labor','material','expense','other'].map(k=>[k,n.printComponents.includes(k)?Number(raw?.[k]||0):0]));
   kept.total=Object.values(kept).reduce((x,y)=>x+y,0);
   return costs(kept);
  };
  const reference=n.machineDiscrepancy?{...n,verified:true}:n;
  for(const p of componentRows(reference)){
   if(n.machineDiscrepancy&&n.rate.sourceComponent&&!p.raw.amount[n.rate.sourceComponent])continue;
   const values=n.printComponents?active(p.raw.amount):p.amounts;
   if(n.printComponents&&!values.some(Boolean))continue;
   const formula=machineFormula(reference,p);
   machineRows.push(row([p.name,p.spec,formula,...values.map(money),componentRemark(p.raw)]));
  }
  if(n.machine){
   if(n.verified){for(const p of machineInputPrintRows(n))machineRows.push(row([p.name,'',p.formula,...costs(p.amount).map(money),'']));machineRows.push(row([cell('각 항목 원 미만 절사','left',8)],{note:true}));}
   else machineRows.push(row([cell('입력 산식과 현재 단가가 다릅니다. 산출근거를 확인하세요.','left',8)],{note:true}));
  }
  if(!n.raw.length&&!n.parts?.length&&!n.machine)machineRows.push(row([cell('구성 근거 없음 · 현재 적용 단가','left',8)]));if(n.issues?.length&&!n.machineDiscrepancy)machineRows.push(row([{...cell([...new Set(n.issues)].join(' / '),'left',8),readable:true,fontSize:9}],{note:true}));machineRows.push(row(Array(8).fill('')));
 });
 add('machines',machineRows,[20,16,29,7,7,7,7,7],[['명 칭','규 격','산 출 근 거','합 계','노무비','재료비','경 비','비 고']]);
 const basisRows=machineBasisRows(nodes('장비')).map(values=>row(values.map(v=>({...cell(v),readable:true,fontSize:9}))));
 add('machineBasis',basisRows,[12,24,26,13,25],[['구 분','적 용 대 상','산 식','적 용 값','근 거']]);
 const quoteIndex=new Map();
 const materialHeads=[[...['No','품 명','규 격','단위'].map(x=>cell(x,'center')),...['가격정보','물가자료','유통물가','물가정보','거래가격','견적가1'].map(x=>cell(x,'center',2)),cell('적용단가','center'),cell('비 고','center')],['','','','',...Array.from({length:6},()=>['단 가','page']).flat(),'',''].map(x=>cell(x,'center'))];
 add('materials',nodes('자재').map((n,i)=>{const r=n.rate,raw=n.quote??materialQuote(r,libraries.find(lib=>lib.id===r.library&&lib.name===r.source),quoteIndex);return row([i+1,r.name,r.spec||'',cell(r.unit,'center'),...Array.from({length:6},(_,j)=>[money(r.prices?.[j]??raw?.['Cost'+(j+1)]),r.quotePages?.[j]??raw?.['Page'+(j+1)]??'']).flat(),money(r.total),[itemRemark(r,raw),n.printUsage&&'사용: '+n.printUsage].filter(Boolean).join(' · ')]);}),[3,14,12,3,...Array(12).fill(4.6),6,6.8],materialHeads);
 add('labor',nodes('노임').map((n,i)=>row([i+1,n.rate.name,n.rate.spec||'',cell(n.rate.unit,'center'),money(n.rate.total),{...cell([priceBasisLabel(n.rate,'노임'),itemRemark(n.rate),n.printUsage&&'사용: '+n.printUsage].filter(Boolean).join('\n')),readable:true,fontSize:9}])),[5,27,20,8,15,25],[['No','직 종','규 격','단위','적용단가','적용 기준']]);
 const bundle={documents:Object.keys(printDocuments).map(k=>result[k]),reviewLabel,warnings:[...(reviewLabel?[reviewLabel]:[]),...graph.warnings],totals:t};bundle.expected=outputReference(project,cs,bundle.documents);bundle.native=nativeEstimateSheets(project,bundle);bundle.expected.closing=closingReference(bundle.native);return bundle;
}
export function estPrintSettings(value={}){
 const number=(n,def,min,max)=>{const x=Number(n??def);if(!Number.isFinite(x)||x<min||x>max)throw Error('인쇄 설정 범위를 확인하세요.');return x;};
 const startPage=number(value.startPage,1,1,99999);if(!Number.isInteger(startPage))throw Error('시작번호는 정수로 입력하세요.');
 const sections=(value.sections||defaultPrintDocuments).filter((x,i,a)=>printDocuments[x]&&a.indexOf(x)===i),documents={};
 for(const [key,v] of Object.entries(value.documents||{})){if(!printDocuments[key])continue;documents[key]={size:number(v.size,printTypography(key).size,6,16),fontWidth:100,letterSpacing:0,rowHeight:v.rowHeight==null?undefined:number(v.rowHeight,printTypography(key).rowHeight,3,15),marginLeft:number(v.marginLeft,key==='summary'?20:['groups','estimate'].includes(key)?25:key==='formulas'?18.5:24,2,40),marginRight:number(v.marginRight,['summary','groups','estimate'].includes(key)?2:key==='formulas'?22.5:18,2,40),orientation:['portrait','landscape'].includes(v.orientation)?v.orientation:undefined,itemNewPage:!!v.itemNewPage,groupNewPage:!!v.groupNewPage,breakRows:String(v.breakRows||'').split(/[ ,]+/).filter(Boolean).map(Number)};if(documents[key].breakRows.some(n=>!Number.isInteger(n)||n<1))throw Error('페이지를 나눌 행 번호를 확인하세요.');}
 return {sections,startPage,documents};
}
// A page is a vector display list shared by preview, paper printing and PDF export.
export function layoutPrintDocument(doc,options={},measure=measurePrintText){
 const defaults=printTypography(doc.key),d=options.documents?.[doc.key]||{},fontScale=(d.fontWidth??defaults.fontWidth)/100,letterSpacing=d.letterSpacing??0,extent=(s,size)=>spacedTextWidth(s,size,letterSpacing,measure),landscape=(d.orientation||doc.orientation)==='landscape',width=(landscape?297:210)*mm,height=(landscape?210:297)*mm;
 const left=(d.marginLeft??(landscape?24:18.5))*mm,right=(d.marginRight??(landscape?18:22.5))*mm,tableWidth=width-left-right,size=d.size||defaults.size,rowHeight=(d.rowHeight||printRowHeight(doc))*mm,bottom=(landscape?194.5:270)*mm,cols=doc.widths.map(v=>v/doc.widths.reduce((a,b)=>a+b)*tableWidth),pages=[];
 const boundaries=[left];cols.forEach(w=>boundaries.push(boundaries.at(-1)+w));let page,y,startY,bodyStart,rowsOnPage=0,groupSpans=[];
 // Original EST fractions use three aligned, fixed-pitch lines. Fit the entire
 // block at one font size, and expose that same size to the Excel writer.
 const blockSizes=new Map();
 const spaceSize=(c,w)=>fitPrintFontSize(c.value||'',c.fontSize||size,w-5,measure);
 for(const r of doc.rows){let col=0;for(const c of r.cells){const w=cols.slice(col,col+(c.span||1)).reduce((a,b)=>a+b,0);col+=c.span||1;if(c.preserveSpace&&r.formulaBlock)blockSizes.set(r.formulaBlock,Math.min(blockSizes.get(r.formulaBlock)??size,spaceSize(c,w)));}}
 const preparedRows=doc.rows.map(r=>{let col=0;return {...r,cells:r.cells.map(c=>{const w=cols.slice(col,col+(c.span||1)).reduce((a,b)=>a+b,0);col+=c.span||1;return c.preserveSpace?{...c,keepFont:true,fontSize:r.formulaBlock?blockSizes.get(r.formulaBlock):spaceSize(c,w)}:c;})};});
 const op=o=>page.ops.push(o),line=(x,y,x2,y2,weight=.35)=>op({type:'line',x,y,x2,y2,weight});
 const write=(value,x,y,{size:fontSize=size,align='left',bold=false,scale=fontScale,spacing=letterSpacing}={})=>{if(value!==''&&value!=null)op({type:'text',text:String(value),x,y,size:fontSize,align,bold,scale,spacing,width:spacedTextWidth(value,fontSize,spacing,measure)*scale});};
 function cellLines(c,w,fontSize){const s=c.value||'';fontSize=c.fontSize||fontSize;if(c.keepFont)return s.split('\n');if(!c.readable&&(c.fit||doc.singleLine))return [s.replace(/\s*\n\s*/g,' ')];const scale=c.readable?1:fontScale,max=w-(c.readable?18:5);const parts=[];for(const paragraph of s.split('\n')){let current='';for(const ch of paragraph){if(current&&extent(current+ch,fontSize)*scale>max){parts.push(current);current=ch;}else current+=ch;}parts.push(current);}return parts;}
 let remarkColumn=-1,headerColumn=0;for(const c of doc.headers[0]||[]){if(String(c.value||'').replace(/\s/g,'')==='비고')remarkColumn=headerColumn;headerColumn+=c.span||1;}
 function fittedCell(c,w,header=false,column=-1){const lines=cellLines(c,w,header?size+1:size),fit=!c.keepFont&&!c.readable&&(c.fit||!!doc.singleLine),nominal=c.fontSize||(header?size+1:size),numeric=c.align==='right'&&/^-?\d[\d,]*(?:\.\d+)?%?$/.test(c.value||''),fontSize=fit||numeric?fitPrintFontSize(lines,nominal,numeric?w*5.25/5.52-7:w-5,measure):nominal;
  // Remarks can contain source notes, not just an EST reference code. Keep
  // names/specifications on one line, but do not turn long notes into dots.
  if(!header&&column===remarkColumn&&(c.span||1)===1&&fontSize<6)return {...c,lines:wrapPrintText(c.value,Math.min(6,nominal),w-5,measure),fit:false,fontSize:Math.min(6,nominal)};
  return {...c,lines,fit,fontSize};
 }
 function drawRow(r,h,{header=false,headerIndex=0}={}){
  let gridColumn=0;
  const rendered={...r,y,height:h,header,headerIndex,cells:r.cells.map(c=>{const column=gridColumn,width=cols.slice(column,column+(c.span||1)).reduce((a,b)=>a+b,0);gridColumn+=c.span||1;return fittedCell(c,width,header,column);})};page.grid.rows.push(rendered);
  if(doc.cost&&!header&&r.group){const last=groupSpans.at(-1);if(last?.group===r.group)last.end=y+h;else groupSpans.push({group:r.group,start:y,end:y+h});}let col=0;for(const c of rendered.cells){const span=c.span||1,w=cols.slice(col,col+span).reduce((a,b)=>a+b,0),x=boundaries[col];if(x===undefined)break;
   if(header&&!c.value){col+=span;continue;}const ch=header&&doc.headers.length===2&&span===1&&headerIndex===0?h*2:h;const parts=c.lines,fontSize=c.fontSize,leading=fontSize*(c.readable?1.3:doc.key==='formulas'?1.05:1.15),top=y+(ch-parts.length*leading)/2+fontSize;
   // Literal spaces in the shared header value also survive editable Excel.
   // Arbitrary character spacing here used to make the preview alone wider.
   c.opStart=page.ops.length;c.nativeColumn=col;c.x=x;c.width=w;
   parts.forEach((str,j)=>{if(c.distribute&&str.length>1&&str.length<=13){const inset=doc.cost&&span>=3?cols[0]+cols[1]+4:Math.min(10,w*.08),available=Math.min(w-2*inset,Math.max(fontSize*6.4,(str.length-1)*fontSize*fontScale*1.05));[...str].forEach((ch,k)=>write(ch,x+inset+k*available/(str.length-1),top+j*leading,{size:fontSize,align:'center',bold:!!r.bold,scale:fontScale}));return;}const align=header?'center':c.align||'left';write(str,align==='right'?x+w-2:align==='center'?x+w/2:x+2,top+j*leading,{size:fontSize,align,bold:!!r.bold,scale:1});});
   c.opCount=page.ops.length-c.opStart;
   if(col)line(x,y,x,y+ch);if(header)line(x,y+ch,x+w,y+ch,.35);col+=span;
  }
  if(!header&&(!doc.verticalOnly||r.subtotal||(r.itemStart&&doc.key!=='formulas')||doc.cost&&!r.group))line(left,y+h,left+tableWidth,y+h,header||r.subtotal?.6:.35);y+=h;rowsOnPage++;
 }
 function start(){page={width,height,orientation:landscape?'landscape':'portrait',document:doc.key,title:doc.title,ops:[],grid:{left,right,cols,size,bottom,rows:[],cost:!!doc.cost,verticalOnly:!!doc.verticalOnly}};pages.push(page);rowsOnPage=0;groupSpans=[];
  const first=pages.length===1;const titleY=(landscape?24:31)*mm,titleSize=24,titleText=doc.title.length===3?[...doc.title].join('  '):doc.title,titleWidth=Math.max(144,measure(titleText,titleSize)+18),titleCenter=left+tableWidth/2,titleX=titleCenter-titleWidth/2;
  if(first){op({type:'rect',x:titleX+2,y:titleY-titleSize-3+2,width:titleWidth,height:titleSize+5,fill:.7,weight:0});op({type:'rect',x:titleX,y:titleY-titleSize-3,width:titleWidth,height:titleSize+5,fill:1,weight:.6});write(titleText,titleCenter,titleY,{size:titleSize,align:'center',bold:true,scale:1,spacing:doc.title.length===3?0:1.2});}
  const gridTop=(first?(landscape?30:37):(landscape?18:25))*mm,projectFontSize=fitPrintFontSize(doc.projectTitle,10,tableWidth-4,measure);write(doc.projectTitle,left,gridTop-2*mm,{size:projectFontSize,scale:1});y=gridTop;startY=y;page.grid.projectFontSize=projectFontSize;
  page.grid.top=gridTop;page.grid.first=first;page.grid.projectTitle=doc.projectTitle;page.grid.headerCount=doc.headers.length;
  for(const [headerIndex,head] of doc.headers.entries())drawRow(row(head),doc.headers.length>1?5.6*mm:(doc.cost?12:10)*mm,{header:true,headerIndex});bodyStart=y;
 }
 function finish(){if(!page)return;if(doc.cost&&groupSpans.length){const end=groupSpans.at(-1).end;op({type:'rect',x:left,y:bodyStart,width:cols[0],height:end-bodyStart,fill:1,weight:.35});const label='순공사원가';[...label].forEach((ch,i)=>write(ch,left+cols[0]/2,(bodyStart+end)/2+(i-(label.length-1)/2)*size*3,{align:'center'}));for(const g of groupSpans){op({type:'rect',x:boundaries[1],y:g.start,width:cols[1],height:g.end-g.start,fill:1,weight:.35});[...g.group].forEach((ch,i)=>write(ch,boundaries[1]+cols[1]/2,(g.start+g.end)/2+(i-(g.group.length-1)/2)*size*2,{align:'center'}));}}const remaining=bottom-y;if(remaining>0){if(!doc.cost&&!doc.verticalOnly){while(y+rowHeight<bottom)drawRow(row(cols.map(()=>''),{filler:true}),rowHeight);}
   for(let i=1;i<boundaries.length-1;i++)line(boundaries[i],y,boundaries[i],bottom);}
  page.grid.groupSpans=groupSpans.map(g=>({...g}));page.grid.bodyStart=bodyStart;
  op({type:'rect',x:left,y:startY,width:tableWidth,height:bottom-startY,fill:null,weight:.8});
 }
 start();
 const heightFor=r=>{let col=0;return Math.max(r.height?r.height*mm:rowHeight,...r.cells.map(c=>{const column=col,w=cols.slice(col,col+(c.span||1)).reduce((a,b)=>a+b,0);col+=c.span||1;const fitted=fittedCell(c,w,false,column);return fitted.lines.length*fitted.fontSize*(c.readable?1.3:doc.key==='formulas'?1.05:1.15)+(doc.key==='formulas'?1:4);}));};
 for(const [index,r] of preparedRows.entries()){
  const blockStart=r.formulaBlock&&r.formulaBlock!==preparedRows[index-1]?.formulaBlock,insideBlock=r.formulaBlock&&!blockStart;
  const block=[];if(blockStart)for(let j=index;j<preparedRows.length&&preparedRows[j].formulaBlock===r.formulaBlock;j++)block.push(preparedRows[j]);
  const h=heightFor(r),keep=blockStart?block.reduce((n,x)=>n+heightFor(x),0):r.itemStart?preparedRows.slice(index,index+3).reduce((n,x)=>n+heightFor(x),0):h;
  const blockBreak=blockStart&&block.some((x,j)=>x.breakBefore||d.breakRows?.includes(x.lineIndex||index+j+1));
  const force=!insideBlock&&(r.breakBefore||blockBreak||d.breakRows?.includes(r.lineIndex||index+1)||(d.itemNewPage&&r.itemStart)||(d.groupNewPage&&r.sectionStart)||((r.itemStart||blockStart)&&y+keep>bottom));
  if((force&&rowsOnPage>doc.headers.length)||y+h>bottom){finish();start();}
  if(y+h>bottom)throw Error(doc.title+'의 한 행이 용지보다 큽니다. 글자 크기나 내용을 조정하세요.');
  drawRow(r,h);
 }
 finish();return pages;
}
export function buildPrintPages(bundle,options={},measure){const s=estPrintSettings(options),pages=[],native=bundle.native&&prepareNativeSheets(bundle.native,s);for(const key of s.sections){const doc=bundle.documents.find(d=>d.key===key);if(!doc||!doc.rows.length)continue;const sheet=native?.sheets.find(n=>n.name===doc.title);pages.push(...(sheet?layoutNativeSheet(sheet,native.styles,doc,s).pages:layoutPrintDocument(doc,s,measure)));}if(!pages.length)throw Error('출력할 항목이 없습니다.');if(pages.length>1000)throw Error('출력량이 너무 많습니다. 문서를 나누어 출력하세요.');pages.forEach((p,i)=>{p.number=s.startPage+i;p.ops.push({type:'text',text:`- ${p.number} -`,x:p.width/2,y:p.footerY??(p.height-(p.orientation==='portrait'?23:12)*mm),size:p.footerSize??8,align:'center',scale:1});});if(bundle.expected)verifyOutput(bundle.expected,{pages,sections:s.sections});return pages;}
const xml=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
export function printPageSvg(page){return `<svg xmlns="http://www.w3.org/2000/svg" width="${page.width}pt" height="${page.height}pt" viewBox="0 0 ${page.width} ${page.height}" role="img" aria-label="${xml(page.title)} ${page.number}쪽"><rect width="100%" height="100%" fill="white"/>`+page.ops.map(o=>o.type==='line'?`<line x1="${o.x}" y1="${o.y}" x2="${o.x2}" y2="${o.y2}" stroke="black" stroke-width="${o.weight}"/>`:o.type==='rect'?`<rect x="${o.x}" y="${o.y}" width="${o.width}" height="${o.height}" fill="${o.fill==null?'none':o.fill===1?'white':'#b3b3b3'}" stroke="black" stroke-width="${o.weight}"/>`:`<text transform="translate(${o.x} ${o.y}) scale(${o.scale||1} 1)" text-anchor="${{left:'start',right:'end',center:'middle'}[o.align]||'start'}" font-family="GulimChe,굴림체,Malgun Gothic,sans-serif" font-size="${o.size}" font-weight="normal" ${Number.isFinite(o.width)&&o.width>0?`textLength="${o.width/(o.scale||1)}" lengthAdjust="spacingAndGlyphs"`:""} letter-spacing="${o.spacing||0}" stroke="${o.bold?'black':'none'}" stroke-width="${o.bold?.08:0}" xml:space="preserve">${xml(o.text)}</text>`).join('')+'</svg>';}
export const printVectorCss='@page portrait{size:A4 portrait;margin:0}@page landscape{size:A4 landscape;margin:0}.est-vector-page{margin:0;padding:0;break-after:page;overflow:hidden}.est-vector-page:last-child{break-after:auto}.est-vector-page svg{display:block;width:100%;height:100%}';
export function printPagesHtml(pages){return pages.map(p=>`<article class="est-vector-page" style="page:${p.orientation};width:${p.width}pt;height:${p.height}pt">${printPageSvg(p)}</article>`).join('');}
