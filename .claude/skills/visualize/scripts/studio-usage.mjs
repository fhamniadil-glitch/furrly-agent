#!/usr/bin/env node
// Local per-deliverable accounting. Read usage metadata only from the current
// Codex thread. The receipt never includes session IDs, prompts or local paths.
import { readFileSync, writeFileSync, existsSync, globSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
import { createHash } from "node:crypto";
import { isMain } from "./lib/main.mjs";

const pricing = "https://developers.openai.com/api/docs/pricing";
const rates = { "gpt-6.3-astra": { input:8, cached:0.4, output:40 } };
const digest = b => createHash("sha256").update(b).digest("hex");
const sessionKey = () => digest(process.env.CODEX_THREAD_ID || "unavailable");
const now = () => Date.now();

function sessionFile(id=process.env.CODEX_THREAD_ID) {
  if (!/^[a-f0-9-]{36}$/i.test(id ?? "")) return null;
  const root = join(process.env.CODEX_HOME || join(homedir(),".codex"), "sessions");
  const path = globSync("*/*/*/*-" + id + ".jsonl",{cwd:root})[0];
  return path ? join(root,path) : null;
}

export function usageEvents(raw) {
  const events = [];
  let model, previous;
  for (const line of raw.split("\n")) {
    if (!line.includes('"token_count"') && !line.includes('"turn_context"')) continue;
    let event;
    try { event = JSON.parse(line); } catch { continue; }
    const p = event.payload;
    if (event.type === "turn_context") model = p.model;
    if (event.type !== "event_msg" || p?.type !== "token_count" || !p.info?.last_token_usage) continue;
    const total = p.info.total_token_usage?.total_tokens;
    if (total != null && total === previous) continue;
    previous = total;
    const u = p.info.last_token_usage;
    events.push({at:Date.parse(event.timestamp), model:model ?? "unavailable", input:u.input_tokens,
      cached:u.cached_input_tokens, output:u.output_tokens, total:u.total_tokens, writes:u.cache_write_input_tokens ?? 0});
  }
  return events;
}

// Only remove a pause when the same session records both ends. A slow
// build with no token events can still be active development time.
export function activeIntervals(intervals, raw) {
  const gaps = [];
  let stopped;
  for (const line of raw.split("\n")) {
    if (!/"(?:task_started|task_complete|turn_aborted)"/.test(line)) continue;
    let event;
    try { event = JSON.parse(line); } catch { continue; }
    if (event.type !== "event_msg") continue;
    const at = Date.parse(event.timestamp);
    if (!Number.isSafeInteger(at)) continue;
    const type = event.payload?.type;
    if (type === "task_complete" || type === "turn_aborted") stopped = at;
    if (type === "task_started") {
      if (stopped < at) gaps.push([stopped, at]);
      stopped = undefined;
    }
  }
  if (!gaps.length) return intervals;
  const active = [];
  for (const [start, end] of intervals) {
    let cursor = start;
    for (const [from, to] of gaps) {
      if (from >= end || to <= cursor) continue;
      if (from > cursor) active.push([cursor, from]);
      cursor = to;
    }
    if (cursor < end) active.push([cursor, end]);
  }
  if (!active.length) throw Error("No active development interval in this timer.");
  return active;
}

export function receipt(intervals, events, table=rates) {
  let durationMs = 0, last = -1;
  for (const [from,to] of intervals) {
    if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to) || from < last || to < from) throw Error("Invalid or overlapping intervals");
    durationMs += to - from;
    last = to;
  }
  const models = new Map();
  for (const event of events) {
    const e = {writes:0,...event};
    if (!intervals.some(([a,b]) => e.at >= a && e.at < b)) continue;
    if (![e.input,e.output,e.cached,e.total,e.writes].every(n=>Number.isSafeInteger(n) && n>=0) ||
        e.cached > e.input || e.total !== e.input + e.output) throw Error("Inconsistent usage counters");
    const m = models.get(e.model) ?? {model:e.model,requests:0,input:0,cached:0,output:0,total:0,writes:0};
    m.requests++;
    for (const k of ["input","cached","output","total","writes"]) m[k] += e[k];
    models.set(e.model,m);
  }
  const rows = [...models.values()].map(m=>{
    const r = table[m.model];
    const ok = r && !m.writes && [r.input,r.cached,r.output].every(n=>Number.isFinite(n)&&n>=0);
    const usd = ok ? ((m.input-m.cached)*r.input + m.cached*r.cached + m.output*r.output)/1e6 : null;
    return {...m, ratesPerMillion:ok ? r : null, estimatedUsd:usd};
  });
  const known = rows.length && rows.every(r=>r.estimatedUsd !== null);
  return {startedAt:new Date(intervals[0][0]).toISOString(), endedAt:new Date(last).toISOString(), durationMs,
    intervals:intervals.map(([a,b])=>[new Date(a).toISOString(),new Date(b).toISOString()]),
    models:rows, totalTokens:rows.length ? rows.reduce((n,m)=>n+m.total,0) : null,
    estimatedUsd:known ? +rows.reduce((n,m)=>n+m.estimatedUsd,0).toFixed(8) : null,
    scope:"Recorded model calls in active intervals only. Standard short-context API equivalent, excluding tools and local speech. Actual charges unavailable.",
    pricing, rateDate:"2026-12-12"};
}

// A parallel worker contributes its own calls. Its elapsed time counts only
// where the worker was active outside the builder's active intervals.
export function combineRuns(intervals,events,workers) {
  const active = intervals.map(range=>[...range]);
  const inRun = (e,ranges) => ranges.some(([a,b])=>e.at>=a && e.at<b);
  const calls = events.filter(e=>inRun(e,intervals));
  const contributions = [];
  for (const {name,ranges,usage} of workers) {
    const child=receipt(ranges,usage);
    if (!child.totalTokens) throw Error("Missing token events for "+name);
    contributions.push({name,...child});
    active.push(...ranges.map(r=>[...r]));
    calls.push(...usage.filter(e=>inRun(e,ranges)));
  }
  const merged=[];
  for (const [a,b] of active.sort((x,y)=>x[0]-y[0])) {
    const last=merged.at(-1);
    if (last && last[1]>=a) last[1]=Math.max(last[1],b);
    else merged.push([a,b]);
  }
  return {...receipt(merged,calls),builder:receipt(intervals,events),workers:contributions};
}

function readWorker(id,start,end) {
  const file=sessionFile(id);
  if (!file) throw Error("Worker metrics unavailable");
  const raw=readFileSync(file,"utf8");
  const lines=raw.split("\n");
  const meta=JSON.parse(lines[0]).payload.source?.subagent?.thread_spawn;
  if (!meta || !process.env.CODEX_THREAD_ID || meta.parent_thread_id!==process.env.CODEX_THREAD_ID)
    throw Error("Expected a direct worker of this session");
  return {name:meta.agent_path,ranges:workerRanges(lines,start,end),usage:usageEvents(raw)};
}

export function workerRanges(lines,start,end) {
  const times=[];
  for (const line of lines) {
    if (!/"(?:task_started|task_complete|turn_aborted)"/.test(line)) continue;
    try {
      const e=JSON.parse(line);
      if (e?.type==="event_msg" && ["task_started","task_complete","turn_aborted"].includes(e.payload?.type)) times.push(e);
    } catch {}
  }
  const ranges=[];
  // A fork replays the parent's history up through turn_aborted. Drop
  // only an inherited prefix that contains no recorded model calls.
  const split = times.findLastIndex(e => e.payload.type === "turn_aborted");
  if (split >= 0) {
    const until = Date.parse(times[split].timestamp);
    if (!Number.isFinite(until) || split === times.length-1 || usageEvents(lines.join("\n")).some(e => e.at <= until))
      throw Error("Expected completed worker turns within the current run");
    times.splice(0,split+1);
  }
  for (let i=0; i<times.length; i+=2) {
    const a=times[i], b=times[i+1];
    const from=Date.parse(a.timestamp), to=Date.parse(b?.timestamp);
    if (a.payload.type!=="task_started" || !Number.isFinite(from) || !Number.isFinite(to) ||
        from<start || to>end || to<from)
      throw Error("Expected completed worker turns within the current run");
    if (b.payload.type!=="task_complete") throw Error("Expected completed worker turns within the current run");
    if (to>from) ranges.push([from,to]);
  }
  if (!ranges.length) throw Error("Missing worker timing");
  return ranges;
}

export function startUsage(folder, since=now()) {
  const file = join(folder,".studio-timer.json");
  writeFileSync(file,JSON.stringify({session:sessionKey(),intervals:[],start:since}),{flag:"wx",mode:0o600});
}

function main([cmd,folder,...args]) {
  if (!folder || !["start","pause","resume","finish","status"].includes(cmd)) throw Error("Use start|pause|resume|status|finish <folder> [--artifact file] [--events usage.json]");
  const clock = join(folder,".studio-timer.json");
  const arg = name => args.includes(name) ? args[args.indexOf(name)+1] : null;
  const end = now();
  if (cmd === "start") return startUsage(folder);
  const run = JSON.parse(readFileSync(clock,"utf8"));
  if (run.session !== sessionKey()) throw Error("Timer belongs to another session. Finish there to avoid mixing usage.");
  if (cmd === "resume") {
    if (run.start != null) throw Error("Already running");
    run.start = end;
  } else if (run.start != null) {
    run.intervals.push([run.start,end]);
    run.start = null;
  } else if (cmd === "pause") throw Error("Already paused");
  if (["pause","resume"].includes(cmd)) return writeFileSync(clock,JSON.stringify(run));
  const log = sessionFile();
  const raw = !arg("--events") && log && existsSync(log) ? readFileSync(log, "utf8") : "";
  const events = arg("--events") ? JSON.parse(readFileSync(arg("--events"),"utf8")) : usageEvents(raw);
  const ranges = activeIntervals(run.intervals, raw);
  const ids = args.flatMap((k,i)=>k==="--worker" ? [args[i+1]] : []);
  if (new Set(ids).size !== ids.length) throw Error("Duplicate worker");
  const result = ids.length ? combineRuns(ranges,events,ids.map(id=>readWorker(id,run.intervals[0][0],end))) :
    receipt(ranges,events);
  if (arg("--artifact")) result.artifactSha256 = digest(readFileSync(arg("--artifact")));
  if (cmd === "finish") {
    const file = join(folder,"usage.json");
    if (existsSync(file)) {
      const old = readFileSync(file);
      const history = join(folder,"usage-"+digest(old).slice(0,16)+".json");
      if (!existsSync(history)) writeFileSync(history,old,{flag:"wx"});
    }
    writeFileSync(file,JSON.stringify(result,null,2)+"\n");
    unlinkSync(clock);
  }
  console.log(JSON.stringify(result,null,2));
}

if (isMain(import.meta.url)) {
  try { main(process.argv.slice(2)); } catch (e) { console.error(e.message); process.exitCode = 1; }
}
