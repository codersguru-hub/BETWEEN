import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { mkdirSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { join } from "node:path";
import { Carrier, requireThat, roles, routes, isId } from "./carrier.mjs";
import { documents } from "./networks.mjs";

const here=fileURLToPath(new URL(".",import.meta.url));
const mime={html:"text/html",css:"text/css",js:"text/javascript",mjs:"text/javascript",svg:"image/svg+xml"};
const assets=new Set(["/index.html","/app.js","/styles.css","/match.js","/story.js","/guided.js","/site-actions.js","/bridge/bridge-actions.js","/vehicles.svg"]);

async function bodyOf(req) {
  let data="";
  req.setEncoding("utf8");
  for await(const chunk of req) {
    data+=chunk;
    requireThat(data.length<50000,"Request too large");
  }
  return JSON.parse(data);
}

// HTTPS terminates at the proxy. The published origins also identify issuers
// in signed offers, so never infer them from a request or forwarded header.
export function publicOrigins(setting) {
  if(setting===undefined)return null;
  const urls=setting.split(",").map(s=>new URL(s.trim()));
  requireThat(urls.length===roles.length && new Set(urls.map(u=>u.hostname)).size===roles.length,
    "Expected three distinct carrier hosts");
  for(const u of urls) requireThat(u.protocol==="https:" && u.href===u.origin+"/",
    "Expected HTTPS origins without credentials, paths, query strings or fragments");
  return Object.fromEntries(roles.map((id,i)=>[id,urls[i].origin]));
}

export async function start({port=4171,dir=join(here,".state"),localNames=true,published}={}) {
  const external=publicOrigins(published);
  mkdirSync(dir,{recursive:true});
  const servers=[], stores={}, ports={}, origins={}, workers=new Set();
  for(const [index,id] of roles.entries()){
    ports[id]=port+index;
    const host=localNames?routes[id].network+".localhost":"127.0.0.1";
    origins[id]=external?.[id] ?? "http://"+host+":"+ports[id];
    stores[id]=new Carrier(id,join(dir,id+".sqlite"),origins[id]);
  }
  const pins=Object.fromEntries(roles.map(id=>[id,{origin:origins[id],key:stores[id].publicKey}]));
  // This transport is deliberately limited to the two enrolled demo issuers.
  // Never turn a visitor's link into an arbitrary server-side fetch.
  async function send(id,method,value) {
    requireThat(["B","C"].includes(id),"Unknown destination");
    const read=method==="offer";
    const path=read?"/offer/"+value:"/settlement/"+method;
    const response=await fetch("http://127.0.0.1:"+ports[id]+path,{
      method:read?"GET":"POST",headers:{"Content-Type":"application/json"},
      body:read?undefined:JSON.stringify(value),signal:AbortSignal.timeout(2500),redirect:"error"
    });
    requireThat(response.ok,"Carrier unavailable");
    return response.json();
  }
  function reconcile(){
    for (const id of stores.A.pending()) {
      if(workers.has(id)) continue;
      workers.add(id);
      stores.A.settle(id,send).catch(e=>console.warn("Will reconcile",id,e.message)).finally(()=>workers.delete(id));
    }
  }
  for(const id of roles) {
    const store=stores[id];
    store.peers=pins;
    const docs=documents(id,origins.B);
    const server=createServer(async (req,res)=>{
      const head=req.method==="HEAD";
      const sendBody=(status,type,body)=>{
        res.writeHead(status,{"Content-Type":type+"; charset=utf-8","Content-Length":Buffer.byteLength(body)});
        res.end(head?undefined:body);
      };
      const json=(value,status=200)=>sendBody(status,"application/json",JSON.stringify(value));
      res.setHeader("Cache-Control","no-store");
      res.setHeader("X-Content-Type-Options","nosniff");
      res.setHeader("Referrer-Policy","no-referrer");
      try {
        const path=new URL(req.url,"http://localhost").pathname;
        if(req.method==="GET"||head){
          if(Object.hasOwn(docs,path) || path.startsWith("/offer/") || path==="/issuer.json") {
            res.setHeader("Access-Control-Allow-Origin","*");
            if(path.startsWith("/offer/"))return json(store.offer(path.slice(7)));
            if(path==="/issuer.json")return json(pins[id]);
            return json(docs[path]);
          }
          if(path==="/site.json")return json({id,origin:origins[id],name:routes[id].name,
            ...(id==="A"?{rail:origins.B}:{}),network:routes[id].network});
          // Out-of-band invitation for a judge with only one browser. The
          // coordinator network itself has no binding or offer for this slot.
          if(id==="A"&&path==="/sample-invitation")return json({url:origins.C+"/coach"});
          const file=path==="/"?"/index.html":path;
          const runtime=/^\/runtime\/(generated\/)?[a-zA-Z0-9._-]+\.m?js$/.test(file);
          if (assets.has(file)||runtime||file==="/bridge/action-bridge.html"){
            const root=runtime?".":"web";
            const bytes=await readFile(join(here,root,file));
            return sendBody(200,mime[file.split(".").pop()],bytes);
          }
        }
        if(req.method==="POST" && req.headers["content-type"]==="application/json"){
          const body=await bodyOf(req);
          if(id!=="A" && ["/settlement/prepare","/settlement/finish","/settlement/claim"].includes(path))
            return json(store[path.split("/").pop()](body));
          if(id==="A"){
            const caller=req.headers.origin;
            requireThat(!caller || caller===origins.A || (!external &&
              ["http://127.0.0.1:"+port,"http://localhost:"+port].includes(caller)),"Use the shuttle site");
            if(path==="/session")return json(store.open());
            store.authorize(body.session,req.headers["x-demo-owner"]);
            if(path==="/verify"){
              requireThat(["B","C"].includes(body.peer),"Invalid issuer");
              const offer=store.check(body.offer,body.peer,"offer");
              requireThat(offer.session===body.session && offer.origin===body.origin && offer.available,"Offer unavailable");
              return json({ok:true});
            }
            if(path==="/confirm"){
              const tx=store.begin(body);
              json({id:tx.plan.id,status:"pending"},202);
              setImmediate(reconcile);
              return;
            }
            if(path==="/status" && isId(body.id))return json(store.recover(body.id,body.session));
          }
        }
        return json({error:"Not found"},404);
      } catch(e) {
        if(!res.headersSent) json({error:e.code==="ENOENT"?"Not found":e.message},e.code==="ENOENT"?404:400);
      }
    });
    await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(ports[id],"127.0.0.1",resolve);});
    servers.push(server);
  }
  const timer=setInterval(reconcile,1500);
  reconcile();
  return {origins,stores,async close(){
    clearInterval(timer);
    await Promise.all(servers.map(s=>new Promise(resolve=>s.close(resolve))));
    for(const c of Object.values(stores))c.db.close();
  }};
}
if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url){
  const {origins}=await start({port:Number(process.env.BETWEEN_PORT||4171),localNames:!process.argv.includes("--ip"),
    published:process.env.BETWEEN_ORIGINS,dir:process.env.BETWEEN_DATA_DIR});
  console.log("BETWEEN · open "+origins.A+"/");
  console.log("Rail · "+origins.B+"/rail\nCoach invitation · "+origins.C+"/coach");
}
