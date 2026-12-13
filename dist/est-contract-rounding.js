// EST originals keep the lower integer profit and assign the missing won to VAT
// when the 10% inverse total lies in the integer truncation gap (17 source files).
export function standardInverseVat(charges){
 const vat=charges.at(-1);
 return charges.filter(c=>c.key==='vat').length===1&&vat?.key==='vat'&&vat.base==='contractBeforeVat'&&vat.rate===10&&!vat.formula&&!vat.link;
}
export function makeEstVatRounding(charges,t,profit,target){
 const vat=t.charges.at(-1);
 if(standardInverseVat(charges)&&target-t.contract===1&&vat.baseValue+vat.amount===t.contract)return {base:vat.baseValue,profit,vat:vat.amount+1};
}
export function estVatRoundingDelta(charges,charge,base,ordinary){
 const profit=charges.find(c=>c.key==='profit'),a=profit?.adjustment,r=a?.vatRounding;
 return !!r&&charge===charges.at(-1)&&standardInverseVat(charges)&&profit.base==='fixed'&&!profit.formula&&r.profit===profit.fixed&&r.base===base&&r.vat===ordinary+1&&a.target===base+r.vat?1:0;
}

// An imported VAT adjustment is valid only for the original taxable base.
// Explicit user amounts and non-standard tax rates do not use this marker.
export function releaseEstVat(c,base){
 if(c?.key!=='vat'||!Number.isSafeInteger(c.estVatBase)||c.estVatBase===base||
    c.base!=='fixed'||c.formula||c.rate!==10||c.fixed!==c.estSource?.amount)return c;
 const next={...c,base:'contractBeforeVat'};
 delete next.fixed;delete next.estVatBase;
 return next;
}
