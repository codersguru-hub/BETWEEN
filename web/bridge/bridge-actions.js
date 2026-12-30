export function registerActions(actions) {
  actions.register({
    name:"read_offer", description:"Read the operator's public synthetic seat offer for this trip. The signed offer travels in private context.",
    availability:"bridge", effect:"read", callerOrigins:["*"],
    slyData:{reads:["demo"],writes:["offer"]},
    inputSchema:{type:"object",properties:{},additionalProperties:false},
    async execute(args,{slyData}){
      if(!/^[0-9a-f-]{36}$/.test(slyData.demo))return {ok:false,reason:"A demo trip reference is required."};
      const response=await fetch("/offer/"+slyData.demo);
      if(!response.ok)throw Error("Offer unavailable");
      const offer=await response.json();
      const {depart,arrive,available,mode}=offer.data;
      return {ok:true,depart,arrive,mode,available,sly_data:{offer}};
    }
  });
}
