import { noteId, scoreNote } from "./score.mjs";
export { noteId };

const DAY = 86_400_000;
const clean = value => String(value ?? "").normalize("NFKC").toLowerCase().replace(/\s+/g, "");
const hiring = /招聘|急招|在招|招募|招人|招[\u4e00-\u9fffA-Za-z]{0,10}(实习生|工程师|设计师|运营|同学)|欢迎投递|简历投递|岗位职责|岗位要求|投递方式|组内直招/;
const specifics = /负责|岗位职责|工作内容|任职要求|每周|到岗|工作地点|投递.{0,8}(邮箱|官网)|(\d+\s*[元块]?\s*\/\s*天)/;
const closed = /已经?招满|已招满|已下架|停止招聘|已截止|停止投递|暂停招聘|已招到/;
const self = /求捞|蹲一个实习|本人求职|求职自荐|想找.{0,12}(实习|工作)|求一份.{0,8}(工作|实习)/;
const feeName = "(?:押金|保证金|入职费|报名费|培训费|内推费|占位费|材料费|服务费)";
const fees = new RegExp("(?:先|需|请|必须)?(?:缴纳|缴|交纳|交|支付|收取|预付|垫付).{0,10}" + feeName + "|" + feeName + ".{0,4}[¥￥\\d]\\d*|付费内推|有偿内推|内推收费|付费实习|购买.{0,6}(?:课程|名额).{0,8}(?:入职|内推|面试)|报班.{0,8}(?:包|保|送)(?:就业|入职|内推)|培训贷|刷单返利", "i");
const denial = new RegExp("(?:不(?:会|用|需要)?|无(?:需)?|免(?:收)?|严禁|拒绝)(?:向.{0,6})?(?:缴纳|收取|支付|收|交|缴)?(?:任何|一切)?(?:费用|" + feeName + "|付费内推|有偿内推)", "g");
const soft = /保offer|包offer|保录取|保入职|零门槛高薪|日赚千元|先垫付|先转账|加群领.{0,5}(?:资源|岗位)|扫码进群.{0,5}领|购买课程|名额费|内推群|保就业|付费咨询/i;
const payToWork = /(?:买课|购课|报课|交钱|付钱|转账).{0,10}(?:才|安排|获得|保证|锁定|保留|拿到).{0,8}(?:面试|名额|入职|内推|岗位|offer)|(?:名额|内推码|上岗证)(?:费|售价|价格).{0,3}\d/i;
const editorial = /面试复盘|面经分享|我的面经|实习避雷|招聘骗局曝光|求职避坑/;
const pitchPatterns = [
  ["组内人员离开", /组(?:里|内)(?:刚刚|刚|最近)?走了\s*(?:两|二|[2２]|几)(?:个|位)(?:小朋友)/g],
  ["反复催促", /急(?:[！!、，,\s]*急){2,}/g],
  ["强调缺人", /组(?:里|内)(?:非常|特别|真的很|很)缺人|真的很缺(?:人(?:手)?|实习生|同学|小伙伴|(?=[\s，,。.!！?？；;…～~]|$))/g],
  ["笼统降低门槛", /(?:^|(?<=[\s，,。.!！?？；;：:]))(?:岗位|应聘|入职)?要求不高/g],
];

function pitchSignals(title, body) {
  const text = title + "\n" + body;
  const hits = [];
  for (const [label, pattern] of pitchPatterns) {
    const quotes = new Set();
    for (const hit of text.matchAll(pattern)) {
      const before = text.slice(Math.max(0, hit.index - 8), hit.index);
      if (!/(?:并非|不是(?:说)?|别说|不要说)[“「"'\s]*$/.test(before)) quotes.add(hit[0]);
    }
    if (quotes.size) hits.push(label + "：" + [...quotes].join("、"));
  }
  return hits;
}

export function timeOf(value) {
  if (value == null) return NaN;
  const s = String(value).trim();
  if (/^\d{10}(\d{3})?$/.test(s)) return Number(s) * (s.length === 10 ? 1000 : 1);
  const m = s.match(/^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)(Z|[+-]\d\d:\d\d)?)?$/);
  if (!m) return NaN;
  const d = new Date(m[1] + "T00:00:00Z");
  if (!Number.isFinite(d.getTime()) || d.toISOString().slice(0, 10) !== m[1]) return NaN;
  return Date.parse(m[1] + "T" + (m[2] || "00:00:00") + (m[3] || "+08:00"));
}

export function screen(note, city, role, now = Date.now(), days = 7) {
  const title = String(note.title || "");
  const body = String(note.text || "");
  const full = (title + "\n" + body).normalize("NFKC");
  const fragments = full.split(/[。！？!\n；;]+/).map(x => x.trim()).filter(Boolean);
  const ranking = scoreNote(note);
  const pitches = pitchSignals(title, body);
  const result = (status, reason, quote = "") => ({
    ...ranking, status, reason, quote:quote.slice(0,240), pitchEvidence:pitches.join("\n")
  });
  for (const line of fragments) {
    const affirmative = line.replace(denial, "");
    if (fees.test(affirmative) || payToWork.test(affirmative)) return result("排除", "涉及求职收费或垫资", line);
  }
  const ended = fragments.find(x => closed.test(x));
  if (ended) return result("排除", "原文提示停止招聘", ended);
  const seeker = fragments.find(x => self.test(x));
  if (seeker) return result("排除", "求职自荐或求职讨论", seeker);
  if (editorial.test(title)) return result("排除", "经验或避坑分享", title);
  if (note.review_status === "排除" || note.review_status === "待核实") {
    if (typeof note.review_quote === "string" && note.review_quote.trim() && full.includes(note.review_quote.normalize("NFKC"))) {
      return result(note.review_status, String(note.review_reason || "原文复核"), note.review_quote);
    }
  }
  const date = timeOf(note.published_at);
  // Seven Shanghai calendar dates including today. A date-only post stays comparable.
  const dayNumber = ms => Math.floor((ms + 8 * 3600000) / DAY);
  const age = dayNumber(now) - dayNumber(date);
  if (age >= days) return result("排除", "超出发布时间范围");
  const flag = fragments.find(x => soft.test(x));
  if (flag) return result("待核实", "有引流或承诺录用信号", flag);
  if (!noteId(note.share_url)) return result("排除", "缺少可核对的原帖链接");
  if (age < 0 || date > now || !Number.isFinite(date)) return result("待核实", "首发时间待核实");
  if (!note.full_text) return result("待核实", "仅有摘要或图片线索");
  const contents = clean(full);
  if (!contents.includes(clean(city).replace(/市$/, ""))) return result("待核实", "原文未确认目标城市");
  const terms = role.trim().split(/\s+/).flatMap(s => s.endsWith("实习生") || s.endsWith("实习") ? [s.replace(/实习生?$/, ""), "实习"] : [s]).filter(Boolean);
  if (!terms.every(s => contents.includes(clean(s)))) return result("待核实", "原文未确认目标岗位");
  const proof = fragments.find(x => hiring.test(x));
  if (!proof || !specifics.test(full)) return result("待核实", "缺少招聘意图或岗位细节", proof);
  if (ranking.score < 0) return result("待核实", "招聘证据净分为负，需复核", proof);
  if (pitches.length >= 2) return result("待核实", "同时出现多类常见招聘推广话术", proof);
  return result("候选", "原文含招聘意图及岗位细节", proof);
}
