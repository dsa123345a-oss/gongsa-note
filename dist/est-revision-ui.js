import {beginEstRevision,estMode,markUnused,sourceRows} from './est-revision.js';
import {totals} from './calc.js';
import {showEstImportReport} from './est-project-ui.js';

const fmt=n=>n==null?'':typeof n==='number'?n.toLocaleString('ko-KR',{maximumFractionDigits:8}):String(n);
function add(parent,tag,text){
 const el=document.createElement(tag);
 if(text!=null)el.textContent=text;
 parent.append(el);return el;
}
function table(parent,columns,rows){
 const box=add(parent,'div');box.className='est-origin-grid';
 const t=add(box,'table'),head=add(add(t,'thead'),'tr'),body=add(t,'tbody');
 for(const name of columns)add(head,'th',name);
 for(const row of rows){
  const tr=add(body,'tr');
  for(const value of row){
   const cell=add(tr,'td',fmt(value));
   if(typeof value==='number')cell.className='number';
  }
 }
}
export function showEstSource(project,commit,round){
 const report=project.estImport;if(!report)return;
 const d=add(document.body,'dialog');d.id='estOrigin';
 const header=add(d,'header');
 add(header,'strong','EST 원본 열람 · 읽기 전용');
 const close=add(header,'button','닫기');close.onclick=()=>d.close();
 d.onclose=()=>d.remove();
 const main=add(d,'main'),mode=estMode(project),t=totals(project.lines,project.charges);
 add(main,'h3',report.file);
 add(main,'p','아래 표에는 EST 파일에 저장된 수량·단가·요율과 금액을 표시합니다. 내역을 수정해도 원본은 유지됩니다.');
 const blank=project.lines.filter(l=>l.estSource?.emptyCandidate&&l.qty==null&&!l.level&&l.estSource.amount?.total===0);
 const unknown=project.lines.filter(l=>!l.level&&!l.exclude&&!l.estSource?.emptyCandidate&&l.qty==null);
 if(blank.length||unknown.length){
  const form=add(main,'section');
  add(form,'strong','미사용 후보 '+blank.length+'행 · 수량 확인 필요 '+unknown.length+'행');
  add(form,'p','수량이 비고 저장액이 0원인 행만 선택할 수 있습니다. 미사용을 확인한 행은 집계와 출력에서 제외합니다. 수량과 금액이 모두 비어 있으면 내역서에서 직접 확인하세요.');
  const checks=[];
  for(const l of blank){
   const field=add(form,'label'),check=add(field,'input');check.type='checkbox';check.checked=!!l.estUnused;
   field.append(' '+(l.estSource.record+1)+'행 · '+[l.group,l.name,l.spec].filter(Boolean).join(' / '));
   checks.push([check,l.id]);
  }
  for(const l of unknown)add(form,'p','수량 확인 · '+[l.group,l.name,l.spec].filter(Boolean).join(' / '));
  if(checks.length){
   const button=add(form,'button','미사용 선택 반영');
   button.onclick=()=>{commit(markUnused(project,checks.filter(([c])=>c.checked).map(([,id])=>id)));d.close();};
  }
 }
 const original=report.originalCostRows||report.referenceOnly?.rows||[];
 const matched=report.comparisons||[];
 if(matched.length){
  add(main,'h3','원본과 현재 작업 비교');
  const keys={직접공사비:'direct',도급예정액:'contract',총공사비:'grand',관급자재대:'government'};
  table(main,['구분','EST 저장액','현재 작업','차액'],matched.map(c=>{
   const now=keys[c.name]?t[keys[c.name]]:t.separateGroups.filter(g=>g.name.replace(/\s/g,'')===c.name).reduce((sum,g)=>sum+g.amount,0);
   return [c.name,c.original,now,now-c.original];
  }));
 }
 if(original.length){
  if(report.referenceOnly){
   add(main,'h3','원본 순공사비와 가져온 세부내역 대조');
   const names={labor:'노무비',material:'재료비',expense:'경비',other:'기타'};
   table(main,['비목','EST 순공사비','가져온 세부내역','차액'],report.referenceOnly.split.map(s=>[names[s.key],s.stored,s.detail,s.difference]));
   add(main,'p','아래 원가계산서는 저장 당시 합계와 일치합니다. 현재 작업에는 적용되지 않습니다.');
  }
  add(main,'h3','원가계산서 원본');
  table(main,['비목','기본율','적용률','저장액','산출근거'],original.map(r=>[r.Name,r.Biul,r.Youl,r.Cost,r.VSusic]));
 }else add(main,'p','일치하는 원가계산서를 찾지 못했습니다. 내역의 합계만으로 제경비를 확정할 수 없습니다.');
 const raw=report.originalDetails||sourceRows(project.estLibrary?.tables?.find(t=>/^EstMainDat\.dat$/i.test(t.name))?.rows||[]);
 if(raw.length){
  add(main,'h3','내역서 원본');
  table(main,['행','품명','규격','수량','단위','단가','저장액','노무비','재료비','경비'],raw.map(([n,...r])=>[n+1,...r]));
 }else add(main,'p','이전 저장본에 상세 원본이 없습니다. 상세 행은 원본 EST 파일에서 확인하세요.');
 const bar=add(d,'footer'),info=add(bar,'button','가져오기 기록');
 info.onclick=()=>showEstImportReport(project);
 add(bar,'span',mode==='source'?'수량·단가 변경 또는 행 추가·삭제 시 설계변경으로 전환합니다.':'설계변경 중 · 원가계산서에서 도급액 자리맞춤을 다시 적용하세요.');
 if(mode==='source'){
  const start=add(bar,'button','설계변경 시작');start.className='primary';
  start.onclick=()=>{commit(beginEstRevision(project));d.close();};
 }
 if(round&&mode==='revision'){
  const button=add(bar,'button','도급액 자리맞춤');button.className='primary';
  button.onclick=()=>{d.close();round();};
 }
 d.showModal();
}
