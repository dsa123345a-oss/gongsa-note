import test from 'node:test';
import assert from 'node:assert/strict';
import {editableAssembly} from '../dist/est-edit.js';
import {evidenceAssembly} from '../dist/est-evidence-assembly.js';
import {calculateAssemblyDetailed} from '../dist/estimate-core.js';
import {estDifferenceNotes} from '../dist/est-difference-notes.js';
import {projectFromEst} from '../dist/est-project.js';
import {amount} from '../dist/calc.js';
const head=(name,labor,material=0)=>({name,code:'U1',labor,material,expense:0,other:0,total:labor+material,table:'HeadTitleDat'});
const labor={Code:'L1',Name:'배관공',Unite:'인',GN:.1,LinkIndex:6,NU:100009,NC:10000.9,TC:10000.9};
const title={TitleCode:'U1',Name:'설치'};
const verify=p=>calculateAssemblyDetailed(p.components,p.calculation);
test('51 가산은 노무비 기준과 개별 행 금액이 모두 일치해야 한다',()=>{
 const rows=[title,labor,{Name:'재사용',Unite:'%',LinkIndex:51,OCheck:2,SCheck:2,GN:60,NU:10000.9,TU:10000.9,NC:6000.5,TC:6000.5}];
 const rate=head('설치',16001),p=editableAssembly(rate,rows);
 assert.equal(verify(p).result.total,16001);
 p.components[0].labor=200000;
 assert.equal(verify(p).result.total,32000);
 assert.throws(()=>editableAssembly(rate,[title,labor,{...rows[2],TU:10000}]));
});
test('52 낙찰 적용은 비목 원 단위 절사 후 한 번만 계산',()=>{
 const rows=[title,labor,{Name:'낙찰율 적용',LinkIndex:52,Unite:'%',GN:95,NU:10000,TU:10000,TC:9500,NC:9500}];
 const rate=head('설치',9500),p=editableAssembly(rate,rows);
 assert.equal(verify(p).result.total,9500);
 assert.equal(verify(p).rows.at(-1).basisValue,10000);
 assert.throws(()=>editableAssembly(rate,[...rows,rows[2]]));
 assert.throws(()=>editableAssembly(rate,[title,labor,{...rows[2],GN:94}]));
});
test('현장점검비 경비 계상은 증빙 합계가 같은 경우에만 구성 비목 복원',()=>{
 const rows=[{...title,Name:'현장점검비',TC:10000,NC:10000},labor];
 const r={...head('현장점검비',0),expense:10000,total:10000,table:'EstMainDat'};
 const p=evidenceAssembly(r,rows,[]);
 assert.equal(p.expense,true);assert.equal(verify(p.editable).result.labor,10000);
 assert.throws(()=>evidenceAssembly({...r,total:9999,expense:9999},rows,[]));
});
test('별산 보호통 단가는 설치비에만 사용하고 원본 산식이 어긋나면 중단',()=>{
 const rate={...head('제수변 철개 설치',10500),code:'D1',table:'CostTitleDat'};
 const rows=[{TitleCode:'D1',TC:10500,NC:10500},{Level:2,_record:1,LineData:'재료비 별산'},
 {Code:'M1',SCheck:-2,LinkIndex:5,LineData:'보호통 \x03210,000\x03',GC:210000,TC:210000},
 {Level:2,_record:3,LineData:'설치비 (재료비의 5%)'},{SCheck:-1,NC:10500,TC:10500,LineData:'210,000 ×5% = \x1210,500\x12'}];
 const lib=[{code:'M1',name:'보호통',table:'StuffcDat',category:'자재'}];
 const p=editableAssembly(rate,rows,lib);
 assert.equal(verify(p).result.material,0);
 p.components[0].material=300000;
 assert.equal(verify(p).result.total,15000);
 rows[4].LineData='205,000 ×5% = \x1210,500\x12';
 assert.throws(()=>editableAssembly(rate,rows,lib));
});
test('구 규격의 낙찰 전 비목이 남았을 때 현재 규격의 원단가와 실제 적용액을 모두 검증',()=>{
 const item={...head('나사식접합',20352,407),spec:'Φ32mm',unit:'개소당'};
 const row={_record:1,Name:item.name,Size:item.spec,Unite:'개소',Code:'U1',GN:1,TU:19720,NU:19334,GU:386,TC:19720,NC:19334,GC:386,OTU:20759,ONU:13686,OGU:273,NachalRatio:95,ApplyNacChal:true};
 const get=(items,r=row)=>projectFromEst({id:'a',name:'a.estx',items,details:[],tables:[{name:'EstMainDat.dat',rows:[{Name:'공사',Level:2,_record:0},r]}]}).lines[1];
 const l=get([item]);assert.equal(l.bidPercent,95);assert.equal(l.rate.total,20759);assert.equal(amount(l).total,19720);
 assert.equal(get([item,item]).estSource.bidBasis,undefined);
 assert.equal(get([{...item,spec:'Φ20mm'}]).estSource.bidBasis,undefined);
 assert.equal(get([item],{...row,GC:385}).estSource.bidBasis,undefined);
});
test('세부내역이 누락됐거나 중복 계상이 의심되는 차액을 보존하고 사유를 구분',()=>{
 const report={costTable:7,comparisons:[{name:'직접공사비',difference:-21888},{name:'수수료',original:17000,difference:-17000}]};
 const input=structuredClone(report);
 const notes=estDifferenceNotes(report,[{Name:'폐기물처리비'},{Name:'순 공 사 비',LinkIndex:54}],[{name:'폐기물처리비',amount:21888}]);
 assert.match(notes[0],/21,888원/);assert.match(notes[1],/17,000원/);assert.deepEqual(report,input);
});
