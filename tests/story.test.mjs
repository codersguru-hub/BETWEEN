import test from "node:test";
import assert from "node:assert/strict";
import { roles, routes } from "../carrier.mjs";
import { scene, ticketHint, riderTerms } from "../web/story.js";
import { minutes } from "../web/match.js";

function journey(count=3) {
  const offers=Object.fromEntries(roles.slice(0,count).map(issuer=>[issuer,{
    data:{...routes[issuer],issuer,route:"Bay City → Marrow Point",day:"2027-01-10",fare:2400}
  }]));
  return {offers,by:minutes("18:30"),phase:"search"};
}

test("A first-time visitor sees the stakes and one next step before discovery",()=>{
  const view=scene(journey(1));
  assert.equal(view.action,"connect");
  assert.match(view.story,/19:00.*22:00/);
  assert.doesNotMatch(JSON.stringify(view),/Youssef|Tide Coach|Sara/);
  assert.equal(view.tryBy,undefined);
});

test("Two carriers explain the one-way fit. Filling a link never produces a proposal",()=>{
  const state=journey(2);
  assert.equal(scene(state).action,"sample");
  assert.match(scene(state).story,/train leaves at 16:00.*until 17:00.*90 minutes too late/);
  assert.equal(ticketHint(state.offers,state.by,"P1").fits,true);
  assert.match(ticketHint(state.offers,state.by,"P2").text,/90 minutes/);
  state.url="https://c.example/coach";
  assert.equal(scene(state).action,"connect");
  assert.doesNotMatch(JSON.stringify(scene(state)),/Youssef/);
  assert.equal(scene({...state,busy:true}).action,"wait");
  state.by=minutes("17:59");
  assert.doesNotMatch(scene(state).headline,/You’d make it/);
});

test("Each proposed replacement fits the rider and the one-minute test is reversible",()=>{
  const state=journey();
  const hints=["P1","P2","P3"].map(p=>ticketHint(state.offers,state.by,p).text);
  assert.deepEqual(hints,["Can take Sara’s train","Can take Youssef’s bus","Can take your shuttle"]);
  assert.equal(scene(state).action,"review");
  state.by=scene(state).tryBy;
  assert.equal(state.by,minutes("17:59"));
  assert.equal(scene(state).action,"deadline");
  assert.equal(ticketHint(state.offers,state.by,"P1").fits,false);
  state.by=scene(state).nextBy;
  assert.equal(state.by,minutes("18:00"));
  assert.equal(scene(state).action,"review");
  assert.deepEqual(roles.map(id=>state.offers[id].data.rider),["P1","P2","P3"]);
  state.offers.C.data.fare++;
  assert.notEqual(scene(state).action,"review");
});

test("Neither a pending vote nor a refusal presents a successful exchange",()=>{
  const state=journey();
  const waiting=scene({...state,phase:"pending",offers:{A:state.offers.A}});
  assert.equal(waiting.action,"wait");
  assert.equal(waiting.question,undefined);
  const declined=scene({...state,declined:true,refusalTest:true});
  assert.equal(declined.action,"review");
  assert.equal(declined.question,undefined);
  assert.match(declined.story,/original tickets/);
  assert.match(declined.status,/declined/);
  assert.doesNotMatch(scene({...state,declined:true}).status,/Tide Coach/);
});

test("Verified tickets retain the new owners’ requirements and show the actual claim",()=>{
  const state=journey();
  state.phase="committed";
  state.claim="DEMO1234";
  ["P3","P1","P2"].forEach((rider,i)=>{
    Object.assign(state.offers[roles[i]].data,{rider,exchange:"done"});
  });
  assert.match(scene(state).detail,/DEMO1234/);
  assert.equal(scene(state).action,"records");
  assert.equal(scene(state).button,"Check Ahmed’s record (1/3) →");
  assert.equal(scene(state).question,"Did all three carriers actually update their records?");
  assert.match(scene(state).story,/18:00.*daughter/);
  assert.match(riderTerms(state.offers,"P1",state.by),/18:30/);
  assert.match(riderTerms(state.offers,"P2",state.by),/17:00.*20:30/);
  assert.match(riderTerms(state.offers,"P3",state.by),/19:00/);
  assert.equal(ticketHint(state.offers,state.by,"P1"),null);
});

test("The main button walks the riders in order, then offers a fresh demo",()=>{
  const state={...journey(),phase:"committed",claim:"DEMO1234"};
  for(const [index,name] of ["Ahmed","Sara","Youssef"].entries()){
    const view=scene({...state,recordIndex:index});
    assert.equal(view.action,"records");
    assert.equal(view.rider,"P"+(index+1));
    assert.equal(view.button,"Check "+name+"’s record ("+(index+1)+"/3) →");
  }
  const last=scene({...state,recordIndex:3});
  assert.equal(last.action,"reset");
  assert.equal(last.button,"Start again ↺");
  assert.equal(last.question,scene(state).question);
});
