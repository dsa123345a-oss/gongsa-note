import {nameNorm} from './match-similarity.js';
import {unitNorm} from './calc.js';

// Old forms use M as the first factor, even if the column is labelled 규격.
// Keep other specifications intact, including explicit thickness and type.
export function blockFactor(name,row,qty){
 if(!/^보도블록(?:철거|설치|철거및설치)$/.test(nameNorm(name)))return false;
 const n=row.index;
 const expr=String(qty?.formula||'').replace(/[\s$]/g,'').replace(/^=/,'').toUpperCase();
 const {M,P,Q}=row.cells;
 const factors=!expr&&/^[x×*]$/i.test(P?.value)&&/^H[1-9]\d*$/.test(M?.formula)&&Q?.formula==='N'+M.formula.slice(1);
 return qty?.ref==='AD'+n&&(expr==='M'+n+'*Q'+n||factors)&&
  Number.isFinite(row.cells.M?.value)&&Number.isFinite(row.cells.Q?.value)&&Number.isFinite(qty.value)&&
  Math.abs(row.cells.M.value*row.cells.Q.value-qty.value)<1e-8;
}

export function splitBlockWork(rows){
 const active=l=>!l.exclude&&l.qty!==0;
 const blocks=rows.filter(l=>active(l)&&/^보도블록(?:철거|설치|철거및설치|인력철거|설치소형)$/.test(nameNorm(l.name)));
 if(!blocks.length||blocks.some(l=>nameNorm(l.name)!=='보도블록철거및설치'||l.spec||l.dbReference||l.specError||
   l.quantityError||!(l.qty>0)||unitNorm(l.unit)!=='m2'))return rows;
 const [first,second]=blocks;
 const idx=rows.indexOf(first);
 if(blocks.length>1&&(blocks.length!==2||rows[idx+1]!==second||first.group!==second.group||first.qty!==second.qty))return rows;
 const part=(l,name)=>({...l,name,originalBlockName:l.name,note:[l.note,'보도블록 철거·설치 분리 · '+name].filter(Boolean).join(' / ')});
 const copy=rows.slice();
 copy.splice(idx,blocks.length,part(first,'보도블록 철거'),part(second||{...first,id:crypto.randomUUID()},'보도블록 설치'));
 return copy;
}
