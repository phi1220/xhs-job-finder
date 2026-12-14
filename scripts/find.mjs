import { parseArgs } from "node:util";
import { readFile, writeFile, mkdir, stat, mkdtemp } from "node:fs/promises";
import { createHash } from "node:crypto";
import { resolve, join } from "node:path";
import { homedir } from "node:os";
import { createInterface } from "node:readline/promises";
import { noteId, screen, timeOf } from "./screen.mjs";

async function fromAPI(city, role) {
  const key = process.env.STARBRIDGE_API_KEY;
  if (!key) throw new Error("可选 API 模式需要在本机设置 STARBRIDGE_API_KEY。默认 Skill 使用 Agent 的联网搜索。");
  const call = async (endpoint, params) => {
    const url = new URL("https://star.xhyqcc.com/v1/trends/xiaohongshu/" + endpoint);
    url.search = new URLSearchParams(params);
    const r = await fetch(url, {headers:{Authorization:"Bearer " + key}, redirect:"error", signal:AbortSignal.timeout(45000)});
    if (!r.ok) throw new Error(endpoint + " HTTP " + r.status + "，请检查额度、权限和服务状态。");
    const json = await r.json();
    return json.data ?? json;
  };
  const query = city + " " + role;
  if (Array.from(query).length > 50) throw new Error("接口要求搜索词在 50 字以内。");
  const page = await call("search", {keyword:query, sort:"latest", publish_time:"7d", count:"20"});
  if (!Array.isArray(page.items)) throw new Error("搜索响应缺少 items。");
  const notes = new Map();
  let details = 0;
  for (const item of page.items) {
    const id = noteId(item.share_url);
    if (!id || notes.has(id)) continue;
    let note = {...item, full_text:false};
    if (details < 5) {
      details++;
      try {
        const detail = (await call("note", {note_id:id})).item;
        if (detail?.text && (!detail.note_id || detail.note_id === id))
          note = {...item, ...detail, share_url:item.share_url, full_text:true};
      } catch (e) {
        console.error("详情读取中断，余下笔记按摘要处理。", e.message);
        details = 5;
      }
    }
    notes.set(id,note);
  }
  return [...notes.values()];
}

const csvHeaders = ["筛选","本次新增","标题","城市条件","岗位条件","公司或团队（原文）","首发日期","理由","原帖证据","原帖链接","招聘证据净分","加减分依据","未知项","常见推广话术（原文）","配图核对","图片原文","评论核对","帖主回复原文"];
function csvCell(v) {
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  let text = String(v ?? "");
  if (/^[\s]*[=+\-@]/.test(text) || /^[\t\r\n]/.test(text)) text = "'" + text;
  return '"' + text.replaceAll('"','""') + '"';
}
function csv(rows, city, role) {
  const table = [csvHeaders,...rows.map(n=>[n.status,n.fresh,n.title,city,role,n.team,n.published_at,n.reason,n.quote,n.share_url,n.score,n.scoreDetails,n.unknown,n.pitchEvidence,n.imageStatus,n.imageEvidence,n.replyStatus,n.replyEvidence])];
  return "\uFEFF" + table.map(row=>row.map(csvCell).join(",")).join("\r\n") + "\r\n";
}
async function exists(file) {
  try {await stat(file);return true;} catch(e){if(e.code==="ENOENT") return false;throw e;}
}
async function main() {
  const {values:a}=parseArgs({options:{
    city:{type:"string"},role:{type:"string"},input:{type:"string"},collect:{type:"string"},api:{type:"boolean"},
    out:{type:"string",default:"xhs-results"},state:{type:"string"},days:{type:"string",default:"7"},new:{type:"boolean"},help:{type:"boolean"}
  }});
  if(a.help) {
    console.log("node scripts/find.mjs --city 上海 --role 产品实习 (--input 笔记.json | --api) [--days 7] [--new] [--collect 待核对.json，用于 API] [--out 输出目录] [--state 历史目录]");
    return;
  }
  if(Boolean(a.input) === Boolean(a.api)) throw new Error("请选择 --input 文件 或 --api。直接在 Agent 中使用时，说「帮我找小红书招聘帖」即可。");
  if (a.collect && !a.api) throw new Error("--collect 仅用于导出 API 检索素材。");
  const days = Number(a.days);
  if (!Number.isSafeInteger(days) || days < 1 || (a.api && days !== 7)) throw new Error("天数需为正整数；API 模式支持 7 天。");
  let city=a.city?.trim(), role=a.role?.trim();
  if(!city || !role) {
    if(!process.stdin.isTTY) throw new Error("非交互调用请传入 --city 和 --role。");
    const rl=createInterface({input:process.stdin,output:process.stdout});
    try {
      if (!city) city=(await rl.question("想找哪个城市？[上海] ")).trim() || "上海";
      if (!role) role=(await rl.question("想找什么岗位？[产品实习] ")).trim() || "产品实习";
    } finally {rl.close();}
  }
  const items = a.api ? await fromAPI(city,role) : JSON.parse(await readFile(a.input,"utf8").then(s=>s.replace(/^\uFEFF/,"")));
  if (!Array.isArray(items)) throw new Error("输入应为笔记对象的 JSON 数组。");
  if (a.collect) {
    await writeFile(a.collect,JSON.stringify(items,null,2),{flag:"wx"});
    console.log("待核对的笔记和原帖链接已写入 " + resolve(a.collect));
    return;
  }
  const notes=new Map();
  let invalid=0;
  for (const item of items) {
    const id=noteId(item?.share_url);
    if(!id){invalid++;continue;}
    const prev=notes.get(id);
    const n={...item,full_text:item.full_text === true};
    if(!prev || Number(n.full_text)>Number(prev.full_text) ||
       (n.full_text===prev.full_text && String(n.text??"").length>String(prev.text??"").length)) notes.set(id,n);
  }
  const key=createHash("sha256").update(JSON.stringify([city,role].map(s=>s.trim().toLowerCase()))).digest("hex").slice(0,32);
  const seen=join(a.state || join(homedir(),".xhs-job-finder","seen"),key);
  await mkdir(seen,{recursive:true});
  const rows=[];
  for(const [id,n] of notes) {
    const decision=screen(n,city,role,Date.now(),days);
    const fresh=decision.status==="候选" ? await exists(join(seen,id)) ? "否":"是" : "";
    rows.push({...n,...decision,id,fresh});
  }
  rows.sort((a,b)=>b.score-a.score || (timeOf(b.published_at)||0)-(timeOf(a.published_at)||0));
  const selected=rows.filter(n=>n.status==="候选" && (!a.new || n.fresh==="是"));
  await mkdir(a.out,{recursive:true});
  const dir=await mkdtemp(join(resolve(a.out),new Date().toISOString().replace(/[:.]/g,"-")+"-"));
  await writeFile(join(dir,"岗位.csv"),csv(selected,city,role));
  await writeFile(join(dir,"筛选记录.csv"),csv(rows,city,role));
  for(const n of selected) {
    try {await writeFile(join(seen,n.id),"",{flag:"wx"});} catch(e){if(e.code!=="EEXIST") throw e;}
  }
  console.log(JSON.stringify({city,role,source:a.api?"StarBridge":"输入笔记",input:items.length,invalid,unique:rows.length,
    candidates:rows.filter(n=>n.status==="候选").length,review:rows.filter(n=>n.status==="待核实").length,
    excluded:rows.filter(n=>n.status==="排除").length,exported:selected.length,directory:dir},null,2));
}
main().catch(e=>{console.error("检索未完成。"+e.message);process.exitCode=1;});
