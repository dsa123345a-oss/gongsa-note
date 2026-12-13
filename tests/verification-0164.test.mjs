import test from 'node:test';
import assert from 'node:assert/strict';
import {defaultCharges,synchronizeLinkedCosts,totals} from '../dist/calc.js';
import {applyAutoLinks,planAutoLinks} from '../dist/auto-link.js';
import {extractQuantities} from '../dist/workbook.js';
import {calculateAssemblyDetailed} from '../dist/estimate-core.js';
import {verifyOutput} from '../dist/output-check.js';
import {printExcelSheets} from '../dist/print-excel.js';
import {printDocuments} from '../dist/est-print.js';
import {checkDesign} from '../dist/design-check.js';
const l=(id,name,spec='',qty=1)=>({id,name,qty,sourceQty:qty,spec,sourceFile:'수량.xlsx',unit:'㎥',status:'unmatched',bucket:'direct',group:'포장공'});
const rate=(code,name,spec,unit='㎥')=>({code,name,spec,unit,total:300,labor:200,material:100,expense:0,other:0,category:code.startsWith('U')?'일위대가':'단가산출',source:'추가'});
const db=[{name:'추가',id:'db',items:[rate('U1','무근콘크리트','인력비빔'),rate('D2','콘크리트포장(인력포설)','B-Type, t=20cm'),rate('D3','콘크리트포장깨기','대형브레이커+0.2㎥'),rate('D4','무근콘크리트깨기','인력')]}];
const project=(...lines)=>({schema:1,title:'시험',lines,charges:defaultCharges(),mappings:{}});
const section=(id,qty)=>[{level:2,id,name:id},l(id+'b','콘크리트깨기','일반구간'),l(id+'p','콘크리트포장','t=15cm'),l(id+'h','중기운반','덤프트럭4.5톤',qty)];
test('일반구간 깨기와 포장은 공구별로 유효한 중기운반만 사용하고 변경하면 기존 자동 단가를 해제',()=>{
 const p=project(...section('a',0),{...l('t','터파기','기계80%+인력20%')},...section('b',1));
 const plans=planAutoLinks(p,db).filter(x=>/깨기|포장/.test(x.line.name));
 assert.deepEqual(plans.map(x=>x.rate?.code),['D4','U1','D3','D2']);
 const q=applyAutoLinks(p,plans,'a');assert.equal(q.lines[2].rate.code,'U1');
 q.lines.at(-1).qty=0;
 const r=synchronizeLinkedCosts(q);
 assert.equal(r.lines.find(l=>l.id==='bp').rate,null);assert.equal(r.lines[2].rate.code,'U1');
 const un=project(...section('x',null));assert.ok(planAutoLinks(un,db).slice(0,2).every(x=>!x.recommended));
});
test('인력비빔은 같은 공구 레미콘만 제외하고 중기운반 추가 시 복원, 다른 타설용은 확인 표시',()=>{
 const mix={...l('r','레미콘','25-21-08'),group:'자재대',rate:{...rate('M1','레미콘','25-21-08'),material:300,labor:0,category:'자재'},status:'confirmed'};
 const p=project(...section('a',0),mix,...section('b',1),{...mix,id:'second'});
 const q=applyAutoLinks(p,[{line:p.lines[2],rate:db[0].items[0]}],'a');
 assert.ok(q.lines[4].pavingExcluded&&q.lines[4].exclude);assert.ok(!q.lines.at(-1).exclude);
 const changed=structuredClone(q);changed.lines[3].qty=1;
 assert.equal(synchronizeLinkedCosts(changed).lines[4].exclude,false);
 q.lines.splice(4,0,l('pour','레미콘타설'));
 assert.ok(checkDesign(q,[],{output:false}).issues.some(i=>i.category==='레미콘 용도'));
});
test('자동연결 후보가 열린 동안 입력 규격이 바뀌면 기존 선택으로 확정하지 않음',()=>{
 const p=project(...section('a',0)),plans=planAutoLinks(p,db);p.lines[2].spec='t=20cm';
 assert.ok(!applyAutoLinks(p,plans,'a').lines[2].rate);
});
test('구양식의 산출근거에 단독 표기된 규격을 복구하고 수량 계수는 그대로 둠',()=>{
 const row=(index,v)=>({index,cells:Object.fromEntries(Object.entries(v).map(([k,value])=>[k,{value,ref:k+index,cached:true}]))});
 const h=row(8,{A:'구분',B:'공 종',C:'규 격',F:'산출근거',S:'수 량',U:'단 위'});
 const items=[['PE이형관접합','D16'],['폐기물상차','인력'],['폐기물상차','0.2㎥'],['폐기물상차',0.2],['PE직관','D20×3+1']];
 const r=extractQuantities({name:'수량',rows:[h,...items.map(([B,F],i)=>row(i+9,{B,F,S:1,U:'개소'}))]});
 assert.deepEqual(r.rows.map(x=>x.spec),['D16','인력','백호0.2㎥','','']);
});
test('분수형 요율과 산출 기준 수량은 표시 자릿수로 미리 반올림하지 않음',()=>{
 const c=calculateAssemblyDetailed([{qty:1,labor:3},{kind:'percent',target:'expense',basis:'labor',percent:'100/3'}],{outputQuantity:'1/3'});
 assert.equal(c.rows[1].amount.expense,1);assert.equal(c.result.expense,3);
 assert.equal(calculateAssemblyDetailed([{qty:1,labor:2}],{outputQuantity:'2/3'}).result.labor,3);
});
const material={...l('m','모래','강모래'),rate:{...rate('M1','모래','강모래'),material:300,labor:0,category:'자재'},status:'confirmed'};
test('엑셀과 PDF에서 기초단가 누락 또는 변조, 총괄표 소계 오류를 감지',()=>{
 const p=project({level:2,id:'s',name:'1공구 시험'},material);
 const {bundle,pages,sheets,sections}=printExcelSheets(p,[],{sections:Object.keys(printDocuments)});
 const sheet=sheets.find(x=>x.name==='자재단가'),body=sheet.rows.find(x=>x.evidenceBody);
 body.values[16]=999;
 assert.throws(()=>verifyOutput(bundle.expected,{sheets,sections}),/엑셀 산출근거/);
 assert.throws(()=>verifyOutput(bundle.expected,{pages:pages.filter(p=>p.document!=='materials'),sections}),/PDF 산출근거/);
 const r=sheets.find(s=>s.name==='내역서총괄표').rows.find(r=>r.closingIndex===0);
 r.values[6]=777;
 assert.throws(()=>verifyOutput(bundle.expected,{sheets,sections:['groups']}),/엑셀 소계/);
});
test('최상위 일위 금액이 맞아도 하위 구성 불일치는 검토용으로 구분',()=>{
 const price={...rate('U9','시험 일위',''),components:[{...rate('U8','하위 일위',''),qty:1,components:[{name:'인부',qty:1,labor:199,material:100}]}]};
 const p=project({...l('1','시험 일위'),rate:price,status:'confirmed'});
 const result=checkDesign(p);
 assert.ok(result.issues.some(x=>x.level==='error'&&x.message.includes('구성 합계')));
 assert.match(result.output.label,/검토용/);
});