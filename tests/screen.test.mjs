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
const detailed = {...base,text:"上海广告产品经理实习生负责需求调研。商业化组做搜索广告的归因分析。工作地点：上海。简历投递：jobs@acme.example 或 jobs@qq.com。"};
const observed = {
  company_mail_domain:"acme.example",company_domain_source:"https://acme.example/jobs",
  roles:["广告产品经理实习生"],role_scope:"focused",role_quote:"上海广告产品经理实习生负责需求调研",
  team_business_quote:"商业化组做搜索广告的归因分析",author_ip:"上海市",base_city:"上海",base_quote:"工作地点：上海"
};
const classify = (n,e) => screen({...n,evidence:e},"上海","产品实习",now);
test("单项或同类重复话术整篇扣半分",()=>{
  for (const phrase of ["组里走了两个小朋友","组里走了几个小朋友","急！急！急","要求不高","组里非常缺人，真的很缺"]) {
    const r=classify({...base,text:base.text+phrase},{});
    assert.equal(r.status,"待核实");
    assert.equal(r.score,-0.5);
    assert.equal(r.pitchEvidence.split("\n").length,1);
    assert.ok(r.pitchEvidence.includes(phrase.split("，")[0]));
  }
});
test("多类话术整篇合计扣半分，按净分分组",()=>{
  const n={...detailed,title:detailed.title+" 急急急",text:"要求不高。"+detailed.text};
  const r=classify(n,observed);
  assert.equal(r.status,"候选");
  assert.equal(r.score,5);
  assert.match(r.pitchEvidence,/要求不高/);
  assert.equal(classify({...n,text:n.text+"已招满。"},observed).status,"排除");
  assert.equal(classify({...base,text:base.text+"急招。系统对延迟要求不高。真的很缺数据。"},{}).pitchEvidence,"");
});
test("可核对的全部正向证据合计 5.5，两类邮箱只取一项",()=>{
  const r=classify(detailed,observed);
  assert.equal(r.score,5.5);
  assert.equal(r.status,"候选");
  assert.match(r.scoreDetails,/acme.example\/jobs/);
  assert.equal(classify({...detailed,text:detailed.text+"已招满。"},observed).status,"排除");
});
test("配图和帖主回复均可作为招聘证据，跨来源话术只扣一次",()=>{
  const n={...base,title:"组招",text:"详见图片"};
  const e={image_status:"read",images:[{page:2,text:"上海产品实习招聘，急急急。工作地点：上海。每周到岗四天。简历投递：jobs@qq.com"}],
    comments_checked:true,author_replies:[{id:"楼2",text:"要求不高。搜索组做召回优化。"}],team_business_quote:"搜索组做召回优化"};
  const result=classify(n,e);
  assert.equal(result.score,1.5);
  assert.equal(result.status,"候选");
  assert.match(result.imageEvidence,/图 2：上海产品/);
  assert.match(result.replyEvidence,/楼2：要求不高/);
  assert.equal(classify(n,{...e,author_replies:[{id:"楼3",text:"已招满"}]}).status,"排除");
  assert.equal(classify(n,{...e,author_replies:[]}).replyStatus,"已查看，未见可确认的帖主回复");
  assert.equal(classify(n,{}).replyStatus,"未核实");
});
test("邮箱归属和 IP 粒度",()=>{
  assert.equal(classify(detailed,{}).score,1);
  assert.equal(classify({...detailed,text:"简历投递 jobs@acme.example"},{}).score,0);
  const r=classify(detailed,{...observed,author_ip:"江苏省"});
  assert.equal(r.score,5);
  assert.match(r.unknown,/IP/);
  assert.equal(classify(detailed,{...observed,team_business_quote:"未见于原帖"}).score,4.5);
});
const riskEvidence = {
  profile_checked:true,other_employer_posts:["甲","乙","甲"].map((employer,i)=>({
    employer,title:employer+"公司产品招聘",url:"https://www.xiaohongshu.com/explore/"+String(i+9).padStart(24,"0")
  })),
  contact_checked:true,comments_checked:true,author_replies:[{id:"评论1",text:"私聊我"},{id:"评论2",text:"请私信"}],
  roles:["产品实习","销售","设计","运营"],role_scope:"broad",role_quote:"各类岗位均有，要求不限"
};
const vague={...base,text:"招聘产品实习、销售、设计、运营，各类岗位均有，要求不限。每周到岗四天。"};
test("三项风险可分别复核，合计 -6",()=>{
  const r=classify(vague,riskEvidence);
  assert.equal(r.score,-6);
  assert.equal(r.status,"待核实");
  assert.equal(r.scoreDetails.split("\n").length,3);
});
test("同帖、同一回复、同一家公司和缺失证据不会误扣分",()=>{
  const e=riskEvidence;
  assert.equal(classify(vague,{...e,other_employer_posts:[e.other_employer_posts[0],e.other_employer_posts[0]],author_replies:[e.author_replies[0],e.author_replies[0]]}).score,-2);
  assert.equal(classify(vague,{...e,other_employer_posts:e.other_employer_posts.map(p=>({...p,employer:"甲"}))}).score,-4);
  assert.equal(classify(vague,{...e,contact_checked:false}).score,-4);
  assert.equal(classify(vague,{...e,image_status:"partial"}).score,-4);
  assert.equal(classify(vague,{...e,role_scope:"neutral"}).score,-4);
  assert.equal(classify({...vague,text:vague.text+"邮箱：jobs@qq.com"},e).score,-3);
  const blank=classify(vague,{});
  assert.equal(blank.score,0);
  assert.match(blank.unknown,/主页/);
});
test("命令行导出与新增",async()=>{
  const root=await mkdtemp(join(tmpdir(),"xhs-test-"));
  const input=join(root,"notes.json");
  const n={...base,published_at:new Date(Date.now()-1000).toISOString()};
  const strong={...detailed,evidence:{...observed,judgments:{roles:{factor:0.8,reason:"任务已说明，交付范围待确认"}},image_status:"read",images:[{page:2,text:"工作地点：上海"}],comments_checked:true,author_replies:[{id:"楼1",question:"还招吗？",text:"还在招",answer_kind:"direct"}]},published_at:n.published_at,share_url:n.share_url.replace(/1$/,"2")};
  const risk={...vague,evidence:riskEvidence,published_at:n.published_at,share_url:n.share_url.replace(/1$/,"3")};
  await writeFile(input,JSON.stringify([n,{...n,share_url:n.share_url+"?source=copy"},strong,risk,{...n,title:"无关",share_url:"https://example.com"}]));
  const script=fileURLToPath(new URL("../scripts/find.mjs",import.meta.url));
  const args=[script,"--city","上海","--role","产品实习","--input",input,"--out",join(root,"results"),"--state",join(root,"seen"),"--new"];
  const run=()=>JSON.parse(execFileSync(process.execPath,args,{encoding:"utf8"}));
  const first=run();
  assert.deepEqual([first.unique,first.invalid,first.exported,first.review],[3,1,2,1]);
  const jobs=await readFile(join(first.directory,"岗位.csv"),"utf8");
  assert.ok(jobs.includes(n.share_url) && jobs.indexOf(strong.share_url)<jobs.indexOf(n.share_url));
  assert.ok(!jobs.includes(risk.share_url));
  assert.match(jobs,/,5\.3,/);
  assert.match(jobs,/原值 1 × 0\.8，任务已说明/);
  assert.match(jobs,/问：还招吗？/);
  assert.match(jobs,/还在招（正面回答）/);
  assert.match(jobs,/图 2：工作地点：上海/);
  assert.match(jobs,/帖主回复 楼1：还在招/);
  assert.match(await readFile(join(first.directory,"筛选记录.csv"),"utf8"),/,-6,/);
  assert.equal(run().exported,0);
});

test("任职条件和岗位标签不给分，职责按工作方向计一次",()=>{
  const text="深圳算法实习、上海算法实习、深圳算法社招、上海算法社招。可寒假、可短期、无经验可投。";
  const n={...base,title:"IEG算法组招人",text};
  assert.equal(classify(n,{}).score,0);
  assert.equal(classify(n,{roles:["算法"],role_scope:"focused",role_quote:"算法"}).score,0);
  const labels=["深圳算法实习","上海算法实习","深圳算法社招","上海算法社招"];
  assert.equal(classify(n,{roles:labels,role_scope:"broad",role_quote:text}).score,0);
  assert.equal(classify({...n,text:text+"负责搜索召回评测。"},{
    roles:["算法","算法"],role_scope:"focused",role_quote:"负责搜索召回评测"
  }).score,1);
});

test("未给邮箱且不同提问被引向私聊，仅按一个项目折算",()=>{
  const replies=[
    {id:"1",thread_id:"一",asker_id:"甲",question:"可以全远程吗？",text:"私我",answer_kind:"dm_only"},
    {id:"2",thread_id:"二",asker_id:"乙",question:"做什么模块？",text:"请私信",answer_kind:"dm_only"}
  ];
  const review = (rs,n=base) => classify(n,{
    image_status:"none",comments_checked:true,contact_checked:true,author_replies:rs,
    judgments:{replies:{factor:0.7,reason:"只在两条公开问答中看到引导私聊"}}
  });
  const hit=review([...replies,replies[0]]);
  assert.equal(hit.score,-1.4);
  assert.equal(hit.scoreDetails.split("\n").length,1);
  assert.equal(review([replies[0],{...replies[1],asker_id:"甲"}]).score,0);
  assert.equal(review([replies[0],{...replies[1],asker_id:"",thread_id:"一"}]).score,0);
  const followup={...replies[0],id:"3",text:"每周三天到深圳办公室，其他可以私我。",answer_kind:"direct"};
  assert.equal(review([...replies,followup]).score,0);
  assert.equal(review(replies,{...base,text:base.text+" 投递邮箱：jobs@163.com"}).score,1);
  assert.equal(review([{...replies[0],question:"投递 jobs@qq.com 吗？"},replies[1]]).score,-1.4);
  assert.equal(review(replies.map(r=>({...r,answer_kind:"unclear"}))).score,0);
});

test("系数只调整有证据的项目，范围含端点，推广话术整篇固定扣半分",()=>{
  for (const factor of [0.5,0.73,1]) {
    const e={...observed,judgments:{roles:{factor,reason:"已说明岗位任务"}}};
    const r=classify({...detailed,text:detailed.text+"急急急，要求不高。"},e);
    assert.equal(r.score,4+factor);
    assert.ok(r.scoreDetails.includes("× "+factor+"，已说明岗位任务"));
  }
  const tune = value => ({...observed,judgments:{roles:value}});
  for (const bad of [{factor:1.1,reason:"超出"}, {factor:0.49,reason:"低于下限"}, {factor:0.7,reason:""}])
    assert.throws(()=>classify(detailed,tune(bad)),/judgments.roles/);
  assert.equal(classify(base,{judgments:{roles:{factor:1,reason:"无原文依据"}}}).score,0);
});
