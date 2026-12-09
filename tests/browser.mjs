// Production Next.js + native SDK + local SSE provider + disposable Valkey + Chromium.
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {createServer} from "node:http";
import {once} from "node:events";
import {mkdtemp, rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {chromium} from "playwright-core";
import {acquire} from "../lib/limits.ts";

const delay = ms => new Promise(r=>setTimeout(r,ms));
const tmp = await mkdtemp(join(tmpdir(),"plain-browser-"));
const children = [];
const requests = [];
let mode = "complete";
let providerCancelled = false;
let browser;
const provider = createServer(async(req,res)=>{
  let body="";
  for await (const chunk of req) body+=chunk;
  const data=JSON.parse(body);
  requests.push(data);
  if (mode==="http-error") {res.writeHead(503,{"content-type":"application/json"});res.end('{"error":{"message":"fixture"}}');return;}
  res.writeHead(200,{"content-type":"text/event-stream"});
  function event(type, data) {res.write("data: "+JSON.stringify({type,...data})+"\n\n");}
  const code = "const label = "+JSON.stringify("x".repeat(160))+";";
  const text = mode==="empty-cap" ? "" : mode==="complete" ? ["**Example**","","```js",code,"```"].join("\n") : "Partial reply";
  if (text) event("response.output_text.delta",{delta:text});
  if (mode==="slow") { res.once("close",()=>{providerCancelled=true;}); return; }
  const type = mode==="fail" ? "failed" : mode.endsWith("cap") ? "incomplete" : "completed";
  event("response."+type,{response:{usage:{input_tokens:12,input_tokens_details:{cached_tokens:2},output_tokens:8,total_tokens:20},
    incomplete_details: type==="incomplete" ? {reason:"max_output_tokens"} : null}});
  res.end("data: [DONE]\n\n");
});
async function freePort(){
  const s=createServer();s.listen(0,"127.0.0.1");await once(s,"listening");const port=s.address().port;
  await new Promise(r=>s.close(r));return port;
}
function launch(cmd,args,options={}) {
  const p=spawn(cmd,args,{stdio:"ignore",...options});children.push(p);return p;
}
async function waitFor(check) {
  for(let i=0;i<150;i++){if(await check().catch(()=>false))return;await delay(100);}
  throw new Error("Timed out waiting for fixture");
}
try{
  provider.listen(0,"127.0.0.1");await once(provider,"listening");
  const redisPort=await freePort();
  launch(process.env.VALKEY_SERVER || "valkey-server",["--port",String(redisPort),"--bind","127.0.0.1","--save","","--appendonly","no","--dir",tmp]);
  Object.assign(process.env,{CHAT_REDIS_URL:"redis://127.0.0.1:"+redisPort,CHAT_CONCURRENT:"1",CHAT_REQUESTS_PER_MINUTE:"3",CHAT_TOKENS_PER_DAY:"100"});
  const second = await import("../lib/limits.ts?second-instance");
  await waitFor(async()=>{const r=await acquire(1);await r.release();return true;});
  const held=await acquire(1);
  assert.match((await second.acquire(1)).denied,/progress/);
  await held.release();
  assert.match((await second.acquire(100)).denied,/Daily/);
  const final=await second.acquire(1);await final.release();
  assert.match((await acquire(1)).denied,/rate/);
  console.log("Shared-store rate, concurrency and daily reservations passed across independent clients.");

  const port=await freePort(), url="http://127.0.0.1:"+port;
  const env={...process.env, NODE_ENV:"production",OPENAI_API_KEY:"test-only",OPENAI_BASE_URL:"http://127.0.0.1:"+provider.address().port+"/v1",
    CHAT_ORIGIN:url,OPENAI_MODEL:"",CHAT_CONCURRENT:"4",CHAT_REQUESTS_PER_MINUTE:"100",CHAT_TOKENS_PER_DAY:"1000000"};
  launch(process.execPath,["node_modules/next/dist/bin/next","start","--hostname","127.0.0.1","--port",String(port)],{env});
  await waitFor(async()=>(await fetch(url)).status===200);
  const api=url+"/api/chat";
  assert.equal((await fetch(api,{method:"POST"})).status,415);
  async function invalid(extra, status) {
    const r=await fetch(api,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({messages:[{role:"user",content:"test"}],...extra})});
    assert.equal(r.status,status);
  }
  await invalid({model:"gpt-5-mini"},400);
  await invalid({model:"gpt-5.4-mini",temperature:2},400);
  await invalid({messages:Array(103).fill({role:"user",content:"x"})},413);
  await invalid({messages:[{role:"user",content:"x"},{role:"assistant",content:"x".repeat(32001)},{role:"user",content:"x"}]},413);
  await invalid({messages:Array.from({length:11},(_,i)=>({role:i%2?"assistant":"user",content:"x".repeat(i%2?22000:1)}))},413);
  assert.equal((await fetch(api,{method:"POST",headers:{origin:"https://other.example","content-type":"application/json"},body:"{}"})).status,403);
  assert.equal(requests.length,0);
  const badPort=await freePort(), badUrl="http://127.0.0.1:"+badPort;
  launch(process.execPath,["node_modules/next/dist/bin/next","start","--hostname","127.0.0.1","--port",String(badPort)],{
    env:{...env,CHAT_ORIGIN:badUrl,CHAT_REDIS_URL:""}});
  await waitFor(async()=>(await fetch(badUrl)).status===200);
  const closed=await fetch(badUrl+"/api/chat",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({messages:[{role:"user",content:"hello"}]})});
  assert.equal(closed.status,503);
  assert.equal(requests.length,0);

  browser=await chromium.launch({executablePath:process.env.CHROME_BIN || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",headless:true});
  const ctx=await browser.newContext({permissions:["clipboard-read","clipboard-write"]});
  const page=await ctx.newPage();page.setDefaultTimeout(8000);
  const errors=[];page.on("pageerror",e=>errors.push(e.message));
  await page.goto(url);
  const button = name => page.getByRole("button",{name,exact:true});
  const last=()=>page.locator("article").last();
  const send=async q=>{await page.getByLabel("Your message").fill(q);await button("Send").click();};
  const finished=()=>button("+ New chat").waitFor({state:"visible"}).then(()=>page.waitForFunction(()=>!document.querySelector("aside button").disabled));
  await page.evaluate(()=>{
    const key="legacy", turn={question:"Synthetic project Fern",reply:"OK",usage:{model:"gpt-4.1-mini",input:5,output:2,cached:0,total:7,reported:true}};
    localStorage.setItem("plain-chat.v1.chat."+key,JSON.stringify({model:"gpt-4.1-mini",turns:[turn],systemPrompt:"Tutor",temperature:1,topP:1,maxOutputTokens:1024}));
    localStorage.setItem("plain-chat.v1.active",key);
  });
  await page.reload();await page.getByText("OK",{exact:true}).waitFor();
  await page.getByText("Settings",{exact:true}).click();
  assert.equal(await page.getByRole("checkbox").isChecked(),false);
  assert.equal(await page.locator("select").first().inputValue(),"gpt-5.4");
  await page.getByRole("checkbox").check();
  await button("+ New chat").click();
  await send("What was my synthetic project?");await finished();
  assert.ok(requests.length, "Fixture provider did not receive the request: "+await last().innerText());
  assert.ok(requests.at(-1).input.at(-1).content.includes("Fern"));
  assert.equal(await page.locator("pre .hljs-keyword").count(),1);
  await button("Copy").click();assert.ok((await page.evaluate(()=>navigator.clipboard.readText())).startsWith("const label"));
  const firstInput=requests.at(-1).input;
  await page.locator("select").first().selectOption("gpt-5.4");
  assert.ok(await page.getByRole("slider").first().isEnabled());
  assert.ok(await page.getByRole("slider").last().isVisible());
  await button("Regenerate").click();await finished();
  assert.deepEqual(requests.at(-1).input,firstInput);
  const countBeforeSwitch=requests.length;
  await button("Previous version").click();
  await page.getByText("1 / 2",{exact:true}).waitFor();
  await page.reload();
  await page.getByText("1 / 2",{exact:true}).waitFor();
  await button("Next version").click();
  await page.getByText("2 / 2",{exact:true}).waitFor();
  assert.equal(requests.length,countBeforeSwitch);
  await page.getByText("Settings",{exact:true}).click();
  assert.equal(requests.at(-1).temperature,1);
  assert.equal(requests.at(-1).reasoning.effort,"none");
  await page.locator("select").first().selectOption("gpt-5.4-mini");
  assert.equal(await page.locator("article").count(),1);
  mode="slow";await send("Stop this");await last().getByText("Partial reply").waitFor();
  await button("Stop").click();await page.getByText("Reply stopped.",{exact:true}).waitFor();
  await finished();
  await waitFor(async()=>providerCancelled);
  mode="fail";await button("Retry message").click();await finished();
  assert.equal(await page.locator("article").count(),2);
  assert.ok(!JSON.stringify(requests.at(-1).input).includes("Partial reply"));
  assert.equal(requests.at(-1).input.filter(m=>m.content==="Stop this").length,1);
  mode="cap";await button("Retry message").click();await finished();
  await page.getByText(/Output limit reached\. Increase/).waitFor();
  mode="empty-cap";await button("Regenerate").click();await finished();
  await page.getByRole("alert").filter({hasText:"before visible text"}).waitFor();
  mode="http-error";await button("Retry message").click();await finished();
  assert.equal(await page.locator(".pinned-controls > details").count(),1);
  await page.getByText("Usage details",{exact:true}).click();
  assert.equal(await page.locator("main ol li").count(),7);
  assert.match(await page.locator("main ol").innerText(),/Estimated/);
  assert.match(await page.locator("main ol").innerText(),/Usage unavailable/);
  await page.reload();await page.locator("article").nth(1).waitFor();
  assert.equal(await page.locator("article").count(),2);
  await page.setViewportSize({width:375,height:740});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  assert.ok(await page.locator("pre").first().evaluate(el=>el.scrollWidth>el.clientWidth));
  const currentTitle=await page.locator("h1").innerText();
  await button("Actions for Synthetic project Fern").click();
  await button("Rename").click();
  await page.getByRole("textbox",{name:"Chat title"}).fill("Archived project");
  await button("Save").click();
  assert.equal(await page.locator("h1").innerText(),currentTitle);
  await button("Actions for Archived project").click();
  page.once("dialog",d=>d.dismiss());await button("Delete chat").click();
  assert.ok(await page.evaluate(()=>!!localStorage.getItem("plain-chat.v1.chat.legacy")));
  await button("Actions for Archived project").click();
  page.once("dialog",d=>d.accept());await button("Delete chat").click();
  await finished();assert.equal(await page.evaluate(()=>localStorage.getItem("plain-chat.v1.chat.legacy")),null);
  mode="complete";await send("Tell me about Fern");await finished();
  assert.ok(!requests.at(-1).input.at(-1).content.includes("Quoted user messages"));
  // Exercise a long conversation without spending tokens to fill the viewport.
  await page.getByRole("region",{name:"Messages"}).evaluate(el => el.style.minHeight="200vh");
  const controls=page.getByRole("region",{name:"Chat controls"});
  const summary=controls.getByRole("group",{name:"Next request context"});
  for (const width of [375,1280]) {
    await page.setViewportSize({width,height:740});
    await page.getByLabel("Your message").fill("");
    const before=await summary.innerText();
    await page.getByLabel("Your message").fill("Watch the estimated input tokens change with this new draft.");
    await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
    assert.notEqual(await summary.innerText(),before);
    const analytics=controls.getByRole("region",{name:"Chat usage"});
    const bounds=await analytics.boundingBox();
    assert.ok(bounds && bounds.y >= 0 && bounds.y + bounds.height < 370);
    assert.ok(await analytics.getByText(/Est. cost/).isVisible());
    assert.ok(Math.abs((await controls.boundingBox()).y)<2);
    assert.ok((await controls.boundingBox()).height<370);
  }
  assert.deepEqual(errors,[]);
  console.log("Local browser flows, legacy storage, recall deletion, streaming actions, Markdown, clipboard, analytics and mobile overflow passed.");
} finally {
  await browser?.close();
  for(const child of children) child.kill();
  provider.closeAllConnections();provider.close();
  await rm(tmp,{recursive:true,force:true});
}
