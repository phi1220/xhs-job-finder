// The agent supplies observations from pages it could actually read. Each awarded
// weight carries a quote or source so that the user can reproduce the decision.
const publicMail = new Set("qq.com foxmail.com vip.qq.com 163.com vip.163.com 126.com yeah.net gmail.com googlemail.com outlook.com hotmail.com live.com yahoo.com icloud.com sina.com sina.cn 139.com 189.cn sohu.com mail.com proton.me protonmail.com".split(" "));
const emailPattern = /[a-z0-9._%+-]+@(?:[a-z0-9-]+\.)+[a-z]{2,}/gi;
const norm = v => String(v ?? "").normalize("NFKC").trim().toLowerCase();
const list = v => Array.isArray(v) ? v : [];
const textOf = v => typeof v === "string" ? v.trim() : "";
const region = v => norm(v).replace(/^(?:ip属地|属地)\s*[:：]?\s*/, "").replace(/市$/, "");
const coarseRegion = /省$|自治区$|^(?:中国|海外|内蒙古|广西|新疆|西藏|宁夏|河北|山西|辽宁|吉林|黑龙江|江苏|浙江|安徽|福建|江西|山东|河南|湖北|湖南|广东|海南|四川|贵州|云南|陕西|甘肃|青海|台湾)$/;
function webURL(value) {
  try { const u = new URL(value); return u.protocol === "https:" && !u.username && !u.password ? u : null; }
  catch { return null; }
}
export function noteId(value) {
  const u = webURL(value);
  return u && ["xiaohongshu.com", "www.xiaohongshu.com"].includes(u.host)
    ? (u.pathname.match(/^\/(?:explore|discovery\/item|search_result)\/([\da-f]{24})\/?$/i)?.[1].toLowerCase() || "") : "";
}

export function scoreNote(note) {
  const e = note.evidence || {};
  const full = [note.title, note.text].join("\n");
  const original = norm(full);
  const quoted = v => textOf(v) && original.includes(norm(v)) ? textOf(v) : "";
  const lines = [], unknown = [];
  let score = 0;
  function add(points, label, proof) {
    score += points;
    lines.push((points > 0 ? "+" : "") + points + " " + label + "：" + proof);
  }
  const replies = list(e.author_replies).filter(r => textOf(r?.id) && textOf(r?.text));
  const contact = [original, ...replies.map(r => norm(r.text))].join("\n");
  const emails = [...new Set(contact.match(emailPattern) || [])];
  // For unstructured input, look for an application cue within the same clause.
  const application = emails.filter(mail => mail === norm(e.application_email) ||
    contact.split(/[。！？；;\n]/).some(line => line.includes(mail) && /投递|简历.{0,8}(?:发|寄|至)|应聘邮箱|招聘邮箱|邮箱\s*:/.test(line)));
  const domain = norm(e.company_mail_domain);
  const source = webURL(e.company_domain_source);
  const employerMail = source && domain && !publicMail.has(domain) && application.find(mail => {
    const host = mail.split("@")[1];
    return host === domain || host.endsWith("." + domain);
  });
  if (employerMail) add(3, "公司投递邮箱", employerMail + " · " + source.href);
  else if (application.some(mail => publicMail.has(mail.split("@")[1])))
    add(1, "通用投递邮箱", application.find(mail => publicMail.has(mail.split("@")[1])));
  else if (!e.contact_checked || emails.length) unknown.push("投递邮箱或域名归属");

  const byPost = new Map();
  for (const p of list(e.other_employer_posts)) {
    const id = noteId(p?.url);
    if (id && id !== noteId(note.share_url) && textOf(p.employer) && textOf(p.title)) byPost.set(id,p);
  }
  const posts = [...byPost.values()];
  if (e.profile_checked === true && posts.length >= 3 && new Set(posts.map(p=>norm(p.employer))).size >= 2)
    add(-2, "主页反复发布多家公司相似招聘", posts.map(p=>p.employer+" · "+p.title+" "+p.url).join(" / "));
  else if (e.profile_checked !== true) unknown.push("发帖人主页");

  const dm = new Map(replies.filter(r=>/私聊|私信|私我|私发|私戳|戳我|私一下/.test(r.text) &&
    !/(?:不|勿|别|无需|不用|不要)(?:用|要|必)?私/.test(r.text)).map(r=>[r.id,r.text]));
  const contactChecked = e.contact_checked === true && !["partial","unavailable"].includes(e.image_status);
  if (!emails.length && note.full_text === true && contactChecked && e.comments_checked === true && dm.size >= 2)
    add(-2, "未写邮箱且作者反复让私聊", [...dm].map(([id,t])=>id+" "+t).join(" / "));
  else if (!emails.length && (e.comments_checked !== true || !contactChecked)) unknown.push("无邮箱且反复私聊");

  const roles = [...new Set(list(e.roles).map(norm).filter(r=>r && original.includes(r)))];
  const scope = quoted(e.role_quote);
  if (note.full_text === true && scope && roles.length && e.role_scope === "focused" && roles.length <= 3)
    add(1,"少数清晰岗位",scope);
  else if (note.full_text === true && scope && roles.length >= 4 && e.role_scope === "broad")
    add(-2,"岗位多且描述宽泛",scope);
  else if (!scope || !roles.length || !note.full_text || e.role_scope !== "neutral") unknown.push("岗位数量与清晰度");
  const labeledBusiness = full.match(/(?:组内业务|团队业务|部门业务)\s*[:：]\s*([^。；;\n]+)/)?.[0];
  const business = quoted(e.team_business_quote) ||
    (labeledBusiness && /负责|开发|运营|建设|研发|维护|面向|搭建/.test(labeledBusiness) ? labeledBusiness : "");
  if (business) add(1, "部门或组的具体业务", business);
  else if (note.full_text !== true || e.business_checked !== true) unknown.push("部门业务");

  const base = region(e.base_city), ip = region(e.author_ip || note.ip_location);
  const baseQuote = quoted(e.base_quote);
  if (base && ip && !coarseRegion.test(ip) && baseQuote && norm(baseQuote).includes(base) && base === ip)
    add(0.5, "作者 IP 属地与岗位 base 同城", ip+" · "+baseQuote);
  else if (!ip || !base || coarseRegion.test(ip) || !baseQuote || !norm(baseQuote).includes(base)) unknown.push("IP 属地与岗位地点");
  return {score, scoreDetails:lines.join("\n"), unknown:unknown.join("、")};
}
