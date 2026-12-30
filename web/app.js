import {boot} from "/runtime/index.js";
import {page} from "./site-actions.js";
import {match,clock,minutes,curtain} from "./match.js";
import {names,riderTerms,ticketHint,scene} from "./story.js";
import {GuidedSearch} from "./guided.js";

const $=id=>document.getElementById(id);
const roles=["A","B","C"];
const exchangeNumber=id=>id.slice(0,8).toUpperCase();
const guided=new GuidedSearch({originUrl:location.origin});
const state={offers:{},by:1110,exchange:null,phase:"search",busy:false,reviewing:false,recordIndex:0};
let site, credentials, live, requestId;
const escapeError=err=>{ $("error").hidden=false; $("error").textContent=err.message||String(err); };
const clearError=()=>{ $("error").hidden=true; };
async function api(path,payload,signal=AbortSignal.timeout(12000)){
  const res=await fetch(path,payload?{method:"POST",signal,headers:{"Content-Type":"application/json","X-Demo-Owner":credentials?.owner||""},
    body:JSON.stringify({...payload,session:credentials?.session})}:{signal});
  const value=await res.json();
  if(!res.ok)throw Error(value.error||"Carrier unavailable.");
  return value;
}
function ask(purpose,title,explain,action,testing=false){
  if($("review").open)return Promise.resolve(false);
  $("purpose").textContent=purpose;
  $("review-title").textContent=title;
  $("explain").textContent=explain;
  $("failure").hidden=!testing;
  $("cancel").hidden=action==="Got it";
  $("refusal").checked=false;
  $("accept").textContent=action;
  $("review").returnValue="";
  return new Promise(resolve=>{
    $("review").addEventListener("close",()=>resolve($("review").returnValue==="ok"),{once:true});
    $("review").showModal();
  });
}
const signed=()=>roles.map(id=>state.offers[id]).filter(Boolean);
const trips=()=>signed().map(o=>o.data);
const matched=()=>match(trips(),state.by);
function loadSession(){
  const saved=sessionStorage.getItem("between-v1");
  return saved?JSON.parse(saved):null;
}
function save(){
  sessionStorage.setItem("between-v1",JSON.stringify({...credentials,exchange:state.exchange,by:state.by,recordIndex:state.recordIndex}));
}
function changeTime(value){
  if(state.busy||state.reviewing||state.phase!=="search")return {ok:false,reason:"The current exchange is locked."};
  try{
    const by=minutes(value);
    if(by>curtain)throw Error("Choose an arrival no later than the 19:00 performance.");
    if(state.by!==by)state.declined=false;
    state.by=by;
    $("by").value=value;
    $("by").removeAttribute("aria-invalid");
    clearError();
    render();
    save();
    return page.read();
  }catch(e){
    $("by").setAttribute("aria-invalid","true");
    $("primary").disabled=true;
    escapeError(e);
    return {ok:false,reason:e.message};
  }
}
// Keep the symbols in this document so rebuilding tickets never refetches the art.
async function loadVehicles(){
  const response=await fetch("/vehicles.svg");
  if(!response.ok)throw Error("Vehicle illustrations unavailable.");
  const sprite=new DOMParser().parseFromString(await response.text(),"image/svg+xml").documentElement;
  if(sprite.localName!=="svg")throw Error("Invalid vehicle illustrations.");
  sprite.style.display="none";
  sprite.setAttribute("aria-hidden","true");
  document.body.append(sprite);
}
function newTicket(offer){
  const t=offer.data;
  const el=document.createElement("article");
  el.className="ticket "+t.issuer;
  el.dataset.id=t.issuer;
  // Only static label markup. Carrier data is written as text.
  el.innerHTML='<div class="stub"><b></b><span>SOLD OUT</span></div>'+
    '<div class="graphic"><svg viewBox="0 0 300 93" aria-hidden="true"><use/></svg></div>'+
    '<div class="journey"><div>DEPARTS<strong></strong></div><span class="line"></span><div>ARRIVES<strong></strong></div></div>'+
    '<div class="tear"></div><div class="terms"></div><footer><span></span><i></i></footer>';
  el.querySelector(".stub b").textContent=t.name;
  el.querySelector("use").setAttribute("href","#"+t.issuer);
  el.querySelector(".journey strong").textContent=clock(t.depart);
  el.querySelector(".journey div:last-child strong").textContent=clock(t.arrive);
  const terms=riderTerms(state.offers,t.rider,state.by);
  const issued=state.phase==="committed";
  const hint=page.host && state.phase==="search" && ticketHint(state.offers,state.by,t.rider);
  const rule=el.querySelector(".terms");
  rule.textContent=issued?(page.host?"✓ "+terms:"Reissued by "+t.name):
    state.phase==="pending"?"Verifying booking…":terms;
  if(issued)rule.classList.add("verified");
  const number=el.querySelector("footer span");
  if(issued && t.exchange){
    number.className="exchange";
    number.textContent="Exchange #"+exchangeNumber(t.exchange);
  }else number.textContent=t.number+"   /   "+t.day;
  if(hint){
    const footer=el.querySelector("footer");
    footer.className=hint.fits?"fit":"miss";
    footer.textContent=(hint.fits?"✓  ":"×  ")+hint.text;
  }
  if(issued && t.exchange && page.host){
    const record=document.createElement("a");
    record.dataset.rider=t.rider;
    record.href=t.origin+"/?trip="+credentials.session+"#from-exchange";
    record.textContent="View record ↗";
    record.setAttribute("aria-label","View record for "+names[t.rider]+" at "+t.name);
    el.querySelector("footer i").replaceWith(record);
  }
  return el;
}
function emptyCard(role){
  const node=document.createElement("div");
  node.className="empty";
  if(role==="B"){
    node.classList.add("rail-preview");
    node.innerHTML='<svg viewBox="0 0 300 93" aria-hidden="true"><use href="#B"/></svg><h3>An earlier train</h3><p>Someone on the train might need to leave later.</p>';
  }else if(!state.offers.B){
    node.innerHTML='<svg class="mystery" viewBox="0 0 150 82" aria-hidden="true"><g transform="rotate(-10 75 41)" stroke="currentColor" stroke-width="2.5" fill="none"><path d="M24 14H126Q132 14 132 20V33a8 8 0 0 0 0 16V62Q132 68 126 68H24Q18 68 18 62V49a8 8 0 0 0 0-16V20Q18 14 24 14Z"/><path d="M101 14V68" stroke-dasharray="5 4"/><path d="M52 34C52 22 70 23 70 33C70 40 61 40 61 47M61 54V55" stroke-width="5" stroke-linecap="round"/></g></svg><h3>The missing ticket</h3><p>Could a third traveler help if the first two get stuck?</p>';
  }else{
    node.classList.add("invite");
    node.innerHTML='<div class="glyph" aria-hidden="true">+</div><h3>Link a third carrier</h3><label for="url">Agent network URL</label><input id="url" type="url" autocomplete="off" placeholder="Paste a link or use the demo below">';
    node.querySelector("#url").value=state.url||"";
    node.querySelector("#url").oninput=e=>{state.url=e.target.value;clearError();showAction(scene(state));};
    node.querySelector("#url").onkeydown=e=>{if(e.key==="Enter")$("primary").click();};
  }
  return node;
}
function render(animate=false){
  const done=state.phase==="committed", pending=state.phase==="pending";
  const before=new Map([...document.querySelectorAll(".ticket")].map(n=>[n.dataset.id,n.getBoundingClientRect()]));
  const list=$("tickets");
  list.replaceChildren();
  list.hidden=page.host && pending && !state.offers.C;
  const items=[...signed()].sort((a,b)=>a.data.rider.localeCompare(b.data.rider));
  const count=page.host?3:1;
  list.classList.toggle("single",count===1);
  for(let i=0;i<count;i++){
    const box=document.createElement("div");
    const item=items[i], rider=item?.data.rider;
    const name=document.createElement("div");
    name.className="person";
    const number=document.createElement("span");
    number.textContent="0"+(i+1);
    name.append(number,item?names[rider]:(roles[i]==="B"?"Pine Rail":"Third carrier"));
    if(page.host && rider==="P1"){
      const you=document.createElement("small");
      you.textContent="You";
      name.append(you);
    }
    if(!item)name.classList.add("muted");
    box.append(name,item?newTicket(item):emptyCard(roles[i]));
    list.append(box);
  }
  if(animate && !matchMedia("(prefers-reduced-motion: reduce)").matches){
    for(const n of list.querySelectorAll(".ticket")){
      const rect=n.getBoundingClientRect(), prev=before.get(n.dataset.id);
      if(!prev)continue;
      const x=prev.x-rect.x, y=prev.y-rect.y;
      n.animate([{transform:"translate("+x+"px,"+y+"px)"},{transform:"translate("+x/2+"px,"+(y/2+(x<0?-46:28))+"px) rotate("+(x<0?-4:3)+"deg)"},{transform:"translate(0,0)"}],
        {duration:950,easing:"cubic-bezier(.22,.8,.25,1)"});
    }
  }
  if(!page.host)return;
  const view=scene(state);
  const heading=$("heading");
  const changed=heading.textContent!==view.headline+" "+view.accent;
  const accent=document.createElement("em");
  accent.textContent=view.accent;
  heading.replaceChildren(view.headline+" ",accent);
  $("story").replaceChildren(...view.story.split(/(\d\d:\d\d)/).map((s,i)=>{
    if(i%2===0)return s;
    const time=document.createElement("strong");
    time.textContent=s;
    return time;
  }));
  $("deadline").hidden=done||pending;
  $("challenge").hidden=view.tryBy===undefined;
  if(view.tryBy!==undefined)$("challenge-time").textContent="Try "+clock(view.tryBy)+" →";
  $("control").hidden=false;
  $("reset").hidden=pending;
  const busy=state.busy||pending||state.reviewing;
  for(const id of ["by","plus","minus","challenge"])$(id).disabled=busy;
  $("primary").disabled=busy||$("by").hasAttribute("aria-invalid");
  $("reset").disabled=busy;
  if($("url"))$("url").disabled=busy;
  showAction(view);
  // On a phone the action can be a full screen below the story it changes.
  if(changed && matchMedia("(max-width:760px)").matches &&
     heading.getBoundingClientRect().top<0 && !$("assistant").contains(document.activeElement)){
    heading.scrollIntoView({block:"start",behavior:"instant"});
  }
}
function showAction(view){
  $("status").textContent=view.status;
  $("detail").textContent=view.question??view.detail;
  $("receipt").hidden=!view.question;
  $("receipt").textContent=view.question?view.detail:"";
  $("primary").textContent=view.button;
}
async function connect(){
  clearError();
  const peer=state.offers.B?"C":"B";
  let declined=false;
  let url;
  try{url=new URL(peer==="B"?site.rail+"/rail":(state.url||"").trim());}
  catch{throw Error("Paste the carrier’s full web address or clear the field to use the demo link.");}
  const local=url.hostname.endsWith(".localhost")||["localhost","127.0.0.1"].includes(url.hostname);
  if((url.protocol!=="https:"&&!(local&&url.protocol==="http:"))||url.origin===location.origin||url.password||url.username||url.search||url.hash||
      (peer==="C"&&url.origin===site.rail))throw Error("Enter a different carrier's HTTPS or local network URL.");
  state.busy=true;
  render();
  try{
    const offer=await guided.read(peer,credentials.session,url.href,async host=>{
      const ok=await ask("Read permission",peer==="B"?"Check Pine Rail’s offer?":"Read the third ticket?",
        "Your browser will ask "+host+" for one public offer using a random demo trip ID. Your name stays here and your ticket stays yours.","Allow read");
      declined=!ok;
      return ok;
    });
    await api("/verify",{peer,offer,origin:url.origin});
    state.offers[peer]=offer;
  }catch(e){if(!declined)throw e;}
  finally{state.busy=false;render();}
}
async function review(items){
  if(items.length!==1 || items[0].action!=="confirm_exchange"||items[0].origin!==location.origin||
     items[0].arguments.exchangeId!==requestId||!matched()||state.phase!=="search"||state.reviewing||$("by").hasAttribute("aria-invalid"))return false;
  state.reviewing=true;
  const targets=trips().map(o=>o.name+" · "+new URL(o.origin).host).join("\n");
  const ok=await ask("Ticket confirmation","Trade your 20:00 shuttle?","Receive the 16:00 train, arriving at 18:00. Same fare. Your ticket changes only if all three operators agree.\n\n"+targets+"\n\nSara and Youssef already authorized matching trips.","Confirm exchange",true);
  state.refusalTest=$("refusal").checked;
  if(!ok)state.reviewing=false;
  return ok;
}
let checking=false;
async function poll(){
  if(checking)return;
  checking=true;
  try {
    const info=await api("/status",{id:state.exchange});
    if(info.status==="pending")return;
    clearError();
    if(info.status==="not_started"){
      state.exchange=null;
      state.phase="search";
      requestId=crypto.randomUUID();
      save();
      render();
      escapeError(Error("This request did not start. Review the tickets before trying again."));
      return;
    }
    const hadAllTickets=!!state.offers.C;
    state.offers=Object.fromEntries(info.records.map(o=>[o.data.issuer,o]));
    state.phase=info.status==="committed"?"committed":"search";
    state.claim=info.claim;
    state.declined=info.status==="aborted";
    if(state.declined){state.exchange=null;requestId=crypto.randomUUID();}
    save();
    render(hadAllTickets && !state.declined);
  }catch(e){
    escapeError(Error("Outcome unknown. Checking the same exchange again. "+e.message));
  }finally{
    checking=false;
    if(state.phase==="pending")setTimeout(poll,1200);
  }
}
async function submit(id){
  if(!state.reviewing||state.phase!=="search"||id!==requestId||!matched())throw Error("This review has expired.");
  state.phase="pending";state.exchange=id;state.reviewing=false;
  save();render();
  try{
    const result=await api("/confirm",{id,by:state.by,offers:signed(),refuse:state.refusalTest});
    return result;
  }finally{void poll();}
}
function reset(){
  guided._forgetLink(location.origin,site.network,"third_carrier");
  sessionStorage.removeItem("between-v1");
  location.assign("/");
}
async function act(){
  const view=scene(state);
  if(view.action==="records"){
    const record=$("tickets").querySelector('a[data-rider="'+view.rider+'"]');
    if(!record)throw Error("This record is unavailable. Reload the exchange to try again.");
    state.recordIndex++;
    save();
    $("primary").disabled=true;
    // Back can restore the existing document without running start() again.
    window.addEventListener("pageshow",()=>{
      showAction(scene(state));
      $("primary").disabled=false;
    },{once:true});
    return record.click();
  }
  if(view.action==="reset")return reset();
  if(view.action==="deadline")return changeTime(clock(view.nextBy));
  if(view.action==="connect")return connect();
  if(view.action==="sample"){
    // Filling the invitation is local. Contact still needs a separate consent.
    clearError();
    state.busy=true;
    $("primary").disabled=true;
    $("url").disabled=true;
    try{
      state.url=(await api("/sample-invitation")).url;
    }finally{
      state.busy=false;
      render();
      $("url").focus({preventScroll:true});
    }
    return;
  }
  if(view.action!=="review")return;
  const ref=location.origin+"/"+site.network+"#confirm_exchange";
  const plan=live.actions.prepare({kind:"action",action:ref,arguments:{exchangeId:requestId}});
  const receipts=await live.actions.execute(plan,review,crypto.randomUUID());
  if(receipts?.[0]?.status==="unknown")escapeError(Error(receipts[0].error));
}
async function start(){
  void loadVehicles().catch(err=>console.warn(err));
  site=await api("/site.json");
  const ticket=new URL(location.href).searchParams.get("trip");
  page.host=site.id==="A"&&!ticket;
  page.issuer=site.id;
  $("site").textContent=site.name;
  $("chatlink").onclick=()=>$("assistant").scrollIntoView();
  $("about").onclick=()=>ask("About this demo","Three carriers, one exchange","Each demo carrier keeps its own tickets. Your browser asks their agents for signed offers. The guided demo scripts which tools to call. The optional chat uses your AI provider.\n\nAdding a link brings an offer into the search. Only enrolled carriers can trade. Dusk Shuttle coordinates one decision after you confirm. You can check each carrier’s record afterward.","Got it");
  if(page.host){
    credentials=loadSession()||await api("/session",{});
    state.by=credentials.by??1110;state.exchange=credentials.exchange;
    if(state.exchange){
      state.phase="pending";
      if(Number.isInteger(credentials.recordIndex))state.recordIndex=credentials.recordIndex;
    }
    requestId=state.exchange||crypto.randomUUID();
    $("by").value=clock(state.by);
    $("by").onchange=()=>changeTime($("by").value);
    $("by").onkeydown=e=>{if(e.key==="Enter")$("by").blur();};
    $("plus").onclick=()=>changeTime(clock(Math.min(state.by+1,curtain)));
    $("minus").onclick=()=>changeTime(clock(Math.max(state.by-1,0)));
    $("challenge").onclick=()=>{
      const {tryBy}=scene(state);
      if(tryBy===undefined)return;
      changeTime(clock(tryBy));
      $("plus").focus({preventScroll:true});
    };
    $("reset").onclick=reset;
    $("primary").onclick=()=>act().catch(escapeError);
    save();
  }else{
    credentials={session:ticket||crypto.randomUUID()};
    $("heading").textContent=site.name;
    $("story").textContent=ticket?"Carrier booking record · Refresh to verify":"Demo network · "+site.origin+"/"+site.network;
    $("note").textContent="Synthetic booking · "+site.origin;
  }
  state.offers[site.id]=await api("/offer/"+credentials.session);
  if(!page.host && state.offers[site.id].data.exchange){
    state.phase="committed";
    const t=state.offers[site.id].data;
    document.querySelector("main").classList.add("record");
    const title=document.createElement("em");
    title.textContent="ticket";
    $("heading").replaceChildren(names[t.rider]+"’s ",title);
    $("story").textContent=t.name+" lists "+names[t.rider]+" on "+t.number+". Match exchange #"+exchangeNumber(t.exchange)+" across the three carriers to verify the swap.";
    if(location.hash==="#from-exchange" && history.length>1){
      const back=$("about");
      back.textContent="← Back to exchange";
      back.onclick=()=>history.back();
      $("story").after(back);
    }
  }
  page.read=()=>({arrivalBy:clock(state.by),status:state.phase,seat:trips().find(t=>t.rider==="P1")||trips()[0],
    ...(page.host && state.phase==="search" && state.offers.C ? {matchSummary:scene(state).story} : {}),
    exchangeId:matched()&&state.phase==="search"?requestId:null,linked:trips().map(t=>t.name)});
  page.setTime=changeTime;page.submit=submit;
  render();
  const booted=await boot("#agent-app");
  live=booted.engine;
  live.onActionConfirm=review;
  if(page.host&&state.exchange)void poll();
}
start().catch(escapeError);
