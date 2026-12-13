import {synchronizeLinkedCosts,totals} from './calc.js';
import {inspectDesign,appendEvidenceIssues} from './design-audit.js';
import {outputReference,verifyOutput} from './output-check.js';
import {planAutoLinks,preferredLibrary} from './auto-link.js';
import {collectPrintEvidence} from './print-evidence.js';
import {printExcelSheets} from './print-excel.js';
import {printDocuments} from './est-print.js';

export function compareOutput(project,{pages,sheets,bundle,sections:selected},report){
 const ref=outputReference(synchronizeLinkedCosts(project),undefined,bundle.documents);
 ref.closing=bundle.expected?.closing;
 const sections=selected||['summary','estimate',...ref.evidence.map(d=>d.key)];
 verifyOutput(ref,{sheets,sections},report);
 verifyOutput(ref,{pages,sections},report);
 return {closingRows:(ref.closing||[]).filter(d=>sections.includes(d.key)).reduce((n,d)=>n+d.rows.length,0),evidenceRows:ref.evidence.filter(d=>sections.includes(d.key)).reduce((n,d)=>n+d.rows.length,0),rows:ref.estimate.length,costs:ref.summary.length,pages:pages.length,sheets:sheets.length,label:bundle.reviewLabel};
}

export function checkDesign(input,libraries=[],{output=true}={}){
 let result={issues:[],comparisons:[],checked:0,totals:null,output:null};
 function report(level,category,message,id=null,costId=null){result.issues.push({level,category,message,id,costId});}
 let p,t;
 try{
  p=synchronizeLinkedCosts(structuredClone(input));t=totals(p.lines,p.charges);result.totals=t;
 }catch(e){report('error','계산',e.message);return result;}
 let candidateWarning;
 const suggestions=new Map();
 if(t.missing&&libraries.length){
  try{
   for(const plan of planAutoLinks(p,libraries,'',preferredLibrary(p,libraries)))
    suggestions.set(plan.line.id,plan.recommended&&plan.rate?.resourcePricing?.ready!==false?'단가 자동 연결에서 확인할 후보가 있습니다.':plan.reason);
  }catch(e){candidateWarning=e.message;}
 }
 result=inspectDesign(p,t,suggestions);
 if(candidateWarning)report('review','단가 후보','후보 확인 불가 · '+candidateWarning);
 try{
  appendEvidenceIssues(collectPrintEvidence(p,libraries),report);
  if(output&&!t.warnings?.length&&result.checked){
   const rendered=printExcelSheets(p,libraries,{sections:Object.keys(printDocuments)});
   result.output=compareOutput(p,rendered,report);
   if(result.output.label&&!t.missing)report('review','출력',result.output.label);
  }
 }catch(e){report('error','산출근거·출력',e.message);}
 return result;
}
