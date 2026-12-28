// node test/i18n-check.js <path/to/index.html> [admin|site] — 4 種語言來回切換、逐頁掃描錯語言的字（網路全部攔截、假資料；需要 playwright；BROWSER=msedge 可用本機 Edge）。有錯語言的字或頁面錯誤就以 1 結束
const {chromium}=require('playwright');const fs=require('fs');
const TRAD=JSON.parse(fs.readFileSync(__dirname+'/i18n-trad.json','utf8'));
(async()=>{const [,,file,who='admin']=process.argv;const b=await chromium.launch(process.env.BROWSER?{channel:process.env.BROWSER}:{});
const p=await b.newPage({viewport:{width:1440,height:900}});
const errs=[];p.on('pageerror',e=>errs.push(e.message));p.on('dialog',d=>d.dismiss());
const now=Date.now(),iso=m=>new Date(now-m*60000).toISOString();
const SP=[{partno:'SF-BK-2001',scope:'SF',rev:'A',partname:'支架',material:'SECC',active:true,specs:[{item:'長度',nom:10,ut:0.1,lt:-0.1}]},
 {partno:'SF-HG-1001',scope:'SF',rev:'A',partname:'轉軸組 L',material:'SPCC',active:true,specs:[]},
 {partno:'SF-HG-1002',scope:'SF',rev:'B',partname:'轉軸組 R',material:'SPCC',active:false,deactivated_at:'2026-12-01',deactivated_by:'王',specs:[]}];
const PEND=[{pid:'PI-SF-0004',pdate:'2026-12-11',order_no:'SF-WO-261208',part_no:'SF-HG-1001',part_name:'左轉軸',model:'NB-14A',line:'SF-L2',process_code:'組裝',qty_prod:1500,created_at:iso(260),status:'pending'}];
const NCR=[{id:1,ncr_no:'NCR-SF-0013',partno:'SF-HG-1002',nc_type:'尺寸',severity:'major',created_at:iso(1440)}];
await p.route(/^https?:\/\//,r=>{const u=r.request().url();if(!/supabase\.co/.test(u))return r.abort();
  const first=!/offset=[1-9]/.test(u);
  return r.fulfill({status:200,contentType:'application/json',body:JSON.stringify(u.includes('qms_v_mhr_pending_insp')?PEND:u.includes('qms_ncr_records')&&first?NCR:/spec/.test(u)&&first?SP:[])})});
await p.addInitScript(([who,SP])=>{
 const t=new Date().toISOString();
 sessionStorage.setItem('qms_session',JSON.stringify(who==='site'?{userName:'王小明',userKey:'w@t',email:'w@t',site:'SH',role:'inspector',sso:true,token:'x',loginAt:t,firstLoginAt:t}:{userName:'蘇州品檢',isAdmin:true,sysAdmin:true,site:'__admin__',role:'admin',sso:true,token:'x',loginAt:t,firstLoginAt:t}));
 localStorage.setItem('qms_part_specs_v2',JSON.stringify(SP));
 localStorage.setItem('fai_record_SF-IQC-261214-0001',JSON.stringify({isRecord:true,formNo:'SF-IQC-261214-0001',site:'SF',process:'IQC',savedAt:t,header:{partno:'SF-BK-2001',partname:'支架',date:'2026-12-14',inspector:'王'},rows:[{no:'1',nom:'10',ut:'0.1',lt:'-0.1',s:['10.01','10.02','9.99']}]}));
},[who,SP]);
await p.goto(require('url').pathToFileURL(file).href);await p.waitForTimeout(1800);
const DATA=/支架|轉軸組|左轉軸|王小明|蘇州品檢|王|長度|組裝|沖壓|尺寸|外觀|信鋐|大永|馭科|華研|富鴻齊|冠華|富群|冠皇|鴻嘉駿|敬得|陸合|總公司|觀音|太倉|台中|蘇州|測試|台灣廠一|中山|台北|昆山|東莞|福州|福建|福清|重慶|蘇/g;
const NATIVE=new Set(['繁體','简体','Việt','ไทย','繁體中文','简体中文','Tiếng Việt','ภาษาไทย','TW 繁體中文','CN 简体中文','VN Tiếng Việt','TH ภาษาไทย']);
const scan=async(L,where)=>p.evaluate(([L,where,TRAD,DATA,NATIVE])=>{
  const re=new RegExp(DATA,'g');const out=[];const CJK=/[㐀-鿿]/,TH=/[฀-๿]/,VI=/[ăâđêôơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹĂÂĐÊÔƠƯ]/;
  const bad=s=>{const x=s.replace(re,'');
    if(L==='vi') return CJK.test(x)?'CJK':TH.test(x)?'Thai':'';
    if(L==='th') return CJK.test(x)?'CJK':VI.test(x)?'Viet':'';
    if(TH.test(x)) return 'Thai'; if(VI.test(x)) return 'Viet';
    if(L==='zh-CN'){ for(const ch of x) if(TRAD.includes(ch)) return 'Trad:'+ch; }
    return '';};
  const vis=el=>{ for(let e=el;e&&e!==document.body;e=e.parentElement){ const cs=getComputedStyle(e); if(cs.display==='none'||cs.visibility==='hidden') return false;} return el.getClientRects().length>0; };
  const idOf=el=>{let e=el;while(e&&!e.id)e=e.parentElement;return e?e.id:''};
  const add=(s,el,kind)=>{s=(s||'').replace(/\s+/g,' ').trim();if(!s||NATIVE.includes(s))return;const w=bad(s);if(w)out.push([where,kind+'#'+idOf(el),w,s.slice(0,90)])};
  const tw=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);let n;
  while(n=tw.nextNode()){const pe=n.parentElement;if(!pe||/^(SCRIPT|STYLE|TEXTAREA|OPTION)$/.test(pe.tagName)||!vis(pe))continue;add(n.nodeValue,pe,'text')}
  document.querySelectorAll('[placeholder]').forEach(el=>{if(vis(el))add(el.getAttribute('placeholder'),el,'ph')});
  document.querySelectorAll('select').forEach(el=>{if(vis(el))[...el.options].forEach(o=>add(o.text,el,'opt'))});
  document.querySelectorAll('[title]').forEach(el=>{if(vis(el))add(el.getAttribute('title'),el,'title')});
  document.querySelectorAll('button').forEach(el=>{if(!vis(el))return;const t=el.textContent.replace(/[\p{Extended_Pictographic}️\s]/gu,'');if(!t&&!el.querySelector('svg,img')&&/[\p{Extended_Pictographic}]/u.test(el.textContent)===false)out.push([where,'btn#'+idOf(el),'empty',el.outerHTML.slice(0,80)])});
  return out;},[L,where,TRAD,DATA.source,[...NATIVE]]);
const ev=async s=>{try{await p.evaluate(s)}catch(e){errs.push(s.slice(0,40)+': '+e.message)}await p.waitForTimeout(350)};
const found=new Map();
const rec=r=>r.forEach(x=>{const k=x[2]+'|'+x[3];if(!found.has(k))found.set(k,x)});
const SEQ=['th','zh-CN','vi','zh-TW','vi','th','zh-CN','zh-TW'];
const PROCS=['IQC','IPQC1','IPQC2','FQC','OQC'],TABS=['fai','hist','dash','mgr','std','log','sys','cpk'];
for(let i=0;i<SEQ.length;i++){const L=SEQ[i];
  // switch language while sitting on a page (the way users do it)
  await ev(`switchTabForce('${TABS[i%TABS.length]}')`);await ev(`setLang('${L}')`);
  rec(await scan(L,L+'@'+TABS[i%TABS.length]+'-after-switch'));
  for(const pr of (i<4?PROCS:['IPQC1','OQC'])){await ev(`setProcess('${pr}')`);
    await ev(`qsShowHome&&qsShowHome()`);rec(await scan(L,L+'@'+pr+'-home'));
    for(const tb of TABS){await ev(`switchTabForce('${tb}')`);rec(await scan(L,L+'@'+pr+'-'+tb));}
    await ev(`switchTabForce('fai');mhrBridgeRender&&mhrBridgeRender()`);rec(await scan(L,L+'@'+pr+'-fai2'));
    await ev(`try{mhrBridgeOpenList()}catch(e){}`);await p.waitForTimeout(300);rec(await scan(L,L+'@'+pr+'-mhrlist'));await ev(`document.getElementById('mhr-bridge-modal')&&document.getElementById('mhr-bridge-modal').remove()`);
  }
  await ev(`switchTabForce('mgr');renderPnList()`);rec(await scan(L,L+'@mgr-list'));
  await ev(`const b=document.querySelector('#pn-tbody button');b&&b.click()`);rec(await scan(L,L+'@mgr-edit'));
  await ev(`switchTabForce('hist');runHistQuery&&runHistQuery();const c=document.querySelector('#hist-tbody td');c&&c.click()`);rec(await scan(L,L+'@hist-expand'));
  await ev(`const s=document.getElementById('hsw-ncr');s&&s.click()`);rec(await scan(L,L+'@ncr'));
  await ev(`const s=document.getElementById('hsw-fai');s&&s.click()`);
  await ev(`qsToggleMenu()`);rec(await scan(L,L+'@avatar-menu'));await ev(`qsCloseMenu()`);
  for(const m of ['chg-pwd-modal','scope-modal','barcode-modal']){await ev(`const m=document.getElementById('${m}');if(m){m.dataset.d=m.style.display;m.style.display='flex'}`);rec(await scan(L,L+'@'+m));await ev(`const m=document.getElementById('${m}');if(m)m.style.display='none'`);}
}
// login screen
await ev(`document.getElementById('main-page').style.display='none';document.getElementById('login-screen').style.display=''`);
for(const L of ['th','vi','zh-CN']){await ev(`setLang('${L}')`);rec(await scan(L,L+'@login'));}
const rows=[...found.values()].sort((a,b)=>a[3].localeCompare(b[3]));
rows.forEach(x=>console.log(x.join(' | ')));
console.log('TOTAL',rows.length,'page errors:',errs.length,errs.slice(0,5).join(' || '));
await b.close();process.exit(rows.length||errs.length?1:0);})().catch(e=>{console.log('CRASH',e.stack);process.exit(1)});
