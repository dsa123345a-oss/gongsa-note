import {checkDesign} from './design-check.js';

export function setupDesignCheck(api){
 const dialog=document.createElement('dialog');
 dialog.id='designCheck';dialog.setAttribute('aria-labelledby','designCheckTitle');
 dialog.innerHTML='<header><h2 id="designCheckTitle">설계 검증</h2><button type="button" aria-label="닫기" data-close>×</button></header><main aria-live="polite"></main><footer><button data-link>단가 자동 연결</button><button data-again>다시 검증</button><button data-close>닫기</button></footer>';
 document.body.append(dialog);
 const body=dialog.querySelector('main');
 function add(parent,tag,text,cls){
  const el=document.createElement(tag);el.textContent=text;if(cls)el.className=cls;parent.append(el);return el;
 }
 const fmt=n=>n.toLocaleString('ko-KR');
 function show(p,r){
  body.replaceChildren();
  const lines=new Map(p.lines.map((l,i)=>[l.id,{l,n:i+1}]));
  const count=level=>r.issues.filter(x=>x.level===level).length;
  const t=r.totals;
  add(body,'div','내역 '+r.checked+'행   ·   오류 '+count('error')+'건   ·   확인 '+count('review')+'건   ·   적용 기준 '+count('info')+'건','dc-summary');
  if(t)add(body,'p',(t.missing||t.warnings?.length?'미확정 포함 · 부분합   ':'')+'도급액 '+fmt(t.contract)+'원   /   총공사비 '+fmt(t.grand)+'원');
  if(r.comparisons.length){
   add(body,'h3','EST 원본과 현재 금액');
   const table=add(body,'table','');
   const head=add(table,'tr','');
   for(const x of ['비목','원본','현재','차이'])add(head,'th',x);
   for(const c of r.comparisons){
    const tr=add(table,'tr','','');
    for(const v of [c.name,c.original,c.current,c.difference])add(tr,'td',typeof v==='string'?v:fmt(v),v===c.difference&&v?'dc-diff':'');
   }
  }
  const o=r.output;
  add(body,'p',o?'PDF '+o.pages+'쪽 · 엑셀 '+o.sheets+'시트의 출력 데이터와 원가 '+o.costs+'행, 내역 '+o.rows+'행, 소계·정산 '+o.closingRows+'행, 산출근거 '+o.evidenceRows+'행 대조':'출력 대조 미실시 · 계산 오류 또는 미확정 기준 행을 먼저 확인하세요.','dc-note');
  if(!count('error')&&!count('review')&&o)add(body,'p','검사한 항목에서 차이가 발견되지 않았습니다.','dc-good');
  for(const [level,title] of [['error','오류'],['review','확인 필요'],['info','참고 · 적용 기준 및 설계변경 내역']]){
   if(!count(level))continue;
   const details=add(body,'details','',level);details.open=level!=='info';
   add(details,'summary',title+' '+count(level)+'건');
   for(const x of r.issues.filter(i=>i.level===level)){
    const record=lines.get(x.id),node=add(details,'div','','dc-row');
    const text=add(node,'div','');
    add(text,'strong',x.category+(record?' · '+record.n+'행 '+record.l.name+' '+(record.l.spec||''):''));
    add(text,'div',x.message);
    if(record||x.costId){
     const b=add(node,'button',record?'행 이동':'원가 보기');
     b.onclick=()=>{dialog.close();if(record)api.goToLine(x.id);else api.goToCost(x.costId);};
    }
   }
  }
  body.scrollTop=0;
 }
 let revision=0;
 function run(){
  const job=++revision;
  if(!dialog.open)dialog.showModal();
  body.textContent='수량과 단가, 원가, 산출근거, 출력 내용을 확인하고 있습니다.';
  requestAnimationFrame(()=>setTimeout(()=>{
   if(job!==revision||!dialog.open)return;
   try{const p=api.getProject();show(p,checkDesign(p,api.getLibraries()));}
   catch(e){body.textContent='검증을 완료하지 못했습니다. '+e.message;}
  },0));
 }
 for(const b of dialog.querySelectorAll('[data-close]'))b.onclick=()=>dialog.close();
 dialog.querySelector('[data-again]').onclick=run;
 dialog.querySelector('[data-link]').onclick=()=>{dialog.close();api.openAuto();};
 document.getElementById('designCheckBtn').onclick=run;
}
