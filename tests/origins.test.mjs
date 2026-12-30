import test from "node:test";
import assert from "node:assert/strict";
import {publicOrigins} from "../server.mjs";
import {documents} from "../networks.mjs";

test("Configured HTTPS origins bind each carrier and publish only rail on the shuttle",()=>{
  assert.equal(publicOrigins(undefined),null);
  const origins=publicOrigins("https://dusk.example/, https://pine.example, https://tide.example");
  assert.deepEqual(origins,{A:"https://dusk.example",B:"https://pine.example",C:"https://tide.example"});
  const data=JSON.stringify(documents("A",origins.B));
  assert.ok(data.includes(origins.B+"/rail"));
  assert.ok(!data.includes(origins.C));
});

test("Incomplete, duplicate, insecure or path-based carrier settings fail closed",()=>{
  for(const first of ["","http://dusk.example","https://pine.example","https://PINE.example:443",
    "https://dusk.example/shuttle","https://user@dusk.example","https://dusk.example?x=1","https://dusk.example/#a"]){
    assert.throws(()=>publicOrigins(first+",https://pine.example,https://tide.example"));
  }
  assert.throws(()=>publicOrigins("https://dusk.example,https://pine.example"));
});
