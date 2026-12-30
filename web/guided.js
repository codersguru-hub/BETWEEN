import {Engine} from "/runtime/engine.js";

// No-key access uses the published networks, runtime and bridges with a
// deterministic tool selector. No offer comes from a model response.
// An independent boot() instance provides the standard live BYOK chat.
export class GuidedSearch extends Engine {
  async resolveRemote(...args) {
    const remote=await super.resolveRemote(...args);
    const entries=this.actions.catalog({base:remote.base,network:remote.network.name});
    if(!entries.some(e=>e.name==="read_offer" && e.effect==="read" && e.availability==="bridge")){
      throw Error("The carrier must publish a read-only offer through its bridge.");
    }
    return remote;
  }
  async _compile(base,manifest,entry,opts) {
    const compiled=await super._compile(base,manifest,entry,opts);
    const top=opts?.isTop;
    compiled.llm={baseUrl:"browser://mock", mock:true,chat:async ({messages,tools})=>{
      if(messages.at(-1).role==="tool")return {content:"Search complete.",toolCalls:[]};
      const name=top?this.requested:"website_read_offer";
      if(!tools.some(t=>t.function.name===name))throw Error("This carrier has no compatible read action.");
      return {content:"",toolCalls:[{id:crypto.randomUUID(),type:"function",function:{
        name,arguments:JSON.stringify(top?{request:"Read the public demo offer."}:{})
      }}]};
    }};
    return compiled;
  }
  async read(peer,session,url,approve) {
    if(!this.top) await this.loadTop();
    const slot="third_carrier";
    if(peer==="C"){
      // Never let a previously saved slot stand in for the URL entered now.
      delete this.top.network.links[slot];
      this._forgetLink(this.top.base,this.top.network.name,slot);
      this.onLinkRequired=async ()=>url;
    }
    this.onConsent=async info=> {
      if(info.kind!=="network"||info.peerOrigin!==new URL(url).host)return "decline";
      return await approve(info.peerOrigin)?"allow":"decline";
    };
    this.resetHistory();
    this.requested=peer==="B"?"rail":slot;
    const result=await this.runTurn("Read a conditional offer.",{slyData:{demo:session}});
    // Retain the verified copy in the page, separately for each origin.
    const offer=result.slyData?.offer;
    if(!offer)throw Error("No offer received. Check the address and allow the read to continue.");
    return offer;
  }
}
