import test from 'node:test';
import assert from 'node:assert/strict';
import {designRule,ruleMismatch,sectionValves,pavementDepth} from '../dist/design-matching.js';
import {applyAutoLinks,incompatibleAutoLinks,planAutoLinks} from '../dist/auto-link.js';
import {checkDesign,compareOutput} from '../dist/design-check.js';
import {defaultCharges} from '../dist/calc.js';
import {printExcelSheets} from '../dist/print-excel.js';
import {printDocuments} from '../dist/est-print.js';

const work=(name,spec,unit='개소')=>({id:'a',name,spec,unit,qty:2,group:'배관공',status:'unmatched'});
const rate=(name,spec,unit='개소')=>({name,spec,unit,total:12000,labor:11000,material:1000,expense:0,other:0,category:'일위대가',code:'U1',source:'추가'});
const project=lines=>({schema:1,lines,charges:defaultCharges(),mappings:{},title:'검증'});
const item={...work('품목','D20'),status:'confirmed',rate:rate('품목','D20')};

test('D30과 D32의 교차 연결은 지정 일위와 방향에 한정',()=>{
 for(const [name,src,dst,unit] of [['나사식접합','D30','D32','개소'],['PE관 접합및부설','D30','D32','M'],['PE 이형관 접합','D32','D30','개소']]){
  const l=work(name,src,unit),r=rate(name,dst,unit),p=project([l]);
  const plans=planAutoLinks(p,[{id:'a',name:'추가',items:[r]}],'','a',{rules:[]});
  assert.equal(plans[0].recommended,true,plans[0].reason);
  const linked=applyAutoLinks(p,plans,'test');
  assert.equal(linked.lines[0].spec,dst);
  assert.equal(linked.lines[0].autoMatch.before.spec,src);
  assert.equal(linked.lines[0].qty,2);
  assert.deepEqual(incompatibleAutoLinks(linked),[]);
  assert.ok(ruleMismatch(designRule(l),{...r,code:'M1',category:'자재'}));
  assert.equal(designRule({...l,group:'자재대'}),null);
  assert.equal(designRule({...l,spec:dst}),null);
  linked.lines[0].rate.spec='D40';
  assert.equal(incompatibleAutoLinks(linked).length,1);
 }
 for(const n of ['PE소켓','STS 직관','PE이경티'])assert.equal(designRule(work(n,'D30')),null);
});
test('레미콘은 확인한 규격만 보정하고 수량 및 명시적인 DB 선택은 보존',()=>{
 const l=work('레미콘','25-21-09','㎥');
 assert.equal(designRule(l).spec,'25-21-08');
 assert.equal(designRule({...l,spec:'25-21-12'}),null);
 assert.equal(designRule({...l,dbReference:{state:'linked'}}),null);
 assert.equal(designRule({...l,unit:'㎡'}),null);
});
test('공구별 제수밸브가 단일 구경일 때만 FRP 보호통 규격을 추론',()=>{
 const l=work('FRP보호통','','개'),v={...work('제수밸브','D100'),id:'v'};
 const size=lines=>designRule(l,sectionValves([l,...lines]).get(l.id));
 assert.equal(size([v]).spec,'80~150');
 assert.equal(size([{...v,spec:'D200'}]).spec,'200~250');
 assert.ok(size([v,{...v,id:'w',spec:'D80'}]).problem);
 assert.ok(size([v,{...v,id:'w',spec:''}]).problem);
 assert.equal(size([{level:2,id:'next'},v]).spec,'80~150');
 assert.equal(size([{...v,exclude:true}]).spec,'80~150');
});
test('㎡ 수량은 같은 행의 검증된 부피식만 인정하고 두께를 다시 곱하지 않음',()=>{
 const row={index:4,cells:{P:{value:2},S:{value:6},V:{value:.15}}},q={formula:'=ROUNDDOWN(P4*S4*V4,1)',value:1.8};
 const depth=pavementDepth(row,q);
 assert.equal(depth,15);
 assert.equal(pavementDepth(row,{...q,value:12}),null);
 assert.equal(pavementDepth(row,{...q,formula:'=ROUNDDOWN(P4*S4,1)'}),null);
 const l={...work('콘크리트포장','t=20cm','㎡'),sourceQty:1.8,qty:1.8,pavementDepthCm:depth};
 assert.equal(designRule(l).unit,'㎥');
 assert.ok(designRule({...l,qty:12}).problem);
 assert.ok(designRule({...l,pavementDepthCm:null}).problem);
 assert.equal(designRule({...l,unit:'㎥',spec:'t=15cm'}).spec,'B-Type, t=20cm');
});
test('미확정 할증은 원인이 되는 행을 가리키고 출력 검증을 통과하지 않음',()=>{
 const p=project([work('나사식접합','D30'),{id:'s',name:'긴급보수할증',unit:'%',qty:30,factor:.01,bucket:'direct',status:'proposed',surcharge:{scope:'selected',basis:'labor',target:'labor',sourceIds:['a']}}]);
 const r=checkDesign(p);
 assert.ok(r.issues.some(x=>x.category==='할증 기준'&&x.id==='a'),JSON.stringify(r.issues));
 assert.equal(r.output,null);
 assert.equal(p.lines[1].adjustmentWarning,undefined);
});
test('동일 행, 원본 대비 변동 및 긴급보수 한도는 비파괴로 경고',()=>{
 const p={...project([item,{...item,id:'b',estSource:{amount:{total:1}}}]),workType:'emergency',contractLimit:40000};
 const copy=structuredClone(p),r=checkDesign(p,[],{output:false});
 for(const key of ['중복 의심','한도','EST 변경'])assert.ok(r.issues.some(i=>i.category===key),key+JSON.stringify(r.issues));
 assert.deepEqual(p,copy);
});
test('PDF 금액 누락과 엑셀 비목 변경을 개별 감지',()=>{
 const p=project([item]),output=printExcelSheets(p,[],{sections:Object.keys(printDocuments)}),issues=[];
 const report=(_,key)=>issues.push(key);
 assert.equal(compareOutput(p,output,report).rows,1);
 assert.deepEqual(issues,[]);
 output.pages=output.pages.filter(page=>page.document!=='estimate');
 output.sheets.find(s=>s.name===printDocuments.estimate).rows.find(r=>r.lineId==='a').values[9]++;
 compareOutput(p,output,report);
 assert.deepEqual(issues,['엑셀 내역','PDF 내역']);
});
