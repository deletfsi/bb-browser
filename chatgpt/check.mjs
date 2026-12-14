import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const live = process.argv.includes("--live");
const video = process.argv.find(a => /^BV[A-Za-z0-9]{10}$/.test(a)) || "BV1sM4y1x7of";
const child = spawn(process.execPath, [fileURLToPath(new URL("../dist/chatgpt.js", import.meta.url))], {
  stdio: ["pipe", "pipe", "inherit"],
  windowsHide: true,
});
const timer = setTimeout(() => child.kill(), live ? 125000 : 15000);
const stdout = createInterface({input: child.stdout})[Symbol.asyncIterator]();
let id = 0;
function send(message) {
  child.stdin.write(JSON.stringify({jsonrpc:"2.0", ...message}) + "\n");
}
async function rpc(method, params) {
  send({method, id: ++id, params});
  const line = await stdout.next();
  assert(!line.done, "MCP did not reply");
  const msg = JSON.parse(line.value);
  assert.equal(msg.id, id);
  assert(!msg.error, "MCP error: " + msg.error?.code);
  return msg.result;
}
async function call(name, args, expectError = false) {
  const result = await rpc("tools/call", {name, arguments:args});
  const data = JSON.parse(result.content[0].text);
  assert.equal(!!result.isError, expectError, name + ": " + (data.reason || data.error || "unexpected status"));
  return data;
}

try {
  const init = await rpc("initialize", {
    protocolVersion:"2025-06-18", capabilities:{}, clientInfo:{name:"connector-check",version:"1.0.0"},
  });
  assert.equal(init.serverInfo.name, "bb-browser");
  send({method:"notifications/initialized"});
  const {tools} = await rpc("tools/list", {});
  assert.deepEqual(tools.map(t => t.name).sort(), ["site_info","site_list","site_run","site_search"]);
  assert(tools.every(t => t.annotations.readOnlyHint && !t.annotations.destructiveHint));
  const sites = await call("site_list", {});
  assert(sites.every(s => s.readOnly === true && s.domain === "www.bilibili.com"));
  const name = "bilibili/subtitle";
  assert((await call("site_search",{query:"字幕"})).some(s => s.name === name));
  const info = await call("site_info",{name});
  assert.deepEqual(Object.keys(info.args),["bvid","page","offset","limit"]);
  const invalid = [
    {name, args:["invalid"]}, {name, args:[video,"0"]}, {name, args:[video,"1","0","121"]},
    {name, args:[video,"1","-1"]}, {name, args:[video],tab:"abc"},
    {name:"../outside"}, {name:"constructor"}, {name:"bilibili/not-registered"},
    {name:"bilibili/search",args:["CUDA"],script:"invalid"},
  ];
  for (const args of invalid) {
    const data = await call("site_run", args, true);
    assert(["unknown_adapter","invalid_arguments","extra_arguments"].includes(data.error));
  }
  await call("eval", {}, true);
  console.log(JSON.stringify({name:init.serverInfo.name,tools:tools.length,sites:sites.map(s => s.name),rejected:invalid.length + 1}));
  if (live) {
    const part = "1";
    const first = await call("site_run",{name,args:[video,part,"0","2"]});
    assert(first.ok && first.bvid === video && first.page === 1 && first.offset === 0 && first.segments.length > 0);
    assert(first.segments.every(c => c.from >= 0 && c.to >= c.from && c.content.length > 0));
    if (first.nextOffset !== null) {
      const next = await call("site_run",{name,args:[video,part,String(first.nextOffset),"2"]});
      assert(next.ok && next.offset === first.segments.length && next.trackHash === first.trackHash);
      assert(next.segments.length > 0 && next.segments[0].from >= first.segments.at(-1).from);
    }
    console.log(JSON.stringify({bvid:video,track:first.lan,total:first.total,pagesTested:first.nextOffset === null ? 1 : 2}));
  }
} finally {
  clearTimeout(timer);
  child.stdin.end();
  child.kill();
}
