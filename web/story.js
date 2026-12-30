import { accepts, clock, match } from "./match.js";

export const names = { P1:"Ahmed", P2:"Sara", P3:"Youssef" };
const recordOrder = ["P1","P2","P3"];
const vehicle = { A:"shuttle", B:"train", C:"bus" };
const possessive = rider => rider==="P1" ? "your" : names[rider]+"’s";
const gap = n => n===60 ? "1 hour" : n+" minute"+(n===1?"":"s");

// An offer describes its issuer's original terms even after the seat moves.
// Keep the rider's needs with the person, never with their replacement ticket.
const original = {P1:"A", P2:"B", P3:"C"};
export function riderTerms(offers, rider, by) {
  const offer=offers[original[rider]]?.data;
  if(!offer)return "";
  if(rider==="P1")return "Arrive by "+clock(by);
  const departure="Leave at "+clock(offer.earliest)+" or later";
  return rider==="P2"?departure+" · In by "+clock(offer.latest):departure;
}

// A rider can have a useful lead before the full exchange is possible.
// Only match() can turn three signed offers into a proposal.
export function ticketHint(offers, by, rider) {
  const mine=offers[original[rider]]?.data;
  const tickets=Object.values(offers).map(o=>o.data);
  if(!mine || tickets.length<2 || tickets.some(t=>t.exchange))return null;
  const needs=rider==="P1"?{...mine,latest:by}:mine;
  const other=tickets.find(t=>accepts(needs,t));
  if(other)return {fits:true,text:"Can take "+possessive(other.rider)+" "+vehicle[other.issuer]};
  if(rider==="P2" && !offers.C && offers.A.data.arrive>mine.latest)
    return {fits:false,text:"Your shuttle is "+gap(offers.A.data.arrive-mine.latest)+" too late"};
  if(rider==="P1" && offers.B?.data.arrive>by)
    return {fits:false,text:"The train is "+gap(offers.B.data.arrive-by)+" too late"};
  return {fits:false,text:"No timing fits yet"};
}

function recordAction(index=0) {
  const rider=recordOrder[index];
  if(!rider)return {action:"reset",button:"Start again ↺"};
  return {action:"records",rider,
    button:"Check "+names[rider]+"’s record ("+(index+1)+"/"+recordOrder.length+") →"};
}

export function scene(state) {
  const {offers,by,phase,busy,declined,claim}=state;
  const a=offers.A?.data, b=offers.B?.data, c=offers.C?.data;
  const wait=phase==="pending";
  const done=phase==="committed";
  if(wait)return {
    headline:"Checking all three", accent:"tickets.",
    story:"Each carrier is checking its own booking. You can safely reload this page.",
    status:"Waiting for the carriers", detail:"We’ll show the new tickets only after all three records agree.",
    action:"wait",button:"Checking…"
  };
  if(done)return {
    headline:"You’ll make", accent:"the show.",
    story:"Your train arrives at "+clock(b.arrive)+", an hour before your daughter goes on stage. Thanks to a bus you’ll never ride.",
    status:"No two could swap. All three did.",
    question:"Did all three carriers actually update their records?",
    detail:"Zero new seats · Pine Rail reference "+claim,
    ...recordAction(state.recordIndex)
  };
  const view={
    headline:"Two can’t swap.",accent:"Can three?",
    story:"You’re Ahmed. Your daughter goes on stage at 19:00. Your shuttle arrives at "+clock(a.arrive)+".",
    status:"Every trip is sold out.",
    detail:"Ask Pine Rail’s agent if a passenger can trade tickets with you.",
    action:"connect",button:"Check Pine Rail →"
  };
  if(b){
    const hasLink=!!state.url?.trim();
    Object.assign(view,{
      headline:"You’d make it.",accent:"Sara wouldn’t.",
      story:"Sara’s train leaves at "+clock(b.depart)+". She can’t leave until "+clock(b.earliest)+". Your shuttle gets her there "+gap(a.arrive-b.latest)+" too late.",
      status:"No swap with two carriers.",
      detail:hasLink?"Connect the third carrier to check one more ticket.":"Paste a third carrier’s link or use the demo link to keep going.",
      action:hasLink?"connect":"sample",button:hasLink?"Connect carrier →":"Use demo link →"
    });
    if(by<b.arrive){view.headline="Two tickets.";view.accent="Neither fits.";}
  }
  if(c){
    const valid=match([a,b,c],by);
    if(valid){
      Object.assign(view,{
        headline:"Too late for you.",accent:"Perfect for Sara.",
        story:"Youssef’s bus arrives at "+clock(c.arrive)+". Sara can take it. You can take her train and arrive at "+clock(b.arrive)+".",
        status:by===b.arrive?"An exact fit. All three can swap.":"Three can swap. No pair can.",
        detail:"You keep your ticket until all three carriers agree.",
        action:"review",button:"Review exchange →",tryBy:b.arrive-1
      });
      if(declined)Object.assign(view,{
        headline:"Nobody lost",accent:"a ticket.",
        story:"Each carrier checked its own record. You, Sara and Youssef still have your original tickets.",
        status:state.refusalTest?"Tide Coach declined the test exchange.":"The exchange didn’t go through.",
        detail:"Review the same three tickets and try again.",button:"Review again →"
      });
    }else if(by<b.arrive){
      const diff=b.arrive-by;
      Object.assign(view,{
        headline:diff===1?"One minute.":"Too early.",accent:"No swap.",
        story:"The train arrives at "+clock(b.arrive)+", "+gap(diff)+" after your deadline. That breaks the whole exchange.",
        status:"All three keep their tickets.",detail:"Move your deadline to "+clock(b.arrive)+" to see what changes.",
        action:"deadline",nextBy:b.arrive,button:diff===1?"Add one minute →":"Try "+clock(b.arrive)+" →"
      });
    }else{
      Object.assign(view,{headline:"Three tickets.",accent:"No match.",
        story:"There’s no exchange that meets all three travelers’ needs.",
        status:"All three keep their tickets.",detail:"Start over to check fresh offers.",action:"reset",button:"Start again ↺"});
    }
  }
  if(busy)Object.assign(view,{
    status:"Checking the carrier’s offer…",detail:"Your ticket stays with you.",
    action:"wait",button:"Checking…"
  });
  return view;
}
