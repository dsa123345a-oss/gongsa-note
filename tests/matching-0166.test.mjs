import test from 'node:test';
import assert from 'node:assert/strict';
import {defaultCharges} from '../dist/calc.js';
import {applyAutoLinks,planAutoLinks,incompatibleAutoLinks} from '../dist/auto-link.js';
import {extractQuantities} from '../dist/workbook.js';
import {designRule} from '../dist/design-matching.js';


const line=(name,spec='',unit='개',group='자재대')=>({name,spec,unit,group,id:'x',qty:2,sourceQty:2,status:'unmatched',sourceFile:'수량.xlsx'});
const item=(name,spec,unit='개',category='자재')=>({name,spec,unit,category,code:'M'+spec,total:100,material:100,expense:0,labor:0,other:0});
function link(l,...items){
 const project={lines:[l],charges:defaultCharges(),mappings:{}};
 const plans=planAutoLinks(project,[{id:'db',name:'DB',items}]);
 const linked=applyAutoLinks(project,plans.filter(r=>r.recommended),'test');
 assert.equal(incompatibleAutoLinks(linked).length,0);
 return linked.lines[0];
}
import {readFileSync} from 'node:fs';
import {inflateRawSync} from 'node:zlib';
import {importEst} from '../dist/est.js';
import {preferredLibrary} from '../dist/auto-link.js';
import {attachMachineBasis} from '../dist/est-edit.js';
let libs;
async function realLink(l){
 if(!libs){
  const dbs=JSON.parse(readFileSync(new URL('../release.json',import.meta.url))).defaultDatabases;
  libs=await Promise.all(dbs.map(async ({name,role})=>{
   const db=await importEst(readFileSync(new URL('../seed/'+name,import.meta.url)),name,inflateRawSync);
   attachMachineBasis(db);db.bundledDefault=role;db.priceUpdateReference=role==='resource';return db;
  }));
 }
 const p={lines:[l],charges:defaultCharges(),mappings:{}};
 const plans=planAutoLinks(p,libs,'',preferredLibrary(p,libs));
 const result=applyAutoLinks(p,plans.filter(x=>x.recommended),'test');
 assert.equal(incompatibleAutoLinks(result).length,0);return result.lines[0];
}
import {totals} from '../dist/calc.js';
import {splitBlockWork,blockFactor} from '../dist/quantity-blocks.js';
test('현장점검 1식은 직접비와 제경비 제외, 부가세 포함',async()=>{
 const row=(index,o)=>({index,cells:Object.fromEntries(Object.entries(o).map(([k,value])=>[k,{value,ref:k+index}]))});
 const data=extractQuantities({name:'수량',rows:[row(1,{A:'구분',B:'품명',C:'규격',S:'수량',U:'단위'}),
  row(2,{A:'4.부대공',B:'현장점검',S:1,U:'식'}),row(3,{B:'기타',S:1,U:'식'})]});
 assert.equal(data.rows[1].group,'현장점검비');
 assert.equal(data.rows[0].bucket,'direct');
 const found=await realLink(data.rows[1]);
 assert.equal(found.status,'confirmed');
 const t=totals([found],defaultCharges());
 assert.deepEqual([t.direct,t.waste,t.contract],[0,55715,61286]);
});
test('공구 내 압륜 중복 검사, 연결 이후 추가도 재확인',()=>{
 const l=line('KP 접합부속','D80/이탈방지','조'),r=item('이탈방지압륜(KP부속)','D80mm','조');
 const other={...line(r.name,r.spec,'조'),id:'y'};
 const linked=link(l,r);assert.equal(linked.status,'confirmed');
 const p={lines:[linked,other],charges:defaultCharges(),mappings:{}};
 assert.equal(incompatibleAutoLinks(p).length,1);
 assert.equal(totals(p.lines,p.charges).direct,0);
 assert.equal(incompatibleAutoLinks({...p,lines:[linked,{id:'s',level:2},other]}).length,0);
 const plans=planAutoLinks({...p,lines:[l,other]},[{id:'db',items:[r]}]);
 assert.equal(plans.find(x=>x.line.id===l.id).recommended,false);
});
test('보도블럭 단일 복합 행 및 기존 두 행의 수량 중복 방지',()=>{
 const l=line('보도블럭철거및설치','','㎡','포장공');
 for(const a of [[l],[l,{...l,id:'y'}]]){
  const rows=splitBlockWork(a);
  assert.deepEqual(rows.map(l=>[l.name,l.qty]),[['보도블록 철거',2],['보도블록 설치',2]]);
  assert.notEqual(rows[0].id,rows[1].id);
 }
 const explicit=[l,line('보도블럭설치','','㎡','포장공')];
 assert.equal(splitBlockWork(explicit),explicit);
 const row={index:2,cells:{M:{value:1},Q:{value:2}}};
 for(const value of [2,3])assert.equal(blockFactor(l.name,row,{formula:'M2*Q2',ref:'AD2',value}),value===2);
});
test('분기 시공 D75만 D80, 본관 자재 및 지관 유지',()=>{
 assert.equal(designRule(line('새들붙이분수전','D75×20')).spec,'D75×20');
 assert.equal(designRule(line('부단수새들분수전분기','D75×20','개소','배관공')).spec,'Φ80*(13~20)');
 assert.ok(designRule(line('새들붙이분수전','D100×20')).problem);
 assert.equal(designRule(line('STS 이경티','D40×32')).spec,'40×30');
 assert.equal(designRule(line('PE 직관','D80','M')).spec,'D75mm');
});
test('양엘보 기본값과 미기재 보류 조건',()=>{
 assert.equal(designRule(line('XL엘보','D20')).name,'XL-양엘보');
 for(const [n,s,u] of [['관보온','D25','M'],['소파보수','','㎡'],['터파기','장비80%+인력10%','㎥'],['차선도색(융착식,일반형)-운행도로','백색실선','㎡']])
  assert.ok(designRule(line(n,s,u,'포장공'))?.problem,n);
});
test('폐기물처리 출발지와 도착지 구분, 재검사에서도 동일 구간 유지',async()=>{
 const l={...line('콘크리트','근남-울진','톤','폐기물처리비'),bucket:'waste'};
 const rate=where=>item('폐기물처리','콘크리트('+where+'⇔울진)','톤','일위대가');
 const found=await realLink(l);assert.equal(found.status,'confirmed');assert.match(found.spec,/근남/);
 assert.equal(link(l,rate('후포면')).status,'unmatched');
});
import {cutLength} from '../dist/quantity-matching.js';
test('절단 길이와 잘못 표기된 부피의 구분, 입력 수정 시 재검증',async()=>{
 const row={index:18,cells:{I:{value:0.6},K:{value:8},M:{value:2},O:{value:0.6}}};
 const q={ref:'S18',formula:'(I18+K18)*M18-O18',value:16.6};
 assert.equal(cutLength(row,q),true);
 assert.equal(cutLength(row,{...q,value:16}),false);
 const l={...line('콘크리트절단','장비100%','㎥','토공'),qty:q.value,sourceQty:q.value,cutLength:true};
 assert.ok(designRule({...l,qty:20}).problem);
 const result=await realLink(l);
 assert.equal(result.status,'confirmed');
 assert.equal(result.unit,'M');
 assert.equal(result.qty,q.value);
 assert.equal(incompatibleAutoLinks({lines:[{...result,qty:20}]}).length,1);
});
test('자재명에 포장 두께가 있는 레미콘, 미계산 수식은 보류',async()=>{
 const l=line('레미콘(t=15cm)','25-21-09','㎥');
 assert.equal((await realLink(l)).spec,'25-21-08');
 assert.ok(designRule({...l,qty:null,quantityError:'수식 미계산'}).problem);
});

test('10cm 포장도 ㎥ 수량만 공통 단가, 40cm 및 면적은 보류',()=>{
 const l={...line('콘크리트포장','t=20cm','㎥','포장공'),pavementDepthCm:10};
 const rule=(l,haul)=>designRule(l,null,{scope:true,haul});
 assert.equal(rule(l,true).type,'pavement');
 assert.equal(rule(l,false).type,'manualMix');
 assert.ok(rule({...l,pavementDepthCm:40},true).problem);
 assert.ok(rule({...l,unit:'㎡'},true).problem);
});
