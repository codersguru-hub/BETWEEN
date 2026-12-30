import test from "node:test";
import assert from "node:assert/strict";
import { randomInt, randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { start } from "../server.mjs";

test("HEAD matches GET metadata, sends no body and never writes carrier data",async t=>{
  const dir=await mkdtemp(join(tmpdir(),"between-http-"));
  const app=await start({dir,port:randomInt(20000,45000),localNames:false});
  t.after(async()=>{
    await app.close();
    await rm(dir,{recursive:true,force:true});
  });
  const changes=()=>Object.values(app.stores).map(s=>s.db.prepare("SELECT total_changes() AS n").get().n);
  const before=changes();
  const trip=randomUUID();
  for(const [id,origin] of Object.entries(app.origins)){
    const routes=["/","/index.html","/?trip="+trip,"/vehicles.svg","/app.js","/styles.css",
      "/runtime/index.js","/bridge/action-bridge.html","/agent-manifest.json","/links.json",
      "/.well-known/nsdeploy.json","/issuer.json","/site.json","/offer/"+trip];
    const manifest=await (await fetch(origin+"/agent-manifest.json")).json();
    routes.push(new URL(manifest.networks[0].hocon,origin).pathname);
    if(id==="A")routes.push("/sample-invitation");
    const missing=["/unknown","/session","/verify","/confirm","/status","/settlement/prepare",
      "/settlement/finish","/settlement/claim"];
    for(const path of [...routes,...missing]){
      const url=origin+path;
      const get=await fetch(url);
      const length=(await get.arrayBuffer()).byteLength;
      const head=await fetch(url,{method:"HEAD"});
      assert.equal(get.status,missing.includes(path)?404:200,url);
      assert.equal(head.status,get.status,url);
      assert.equal((await head.arrayBuffer()).byteLength,0,url);
      assert.equal(head.headers.get("content-length"),String(length),url);
      assert.equal(head.headers.get("cache-control"),"no-store",url);
      for(const key of ["content-type","access-control-allow-origin","referrer-policy","x-content-type-options"]){
        assert.equal(head.headers.get(key),get.headers.get(key),url+" "+key);
      }
    }
  }
  assert.deepEqual(changes(),before);
});
