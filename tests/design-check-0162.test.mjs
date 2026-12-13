import test from 'node:test';
import assert from 'node:assert/strict';
import {synchronizeLinkedCosts,totals,resolvedSubtotal} from '../dist/calc.js';
import {exportPrintExcel} from '../dist/print-excel.js';
import {buildPrintPages,makePrintDocuments} from '../dist/est-print.js';
import {verifyOutput} from '../dist/output-check.js';
import {defaultCharges} from '../dist/calc.js';
import {checkDesign,compareOutput} from '../dist/design-check.js';
import {printExcelSheets} from '../dist/print-excel.js';
import {printDocuments} from '../dist/est-print.js';
import {applyAutoLinks,incompatibleAutoLinks} from '../dist/auto-link.js';
const line=(id,name,spec,v)=>({id,group:'자재대',name,spec,qty:2,unit:'개',bucket:'direct',status:'confirmed',rate:{name,spec,total:v,material:v,labor:0,expense:0,other:0,unit:'개',source:'추가',category:'자재',code:'M'+id}});
const project=(...lines)=>({schema:1,title:'시험',charges:defaultCharges(),lines,mappings:{}});

function housing(){
const l=line('A','FRP 제수밸브보호통','80~150',25000),base={...l,spec:'',rate:null,status:'unmatched'};
const p=applyAutoLinks(project(line('V','제수밸브','D100',120000),base),[{line:base,rate:l.rate}],'test');
return p;
}
test('수정 즉시 이전 보호통 금액을 빼고 수량과 원본을 보존',()=>{
 const p=housing(),before=structuredClone(p);
 assert.equal(checkDesign(p).totals.direct,290000);
 p.lines[0]=line('V','제수밸브','D200',160000);
 const d=checkDesign(p),fixed=synchronizeLinkedCosts(p);
 assert.equal(totals(p.lines,p.charges).direct,320000);
 assert.equal(d.totals.missing,1);assert.equal(d.totals.direct,320000);
 assert.match(d.output.label,/검토용.*자동 연결/);
 assert.ok(d.issues.some(i=>i.category==='자동 연결'&&i.id==='A'));
 assert.equal(fixed.lines[1].rate,null);assert.equal(fixed.lines[1].spec,'');
 assert.equal(fixed.lines[1].qty,2);assert.deepEqual(p.lines[1],before.lines[1]);
 assert.deepEqual(synchronizeLinkedCosts(fixed).lines,fixed.lines);
});
test('공구 분리·밸브 제외·수량 0은 기본 80~150만 유지, 다른 규격은 재검토',()=>{
 const p=housing();p.lines[0]=line('V','제수밸브','D150',120000);
 assert.equal(resolvedSubtotal(synchronizeLinkedCosts(p).lines.slice(1)).direct,50000);
 assert.equal(incompatibleAutoLinks(p).length,0);
 for(const change of [v=>v.lines[0].qty=0,v=>v.lines[0].exclude=true,v=>v.lines.splice(1,0,{id:'h',level:2,name:'2공구'})]){
  const q=structuredClone(p);change(q);
  assert.equal(synchronizeLinkedCosts(q).lines.at(-1).rate.total,25000);
  q.lines.at(-1).spec=q.lines.at(-1).rate.spec='200~250';
  assert.equal(synchronizeLinkedCosts(q).lines.at(-1).rate,null);
  q.lines.at(-1).autoMatch.reviewed=true;
  assert.equal(synchronizeLinkedCosts(q).lines.at(-1).rate.total,25000);
 }
});
test('심각한 단가 오류는 미확정 0건이어도 전 페이지와 엑셀에 검토용 표시, 취소 가능',()=>{
 const p=project(line('s','PE소켓','D20',1000));p.lines[0].rate.total=1200;
 const d=checkDesign(p);assert.equal(d.totals.missing,0);assert.match(d.output.label,/설계 검증 오류.*단가/);
 const out=printExcelSheets(p,[]);
 assert.ok(out.pages.every(pg=>pg.ops.some(o=>o.text?.includes('검토용'))));
 assert.ok(out.sheets.every(s=>s.rows[0].values.join('').includes('검토용')));
 let calls=0;
 assert.equal(exportPrintExcel(p,[],{confirmReview:label=>{calls++;assert.match(label,/단가/);return false;}}),null);
 assert.equal(calls,1);
 p.lines[0].rate.total=1000;assert.equal(checkDesign(p).output.label,'');
 p.lines[0].rate.evidenceBid={percent:95};p.lines[0].bidPercent=95;
 assert.match(checkDesign(p).output.label,/낙찰률/);
});
const pair=()=>project(line('1','PE소켓','D20',2543),line('2','PE소켓','D25',3872));
test('PDF의 동일 합계 행간 금액 맞바꾸기와 비목별 금액 오기를 탐지',()=>{
 const v=pair(),r=printExcelSheets(v,[]),issues=[];
 const ops=r.pages.filter(p=>p.document==='estimate').flatMap(p=>p.ops);
 const a=ops.find(o=>o.text==='5,086'),b=ops.find(o=>o.text==='7,744');
 [a.text,b.text]=[b.text,a.text];
 compareOutput(v,r,(...e)=>issues.push(e));
 assert.deepEqual(issues.map(e=>[e[1],e[3]]),[['PDF 내역','1'],['PDF 내역','2']]);
 assert.throws(()=>verifyOutput(r.bundle.expected,{pages:r.pages,sections:['estimate']}),/PDF 내역/);
});
test('엑셀의 품명·규격·수량·단위·비목 단가·금액 및 중복 행을 검사',()=>{
 const p=pair(),r=printExcelSheets(p,[]),sheet=r.sheets.find(s=>s.name==='내역서');
 const row=sheet.rows.find(x=>x.lineId==='1'),assertFails=()=>assert.throws(()=>verifyOutput(r.bundle.expected,{sheets:r.sheets,sections:['estimate']}),/엑셀 내역/);
 for(let c=2;c<=13;c++){const orig=row.values[c];row.values[c]=c<4?'잘못된 표기':999999;assertFails();row.values[c]=orig;}
 sheet.rows.push(row);assertFails();
});
test('선택 시트만 검사하고 원가계산서 비목 행의 금액이 다르면 중단',()=>{
 const p=pair(),r=printExcelSheets(p,[],{sections:['summary']});
 assert.equal(r.sheets.length,1);
 const row=r.sheets[0].rows.find(r=>r.costId==='grand');row.values[5]++;
 assert.throws(()=>verifyOutput(r.bundle.expected,{sheets:r.sheets,sections:['summary']}),/엑셀 원가/);
 const bundle=makePrintDocuments(p);bundle.native.sheets.find(s=>s.name==='내역서').rows.find(x=>x.lineId==='2').values[4]=8;
 assert.throws(()=>buildPrintPages(bundle,{sections:['estimate']}),/수량/);
 assert.ok(buildPrintPages(bundle,{sections:['summary']}).length);
});
