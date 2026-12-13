import test from 'node:test';
import assert from 'node:assert/strict';
import {defaultCharges,totals} from '../dist/calc.js';
import {newProjectCharges,setEnvironmentCost,environmentApplied,resetCostSheet} from '../dist/cost-edit.js';
import {validateProject} from '../dist/project-data.js';
import {costSheetHtml} from '../dist/cost-sheet.js';
import {reverseContract} from '../dist/work-core.js';
import {withBidLines} from '../dist/bid-core.js';
import {makePrintDocuments} from '../dist/est-print.js';

const line=bucket=>({id:bucket,name:'테스트',spec:'',unit:'개',qty:2,level:0,group:'시험',bucket,status:'confirmed',factor:1,
 rate:{labor:800000,material:500000,expense:200000,other:0,total:1500000}});
const example=()=>({schema:1,title:'신규급수',mappings:{},lines:['direct','government','waste','fees'].map(line),charges:newProjectCharges()});
const sum=p=>totals(p.lines,p.charges);
const env=p=>sum(p).charges.find(c=>c.key==='environment');
const saved=p=>validateProject(JSON.parse(JSON.stringify(p)));
const html=p=>costSheetHtml(p,{money:String,esc:String});
test('신규 환경보전비는 직접공사비의 0.5%이며 별도 비용과 관급은 제외한다',()=>{
 const p=example();
 assert.equal(env(p).amount,15000);
 assert.match(html(p),/data-environment-apply[^>]*checked/);
 const q=withBidLines(p,p.lines.map(l=>l.bucket==='direct'?{...l,bidPercent:95,bidMethod:'unit'}:l));
 assert.equal(env(q).amount,14250);
 q.lines[0].qty=1;
 assert.equal(env(q).amount,7125);
 assert.equal(env(resetCostSheet(q)).amount,7125);
});
test('사유 없이 바로 해제하고 저장, 초기화와 재적용이 연동되고 원본은 바뀌지 않는다',()=>{
 const p=example();
 const off=saved(setEnvironmentCost(p,false));
 assert.equal(env(off).amount,0);
 assert.equal(env(off).environmentReason,undefined);
 assert.doesNotMatch(html(off),/제외 사유|data-environment-reason/);
 assert.equal(env(resetCostSheet(off)).amount,0);
 assert.equal(env(p).amount,15000);
 for(const key of ['management','profit','vat'])assert.ok(sum(off).charges.find(c=>c.key===key).amount<sum(p).charges.find(c=>c.key===key).amount);
 const on=saved(setEnvironmentCost(off,true));
 assert.equal(sum(on).contract,sum(p).contract);
 assert.equal(sum(on).grand,sum(p).grand);
 assert.equal(env(on).environmentReason,undefined);
});
test('기존 0원·정액 원가는 열 때 보존하고 토글할 때만 표준 요율로 전환한다',()=>{
 const p={...example(),charges:defaultCharges()};
 assert.equal(env(saved(p)).amount,0);
 assert.equal(environmentApplied(env(p)),false);
 const c=p.charges.find(c=>c.key==='environment');
 Object.assign(c,{base:'fixed',fixed:1234});
 assert.equal(env(saved(p)).amount,1234);
 const off=setEnvironmentCost(p,false);
 assert.equal(env(off).amount,0);
 assert.equal(env(setEnvironmentCost(off,true)).amount,15000);
 assert.equal(env(p).amount,1234);
});
test('출력 체크와 적용 체크가 독립적이며 역산한 금액은 적용 변경 시 다시 계산한다',()=>{
 const p=example(),k='charge:environment';
 const summary=q=>makePrintDocuments(q,[]).documents.find(d=>d.key==='summary').rows.find(r=>r.costId===k);
 assert.ok(summary(p).cells.some(c=>c.value==='15,000'));
 const rounded=reverseContract(p,Math.floor(sum(p).contract/10000)*10000).project;
 rounded.costVisibility={[k]:false};
 const off=setEnvironmentCost(rounded,false);
 assert.equal(sum(off).contract,sum(setEnvironmentCost(p,false)).contract);
 const on=setEnvironmentCost(off,true);
 assert.equal(env(on).amount,15000);
 assert.equal(summary(on),undefined);
 assert.equal(sum(on).contract,sum(p).contract);
});
