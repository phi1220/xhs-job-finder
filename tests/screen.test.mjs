import test from "node:test";
import assert from "node:assert/strict";
import { screen, noteId, timeOf } from "../scripts/screen.mjs";
import { mkdtemp, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

const now=Date.parse("2026-12-15T12:00:00+08:00");
const base={title:"上海广告产品经理实习生招聘",text:"产品组招实习生，每周到岗四天。",team:"产品组",
  share_url:"https://www.xiaohongshu.com/explore/000000000000000000000001",full_text:true,published_at:"2026-12-09"};
const cases=[
  ["正常广告行业岗位",{},"候选"],
  ["否定收费",{text:"我们招产品实习生，每周到岗四天。不收取任何押金。"},"候选"],
  ["先交押金",{text:"入职先交200元押金，每周到岗四天。"},"排除"],
  ["卖内推",{text:"付费内推，每周到岗四天。"},"排除"],
  ["售课",{text:"购买课程后安排面试，每周到岗四天。"},"排除"],
  ["口语售课",{text:"买课才安排面试，负责产品调研。"},"排除"],
  ["有证据的复核",{text:"每周到岗四天，先进群解锁岗位。",review_status:"待核实",review_reason:"进群才能查看岗位",review_quote:"先进群解锁岗位"},"待核实"],
  ["经验帖",{title:"上海产品实习面试复盘"},"排除"],
  ["过期",{published_at:"2026-12-08"},"排除"],
  ["已招满",{text:"已招满"},"排除"],
  ["求职自荐",{title:"上海产品实习求捞"},"排除"],
  ["只在标题里招聘",{text:"详见图片"},"待核实"],
  ["保录取",{text:"保录取，每周到岗四天。"},"待核实"],
  ["只有摘要",{full_text:false},"待核实"],
  ["首发日期未知",{published_at:"编辑于昨天"},"待核实"],
  ["城市不同",{title:"杭州产品实习生招聘"},"待核实"],
  ["岗位不同",{title:"上海设计实习生招聘",text:"负责视觉设计"},"待核实"],
  ["日期异常",{published_at:"2026-12-16"},"待核实"]
];
for(const [name,change,expected] of cases) test(name,()=>assert.equal(screen({...base,...change},"上海","产品实习",now).status,expected));
test("时间与来源",()=>{
  assert.ok(Number.isNaN(timeOf("2026-02-30")));
  assert.equal(noteId("https://job.xiaohongshu.com/campus/position/123"),"");
  assert.equal(noteId(base.share_url+"?ref=share"),noteId(base.share_url));
});
test("命令行导出与新增",async()=>{
  const root=await mkdtemp(join(tmpdir(),"xhs-test-"));
  const input=join(root,"notes.json");
  const n={...base,published_at:new Date(Date.now()-1000).toISOString()};
  await writeFile(input,JSON.stringify([n,{...n,share_url:n.share_url+"?source=copy"}, {...n,title:"无关",share_url:"https://example.com"}]));
  const script=fileURLToPath(new URL("../scripts/find.mjs",import.meta.url));
  const args=[script,"--city","上海","--role","产品实习","--input",input,"--out",join(root,"results"),"--state",join(root,"seen"),"--new"];
  const run=()=>JSON.parse(execFileSync(process.execPath,args,{encoding:"utf8"}));
  const first=run();
  assert.deepEqual([first.unique,first.invalid,first.exported],[1,1,1]);
  assert.match(await readFile(join(first.directory,"岗位.csv"),"utf8"),/产品经理/);
  assert.equal(run().exported,0);
});
