import test from 'node:test';
import assert from 'node:assert/strict';
import {setupAutoLink} from '../dist/auto-link.js';

test('단가 자동 연결 버튼에서 미리보기·오연결 해제·선택 적용·검토까지 실행한다',t=>{
 const previous=globalThis.document;
 t.after(()=>{if(previous)globalThis.document=previous;else delete globalThis.document;});
 const nodes=new Map();
 function byId(id){
  if(!nodes.has(id))nodes.set(id,{value:'',checked:false,open:false,
   showModal(){this.open=true;},close(){this.open=false;},
   querySelectorAll(selector){
    return [...(this.innerHTML||'').matchAll(/data-auto-select="(\d+)" (checked|disabled)?/g)]
     .filter(m=>selector.endsWith(':checked')?m[2]==='checked':m[2]!=='disabled')
     .map(m=>({dataset:{autoSelect:m[1]}}));
   }});
  return nodes.get(id);
 }
 globalThis.document={body:{insertAdjacentHTML(){}},getElementById:byId};
 const item={name:'시험자재',spec:'D20',unit:'개',source:'시험 DB',code:'M01',category:'자재',id:'rate1',library:'db',labor:0,material:200,expense:0,other:0,total:200};
 const libs=[{id:'db',name:'시험 DB',items:[item],details:[]}];
 let project={title:'상수도 긴급보수공사',mappings:{},charges:[],lines:[{id:'one',name:item.name,spec:item.spec,unit:item.unit,group:'자재대',bucket:'direct',qty:2,status:'unmatched',factor:1}]};
 const messages=[];
 const ui=setupAutoLink({getProject:()=>project,getLibraries:()=>libs,toast:m=>messages.push(m),replaceProject:p=>project=p});
 ui.open();
 assert.equal(byId('autoLinkDialog').open,true);
 assert.match(byId('autoLinkCount').textContent,/미연결 1행/);
 assert.equal(byId('autoLinkApply').disabled,false);
 byId('autoLinkRepair').onclick();
 byId('autoLinkApply').onclick();
 assert.equal(project.lines[0].status,'confirmed',messages.join(' '));
 assert.equal(project.lines[0].qty,2);
 assert.equal(byId('autoLinkDialog').open,false);
 ui.review();
 assert.equal(byId('autoReviewDialog').open,true);
 byId('autoReviewUndo').onclick();
 assert.equal(project.lines[0].status,'unmatched');
 ui.open();
 assert.equal(byId('autoLinkApply').disabled,false);
 // 후보 갱신 실패 시 직전 검색의 단가가 적용되면 안 된다.
 libs[0].items=null;
 byId('autoLearningEnabled').onchange();
 assert.equal(byId('autoLinkRows').innerHTML,'');
 assert.equal(byId('autoLinkApply').disabled,true);
 assert.equal(byId('autoLinkRepair').disabled,true);
 assert.match(messages.at(-1),/연결 후보를 불러오지 못했습니다/);
 libs[0].items=[item];
 byId('autoLearningEnabled').onchange();
 assert.equal(byId('autoLinkApply').disabled,false);
 byId('autoLinkApply').onclick();
 project.lines[0].spec='D80';
 project.lines[0].qty=5;
 ui.open();
 assert.equal(byId('autoLinkRepair').disabled,false);
 byId('autoLinkRepair').onclick();
 assert.equal(project.lines[0].status,'unmatched');
 assert.equal(project.lines[0].rate,null);
 assert.equal(project.lines[0].spec,'D80');
 assert.equal(project.lines[0].qty,5);
 byId('autoLinkCancel').onclick();
 libs.length=0;
 ui.open();
 assert.equal(byId('autoLinkDialog').open,false);
 assert.match(messages.at(-1),/먼저 단가 DB/);
});
