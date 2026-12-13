import {memoizeText} from './text-cache.js';
import {norm,unitNorm} from './calc.js';
export const nameNorm=memoizeText(value=>norm(value).replace(/소프트(?:실)?(?:제수|지수)(?:밸브|변)/g,'소프트제수밸브').replace(/계량기보호함/g,'계량기보호통')
 .replace(/보도(?:용)?블[럭록]/g,'보도블록').replace(/xl정티/g,'xl삼방티').replace(/관로모래부설/g,'모래부설')
 .replace(/pe(?:관)?접합(?:및)?부설/g,'pe관접합및부설').replace(/이탈방지압륜kp부속/g,'이탈방지압륜')
 .replace(/^앵글밸브(?:10kg\/cm2)?자재포함$/,'앵글밸브교체').replace(/아스팔트(?=소운반)/g,'아스콘')
 .replace(/^sts(?:관)?(?:접합및부설|부설및접합)$/,'sts관접합및부설').replace(/^pe관부설및접합$/,'pe관접합및부설')
 .replace(/^계량기철거철거및설치$/,'계량기철거및설치').replace(/^pe플랜지소켓$/,'pe소켓플랜지').replace(/^새들붙이분수전pe관용$/,'새들붙이분수전pe용')
 .replace(/^위험표지판/,'위험표시판').replace(/^소형(?:갑압변|감압밸브)설치$/,'소형감압변설치')
 .replace(/^frp보호통$/,'frp제수밸브보호통').replace(/^sts엘보$/,'sts엘보나사식')
 .replace(/^교통안전시설철거및설치$/,'교통안전시설설치및철거'));
// Locality suffixes are labels, not different haul destinations. Keep this
// separate from arbitrary Korean words such as 표면 or 단면.
const localAliases={금강송면:'금강송',후포면:'후포',온정면:'온정',평해읍:'평해',울진읍:'울진',죽변면:'죽변',기성면:'기성',근남면:'근남',매화면:'매화',북면:'북면'};
const fullLocalNames=Object.keys(localAliases).join('|'),shortLocalNames=[...new Set(Object.values(localAliases))].join('|');
const localityPattern=new RegExp(fullLocalNames,'g');
export const locationTextNorm=memoizeText(value=>value.normalize('NFKC').replace(localityPattern,v=>localAliases[v]));
// Normalize notation, not the stored specification or the material identity.
export const specNorm=memoizeText(value=>locationTextNorm(value).toLowerCase().replace(/\s+/g,'').replace(/[×*✕]/g,'x').replace(/ton/g,'톤').replace(/[↔⇔→⇒]|<[-=]>|[-=]>/g,'↔').replace(/(dn|d|[φø∅])=/g,'$1')
 .replace(/(^|[=(/,x·;\-])(?:dn|d|s(?=\d+(?:\.\d+)?su)|[φø∅])?(\d+(?:\.\d+)?)(?:su|a|mm)?(?=$|[)/,x·;\-])/g,(_,prefix,size)=>prefix+'d'+Number(size)));
// This default applies only to these four loads. Never infer a truck when
// the input names a carrier, a capacity or any other transport condition.
export function haulDefault(line){
 return /^(?:레미콘|아스콘|모래|보조기층)소운반$/.test(nameNorm(line.name))&&!norm(line.spec)&&!line.specError;
}
// Old worksheets sometimes put excavator capacity in the name cell.
export function matchInput(line){
 if(haulDefault(line))return {...line,spec:'덤프2.5톤'};
 const truck=String(line.name||'').normalize('NFKC').match(/^(.+소운반)\s*\(?\s*((?:덤프(?:트럭)?\s*)?\d+(?:\.\d+)?\s*(?:t(?:on)?|톤))\s*\)?$/i);
 if(truck&&!norm(line.spec))return {...line,name:truck[1],spec:truck[2]};
 const m=String(line.name||'').normalize('NFKC').replace(/\s+/g,'').match(/^(터파기|되메우기(?:및다짐)?)\(?(\d+(?:\.\d+)?)m3\)?$/i);
 if(!m)return line;
 const spec=String(line.spec||'');
 const manual=/^인력(?:\(?100%\)?)?$/.test(spec.replace(/\s+/g,''));
 return {...line,name:m[1],spec:manual||/\d+(?:\.\d+)?\s*m3/i.test(spec.normalize('NFKC'))?spec:'백호('+m[2]+'㎥) '+spec};
}
export const pipeWork=row=>/관|파이프|밸브|제수변|수도미터|계량기|소켓|엘보|티이|티관|삼방티|이경티|정티|플러그|부싱|레듀샤|레듀서|니플|플랜지|압륜|새들|분수전|나사식접합|부단수천공/.test(nameNorm(row.name));
export function equivalentPipeDiameter(a,b){
 const x=specNorm(a),y=specNorm(b),alias=s=>s.replace(/d(?:13|15|16)(?=$|[)/,x·;\-])/g,'d15');
 return x!==y&&/d(?:13|15|16)(?=$|[)/,x·;\-])/.test(x)&&alias(x)===alias(y);
}
const textGrams=memoizeText(s=>new Set(Array.from({length:Math.max(0,s.length-1)},(_,i)=>s.slice(i,i+2))),4096);
export function textSimilarity(a,b){
 if(!a||!b)return 0;if(a===b)return 1;
 if(/^[가-힣]$/.test(a)||/^[가-힣]$/.test(b))return 0;
 const x=textGrams(a),y=textGrams(b);let hit=0;for(const g of x)if(y.has(g))hit++;
 return Math.max(2*hit/(x.size+y.size||1),a.includes(b)||b.includes(a)?0.76:0);
}
export function specNumbers(value){return (String(value??'').normalize('NFKC').replace(/m\^?[23]/gi,' ').match(/\d+(?:\.\d+)?/g)||[]).map(Number).sort((a,b)=>a-b);}
export function compareSpecs(a,b,{diameterAliases=false}={}){
 // Reducers in the added DB may cover a range, e.g. 40×(16~32).
 // Match each port in order; a range is not a third port or a reversible pair.
 const ports=s=>{
  const t=String(s??'').normalize('NFKC').toLowerCase().replace(/\s+/g,'').replace(/[×*✕]/g,'x')
    .replace(/(?:dn|d|s|[φø∅])=?(?=\d)/g,'').replace(/(\d)(?:su|mm|a)(?=$|[)x~〜-])/g,'$1');
  if(/^\(?\d+(?:[~〜]\d+)?\)?$/.test(t))return [t.match(/\d+/g).map(Number)];
  if(!/^\d+(?:\.\d+)?(?:x\(?\d+(?:\.\d+)?(?:[~～〜-]\d+(?:\.\d+)?)?\)?)+$/.test(t))return null;
  return t.split('x').map(p=>(p.match(/\d+(?:\.\d+)?/g)||[]).map(Number));
 };
 const ap=ports(a),bp=ports(b),ranged=diameterAliases&&ap&&bp&&ap.length===bp.length&&[...ap,...bp].some(p=>p.length===2);
 const rangeMatch=!!ranged&&ap.every((p,i)=>{const q=bp[i],alias=n=>[13,15,16].includes(n)?16:n;
  if(p.length===1&&q.length===1)return alias(p[0])===alias(q[0]);
  if(p.length===1)return alias(p[0])>=alias(q[0])&&alias(p[0])<=alias(q[1]);
  if(q.length===1)return false; // An unspecified source interval cannot choose one particular size.
  return p[0]===q[0]&&p[1]===q[1];});
 if(rangeMatch)return {text:1,numeric:1,mismatch:false,rangeMatch:true,equivalentDiameter:false,missingNumbers:false,score:63};
 const ordered=s=>(String(s??'').normalize('NFKC').replace(/m\^?[23]/gi,' ').match(/\d+(?:\.\d+)?/g)||[]).map(Number);
 // Reducers and tee ports are ordered dimensions, unlike an unordered list of numbers.
 const dimensions=diameterAliases||[a,b].every(s=>/\d[^\d]*x(?:d)?\d/i.test(specNorm(s)));
 const x=dimensions?ordered(a):specNumbers(a),y=dimensions?ordered(b):specNumbers(b),equivalent=diameterAliases&&equivalentPipeDiameter(a,b),text=equivalent?1:textSimilarity(specNorm(a),specNorm(b));
 const mismatch=!!(x.length&&y.length&&JSON.stringify(x)!==JSON.stringify(y));
 let numeric=0;
 if(x.length&&y.length){const a=dimensions?x:[...new Set(x)],b=dimensions?y:[...new Set(y)],n=Math.max(a.length,b.length);numeric=a.reduce((sum,v,i)=>sum+(i<b.length?1-Math.abs(v-b[i])/Math.max(Math.abs(v),Math.abs(b[i]),1):0),0)/n;}
 return {text,numeric,mismatch:equivalent?false:mismatch,equivalentDiameter:equivalent,missingNumbers:!!x.length&&!y.length,score:equivalent?62:20*text+35*numeric+(x.length&&y.length&&!mismatch?15:0)-(x.length&&!y.length?12:0)};
}
export function compatibleUnits(line,item){
 const a=unitNorm(line.unit).replace(/당$/,''),b=unitNorm(item.unit).replace(/당$/,'');if(!a||!b||a===b)return true;
 const counts=new Set(['개','개당','ea','개소','개소당']);
 if(counts.has(a)&&counts.has(b))return true;
 // Meter sets in the supplied DB are sold as 조; do not generalize this to other sets.
 return [/수도미터/,/계량기보호통/,/이탈방지압륜/].some(re=>re.test(nameNorm(line.name))&&re.test(nameNorm(item.name)))&&[a,b].every(v=>counts.has(v)||v==='조');
}
function materials(row){
 const s=(String(row.name||'')+' '+String(row.spec||'')).normalize('NFKC').toLowerCase().replace(/([a-z])\s*[.]\s*(?=[a-z])/g,'$1'),found=new Set();
 for(const m of s.matchAll(/(?:^|[^a-z])(cpvc|pvc|sts|sus|pfp|hdpe|ldpe|pe|xl|pb|pp|pm|kp|thp|hi[ .-]?vp)(?=$|[^a-z])/g))found.add(/^hi/.test(m[1])?'hivp':({sus:'sts',hdpe:'pe',ldpe:'pe'})[m[1]]||m[1]);
 if(/(?:^|[^a-z])(?:s\s*t\s*s|s\s*u\s*s)(?:$|[^a-z])/.test(s))found.add('sts');
 if(/(?:^|[^a-z])p\s+e(?:$|[^a-z])/.test(s))found.add('pe');
 if(/스테인리스|스테인레스|스텐/.test(s))found.add('sts');
 if(/폴리에틸렌/.test(s))found.add('pe');
 if(/염화비닐/.test(s))found.add('pvc');
 if(/주철|덕타일/.test(s)&&!found.has('kp'))found.add('주철');
 if(/강관/.test(s)&&!found.has('sts'))found.add('강관');
 if(/아스팔트|아스콘/.test(s))found.add('아스팔트');
 if(/콘크리트/.test(s))found.add('콘크리트');
 if(/보조기층/.test(s))found.add('보조기층');
 return found;
}
export function transportRoute(value){
 const s=String(value||'').normalize('NFKC').replace(/\s+/g,'').replace(/<[-=]>|[-=]>/g,'↔');
 return s.match(/([가-힣]+)[↔⇔→⇒]([가-힣]+)/)?.slice(1).map(locationTextNorm)||null;
}
export const wasteWork=row=>/폐기물.*(?:처리|운반)|^폐(?:콘크리트|아스콘|아스팔트)(?:처리비?)?$/.test(nameNorm(row.name));
export function wasteMatchIssue(line){
 if(!wasteWork(line))return '';
 if(line.specError)return '폐기물 규격 수식 미계산';
 if(!materials(line).size)return '폐기물 재질 미확정';
 const place=wasteLocation(line);
 if(place.ambiguous)return '폐기물 운반 지역이 여러 곳으로 표시됨';
 if(!place.origin)return '폐기물 운반 지역 미확정';
 return '';
}
function wasteLocation(line){
 const routes=[transportRoute(line.spec),transportRoute(line.name)].filter(Boolean),uniqueRoutes=new Set(routes.map(r=>r.join('|')));
 if(uniqueRoutes.size>1)return {origin:'',ambiguous:true};
 if(routes.length)return {origin:routes[0][0]==='북'?'':routes[0][0],ambiguous:false};
 // Resolve each evidence level as a whole: two places in one section must not
 // silently select the first. A project title is supplied only for a single site.
 for(const texts of [[line.spec,line.name],[line.location,line.group,String(line.sourceFile||'').split(/[\\/]/).at(-1),...(line.wasteContext?.section||[])],line.wasteContext?.project||[]]){
  const places=new Set();
  for(const value of texts){
   const text=String(value||'').normalize('NFKC'),remaining=text.replace(new RegExp(fullLocalNames,'g'),v=>{places.add(localAliases[v]);return ' ';});
   for(const m of remaining.matchAll(new RegExp('(?:^|[^가-힣])('+shortLocalNames+')(?=$|[^가-힣])','g')))places.add(m[1]);
  }
  if(places.size)return {origin:places.size===1?[...places][0]:'',ambiguous:places.size>1};
 }
 return {origin:'',ambiguous:false};
}
const wasteOrigin=line=>wasteLocation(line).origin;
// A common "소운반" suffix must never make different loads interchangeable.
// Units on quantity sheets are not authoritative; identify load and method instead.
function shortHaul(row){
 const name=nameNorm(row.name),text=name+' '+nameNorm(row.spec);
 if(!name.includes('소운반'))return null;
 const subjects=['보조기층','레미콘','아스콘','모래','시멘트','자갈','깬잡석','뒷채움석','철근','용접철망','보도블록','전석','수로관','콘크리트'];
 const subject=subjects.filter(s=>text.includes(s)).join('|');
 const method=/덤프|트럭/.test(text)?'덤프':/굴삭|굴착|백호/.test(text)?'굴삭기':/경운기/.test(text)?'경운기':/인력|리어카|지게|손수레/.test(text)?'인력':'';
 const carrier=/리어카|손수레/.test(text)?'리어카':/지게/.test(text)?'지게':'';
 return {subject,method,carrier,waste:/폐기물/.test(text),name};
}
export function incompatibleWorkReason(line,item){
 const a=nameNorm(line.name),b=nameNorm(item.name),am=materials(line),bm=materials(item);
 // These exclusions also apply to learned choices, explicit references and old automatic links.
 const la=a+' '+nameNorm(line.spec),lb=b+' '+nameNorm(item.spec);
 const housing=s=>/계량기|수도미터/.test(s)?'meter':/제수(?:밸브|변)/.test(s)?'valve':'';
 if(/^(?:레미콘|아스콘|혼합골재)$/.test(a)&&/타설|부설|포설|운반/.test(b))return '자재와 시공 구분';
 if(/보호통/.test(a+b)&&housing(a)&&housing(b)&&housing(a)!==housing(b))return '계량기와 제수밸브 보호통 구분';
 if(/보호통/.test(a)!==/보호통/.test(b))return '보호통과 본체는 별도 품목';
 if(/합플랜지/.test(a)!==/합플랜지/.test(b)&&!/접합플랜지/.test(a+b))return '합플랜지와 다른 부속 구분';
 const tee=s=>/플랜지(?:소켓)?(?:티|t)|(?:티|t)형관/.test(s);
 if(/플랜지/.test(a)&&/플랜지/.test(b)&&tee(a)!==tee(b))return '플랜지 티와 다른 부속 구분';
 if(/kp/.test(a)&&/접합|부설/.test(a)&&/이탈방지압륜/.test(la)!==/이탈방지압륜/.test(lb))return 'KP 이탈방지압륜 가산 여부가 다름';
 if(/고무패킹/.test(a)!==/고무패킹/.test(b))return '패킹과 접합 작업 구분';
 if(/부단수/.test(a+b)&&/천공/.test(a)!==/천공/.test(b))return '부단수 부설과 천공 분기 구분';
 const joint=s=>/나사식|나사형|나사접합/.test(s)?'나사':/프레스|압착식/.test(s)?'프레스':/플[랜렌]지|후렌지/.test(s)?'플랜지':/용접식/.test(s)?'용접':/hidr/.test(s)?'hi-dr':'';
 const j1=joint(la),j2=joint(lb);
 if(j1&&j2&&j1!==j2||j1&&!j2&&/밸브|제수변|엘보|소켓/.test(a)&&!(j1==='플랜지'&&/제수변부설및접합/.test(b)))return '접합 방식이 다름';
 if(/타설/.test(a)!==/타설/.test(b))return '타설 작업과 자재 구분';
 if(/부설|포설/.test(a)&&/운반/.test(b)&&!/운반/.test(a))return '부설과 운반 작업 구분';
 const degrees=row=>(row.name+' '+(row.spec||'')).normalize('NFKC').match(/(11\.25|22\.5|30|45|60|90)\s*(?:도|°|˚|̊)/)?.[1];
 if(/엘보|곡관/.test(a+b)&&degrees(line)&&degrees(line)!==degrees(item))return '곡관 각도가 다름';
 if(/수수료|부담금|할증/.test(a+b)&&a!==b)return '수수료·부담금·할증 종류 확인 필요';
 if(/^(?:sts|pe|pvc|kp|thp|hivp)/.test(a)&&am.size&&!bm.size&&/접합|부설|소켓|파이프|플랜지|직관/.test(a))return '대상 관종 확인 필요';
 if(wasteWork(line)!==wasteWork(item))return '폐기물 처리·운반과 다른 품목은 별도';
 const angleWork=/^앵글밸브(?:10kg\/cm2)?(?:교체|자재포함)?$/.test(a)&&(!/자재|재료/.test(line.group||'')||/교체|자재포함/.test(a));
 if(angleWork&&!(b==='앵글밸브교체'&&(item.category==='일위대가'||String(item.code||'').startsWith('U'))&&item.labor>0&&item.material>0))return '앵글밸브는 작업비·자재비를 포함한 교체 일위 적용';
 const ah=shortHaul(line),bh=shortHaul(item);
 if(!!ah!==!!bh)return '소운반과 다른 작업은 별도 품목';
 if(ah&&bh){
  if(ah.method&&!bh.method)return '소운반 방식 미확인';
  if(ah.waste!==bh.waste||ah.subject!==bh.subject||!ah.subject&&ah.name!==bh.name)return '소운반 대상 자재가 다름';
  if(ah.method&&bh.method&&ah.method!==bh.method||ah.carrier&&bh.carrier&&ah.carrier!==bh.carrier)return '소운반 방식이 다름';
 }
 if(am.size&&bm.size&&(am.size!==bm.size||[...am].some(m=>!bm.has(m))))return '재질이 다름';
 // The joint method and fitting shape are not interchangeable at the same bore.
 if(/소켓/.test(a)&&/소켓/.test(b)&&/플[랜렌]지/.test(a)!==/플[랜렌]지/.test(b))return '플랜지소켓과 일반 소켓 구분 필요';
 const cover=s=>/뚜껑|덮개|커버/.test(s);
 // Waterworks workflow: the user confirmed that an abbreviated backfill
 // quantity always includes compaction. Do not learn a backfill-only target.
 if(a.startsWith('되메우기')&&!a.includes('다짐')&&b.startsWith('되메우기')&&!b.includes('다짐'))return '되메우기는 다짐 포함 항목으로 적용';
 if(/소켓/.test(a)&&/소켓/.test(b)&&/이경/.test(a)!==/이경/.test(b))return '이경과 일반 소켓은 별도 품목';
 const flange=s=>/마개플랜지|블라인드플랜지/.test(s)?'마개':/합플랜지/.test(s)?'합':/소켓플랜지/.test(s)?'소켓':/플랜지관/.test(s)?'관':'';
 if(flange(a)&&flange(b)&&flange(a)!==flange(b))return '플랜지의 용도가 다름';
 if(/편락관|레듀샤|레듀서/.test(a)&&/곡관/.test(b)||/곡관/.test(a)&&/편락관|레듀샤|레듀서/.test(b))return '이경관과 곡관은 별도 부속';
 const compactor=s=>/콤팩터|콤펙터|컴팩터|컴펙터/.test(s);
 if(compactor(a+' '+nameNorm(line.spec))&&!compactor(b+' '+nameNorm(item.spec)))return '지정된 다짐 장비가 다름';
 if(/교통안전시설/.test(a)&&/교통안전시설/.test(b)){
  const facility=s=>/휀스|펜스|방호울타리/.test(s)?'휀스':/칼라콘|컬러콘|라바콘/.test(s)?'콘':'';
  const x=facility(nameNorm(line.spec)),y=facility(nameNorm(item.spec));if(x&&x!==y)return '안전시설의 종류가 다름';
 }
 if(cover(a)!==cover(b))return '본체와 뚜껑·덮개는 별도 품목';
 for(const part of ['니플','부싱'])if(a.includes(part)!==b.includes(part))return '배관 부속의 종류가 다름';
 if(a.includes('소켓')!==b.includes('소켓'))return '소켓과 다른 부속은 별도 품목';
 if(a.includes('소켓')&&b.includes('소켓')){for(const part of ['밸브','새들'])if(a.includes(part)!==b.includes(part))return '소켓의 연결 용도가 다름';}
 if(a.includes('밸브')&&b.includes('밸브')&&((/볼밸브/.test(a)&&/제수밸브/.test(b))||(/제수밸브/.test(a)&&/볼밸브/.test(b))))return '밸브 종류가 다름';
 if(/보도블록/.test(a)&&/보도블록/.test(b)&&/재설치/.test(a)!==/재설치/.test(b))return '신설과 재설치는 별도 작업';
 if(/xl삼방티/.test(a)&&/xl암티/.test(b)||/xl암티/.test(a)&&/xl삼방티/.test(b))return '티의 연결 용도가 다름';
 const machine=s=>/백호|굴삭|굴착기/.test(s||''),manual=s=>/인력/.test(s||'')&&!machine(s);
 if(machine(line.spec)&&manual(item.spec)||manual(line.spec)&&machine(item.spec))return '인력과 기계 시공 방식이 다름';
 const ar=transportRoute(line.spec)||(wasteWork(line)?transportRoute(line.name):null),br=transportRoute(item.spec)||(wasteWork(item)?transportRoute(item.name):null);if(ar&&br&&ar.join('|')!==br.join('|'))return '운반 구간이 다름';
 if(wasteWork(line)&&wasteWork(item)){
  if(wasteLocation(line).ambiguous||wasteLocation(item).ambiguous)return '폐기물 운반 지역이 여러 곳으로 표시됨';
  const origin=wasteOrigin(line),destinationOrigin=wasteOrigin(item);if(origin&&destinationOrigin&&origin!==destinationOrigin)return '폐기물 운반 지역이 다름';
  if(origin&&!destinationOrigin||ar&&!br)return '폐기물 운반 구간 확인 필요';
 }
 for(const action of ['깨기','철거','절단'])if(a.includes(action)!==b.includes(action))return '작업 종류가 다름';
 const materialOnly=item.category==='자재'||item.category==='내역단가'&&item.material>0&&!item.labor&&!item.expense&&!/설치|접합|부설|포설|교체/.test(b);
 if(item.category==='자재'&&a==='고무패킹플랜지접합'&&a===b&&/자재|재료/.test(line.group||''))
  return /^d[1-9]\d*$/.test(specNorm(line.spec))&&specNorm(line.spec)===specNorm(item.spec)&&compatibleUnits(line,item)?'':'고무패킹 구경·단위 확인 필요';
 if(materialOnly&&a===b&&/^(?:kp|플랜지)접합부속$/.test(a))return /이탈/.test(la)!==/이탈/.test(lb)?'이탈방지 여부 확인 필요':'';
 if(materialOnly&&(/설치|접합|부설|포설|교체|철거|깨기|절단/.test(a)||/(?:보수|청소)(?:비)?$/.test(a)))return '시공과 자재는 별도 품목';
 const materialRow=/자재|재료/.test(line.group||'')||line.bucket==='government';
 if(materialRow&&!/설치|접합|부설|포설/.test(a)&&/설치|접합|부설|포설|교체/.test(b))return '자재와 시공은 별도 품목';
 return '';
}
export function compatibleWork(line,item){
 return !incompatibleWorkReason(line,item);
}

// A single diameter for a valve socket can describe both ends only when
// both DB ports have that same nominal diameter.
export function automaticSpecComparison(line,item){
 const options={diameterAliases:pipeWork(line)&&pipeWork(item)};
 if(haulDefault(line))return compareSpecs('덤프2.5톤',item.spec,options);
 const from=specNorm(line.spec),to=specNorm(item.spec);
 if(nameNorm(line.name)==='제수변철개설치'&&nameNorm(item.name)==='제수변철개설치'&&/^d\d+$/.test(from)&&/^d\d+\(\d+단철개\)$/.test(to))return compareSpecs(from,to.split('(')[0]);
 // The 13/15/16 convention applies to a single STS nominal diameter,
 // never to pressure, thickness, length, or both ends of a reducer.
 if(/^sts(?:이형관접합|관접합및부설|소켓)$/.test(nameNorm(line.name))&&nameNorm(line.name)===nameNorm(item.name)
   &&/^d(?:13|15|16)$/.test(from)&&/^d(?:13|15|16)(?:\/|\()hi-?dr(?:조인트)?\)?$/.test(to)){
  return compareSpecs(from,to.split(/[/(]/)[0],options);
 }
 if(nameNorm(line.name)==='sts보호필름'&&nameNorm(item.name)==='sts보호필름')return compareSpecs(from,to.replace(/(\d)-d/,'$1~d'),{diameterAliases:true});
 if(/^(?:터파기|되메우기)/.test(nameNorm(line.name))&&/^인력\(?100%\)?$/.test(from)&&/^(?:보통토사\/)?인력$/.test(to))return compareSpecs('인력','인력');
 if(/밸브소켓/.test(nameNorm(line.name))&&/밸브소켓/.test(nameNorm(item.name))&&
    /^d\d+(?:\.\d+)?$/.test(from)&&/^d\d+(?:\.\d+)?xd\d+(?:\.\d+)?$/.test(to)){
  return compareSpecs(from+'x'+from,to,options);
 }
 return compareSpecs(line.spec,item.spec,options);
}

export function automaticSpecIssue(line,item,comparison=automaticSpecComparison(line,item)){
 if(haulDefault(line)&&(!/덤프/.test(nameNorm(item.spec))||!/^덤프(?:트럭)?2\.5톤$/.test(specNorm(item.spec))))return '소운반 기본 덤프 2.5톤과 다름';
 if(line.specError)return '규격 수식 미계산 · 직접 확인 필요';
 if([unitNorm(line.unit),unitNorm(item.unit)].map(u=>u.replace(/당$/,'')).sort().join('/')==='m/본')return '길이와 본수 환산 필요 · 직접 연결 필요';
 if(comparison.mismatch)return '규격 수치 다름 · 직접 연결 필요';
 if(comparison.missingNumbers)return 'DB 규격 수치 없음 · 직접 연결 필요';
 // Quantity sheets sometimes carry a leftover unit from another row. Use
 // the DB unit when the product is identified independently of that unit.
 const identified=nameNorm(line.name)===nameNorm(item.name)&&
  (specNorm(line.spec)===specNorm(item.spec)||comparison.numeric===1||wasteWork(line)||!!shortHaul(line));
 if(!identified&&!compatibleUnits(line,item))return '수량 단위 호환 확인 필요 · 직접 연결 필요';
 return '';
}

export function automaticRateMismatch(line,item){
 line=matchInput(line);
 return incompatibleWorkReason(line,item)||automaticSpecIssue(line,item);
}
