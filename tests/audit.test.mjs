import test from "node:test";
import assert from "node:assert/strict";
import {checkLocalOrigin} from "../lib/access.ts";
import {readBody, MAX_BODY} from "../lib/body.ts";
import {savedModel, defaultModel, isModel} from "../app/model-settings.ts";
import {beginAttempt, contextHistory} from "../app/attempt.ts";
import {cost} from "../app/analytics.ts";

test("loopback requests need no login and other hosts or origins are rejected", () => {
  const origin = "http://127.0.0.1:3114";
  const req = new Request(origin, {headers:{host:"127.0.0.1:3114",origin}});
  assert.equal(checkLocalOrigin(req, origin),null);
  assert.equal(checkLocalOrigin(req, "https://example.com").status,503);
  req.headers.set("host","example.com");
  assert.equal(checkLocalOrigin(req, origin).status,403);
  req.headers.set("host","127.0.0.1:3114");
  req.headers.set("origin","https://example.com");
  assert.equal(checkLocalOrigin(req, origin).status,403);
});

test("bounded JSON reader rejects oversized chunked input, bad JSON and unsupported media",async()=>{
  const request = (body, headers={}) => new Request("http://localhost/",{method:"POST",body,duplex:"half",headers:{"content-type":"application/json",...headers}});
  const stream=new ReadableStream({start(c){c.enqueue(new Uint8Array(MAX_BODY));c.enqueue(new Uint8Array(1));c.close();}});
  await assert.rejects(readBody(request(stream)),{status:413});
  await assert.rejects(readBody(request("{}",{"content-length":String(MAX_BODY+1)})),{status:413});
  await assert.rejects(readBody(request("invalid")),{status:400});
  await assert.rejects(readBody(request("{}",{"content-type":"text/plain"})),{status:415});
  assert.deepEqual(await readBody(request('{"ok":true}')),{ok:true});
});

test("legacy chat models remain readable and historical costs retain original prices",()=>{
  for (const model of ["gpt-5-mini","gpt-4.1-mini"]) {
    assert.ok(savedModel(model));assert.equal(isModel(model),false);assert.ok(isModel(defaultModel(model)));
  }
  assert.equal(cost({model:"gpt-5-mini",input:1000000,cached:0,output:0}),.25);
});

test("replacing a turn preserves all attempts including unavailable usage",()=>{
  const u={model:"gpt-5-mini",input:2,cached:0,output:3,total:5,reported:true};
  const stopped={question:"first",reply:"partial",status:"stopped",usage:u};
  assert.deepEqual(contextHistory([stopped]),[]);
  const replaced=beginAttempt([stopped],"first",true);
  assert.deepEqual(replaced.preceding,[]);
  assert.deepEqual(replaced.turn.prior[0].usage,u);
  const retry=beginAttempt([{...replaced.turn,error:"offline"}],"first",true);
  assert.equal(retry.turn.prior.length,2);
  assert.equal(retry.turn.prior[1].usage,undefined);
});

test("wire limits retain complete recent exchanges and the protected latest input",async()=>{
  const {fitHistory}=await import("../app/input-limits.ts");
  const history=Array.from({length:104},(_,i)=>({role:i%2?"assistant":"user",content:"entry "+i}));
  assert.deepEqual(fitHistory(history,"latest","system").messages,history.slice(4));
  history[99].content="x".repeat(32001);
  const fitted=fitHistory(history,"latest","system");
  assert.equal(fitted.dropped,50);
  assert.deepEqual(fitted.messages,history.slice(100));
});

test("follow-ups use the selected answer and regeneration retains chronological versions", async () => {
  const {versions} = await import("../app/attempt.ts");
  const original = {question:"Choose", reply:"First"};
  const second = {...beginAttempt([original],"Choose",true).turn, reply:"Second", selectedVersion:0};
  assert.equal(contextHistory([second])[1].content,"First");
  const third = {...beginAttempt([second],"Choose",true).turn, reply:"Third"};
  assert.deepEqual(versions(third).map(v=>v.reply),["First","Second","Third"]);
  assert.equal(contextHistory([third])[1].content,"Third");
});
