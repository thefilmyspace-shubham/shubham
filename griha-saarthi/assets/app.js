/* =========================================================
   Griha Saarthi — shared script
   CONFIG: fill in your real business details here
   ========================================================= */
const CONFIG = {
  whatsapp: "",                         // e.g. "919876543210" (country code, no +)
  phone: "+91 XXXXX XXXXX",
  email: "hello@grihasaarthi.in",
  hours: "Support, 9 AM – 9 PM",
  legalName: "[Registered company name]",
  cin: "",                              // CIN, once the company is registered
  address: "[Registered office address]",
  social: { instagram: "", youtube: "", linkedin: "" }
};

/* ---------- loan products (rates are indicative) ---------- */
const LOANS = {
  home:     {name:"Home Loan", short:"Buy, build or renovate", desc:"For buying a ready or under-construction home, building on your plot or renovating.", rate:8.5, maxTen:30, min:500000, max:250000000, prop:true,
             purposes:["Buying a ready property","Under-construction property","Self-construction","Plot purchase","Plot + construction","Home renovation"]},
  bt:       {name:"Balance Transfer", short:"Move to a lower rate", desc:"Shift your existing home loan to a lender with a lower rate, with an optional top-up.", rate:8.4, maxTen:30, min:500000, max:250000000, prop:true,
             purposes:["Lower interest rate","Balance transfer + top-up"]},
  lap:      {name:"Loan Against Property", short:"Unlock your property's value", desc:"Borrow against a residential or commercial property you own.", rate:9.75, maxTen:20, min:500000, max:250000000, prop:true,
             purposes:["Business expansion","Working capital","Education","Wedding","Debt consolidation","Medical or other"]},
  personal: {name:"Personal Loan", short:"For what matters now", desc:"Unsecured funds for any personal need, with quick disbursal.", rate:11.5, maxTen:5, min:50000, max:4000000, prop:false,
             purposes:["Medical","Wedding","Travel","Home improvement","Debt consolidation","Other"]},
  business: {name:"Business Loan", short:"Fund growth and cash flow", desc:"Working capital, machinery or expansion for your business.", rate:14, maxTen:5, min:100000, max:50000000, prop:false,
             purposes:["Working capital","Business expansion","Machinery purchase","Inventory","Other"]},
  auto:     {name:"Auto Loan", short:"Drive home your next car", desc:"New or used car finance with flexible tenure.", rate:9.25, maxTen:7, min:100000, max:20000000, prop:false,
             purposes:["New car","Used car","Commercial vehicle","Two-wheeler"]}
};

const ILL = {
  home:`<svg width="78" height="70" viewBox="0 0 78 70"><path d="M8 34 39 8l31 26" fill="#f29b30"/><path d="M14 32h50v34H14z" fill="#fff"/><path d="M33 66V46h12v20" fill="#3b6fe0"/><path d="M20 40h9v8h-9zM49 40h9v8h-9z" fill="#cfdcf6"/><path d="M8 34 39 8l31 26" fill="none" stroke="#d97f14" stroke-width="4" stroke-linejoin="round"/></svg>`,
  bt:`<svg width="74" height="64" viewBox="0 0 74 64"><circle cx="24" cy="32" r="20" fill="#fff"/><circle cx="50" cy="32" r="20" fill="#f29b30" opacity=".95"/><path d="M14 26h26l-6-6M60 38H34l6 6" fill="none" stroke="#16397f" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  lap:`<svg width="74" height="76" viewBox="0 0 74 76"><rect x="8" y="10" width="34" height="62" rx="4" fill="#2fc28b"/><g fill="#fff"><rect x="15" y="18" width="7" height="7" rx="1.5"/><rect x="28" y="18" width="7" height="7" rx="1.5"/><rect x="15" y="31" width="7" height="7" rx="1.5"/><rect x="28" y="31" width="7" height="7" rx="1.5"/><rect x="15" y="44" width="7" height="7" rx="1.5"/><rect x="28" y="44" width="7" height="7" rx="1.5"/></g><rect x="44" y="34" width="24" height="38" rx="4" fill="#cfeee0"/><circle cx="56" cy="22" r="10" fill="#f29b30"/><text x="56" y="27" font-size="13" font-weight="700" text-anchor="middle" fill="#fff" font-family="sans-serif">₹</text></svg>`,
  personal:`<svg width="70" height="72" viewBox="0 0 70 72"><circle cx="30" cy="20" r="13" fill="#b79cff"/><path d="M6 70c2-18 12-28 24-28s22 10 24 28z" fill="#fff"/><circle cx="52" cy="52" r="14" fill="#7c4dff" stroke="#fff" stroke-width="3"/><text x="52" y="58" font-size="16" font-weight="700" text-anchor="middle" fill="#fff" font-family="sans-serif">₹</text></svg>`,
  business:`<svg width="76" height="66" viewBox="0 0 76 66"><path d="M28 14V8h20v6" fill="none" stroke="#f2c230" stroke-width="5"/><rect x="6" y="14" width="64" height="48" rx="8" fill="#f7c533"/><rect x="6" y="14" width="64" height="20" rx="8" fill="#f2b51f"/><rect x="32" y="28" width="12" height="12" rx="2" fill="#fff"/></svg>`,
  auto:`<svg width="84" height="56" viewBox="0 0 84 56"><path d="M8 38c0-6 4-10 10-11l8-14c2-3 5-5 9-5h16c4 0 7 2 9 5l7 14c6 1 10 5 10 11v6H8z" fill="#5aa8ff"/><path d="M30 14h22l6 13H25z" fill="#dcecff"/><circle cx="24" cy="44" r="9" fill="#fff" stroke="#0e1f45" stroke-width="4"/><circle cx="62" cy="44" r="9" fill="#fff" stroke="#0e1f45" stroke-width="4"/></svg>`
};

const LOGO = (bg="#16397f", roof="#f29b30", body="#fff") => `<svg width="38" height="38" viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="14" fill="${bg}"/><path d="M12 32 32 14l20 18" fill="none" stroke="${roof}" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/><path d="M19 30v20h26V30" fill="none" stroke="${body}" stroke-width="5" stroke-linejoin="round"/><path d="M32 50c0-8 6-10 6-16" fill="none" stroke="${roof}" stroke-width="4" stroke-linecap="round"/></svg>`;

/* ---------- helpers ---------- */
const $ = (s,r=document) => r.querySelector(s), $$ = (s,r=document) => [...r.querySelectorAll(s)];
const num = v => +String(v).replace(/[^\d.]/g,"") || 0;
const inr = n => "₹" + Math.round(Math.max(0,n)).toLocaleString("en-IN");
function short(n){ n=Math.round(n); const t=(x)=>x.toFixed(2).replace(/\.?0+$/,""); if(n>=1e7) return "₹"+t(n/1e7)+" Cr"; if(n>=1e5) return "₹"+t(n/1e5)+"L"; return inr(n); }
const ONES=["","One","Two","Three","Four","Five","Six","Seven","Eight","Nine","Ten","Eleven","Twelve","Thirteen","Fourteen","Fifteen","Sixteen","Seventeen","Eighteen","Nineteen"];
const TENS=["","","Twenty","Thirty","Forty","Fifty","Sixty","Seventy","Eighty","Ninety"];
function two(n){ return n<20?ONES[n]:TENS[Math.floor(n/10)]+(n%10?" "+ONES[n%10]:""); }
function three(n){ const h=Math.floor(n/100), r=n%100; return (h?ONES[h]+" Hundred"+(r?" ":""):"")+(r?two(r):""); }
function words(n){
  n=Math.floor(n); if(!n) return ""; if(n>=1e11) return "";
  const parts=[]; const cr=Math.floor(n/1e7); n%=1e7; const lk=Math.floor(n/1e5); n%=1e5; const th=Math.floor(n/1e3); n%=1e3;
  if(cr) parts.push(three(cr)+" Crore"); if(lk) parts.push(two(lk)+" Lakh"); if(th) parts.push(two(th)+" Thousand"); if(n) parts.push(three(n));
  return parts.join(" ")+" Rupees";
}
function emiOf(P,annual,m){ const r=annual/1200; if(!m) return 0; if(!r) return P/m; const k=Math.pow(1+r,m); return P*r*k/(k-1); }
function pvOf(emi,annual,m){ const r=annual/1200; if(!r) return emi*m; const k=Math.pow(1+r,m); return emi*(k-1)/(r*k); }
function ym(m){ const y=Math.floor(m/12), mm=m%12; return [y?y+(y>1?" yrs":" yr"):"", mm?mm+(mm>1?" mos":" mo"):""].filter(Boolean).join(" ")||"0 mos"; }
function toast(msg){ let t=$("#toast"); if(!t){ t=document.createElement("div"); t.id="toast"; t.className="toast"; t.setAttribute("role","status"); document.body.appendChild(t);} t.textContent=msg; t.classList.add("on"); clearTimeout(t._h); t._h=setTimeout(()=>t.classList.remove("on"),3400); }
function openWA(text){
  if(!CONFIG.whatsapp){ toast("WhatsApp number is not set yet (fill CONFIG.whatsapp in assets/app.js)."); return; }
  window.open("https://wa.me/"+CONFIG.whatsapp+"?text="+encodeURIComponent(text),"_blank","noopener");
}

/* ---------- header / footer ---------- */
function renderChrome(){
  const page=document.body.dataset.page;
  const nav=[["index.html","Home","home"],["index.html#loans","Loans","loans"],["calculators.html","Calculators","calculators"],["about.html","About","about"],["faqs.html","FAQs","faqs"]];
  const h=document.createElement("header"); h.className="site-header";
  h.innerHTML=`<div class="wrap nav">
    <a class="brand" href="index.html" aria-label="Griha Saarthi home">${LOGO()}<span class="brand-txt">Griha Saarthi<small>गृह सारथी</small></span></a>
    <ul class="menu" id="menu">${nav.map(([u,t,k])=>`<li><a href="${u}" class="${k===page?"active":""}">${t}</a></li>`).join("")}</ul>
    <a class="btn btn-primary" href="apply.html">Check eligibility</a>
    <button class="burger" id="burger" aria-label="Open menu" aria-expanded="false"><span></span><span></span><span></span></button></div>`;
  document.body.prepend(h);
  $("#burger").addEventListener("click",e=>{ const m=$("#menu"); m.classList.toggle("open"); e.currentTarget.setAttribute("aria-expanded",m.classList.contains("open")); });

  const f=document.createElement("footer"); f.className="site-footer";
  const cin = CONFIG.cin? `<br>CIN: ${CONFIG.cin}`:"";
  f.innerHTML=`<div class="wrap">
    <div class="ft-top">
      <div><a class="brand" href="index.html">${LOGO("#fff","#f29b30","#16397f")}<span class="brand-txt" style="color:#fff">Griha Saarthi<small>गृह सारथी</small></span></a>
        <p class="ft-tag">The right loan.<br><span>The right path.</span></p></div>
      <div><h4>LOANS</h4><ul>${Object.entries(LOANS).map(([k,l])=>`<li><a href="apply.html?type=${k}">${l.name}</a></li>`).join("")}</ul></div>
      <div><h4>CALCULATORS</h4><ul><li><a href="calculators.html#emi">EMI Calculator</a></li><li><a href="calculators.html#prepayment">Prepayment Calculator</a></li><li><a href="calculators.html#eligibility">Eligibility Calculator</a></li></ul></div>
      <div><h4>COMPANY</h4><ul><li><a href="about.html">About</a></li><li><a href="faqs.html">FAQs</a></li><li><a href="apply.html">Check eligibility</a></li></ul></div>
    </div>
    <div class="ft-mid">
      <div><b>Registered office</b><p>${CONFIG.legalName}<br>${CONFIG.address}${cin}</p></div>
      <div><b>Contact</b><p>${CONFIG.phone}<br>${CONFIG.email}<br><span style="opacity:.7">${CONFIG.hours}</span></p></div>
      <div><b>RBI resources</b><p><a href="https://www.rbi.org.in/" target="_blank" rel="noopener">Reserve Bank of India</a><br><a href="https://cms.rbi.org.in/" target="_blank" rel="noopener">RBI Complaint Management System</a><br><a href="https://sachet.rbi.org.in/" target="_blank" rel="noopener">Sachet: report unauthorised lenders</a></p></div>
    </div>
    <p class="ft-disc">Disclaimer: Griha Saarthi is a loan comparison and facilitation platform, not a lender. Loans are provided by RBI-regulated banks and NBFCs and are subject to their credit approval, terms and conditions. Interest rates, processing fees and other charges vary by loan type and borrower profile. Information on this website is for general guidance only and is not financial advice. Calculator results are indicative.</p>
    <div class="ft-bot"><span>© ${new Date().getFullYear()} Griha Saarthi</span>
      <nav><a href="privacy.html">Privacy Policy</a><a href="terms.html">Terms of Use</a><a href="https://rbikehtahai.rbi.org.in/" target="_blank" rel="noopener">RBI Kehta Hai</a></nav></div>
  </div>`;
  document.body.appendChild(f);

  const wa=document.createElement("button"); wa.className="wa-float"; wa.setAttribute("aria-label","Chat on WhatsApp");
  wa.innerHTML=`<svg width="30" height="30" viewBox="0 0 32 32"><path fill="#fff" d="M16 3a13 13 0 0 0-11.2 19.6L3 29l6.6-1.7A13 13 0 1 0 16 3zm0 23.6c-2 0-4-.6-5.7-1.6l-.4-.2-3.9 1 1-3.8-.3-.4A10.6 10.6 0 1 1 16 26.6zm5.8-7.9c-.3-.2-1.9-.9-2.2-1s-.5-.2-.7.2-.8 1-1 1.2-.4.2-.7 0a8.7 8.7 0 0 1-4.3-3.8c-.3-.6.3-.5.9-1.7.1-.2 0-.4 0-.5l-1-2.4c-.3-.6-.5-.5-.7-.5h-.6a1.2 1.2 0 0 0-.9.4 3.7 3.7 0 0 0-1.1 2.7 6.5 6.5 0 0 0 1.3 3.4 14.8 14.8 0 0 0 5.7 5c2.1.9 2.9 1 4 .8a3.4 3.4 0 0 0 2.2-1.6 2.8 2.8 0 0 0 .2-1.6c0-.2-.3-.3-.6-.5z"/></svg>`;
  wa.addEventListener("click",()=>openWA("Hi! I want to compare loans and check my eligibility."));
  document.body.appendChild(wa);
}

/* ---------- loan cards ---------- */
function renderLoanCards(el){
  el.innerHTML=Object.entries(LOANS).map(([k,l])=>`<a class="lc" href="apply.html?type=${k}"><h3>${l.name}</h3><p>${l.short}</p><span class="ill">${ILL[k]}</span></a>`).join("");
}

/* ---------- calculators ---------- */
function ctl(o){
  return `<div class="ctl"><div class="ctl-top"><label for="${o.id}-v">${o.label}</label>${o.units?`<span class="unit-toggle" id="${o.id}-u"><button type="button" class="on" data-u="y">Years</button><button type="button" data-u="m">Months</button></span>`:""}
    <span class="valbox${o.sm?" sm":""}">${o.money?'<span class="pre">₹</span>':""}<input id="${o.id}-v" inputmode="decimal" aria-label="${o.label}">${o.suffix?`<span class="suf" id="${o.id}-s">${o.suffix}</span>`:""}</span></div>
    ${o.money?`<div class="words" id="${o.id}-w"></div>`:""}
    <input type="range" id="${o.id}" min="${o.min}" max="${o.max}" step="${o.step}" value="${o.value}" aria-label="${o.label} slider"></div>`;
}
function bindCtl(id,{money,dec=0},cb){
  const r=$("#"+id), v=$("#"+id+"-v"), w=$("#"+id+"-w");
  const fmt=x=> money? Math.round(x).toLocaleString("en-IN") : (dec? (+x).toFixed(dec).replace(/\.?0+$/,"") : String(Math.round(x)));
  const paint=()=>{ const p=(r.value-r.min)/(r.max-r.min)*100; r.style.setProperty("--p",Math.max(0,Math.min(100,p))+"%"); if(w) w.textContent=words(num(v.value)); };
  r.addEventListener("input",()=>{ v.value=fmt(r.value); paint(); cb(); });
  v.addEventListener("input",()=>{ const x=num(v.value); if(money){ const pos=v.value.length-v.selectionStart; v.value=x?fmt(x):""; const p=Math.max(0,v.value.length-pos); v.setSelectionRange(p,p);} if(x>+r.max) r.max=x; r.value=x; paint(); cb(); });
  v.value=fmt(r.value); paint();
  return { get:()=>num(v.value), set:(x)=>{ r.value=x; v.value=fmt(x); paint(); }, range:r };
}

function calcMarkup(withGlossary){
  return `
  <div class="tabs" role="tablist">
    <button class="on" data-tab="emi" role="tab">EMI Calculator</button>
    <button data-tab="prepayment" role="tab">Prepayment Calculator</button>
    <button data-tab="eligibility" role="tab">Eligibility Calculator</button>
  </div>

  <div class="calc on" id="calc-emi">
    <div class="in-card"><div class="grow">
      ${ctl({id:"e-amt",label:"Loan amount",min:100000,max:50000000,step:50000,value:2500000,money:true})}
      ${ctl({id:"e-ten",label:"Tenure",min:1,max:30,step:1,value:20,suffix:"years",sm:true,units:true})}
      ${ctl({id:"e-rate",label:"Interest rate",min:6,max:20,step:0.05,value:8.5,suffix:"% a year",sm:true})}
      </div><div class="center"><button class="btn btn-primary" id="e-rep">View detailed report</button></div></div>
    <div class="out-card">
      <div class="live">LIVE ESTIMATE</div>
      <div class="out-top"><div><div class="lbl">Your monthly EMI</div><div class="big" id="e-emi">₹0</div><div class="for" id="e-for"></div></div>
        <div class="mini"><span>Loan amount</span><b id="e-m1"></b><span>Interest rate</span><b id="e-m2"></b><span>Tenure</span><b id="e-m3"></b></div></div>
      <div class="out-mid"><div class="donut" id="e-donut"><b id="e-pct"></b></div>
        <div class="legend"><div><span><i style="background:#3b82f6"></i>Principal</span><span class="v" id="e-p"></span></div>
          <div><span><i style="background:#c9d6f2"></i>Interest</span><span class="v" id="e-i"></span></div>
          <div><span style="padding-left:20px">Total payable</span><span class="v" id="e-t"></span></div></div></div>
      <div class="cta"><a class="btn btn-white arrow" href="apply.html">Apply with Griha Saarthi </a></div>
    </div>
    <div class="schedule" id="e-sched"></div>
  </div>

  <div class="calc" id="calc-prepayment">
    <div class="in-card"><div class="grow">
      <div class="ctl"><div class="ctl-top"><label>Prepayment strategy</label></div>
        <div class="pills" id="p-mode"><button type="button" class="on" data-v="lump">Lump sum</button><button type="button" data-v="13">13th EMI</button><button type="button" data-v="step">5% step-up</button><button type="button" data-v="combo">Saarthi combo</button></div>
        <p class="fine" id="p-hint" style="margin:10px 0 0"></p></div>
      ${ctl({id:"p-bal",label:"Outstanding loan amount",min:100000,max:30000000,step:50000,value:2000000,money:true})}
      ${ctl({id:"p-ten",label:"Remaining tenure",min:12,max:360,step:1,value:120,suffix:"months",sm:true})}
      ${ctl({id:"p-rate",label:"Interest rate",min:6,max:20,step:0.05,value:10.5,suffix:"% a year",sm:true})}
      <div id="p-lump-wrap">${ctl({id:"p-lump",label:"Prepay now",min:0,max:5000000,step:10000,value:200000,money:true})}</div>
      </div></div>
    <div class="out-card">
      <div class="live">LIVE ESTIMATE</div>
      <div class="ctl" style="margin:16px 0 0"><div class="lbl" style="margin-bottom:8px">Use the prepayment to</div>
        <div class="pills" id="p-goal"><button type="button" class="on" data-v="tenure">Reduce tenure</button><button type="button" data-v="emi">Reduce EMI</button></div></div>
      <div style="margin-top:22px"><div class="lbl">You save</div><div class="big saving" id="p-save">₹0</div><div class="for" id="p-line"></div></div>
      <div class="kv"><span>Interest saved</span><b id="p-is"></b><span>Interest you pay</span><b id="p-ip"></b><span>Tenure</span><b id="p-t"></b><span>Monthly EMI</span><b id="p-e"></b></div>
      <div class="cta"><a class="btn btn-white arrow" href="apply.html?type=bt">Explore a balance transfer </a></div>
    </div>
  </div>

  <div class="calc" id="calc-eligibility">
    <div class="in-card"><div class="grow">
      ${ctl({id:"l-inc",label:"Monthly net income",min:10000,max:1000000,step:5000,value:80000,money:true})}
      ${ctl({id:"l-emi",label:"Existing EMIs (per month)",min:0,max:300000,step:1000,value:5000,money:true})}
      ${ctl({id:"l-ten",label:"Tenure",min:1,max:30,step:1,value:20,suffix:"years",sm:true})}
      ${ctl({id:"l-rate",label:"Interest rate",min:6,max:20,step:0.05,value:8.5,suffix:"% a year",sm:true})}
    </div></div>
    <div class="out-card">
      <div class="live">LIVE ESTIMATE</div>
      <div style="margin-top:16px"><div class="lbl">You may be eligible for up to</div><div class="big" id="l-max">₹0</div><div class="for" id="l-for"></div></div>
      <div class="kv"><span>Maximum EMI lenders may allow</span><b id="l-me"></b><span>Income share for EMIs (FOIR)</span><b id="l-f"></b><span>Left after all EMIs</span><b id="l-left"></b></div>
      <div class="cta"><a class="btn btn-white arrow" href="apply.html">Get a detailed eligibility check </a></div>
    </div>
  </div>
  <p class="calc-note">Figures are indicative and for planning only. Actual terms depend on the lender.</p>
  ${withGlossary?`<div class="glossary"><h3>Terms you will see here</h3><div class="gl-grid">
    <div><b>EMI</b><p>Equated Monthly Instalment: the fixed amount you pay every month, covering part principal and part interest.</p></div>
    <div><b>Principal</b><p>The amount you borrow. Interest is charged on the part of it you still owe.</p></div>
    <div><b>Prepayment</b><p>Paying part of your loan early, over and above your regular EMIs.</p></div>
    <div><b>Reduce tenure vs reduce EMI</b><p>After a prepayment, keeping the EMI the same saves the most interest; lowering the EMI eases monthly cash flow.</p></div>
    <div><b>13th EMI</b><p>One extra EMI every year, applied straight to the principal.</p></div>
    <div><b>Step-up</b><p>Raising your EMI by a fixed percentage each year as your income grows.</p></div>
    <div><b>FOIR</b><p>Fixed Obligation to Income Ratio: the share of monthly income going to EMIs. Most lenders allow 50–60%.</p></div>
    <div><b>Prepayment charges</b><p>Some lenders charge a fee on part-payment or foreclosure. Floating-rate home loans to individuals are generally exempt. Check your loan agreement.</p></div>
  </div></div>`:""}`;
}

function mountCalculators(root,withGlossary){
  root.innerHTML=calcMarkup(withGlossary);
  const setTab=t=>{ $$(".tabs button",root).forEach(b=>b.classList.toggle("on",b.dataset.tab===t)); $$(".calc",root).forEach(c=>c.classList.toggle("on",c.id==="calc-"+t)); };
  $$(".tabs button",root).forEach(b=>b.addEventListener("click",()=>{ setTab(b.dataset.tab); if(withGlossary) history.replaceState(null,"","#"+b.dataset.tab); }));
  const h=location.hash.slice(1); if(["emi","prepayment","eligibility"].includes(h)) setTab(h);
  window.addEventListener("hashchange",()=>{ const h=location.hash.slice(1); if(["emi","prepayment","eligibility"].includes(h)) setTab(h); });

  /* EMI */
  let unit="y";
  const ea=bindCtl("e-amt",{money:true},emi), et=bindCtl("e-ten",{},emi), er=bindCtl("e-rate",{dec:2},emi);
  $("#e-ten-u").addEventListener("click",e=>{ const b=e.target.closest("button"); if(!b||b.dataset.u===unit) return; const months= unit==="y"? et.get()*12 : et.get(); unit=b.dataset.u;
    $$("#e-ten-u button").forEach(x=>x.classList.toggle("on",x===b)); const r=et.range;
    if(unit==="m"){ r.min=12; r.max=360; r.step=1; et.set(months); $("#e-ten-s").textContent="months"; } else { r.min=1; r.max=30; r.step=1; et.set(Math.max(1,Math.round(months/12))); $("#e-ten-s").textContent="years"; } emi(); });
  function emi(){
    const P=ea.get(), R=er.get(), n=Math.round(unit==="y"? et.get()*12 : et.get()); if(!P||!n) return;
    const m=emiOf(P,R,n), tot=m*n, I=tot-P, pp=P/tot*100, tenTxt=ym(n);
    $("#e-emi").textContent=inr(m); $("#e-for").textContent="for "+tenTxt;
    $("#e-m1").textContent=short(P); $("#e-m2").textContent=R+"% a year"; $("#e-m3").textContent=tenTxt;
    $("#e-p").innerHTML=inr(P)+`<small>${Math.round(pp)}%</small>`; $("#e-i").innerHTML=inr(I)+`<small>${Math.round(100-pp)}%</small>`; $("#e-t").textContent=inr(tot);
    $("#e-pct").textContent=Math.round(pp)+"%";
    $("#e-donut").style.background=`conic-gradient(#3b82f6 0 ${pp}%, #c9d6f2 ${pp}% 100%)`;
    const r=R/1200; let bal=P, rows="";
    for(let y=1;y<=Math.ceil(n/12);y++){ let pi=0,ii=0; for(let k=0;k<12&&bal>0.5;k++){ const it=bal*r, pr=Math.min(m-it,bal); ii+=it; pi+=pr; bal-=pr; } rows+=`<tr><td>Year ${y}</td><td>${inr(pi)}</td><td>${inr(ii)}</td><td>${inr(pi+ii)}</td><td>${inr(bal)}</td></tr>`; }
    $("#e-sched").innerHTML=`<table><thead><tr><th>Year</th><th>Principal paid</th><th>Interest paid</th><th>Total paid</th><th>Balance</th></tr></thead><tbody>${rows}</tbody></table>`;
  }
  $("#e-rep").addEventListener("click",e=>{ const s=$("#e-sched"); s.classList.toggle("on"); e.currentTarget.textContent=s.classList.contains("on")?"Hide detailed report":"View detailed report"; if(s.classList.contains("on")) s.scrollIntoView({behavior:"smooth",block:"nearest"}); });
  emi();

  /* Prepayment */
  let mode="lump", goal="tenure";
  const pb=bindCtl("p-bal",{money:true},pre), pt=bindCtl("p-ten",{},pre), pr=bindCtl("p-rate",{dec:2},pre), pl=bindCtl("p-lump",{money:true},pre);
  const HINT={lump:"Pay a one-time amount now, such as a bonus or savings.",13:"Pay one extra EMI every year, applied to the principal.",step:"Raise your EMI by 5% every year as your income grows.",combo:"Lump sum now, plus a 13th EMI and a 5% step-up every year."};
  function sim(P,R,n,o){
    const r=R/1200; let bal=P-(o.lump||0), e=emiOf(P,R,n), interest=0, m=0;
    if(bal<=0) return {months:0,interest:0,first:0};
    if(o.goal==="emi") e=emiOf(bal,R,n);
    const first=e;
    while(bal>0.5 && m<1200){ m++; const it=bal*r; interest+=it; bal=bal+it-Math.min(e,bal+it);
      if(m%12===0 && bal>0.5){ if(o.extra){ bal-=Math.min(e,bal); if(o.goal==="emi" && n-m>0 && bal>0.5) e=emiOf(bal,R,n-m); } if(o.step && o.goal!=="emi") e*=1.05; } }
    return {months:m,interest,first};
  }
  function pre(){
    const P=pb.get(), R=pr.get(), n=Math.round(pt.get()); if(!P||!n) return;
    const useL=mode==="lump"||mode==="combo", step=mode==="step"||mode==="combo";
    $("#p-lump-wrap").style.display=useL?"":"none"; $("#p-hint").textContent=HINT[mode];
    const eb=$$("#p-goal button")[1]; eb.disabled=step; if(step&&goal==="emi"){ goal="tenure"; $$("#p-goal button").forEach(b=>b.classList.toggle("on",b.dataset.v==="tenure")); }
    const base=emiOf(P,R,n), baseI=base*n-P;
    const s=sim(P,R,n,{lump:useL?Math.min(pl.get(),P):0, extra:mode==="13"||mode==="combo", step, goal});
    const saved=Math.max(0,baseI-s.interest);
    $("#p-save").textContent=inr(saved);
    $("#p-line").textContent = goal==="emi"? `and pay ${inr(base-s.first)} less every month` : (s.months<n? `and finish ${ym(n-s.months)} earlier`:"");
    $("#p-is").textContent=inr(saved)+"  ("+(baseI?Math.round(saved/baseI*100):0)+"%)";
    $("#p-ip").textContent=inr(s.interest);
    $("#p-t").textContent=`${n} → ${s.months} months`;
    $("#p-e").textContent= goal==="emi"? `${inr(base)} → ${inr(s.first)}` : step? `${inr(base)}, +5% a year` : inr(base);
  }
  $("#p-mode").addEventListener("click",e=>{ const b=e.target.closest("button"); if(!b) return; mode=b.dataset.v; $$("#p-mode button").forEach(x=>x.classList.toggle("on",x===b)); pre(); });
  $("#p-goal").addEventListener("click",e=>{ const b=e.target.closest("button"); if(!b||b.disabled) return; goal=b.dataset.v; $$("#p-goal button").forEach(x=>x.classList.toggle("on",x===b)); pre(); });
  pre();

  /* Eligibility */
  const li=bindCtl("l-inc",{money:true},elc), le=bindCtl("l-emi",{money:true},elc), lt=bindCtl("l-ten",{},elc), lr=bindCtl("l-rate",{dec:2},elc);
  function elc(){
    const inc=li.get(), ex=le.get(), R=lr.get(), n=Math.round(lt.get()*12);
    const foir=inc>=100000?0.6: inc>=50000?0.55:0.5, me=Math.max(0,inc*foir-ex), amt=pvOf(me,R,n);
    $("#l-max").textContent=amt>0?short(amt).replace("L"," Lakh"):"₹0";
    $("#l-for").textContent=amt>0?`at ${R}% for ${lt.get()} years`:"Existing EMIs already use most of your income";
    $("#l-me").textContent=inr(me)+" /mo"; $("#l-f").textContent=Math.round(foir*100)+"%"; $("#l-left").textContent=inr(inc-ex-me)+" /mo";
  }
  elc();
}

/* ---------- FAQs ---------- */
const FAQS=[
 ["General","What is Griha Saarthi?","Griha Saarthi is a loan discovery and comparison platform. We help you understand your eligibility, compare offers from banks and NBFCs, and choose the lender that suits you, with a loan expert to guide you through the process."],
 ["General","Is Griha Saarthi a bank or a lender?","No. Griha Saarthi does not lend money. Loans are given by RBI-regulated banks and NBFCs, who decide approval, interest rate and terms."],
 ["General","Is using Griha Saarthi free?","Yes. Our service is completely free for borrowers. We do not charge you any fee for comparing offers or for our guidance."],
 ["General","Why use Griha Saarthi instead of going directly to a bank?","A single bank shows you only its own products. We help you see several options side by side, understand the real cost including fees, and approach the lender most likely to approve your profile."],
 ["General","Which cities do you serve?","You can check your eligibility from anywhere in India. Lender availability depends on your city and PIN code, and our team will tell you which lenders serve your location."],
 ["Eligibility & Credit Score","Does checking eligibility affect my credit score?","No. Our eligibility check is an estimate based on the details you share, and it does not involve a hard credit enquiry. A lender pulls your credit report only when you formally apply."],
 ["Eligibility & Credit Score","What credit score do I need for a loan?","A score of 750 or above usually gets the best rates. Loans are still possible with lower scores, though the rate may be higher or the amount lower."],
 ["Eligibility & Credit Score","How is my loan eligibility calculated?","Lenders look at your income, existing EMIs, age, credit score, employment stability and, for secured loans, the property value. Most allow 50–60% of your net income to go towards EMIs."],
 ["Eligibility & Credit Score","How can I increase my eligibility?","Add an earning co-applicant, choose a longer tenure, close small loans or card dues first, and keep your credit score above 750."],
 ["Loans & Rates","Are the interest rates shown final?","No. Rates on this website are indicative. The final rate depends on the lender, your credit profile, the loan amount and the property."],
 ["Loans & Rates","What is a balance transfer?","Moving your existing loan to another lender offering a lower rate. It usually makes sense when the rate difference is meaningful and a good part of the tenure remains."],
 ["Loans & Rates","Are there charges for prepaying my loan?","For floating-rate home loans taken by individuals, lenders generally do not charge prepayment fees. Fixed-rate and business loans may carry a charge, so check your loan agreement."],
 ["Security & Privacy","Will I get spam calls?","No. Your details are shared only with the lender you choose, and only with your consent."],
 ["Security & Privacy","How is my data used?","Your information is used only to assess your eligibility and process your loan request. See our Privacy Policy for details."],
 ["Process & Documents","What documents are needed for a home loan?","Usually PAN, Aadhaar, address proof, salary slips (or ITRs for the self-employed), bank statements and property papers. Your loan expert will share a checklist for your case."],
 ["Process & Documents","How long does disbursal take?","Personal loans can be disbursed within days. Home loans and loans against property usually take two to four weeks, as the lender verifies the property legally and technically."],
 ["Process & Documents","What happens after I check my eligibility?","You see an estimate of what you may qualify for. Then you can talk to our loan expert, compare lender options and decide where to apply."]
];
function renderFaqs(el,list,startOpen=true){
  el.innerHTML=list.map((f,i)=>`<div class="faq-item${i===0&&startOpen?" open":""}"><button type="button" aria-expanded="${i===0&&startOpen}"><span class="n">${String(i+1).padStart(2,"0")}</span><span class="q">${f[1]}</span><span class="pm">+</span></button><div class="a">${f[2]}</div></div>`).join("");
  $$(".faq-item button",el).forEach(b=>b.addEventListener("click",()=>{ const it=b.parentElement; it.classList.toggle("open"); b.setAttribute("aria-expanded",it.classList.contains("open")); }));
}

/* ---------- apply page ---------- */
function initApply(){
  const q=new URLSearchParams(location.search); let type=LOANS[q.get("type")]?q.get("type"):"home";
  const sel=$("#f-type");
  sel.innerHTML=Object.entries(LOANS).map(([k,l])=>`<option value="${k}">${l.name}</option>`).join("");
  const seg={};
  function setType(k){
    type=k; const l=LOANS[k]; sel.value=k;
    $("#ap-title").textContent=`Compare ${l.name.toLowerCase()} offers in minutes`;
    $("#ap-desc").textContent=l.desc+" Check eligibility across banks and NBFCs. No spam calls.";
    $("#f-purpose").innerHTML='<option value="">Select</option>'+l.purposes.map(p=>`<option>${p}</option>`).join("");
    $("#w-prop").style.display=l.prop?"":"none";
    $("#f-amount-h").textContent=`${short(l.min)} to ${short(l.max)}`;
    $("#f-tenure-h").textContent=`Up to ${l.maxTen} years`;
    $("#f-tenure").max=l.maxTen;
    if(+$("#f-tenure").value>l.maxTen) $("#f-tenure").value=l.maxTen;
    document.title=`${l.name} | Griha Saarthi`;
  }
  sel.addEventListener("change",()=>{ setType(sel.value); history.replaceState(null,"","?type="+sel.value); });
  setType(type);

  const moneyFields=[["f-amount"],["f-prop"],["f-emis"],["f-income"]];
  moneyFields.forEach(([id])=>{ const el=$("#"+id), w=$("#"+id+"-w"); el.addEventListener("input",()=>{ const x=num(el.value); const pos=el.value.length-el.selectionStart; el.value=x?x.toLocaleString("en-IN"):""; const p=Math.max(0,el.value.length-pos); el.setSelectionRange(p,p); if(w) w.textContent=words(x); }); });
  $$(".choice").forEach(g=>g.addEventListener("click",e=>{ const b=e.target.closest("button"); if(!b) return; $$("button",g).forEach(x=>x.classList.toggle("on",x===b)); seg[g.dataset.name]=b.dataset.v; g.closest(".f").classList.remove("bad");
    if(g.dataset.name==="emp"){ const se=b.dataset.v!=="salaried"; $("#f-income-l").innerHTML=(se?"Average monthly income (as per ITR)":"Monthly net salary")+' <span class="r">*</span>'; $("#f-org-l").textContent=se?"Business / practice name":"Company name"; } }));
  $$(".ap-form input,.ap-form select").forEach(el=>el.addEventListener("input",()=>{ const f=el.closest(".f"); f&&f.classList.remove("bad"); }));

  let step=1;
  const TITLES=[["Tell us about your loan","A few basics so we can match you with the right lenders."],["Your credit details","Your credit score and existing loans shape your eligibility."],["Your personal details","So our loan expert can reach you."],["Your employment details","Lenders set your EMI limit based on income."]];
  function show(n){
    step=n;
    $$(".step").forEach(s=>s.classList.toggle("on",+s.dataset.step===n));
    $$(".ap-steps li").forEach((li,i)=>{ li.classList.toggle("on",i+1===n); li.classList.toggle("done",i+1<n); });
    $("#ap-n").textContent="0"+n; $("#ap-h").textContent=TITLES[n-1][0]; $("#ap-s").textContent=TITLES[n-1][1];
    $("#ap-head").style.display=""; $("#ap-s").style.display="";
    $("#back").style.visibility=n>1?"visible":"hidden"; $("#next").textContent=n<4?"Next →":"See my results →";
    $("#bar-note").textContent = n===1? "Required to generate offers that fit you" : `Step ${n} of 4`;
    $("#ap-bar").style.display=""; $("#result").classList.remove("on");
    window.scrollTo({top:0,behavior:"smooth"});
  }
  const bad=(id,cond)=>{ const el=typeof id==="string"?$("#"+id):id; el.closest(".f").classList.toggle("bad",cond); return !cond; };
  function valid(n){
    const l=LOANS[type]; let ok=true; const c=x=>{ ok=x&&ok; };
    if(n===1){ const a=num($("#f-amount").value); c(bad("f-amount",a<l.min||a>l.max)); const t=+$("#f-tenure").value; c(bad("f-tenure",!(t>=1&&t<=l.maxTen))); if(l.prop) c(bad("f-prop",num($("#f-prop").value)<=0)); c(bad("f-purpose",!$("#f-purpose").value)); c(bad("f-city",$("#f-city").value.trim().length<2)); }
    if(n===2){ c(bad($('[data-name=score]'),!seg.score)); c(bad($('[data-name=default]'),!seg.default)); }
    if(n===3){ c(bad("f-name",$("#f-name").value.trim().length<2)); c(bad("f-mobile",!/^[6-9]\d{9}$/.test($("#f-mobile").value.trim()))); const em=$("#f-email").value.trim(); c(bad("f-email",em!==""&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em))); const ag=+$("#f-age").value; c(bad("f-age",!(ag>=21&&ag<=65))); c(bad("f-pin",!/^[1-9]\d{5}$/.test($("#f-pin").value.trim()))); }
    if(n===4){ c(bad($('[data-name=emp]'),!seg.emp)); c(bad("f-income",num($("#f-income").value)<=0)); c(bad("f-exp",$("#f-exp").value===""||+$("#f-exp").value<0)); c(bad("f-consent",!$("#f-consent").checked)); }
    if(!ok){ const f=$(".step.on .f.bad input, .step.on .f.bad select, .step.on .f.bad button"); f&&f.focus(); }
    return ok;
  }
  $("#next").addEventListener("click",()=>{ if(!valid(step)) return; step<4? show(step+1) : result(); });
  $("#back").addEventListener("click",()=>show(Math.max(1,step-1)));
  $("#r-edit").addEventListener("click",()=>show(1));

  let summary="";
  function result(){
    const l=LOANS[type], amt=num($("#f-amount").value), prop=num($("#f-prop").value), ten=+$("#f-tenure").value;
    const inc=num($("#f-income").value), ex=num($("#f-emis").value), age=+$("#f-age").value, score=+seg.score, emp=seg.emp, def=seg.default==="yes";
    const rate=l.rate+(score>=750?0:score>=700?0.35:score>=650?1:score?2:0.5);
    let foir=inc>=100000?0.6:inc>=50000?0.55:0.5; if(score&&score<700) foir-=0.05; if(def) foir-=0.1;
    const maxTenAge=Math.max(1,Math.min(l.maxTen,(emp==="salaried"?60:65)-age)), useTen=Math.min(ten,maxTenAge);
    const maxEmi=Math.max(0,inc*foir-ex); let max=pvOf(maxEmi,rate,useTen*12); let cap=Infinity;
    if(l.prop&&prop>0){ cap = type==="lap"? prop*0.65 : prop*(amt<=3000000?0.9:amt<=7500000?0.8:0.75); }
    max=Math.max(0,Math.min(max,cap,l.max));
    const e=emiOf(amt,rate,useTen*12), share=inc?(e+ex)/inc:1, fits=amt<=max;
    $("#r-for").textContent=`${l.name}: your estimated eligibility`;
    $("#r-max").textContent= max>0? "Up to "+short(max).replace("L"," Lakh") : "Eligibility is low right now";
    const bd= def||(score&&score<650)? ["bad","Lenders will review your profile closely"] : fits? ["ok","Your requested amount is within range"] : ["warn","Requested amount is above your estimate"];
    $("#r-badge").className="badge "+bd[0]; $("#r-badge").textContent=bd[1];
    $("#r-req").textContent=short(amt); $("#r-emi").textContent=inr(e)+" /mo"; $("#r-rate").textContent="from "+rate.toFixed(2)+"%";
    $("#r-foir").textContent=Math.round(share*100)+"%"; $("#r-ten").textContent=maxTenAge+" years";
    $("#r-score").textContent= score>=750?"Excellent":score>=700?"Good":score>=650?"Fair":score?"Needs work":"Not known";
    const tips=[];
    if(!fits&&max>0) tips.push(`You asked for ${short(amt)}; your estimate is about ${short(max)}. Adding an earning co-applicant can raise your eligibility.`);
    if(ten>maxTenAge) tips.push(`Based on your age, lenders usually offer up to ${maxTenAge} years, so we used ${maxTenAge} years.`);
    else if(!fits&&ten<maxTenAge) tips.push(`A longer tenure (up to ${maxTenAge} years) lowers the EMI and raises eligibility.`);
    if(ex>0&&share>0.55) tips.push("Closing small loans or card dues first will lower your FOIR and can get you a better rate.");
    if(score&&score<700) tips.push("A credit score of 750+ usually gets the lowest rates. Pay EMIs and card bills on time.");
    if(!score) tips.push("Get your free credit report from CIBIL, Experian or CRIF to know where you stand.");
    if(def) tips.push("Some lenders may decline because of a past default. Our expert can point you to lenders that consider such cases.");
    if(emp!=="salaried") tips.push("Keep 2–3 years of ITRs, bank statements and GST returns ready.");
    if(l.prop&&prop>0&&max===cap) tips.push(`Lenders fund up to ${type==="lap"?"about 65%":"75–90%"} of the property value; the rest is your own contribution.`);
    if(!tips.length) tips.push("Your profile looks strong. Next step: compare lender offers with our expert.");
    $("#r-tips").innerHTML="<b>What this means for you</b><ul>"+tips.map(t=>`<li>${t}</li>`).join("")+"</ul>";
    summary=["Hi Griha Saarthi! My eligibility check:",`Loan: ${l.name} (${$("#f-purpose").value})`,`Amount: ${short(amt)}, Tenure: ${ten} years`+(l.prop&&prop?`, Property value: ${short(prop)}`:""),`City: ${$("#f-city").value.trim()} (${$("#f-pin").value.trim()})`,`Name: ${$("#f-name").value.trim()}, Mobile: ${$("#f-mobile").value.trim()}, Age: ${age}`,`Employment: ${emp}, Income: ${inr(inc)}/month, Existing EMIs: ${inr(ex)}`,`Credit score: ${$('[data-name=score] .on').textContent}`,`Estimated eligibility: ${short(max)}`].join("\n");
    $$(".step").forEach(s=>s.classList.remove("on")); $$(".ap-steps li").forEach(li=>{li.classList.remove("on");li.classList.add("done");});
    $("#ap-n").textContent="✓"; $("#ap-h").textContent="Your results"; $("#ap-s").textContent="An indicative estimate based on what you shared.";
    $("#ap-bar").style.display="none"; $("#result").classList.add("on"); window.scrollTo({top:0,behavior:"smooth"});
  }
  $("#r-wa").addEventListener("click",()=>openWA(summary));
  show(1);
}

/* ---------- boot ---------- */
document.addEventListener("DOMContentLoaded",()=>{
  renderChrome();
  const lc=$("#loan-cards"); if(lc) renderLoanCards(lc);
  const calc=$("#calculators"); if(calc) mountCalculators(calc, document.body.dataset.page==="calculators");
  const fh=$("#faq-home"); if(fh) renderFaqs(fh,FAQS.slice(0,5));
  const fa=$("#faq-all"); if(fa){
    const cats=["All questions",...new Set(FAQS.map(f=>f[0]))];
    $("#faq-cats").innerHTML=cats.map((c,i)=>`<button class="${i?"":"on"}" data-c="${c}">${c}</button>`).join("");
    const draw=c=>renderFaqs(fa, c==="All questions"?FAQS:FAQS.filter(f=>f[0]===c));
    $("#faq-cats").addEventListener("click",e=>{ const b=e.target.closest("button"); if(!b) return; $$("#faq-cats button").forEach(x=>x.classList.toggle("on",x===b)); draw(b.dataset.c); });
    draw("All questions"); $("#faq-count").textContent=FAQS.length;
  }
  if($("#ap-form")) initApply();
  $$(".wa-open").forEach(b=>b.addEventListener("click",()=>openWA("Hi! I have a question about loans.")));
});
