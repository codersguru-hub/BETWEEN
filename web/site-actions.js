// The widget, guided search and local confirmation share a single page state.
export const page = {};
const empty={type:"object",additionalProperties:false,properties:{}};
export function registerActions(actions) {
  if(!page.host){
    actions.register({name:page.issuer==="A"?"read_ticket":"read_offer",effect:"read",description:"Read the current demo ticket and its status.",inputSchema:empty,execute:()=>page.read()});
    return;
  }
  actions.register({name:"read_ticket",description:"Read Ahmed's current departure, deadline and match status.",effect:"read",inputSchema:empty,execute:()=>page.read()});
  actions.register({name:"set_deadline",description:"Update the arrival preference in this browser, e.g. 18:30. Does not exchange a ticket.",effect:"write",
    inputSchema:{type:"object",additionalProperties:false,required:["time"],properties:{time:{type:"string",minLength:5,maxLength:5}}},
    execute:({time})=>page.setTime(time)});
  actions.register({name:"confirm_exchange",description:"Review and approve the active three-person exchange on Ahmed's carrier. Use only after an explicit request.",effect:"irreversible",
    inputSchema:{type:"object",additionalProperties:false,required:["exchangeId"],properties:{exchangeId:{type:"string",minLength:1,maxLength:40}}},
    execute:({exchangeId})=>page.submit(exchangeId)});
}
