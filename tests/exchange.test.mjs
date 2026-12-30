import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { Carrier, roles } from "../carrier.mjs";
import { accepts, match, minutes } from "../web/match.js";
import { documents } from "../networks.mjs";

function fixture(t,{disk=false}={}) {
  const dir=disk?mkdtempSync(join(tmpdir(),"between-test-")):null;
  const cs={};
  function reopen(){
    for(const id of roles){
      cs[id]?.db.close();
      cs[id]=new Carrier(id,dir?join(dir,id+".sqlite"):":memory:","https://"+id.toLowerCase()+".example");
    }
    const pins=Object.fromEntries(roles.map(k=>[k,{origin:cs[k].origin,key:cs[k].publicKey}]));
    for(const c of Object.values(cs))c.peers=pins;
  }
  reopen();
  t.after(()=>{
    for(const c of Object.values(cs))c.db.close();
    if(dir)rmSync(dir,{recursive:true,force:true});
  });
  const {session,owner}=cs.A.open();
  const fresh=()=>({id:randomUUID(),session,by:1110,offers:roles.map(id=>cs[id].offer(session))});
  const send=async(peer,method,payload)=>cs[peer][method](payload);
  const seats=()=>roles.map(id=>cs[id].inventory(session));
  return {cs,session,owner,plan:fresh(),send,seats,reopen,fresh};
}

test("No feasible pair. Exactly one cycle at 18:00 and none at 17:59",t=>{
  const {plan}=fixture(t);
  const offers=plan.offers.map(o=>o.data);
  for(const first of offers){
    const pair=offers.filter(o=>o!==first);
    assert.equal(match(pair,1110),null);
    assert.equal(accepts(pair[0],pair[1])&&accepts(pair[1],pair[0]),false);
    assert.equal(offers.filter(o=>accepts(first,o)).length,1);
  }
  assert.equal(match(offers,minutes("17:59")),null);
  assert.deepEqual(match(offers,minutes("18:00")),{A:"P3",B:"P1",C:"P2"});
  assert.equal(match(offers,minutes("20:00")),null);
  assert.throws(()=>minutes("18:60"));
  for(const field of ["day","route","fare","earliest"]){
    const changed=structuredClone(offers);
    changed[2][field]=2000;
    assert.equal(match(changed,1110),null);
  }
});

test("Discovery starts with B only and transports named fields through an unbound slot",()=>{
  const docs=documents("A","https://b.example");
  assert.equal(docs["/agent-manifest.json"].peer_policy.mode,"open");
  assert.deepEqual(docs["/links.json"].networks.shuttle,{});
  const net=docs["/shuttle.network.json"];
  assert.ok(net.link_slots.third_carrier);
  assert.ok(net.tools[0].tools.includes("https://b.example/rail"));
  assert.deepEqual(net.tools[0].allow.from_downstream.sly_data,["offer"]);
  assert.deepEqual(net.tools[0].allow.to_downstream.sly_data,["demo"]);
});

test("Reject a changed offer, a foreign trip, an invalid owner or changed terms under the same ID",t=>{
  const {cs,owner,plan,session}=fixture(t);
  cs.A.authorize(session,owner);
  assert.throws(()=>cs.A.authorize(session,randomUUID()));
  const altered=structuredClone(plan);
  altered.offers[1].data.arrive=960;
  assert.throws(()=>cs.A.begin(altered),/Unverified/);
  altered.offers[1]=cs.B.offer(randomUUID());
  assert.throws(()=>cs.A.begin(altered),/not active/);
  cs.A.begin(plan);
  assert.throws(()=>cs.A.begin({...plan,by:1100}),/already bound/);
  assert.throws(()=>cs.A.status(plan.id,randomUUID()),/not found/);
});

test("A lost start cannot arrive after the owner has recovered a non-start",t=>{
  const {cs,plan,session,seats}=fixture(t);
  assert.equal(cs.A.recover(plan.id,session).status,"not_started");
  assert.throws(()=>cs.A.begin(plan),/closed/);
  assert.ok(seats().every(s=>s.version===1 && !s.hold));
});

test("Only one contender wins. Duplicated deliveries have one effect and a private claim",async t=>{
  const {cs,plan,session,seats,send}=fixture(t);
  cs.A.begin(plan);
  assert.throws(()=>cs.A.begin({...plan,id:randomUUID()}),/pending/);
  await cs.A.settle(plan.id,async(...args)=>{
    const result=await send(...args);
    assert.deepEqual(result,await send(...args));
    return result;
  });
  cs.A.begin(plan);
  await cs.A.settle(plan.id,send);
  assert.deepEqual(seats().map(s=>s.rider),["P3","P1","P2"]);
  assert.ok(seats().every(s=>s.version===2 && s.exchange===plan.id && !s.hold));
  const status=cs.A.status(plan.id,session);
  assert.equal(status.status,"committed");
  assert.match(status.claim,/^[0-9A-F]{8}$/);
  assert.ok(status.records.every(r=>!Object.hasOwn(r.data,"claim")));
  assert.throws(()=>cs.A.begin({...plan,id:randomUUID()}),/changed/);
});

test("An explicit refusal restores all originals and a new proposal can succeed",async t=>{
  const {cs,plan,session,seats,send,fresh}=fixture(t);
  cs.A.begin({...plan,refuse:true});
  await cs.A.settle(plan.id,send);
  assert.equal(cs.A.status(plan.id,session).status,"aborted");
  assert.deepEqual(seats().map(s=>s.rider),["P1","P2","P3"]);
  assert.ok(seats().every(s=>!s.hold && s.version===1));
  const retry=fresh();
  cs.A.begin(retry);
  await cs.A.settle(retry.id,send);
  assert.equal(cs.A.status(retry.id,session).status,"committed");
});

test("A changed participant version cannot move a seat",async t=>{
  const {cs,plan,session,seats,send}=fixture(t);
  cs.A.begin(plan);
  cs.C.put("seat/"+session,{...cs.C.inventory(session),version:2});
  await cs.A.settle(plan.id,send);
  assert.equal(cs.A.status(plan.id,session).status,"aborted");
  assert.deepEqual(seats().map(s=>s.rider),["P1","P2","P3"]);
  assert.ok(seats().every(s=>!s.hold));
});

test("Abort before a delayed prepare prevents a late hold",async t=>{
  const {cs,plan,session,seats,send}=fixture(t);
  let late;
  cs.A.begin(plan);
  await cs.A.settle(plan.id,async(peer,op,data)=>{
    if(peer==="B" && op==="prepare"){late=data;throw Error("lost");}
    return send(peer,op,data);
  });
  assert.equal(cs.A.status(plan.id,session).status,"aborted");
  assert.equal(cs.B.prepare(late).data.yes,false);
  assert.ok(seats().every(s=>!s.hold && s.version===1));
});

test("An ack lost after commit survives a full restart, preserving the same decision",async t=>{
  const {cs,plan,session,seats,send,reopen}=fixture(t,{disk:true});
  cs.A.begin(plan);
  await cs.A.settle(plan.id,async(peer,op,data)=>{
    const answer=await send(peer,op,data);
    if(peer==="C" && op==="finish")throw Error("ack lost");
    return answer;
  });
  assert.equal(cs.A.status(plan.id,session).status,"pending");
  assert.ok(seats().every(s=>s.version===2));
  reopen();
  assert.deepEqual(cs.A.pending(),[plan.id]);
  await cs.A.settle(plan.id,send);
  assert.equal(cs.A.recover(plan.id,session).status,"committed");
  assert.deepEqual(seats().map(s=>s.rider),["P3","P1","P2"]);
  assert.ok(seats().every(s=>s.version===2));
  assert.deepEqual(cs.A.pending(),[]);
});

test("A lost vote leaves the participant locked until the abort reaches it",async t=>{
  const {cs,plan,session,seats,send,reopen}=fixture(t,{disk:true});
  cs.A.begin(plan);
  await cs.A.settle(plan.id,async(peer,op,data)=>{
    if(peer==="C"){
      if(op==="prepare")await send(peer,op,data);
      throw Error("carrier disconnected");
    }
    return send(peer,op,data);
  });
  reopen();
  assert.equal(cs.A.status(plan.id,session).status,"pending");
  assert.equal(cs.C.inventory(session).hold,plan.id);
  assert.equal(cs.C.offer(session).data.available,false);
  await cs.A.settle(plan.id,send);
  assert.equal(cs.A.status(plan.id,session).status,"aborted");
  assert.ok(seats().every(s=>s.version===1 && !s.hold));
});
