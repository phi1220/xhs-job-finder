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

// The question is context for classifying the reply. It never becomes employer evidence.
export function authorReplies(records) {
  const replies = new Map();
  const invite = /私聊|私信|私我|私发|私戳|戳我|私一下/;
  const plainInvite = /^(?:可以|请|来|麻烦)?(?:私聊|私信|私我|私发|私戳|戳我|私一下)(?:我)?(?:吧|哦|哈|呀)?[。!！~～\s]*$/;
  for (const r of list(records)) {
    const id = textOf(r?.id), text = textOf(r?.text);
    if (!id || !text || replies.has(id)) continue;
    const question = textOf(r.question);
    let kind = "unclear";
    if (question && r.answer_kind === "direct") kind = "direct";
    else if (question && r.answer_kind === "dm_only" && invite.test(text) && !/(?:不用|不要|无需|不必|别|勿)私/.test(text)) kind = "dm_only";
    else if (!question && !r.answer_kind && plainInvite.test(text)) kind = "dm_only"; // Older notes lack question context.
    replies.set(id, {id, text, question, kind, thread:textOf(r.thread_id) || id, asker:textOf(r.asker_id)});
  }
  return [...replies.values()];
}

export function scoreNote(
  note,
  replies = authorReplies(note.evidence?.author_replies),
  full = [note.title, note.text, ...replies.map(r => r.text)].join("\n")
) {
  const e = note.evidence || {};
  const original = norm(full);
  const quoted = v => textOf(v) && original.includes(norm(v)) ? textOf(v) : "";
  const lines = [], unknown = [];
  let cents = 0;
  function add(key, points, label, proof) {
    const judgment = e.judgments?.[key];
    let factor = 1, reason = "";
    if (judgment !== undefined) {
      factor = judgment?.factor;
      reason = textOf(judgment?.reason);
      if (!Number.isFinite(factor) || factor < 0.5 || factor > 1 || !reason) {
        throw new Error("evidence.judgments." + key + " 需要 0.5–1.0 的数值 factor 和非空 reason。");
      }
    }
    const applied = Math.sign(points) * Math.round((Math.abs(points) * factor + Number.EPSILON) * 100);
    cents += applied;
    const detail = judgment ? "（原值 " + points + " × " + factor + "，" + reason + "）" : "";
    lines.push((applied > 0 ? "+" : "") + applied / 100 + " " + label + detail + "：" + proof);
  }
  const emails = [...new Set(original.match(emailPattern) || [])];
  // For unstructured input, look for an application cue within the same clause.
  const application = emails.filter(mail => mail === norm(e.application_email) ||
    original.split(/[。！？；;\n]/).some(line => line.includes(mail) && /投递|简历.{0,8}(?:发|寄|至)|应聘邮箱|招聘邮箱|邮箱\s*:/.test(line)));
  const domain = norm(e.company_mail_domain);
  const source = webURL(e.company_domain_source);
  const employerMail = source && domain && !publicMail.has(domain) && application.find(mail => {
    const host = mail.split("@")[1];
    return host === domain || host.endsWith("." + domain);
  });
  if (employerMail) add("mail", 3, "公司投递邮箱", employerMail + " · " + source.href);
  else if (application.some(mail => publicMail.has(mail.split("@")[1])))
    add("mail", 1, "通用投递邮箱", application.find(mail => publicMail.has(mail.split("@")[1])));
  else if (!e.contact_checked || emails.length) unknown.push("投递邮箱或域名归属");

  const byPost = new Map();
  for (const p of list(e.other_employer_posts)) {
    const id = noteId(p?.url);
    if (id && id !== noteId(note.share_url) && textOf(p.employer) && textOf(p.title)) byPost.set(id,p);
  }
  const posts = [...byPost.values()];
  if (e.profile_checked === true && posts.length >= 3 && new Set(posts.map(p=>norm(p.employer))).size >= 2)
    add("profile", -2, "主页反复发布多家公司相似招聘", posts.map(p=>p.employer+" · "+p.title+" "+p.url).join(" / "));
  else if (e.profile_checked !== true) unknown.push("发帖人主页");

  const answered = new Set(replies.filter(r => r.kind === "direct").map(r => r.thread));
  const dmThreads = new Map();
  for (const r of replies) {
    if (r.kind !== "dm_only" || answered.has(r.thread)) continue;
    if (!dmThreads.has(r.thread) || r.asker) dmThreads.set(r.thread, r);
  }
  const dm = new Map([...dmThreads.values()].map(r => [r.asker ? "asker:" + r.asker : "thread:" + r.thread,r]));
  const contactChecked = e.contact_checked === true && !["partial","unavailable"].includes(e.image_status);
  if (!emails.length && note.full_text === true && contactChecked && e.comments_checked === true && dm.size >= 2)
    add("replies", -2, "未写邮箱且作者反复让私聊", [...dm.values()].map(r=>r.id+" "+r.text).join(" / "));
  else if (!emails.length && (e.comments_checked !== true || !contactChecked)) unknown.push("无邮箱且反复私聊");

  // New observations use directions. Older role labels may include hiring type.
  const names = list(e.roles).map(norm).filter(r => r && original.includes(r));
  const roles = new Set(names.map(r => r.replace(/(?:实习生?|社招|校招|全职|兼职)(?:岗)?$/u,"").trim()).filter(Boolean));
  const scope = quoted(e.role_quote);
  if (note.full_text === true && scope && roles.size && !names.includes(norm(scope)) && e.role_scope === "focused" && roles.size <= 3)
    add("roles",1,"少数清晰岗位",scope);
  else if (note.full_text === true && scope && roles.size >= 4 && e.role_scope === "broad")
    add("roles",-2,"岗位多且描述宽泛",scope);
  else if (!scope || !roles.size || !note.full_text || e.role_scope !== "neutral") unknown.push("岗位数量与清晰度");
  const labeledBusiness = full.match(/(?:组内业务|团队业务|部门业务)\s*[:：]\s*([^。；;\n]+)/)?.[0];
  const business = quoted(e.team_business_quote) ||
    (labeledBusiness && /负责|开发|运营|建设|研发|维护|面向|搭建/.test(labeledBusiness) ? labeledBusiness : "");
  if (business) add("business", 1, "部门或组的具体业务", business);
  else if (note.full_text !== true || e.business_checked !== true) unknown.push("部门业务");

  const base = region(e.base_city), ip = region(e.author_ip || note.ip_location);
  const baseQuote = quoted(e.base_quote);
  if (base && ip && !coarseRegion.test(ip) && baseQuote && norm(baseQuote).includes(base) && base === ip)
    add("location", 0.5, "作者 IP 属地与岗位 base 同城", ip+" · "+baseQuote);
  else if (!ip || !base || coarseRegion.test(ip) || !baseQuote || !norm(baseQuote).includes(base)) unknown.push("IP 属地与岗位地点");
  return {score:cents / 100, scoreDetails:lines.join("\n"), unknown:unknown.join("、")};
}
