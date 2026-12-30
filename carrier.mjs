import { DatabaseSync } from "node:sqlite";
import { generateKeyPairSync, sign, verify, createPublicKey, randomUUID } from "node:crypto";
import { match } from "./web/match.js";

export const roles = ["A", "B", "C"];
export const routes = {
  A: { name: "Dusk Shuttle", mode: "Shuttle", network: "shuttle", number: "DS 208", rider: "P1", depart: 1200, arrive: 1320, earliest: 0, latest: 1110 },
  B: { name: "Pine Rail", mode: "Rail", network: "rail", number: "PR 416", rider: "P2", depart: 960, arrive: 1080, earliest: 1020, latest: 1230 },
  C: { name: "Tide Coach", mode: "Coach", network: "coach", number: "TC 618", rider: "P3", depart: 1080, arrive: 1200, earliest: 1140, latest: 1439 },
};
export const isId = s => typeof s === "string" && /^[a-f0-9-]{36}$/.test(s);
export function requireThat(ok, message) {
  if (!ok) throw Error(message);
}
const bytes = body => Buffer.from(JSON.stringify(body));
const ticketKey = (session, id) => session + "/" + id;
const same = (a,b) => JSON.stringify(a) === JSON.stringify(b);

// Each instance owns its own database. The demo server provisions three key
// pairs on first use and distributes only the pinned public keys for settlement.
export class Carrier {
  constructor(id, file, origin) {
    this.id = id;
    this.origin = origin;
    this.db = new DatabaseSync(file);
    this.db.exec("PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS records(k TEXT PRIMARY KEY,v TEXT NOT NULL)");
    this.read = this.db.prepare("SELECT v FROM records WHERE k=?");
    this.write = this.db.prepare("INSERT OR REPLACE INTO records(k,v) VALUES (?,?)");
    if (!this.get("identity")) {
      const pair = generateKeyPairSync("ed25519");
      this.put("identity",pair.privateKey.export({type:"pkcs8",format:"pem"}));
      this.put("terms", { ...routes[id], issuer:id, day:"2027-01-10", route:"Bay City → Marrow Point", fare:2400, version:1 });
    }
    this.key = this.get("identity");
    this.publicKey = createPublicKey(this.key).export({type:"spki",format:"pem"});
  }

  get(key) { return JSON.parse(this.read.get(key)?.v ?? "null"); }
  put(key, data) { this.write.run(key, JSON.stringify(data)); }
  atomic(fn) {
    this.db.exec("BEGIN IMMEDIATE");
    try { const result = fn(); this.db.exec("COMMIT"); return result; }
    catch (e) { this.db.exec("ROLLBACK"); throw e; }
  }

  seal(body) {
    const data = {...body, issuer:this.id, origin:this.origin};
    return {data, signature:sign(null,bytes(data),this.key).toString("base64url")};
  }
  check(envelope, id, kind) {
    const {data, signature} = envelope ?? {};
    const peer = this.peers[id];
    requireThat(peer && data?.issuer === id && data.origin === peer.origin &&
      data.kind === kind && typeof signature === "string" &&
      verify(null, bytes(data), peer.key, Buffer.from(signature,"base64url")), "Unverified carrier " + id);
    return data;
  }

  open() {
    const session = randomUUID(), owner = randomUUID();
    this.put("owner/"+session,owner);
    return {session,owner};
  }
  authorize(session, owner) {
    requireThat(isId(session) && isId(owner) && owner === this.get("owner/"+session), "Invalid demo session");
  }
  // The immutable baseline is a standing offer in this operator's database.
  // Materialize only changed bookings. Public reads never create reservations.
  inventory(session) {
    requireThat(isId(session), "Invalid trip");
    return this.get("seat/"+session) ?? {
      rider:this.get("terms").rider, version:1, hold:null, exchange:null
    };
  }
  offer(session) {
    const seat = this.inventory(session);
    return this.seal({...this.get("terms"), kind:"offer", session,
      offerId:ticketKey(session,this.id+"-"+seat.version), rider:seat.rider,
      version:seat.version, exchange:seat.exchange, available:!seat.hold && !seat.exchange});
  }
  validate(plan) {
    requireThat(isId(plan?.id) && isId(plan.session) && Array.isArray(plan.offers) && plan.offers.length === 3, "Incomplete exchange");
    const terms = roles.map((id,i)=>this.check(plan.offers[i],id,"offer"));
    requireThat(terms.every(t=>t.session===plan.session && t.available), "Offer is not active for this run");
    const owners = match(terms,plan.by);
    requireThat(owners,"No compatible cycle");
    return owners;
  }

  begin(input) {
    requireThat(this.id==="A" && isId(input.id), "Invalid initiator");
    const plan = {id:input.id,session:input.session,offers:input.offers,by:input.by,refuse:input.refuse===true};
    const existing = this.get("tx/"+plan.id);
    if (existing) {
      requireThat(same(plan,existing.plan),"Exchange ID already bound");
      return existing;
    }
    requireThat(!this.get("unstarted/"+plan.session+"/"+plan.id),"Exchange was closed before it started");
    const previousId=this.get("latest/"+plan.session);
    if(previousId)requireThat(this.get("tx/"+previousId)?.done,"An exchange is still pending");
    const owners = this.validate(plan);
    const deadline = Date.now()+15000;
    const tx = {plan,owners,deadline,decision:null,acks:[],done:false};
    const current = this.inventory(plan.session);
    requireThat(same(this.offer(plan.session),plan.offers[0]), "Shuttle ticket changed");
    this.atomic(()=>{
      this.put("seat/"+plan.session,{...current,hold:plan.id});
      this.put("latest/"+plan.session,plan.id);
      this.put("tx/"+plan.id,tx);
    });
    return tx;
  }

  // A prepared seat stays reserved until the signed final decision arrives.
  prepare(message) {
    const {plan,deadline} = this.check(message,"A","prepare");
    const owners = this.validate(plan);
    const {session,id} = plan, key="participant/"+id;
    const previous = this.get(key);
    if (previous) {
      requireThat(same(previous.plan,plan), "Plan changed");
      return previous.vote;
    }
    const seat = this.inventory(session);
    const yes = deadline>Date.now() && !(this.id==="C" && plan.refuse) &&
      same(this.offer(session),plan.offers[roles.indexOf(this.id)]);
    const vote = this.seal({kind:"vote",id,session,yes,deadline,plan});
    this.atomic(()=>{
      if (yes) this.put("seat/"+session,{...seat,hold:id});
      this.put(key,{vote,plan,next:owners[this.id],receipt:null});
    });
    return vote;
  }

  applySeat(session,id,next,commit) {
    const seat = this.inventory(session);
    if (commit) {
      requireThat(seat.hold===id, "Missing reservation");
      this.put("seat/"+session,{rider:next, version:seat.version+1,exchange:id,hold:null,claim:randomUUID()});
    } else if (seat.hold===id) {
      this.put("seat/"+session,{...seat,hold:null});
    }
  }
  decide(id,votes) {
    const tx = this.get("tx/"+id);
    if (tx.decision) return tx;
    const {session} = tx.plan;
    const commit = tx.deadline>Date.now() && this.inventory(session).hold===id &&
      ["B","C"].every(peer=>{
        if (!votes[peer]) return false;
        const v=this.check(votes[peer],peer,"vote");
        return v.yes && same(v.plan,tx.plan) && v.deadline===tx.deadline;
      });
    this.atomic(()=>{
      this.applySeat(session,id,tx.owners.A,commit);
      tx.decision = this.seal({kind:"decision",plan:tx.plan,commit});
      this.put("tx/"+id,tx);
    });
    return tx;
  }

  finish(message) {
    const {plan,commit}=this.check(message,"A","decision");
    const {id,session}=plan, key="participant/"+id;
    const record=this.get(key);
    if (record) requireThat(same(record.plan,plan),"Different proposal");
    // If ABORT overtakes PREPARE, remember a no vote so a late prepare
    // cannot capture a ticket after the coordinator has finished.
    const state=record ?? {plan,vote:this.seal({kind:"vote",session,id,yes:false,plan})};
    if (state.receipt) {
      requireThat(state.receipt.data.commit===commit,"Conflicting decision");
      return state.receipt;
    }
    requireThat(!commit || state.vote.data.yes,"Not prepared");
    return this.atomic(()=>{
      this.applySeat(session,id,state.next,commit);
      const seat=this.inventory(session);
      state.receipt=this.seal({kind:"receipt",id,session,commit,rider:seat.rider,version:seat.version});
      this.put(key,state);
      return state.receipt;
    });
  }

  // The caller is the original provider. Only its authorized rider can
  // retrieve this demo boarding reference. It never appears on a public offer.
  claim(message) {
    const {session,id,rider}=this.check(message,"A","claim");
    const seat=this.inventory(session);
    requireThat(seat.exchange===id && seat.rider===rider, "Ticket is not ready");
    return this.seal({kind:"claim",id,session,rider,code:seat.claim.slice(0,8).toUpperCase()});
  }
  status(id,session) {
    const tx=this.get("tx/"+id);
    requireThat(tx?.plan.session===session,"Exchange not found");
    return {id,status:!tx.done?"pending":tx.decision.data.commit?"committed":"aborted",
      records:tx.done?tx.records:undefined,claim:tx.done?tx.claim:undefined};
  }
  // If the browser disappeared before its request reached A, close that ID
  // before reporting a non-start. A delayed POST can never resurrect it.
  recover(id,session) {
    requireThat(this.id==="A" && isId(id) && isId(session),"Invalid recovery");
    return this.atomic(()=>{
      if(this.get("tx/"+id))return this.status(id,session);
      this.put("unstarted/"+session+"/"+id,true);
      return {id,status:"not_started"};
    });
  }
  pending() {
    return this.db.prepare("SELECT k FROM records WHERE k LIKE 'tx/%' AND json_extract(v,'$.done')=0")
      .all().map(row=>row.k.slice(3));
  }

  async settle(id, send) {
    let tx=this.get("tx/"+id);
    if (!tx || tx.done) return;
    const remote=["B","C"];
    const {session}=tx.plan;
    if (!tx.decision) {
      const votes={};
      if (Date.now()<tx.deadline) {
        const request=this.seal({kind:"prepare",plan:tx.plan,deadline:tx.deadline});
        await Promise.all(remote.map(async peer=>{
          try { votes[peer]=await send(peer,"prepare",request); }
          catch { /* Missing vote means abort. Delivery may have succeeded. */ }
        }));
      }
      tx=this.decide(id,votes);
    }
    const commit=tx.decision.data.commit;
    for (const peer of remote) {
      if (tx.acks.includes(peer)) continue;
      try {
        const receipt=this.check(await send(peer,"finish",tx.decision),peer,"receipt");
        requireThat(receipt.id===id && receipt.session===session && receipt.commit===commit &&
          (!commit || receipt.rider===tx.owners[peer]),"Unexpected receipt");
        tx.acks.push(peer);
        this.put("tx/"+id,tx);
      } catch { /* Reconcile the original decision on the next pass. */ }
    }
    if (tx.acks.length!==2) return;
    const records=await Promise.all(roles.map(peer=>peer==="A"?this.offer(session):send(peer,"offer",session)));
    roles.forEach((peer,i)=>{
      const t=this.check(records[i],peer,"offer");
      requireThat(t.session===session && (commit ? t.exchange===id && t.rider===tx.owners[peer] :
        t.rider===tx.plan.offers[i].data.rider && t.available && t.version>=tx.plan.offers[i].data.version),
        "Owners do not match");
    });
    if (commit) {
      const rider=tx.plan.offers[0].data.rider;
      const issuer=roles.find(role=>tx.owners[role]===rider);
      const claim=this.check(await send(issuer,"claim",this.seal({kind:"claim",session,id,rider})),issuer,"claim");
      requireThat(claim.session===session && claim.id===id && claim.rider===rider,"Invalid claim");
      tx.claim=claim.code;
    }
    tx.records=records;
    tx.done=true;
    this.put("tx/"+id,tx);
  }
}
