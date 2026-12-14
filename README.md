# 小红书招聘帖助手

在 Claude Code、Codex 或 Cursor 里说「帮我找小红书招聘帖」。助手会问你想找的城市和岗位，默认搜近 7 天的笔记，给出招聘原句、发布日期和原帖链接。

## 第一步 · 安装

在 macOS、Linux、WSL 或 Windows 的 Git Bash 里，通过 `--platform` 指定自己使用的 Agent。可选值为 `claude-code`、`codex`、`cursor`。安装器需要 Git，重复运行同一命令即可更新对应平台。

```bash
curl -fsSL "https://raw.githubusercontent.com/phi1220/xhs-job-finder/main/install.sh" | bash -s -- --platform claude-code
```

例如，安装到 Codex 时，只改最后的平台名。

```bash
curl -fsSL "https://raw.githubusercontent.com/phi1220/xhs-job-finder/main/install.sh" | bash -s -- --platform codex
```

Windows 原生 PowerShell 也可以直接安装到 Claude Code 的默认个人技能目录。

```powershell
git clone --depth 1 https://github.com/phi1220/xhs-job-finder.git "$HOME/.claude/skills/xhs-job-finder"
```

也可以把这句话和仓库地址发给自己的 Agent：

> 帮我安装 https://github.com/phi1220/xhs-job-finder 里的招聘帖 Skill，装到当前 Agent 的个人技能目录，然后问我想找哪个城市、什么岗位。

根目录的 `SKILL.md` 和 `scripts/` 需要一起安装。Agent 需要联网搜索工具；Node.js 18.17+ 用于 CSV 导出和跨次去重。

## 第二步 · 开始找岗位

重新打开一个 Agent 会话，说「帮我找小红书招聘帖」。下面是示例对话。

> **你**　帮我找小红书招聘帖。
>
> **助手**　你想找哪个城市、什么岗位？比如上海的产品实习。
>
> **你**　上海，产品实习。
>
> **助手会做的事**　检索近 7 天原帖，核对配图与帖主回复，筛掉求职自荐和已招满的帖子，列出候选和待核实原因。

在 Claude Code 中也可以输入 `/xhs-job-finder 上海 产品实习`。换条件时直接说「换杭州，找后端开发」，再次搜索可以加「只看新增」。

## 结果怎么看

| 分组 | 示例 | 去向 |
| --- | --- | --- |
| 候选 | 原帖写明「上海广告产品组招实习生，每周到岗四天」，有可核对的发布日期 | 岗位.csv |
| 排除 | 原帖是求职自荐，或帖主在回复中确认已招满 | 筛选记录.csv，附原因 |
| 待核实 | 只能读到摘要、只有海报、承诺保录、原帖日期不明 | 筛选记录.csv，附缺失的证据 |

候选表示帖子提供了招聘线索。发布者身份、岗位是否仍开放，仍需通过发布方或公司渠道核实。默认使用 Agent 自带的公开网页搜索，无需小红书账号或额外的数据服务密钥。搜索引擎收录有限，某些城市或岗位可能返回零条。无需登录的检索与点击原帖后平台要求登录，是两件事。

### 招聘证据怎么计分

| 公开可核对的信号 | 分值 |
| --- | ---: |
| 主页有多家其他公司的类似招聘帖 | −2 |
| 原帖未给邮箱，作者在评论中多次引导私聊 | −2 |
| 岗位种类多且描述宽泛 | −2 |
| 有公司域名的投递邮箱，能从官方来源核对域名 | +3 |
| 使用通用邮箱投递 | +1 |
| 岗位少且职责清晰 | +1 |
| 原帖具体介绍组内业务 | +1 |
| 作者公开 IP 属地与岗位 base 同城 | +0.5 |

例如，一篇帖子留了已核实的公司邮箱，清楚描述一个岗位和团队业务，作者属地与工作地点均为上海，合计 **5.5 分**。

每项最多计一次，邮箱取最高一项。缺证据计 0 并标注未知。默认把负分线索列为待核实；符合基本条件的候选按净分排序，同分优先显示新帖。两个 CSV 都含净分、加减分依据及未知项。手工导入 JSON 时，可按 [Skill 中的证据字段](SKILL.md#核对招聘证据) 补充主页、评论和原文摘录。

「组里走了几个小朋友」「急急急」「组里非常缺人／真的很缺」「要求不高」这组话术，每篇合计最多扣 **0.5 分**。即使标题、配图、帖主回复重复出现，也只扣一次。两个 CSV 都保留命中的原话。

Agent 会逐张查看可访问的配图，展开评论核对有作者标记的回复。岗位海报里的邮箱、团队介绍，以及帖主补充的投递方式或「已招满」都可作为证据。结果会注明图号、回复定位、哪些内容可读；单独运行 API 脚本时，未经 Agent 读取的图片与评论会显示「未核实」。

## 可选数据源与脚本

有 StarBridge 账户且希望使用笔记搜索 API 时，在本机设置 `STARBRIDGE_API_KEY`，再从项目目录运行下面的命令。不传城市和岗位会进入交互问答。每次最多取一页 20 条搜索结果，并读取前 5 篇详情，服务商可能按请求计费。详情不可用或未读取时按摘要处理。[服务商接口说明](https://star.xhyqcc.com/api-docs)

```bash
node scripts/find.mjs --api --city 上海 --role 产品实习
```

处理 Agent 已经找到的笔记，可以传 JSON 数组。每条使用 `title`、`text`、`share_url`、`published_at`、`full_text` 和可选的 `team`。首发时间支持 ISO 日期、时间戳秒或毫秒。已阅读完整正文时将 `full_text` 设为布尔值 true。输入 [] 会导出空表。

```bash
node scripts/find.mjs --input notes.json --city 上海 --role 产品实习 --days 7
node --test tests/screen.test.mjs
```

每次导出到当前目录的 `xhs-results/` 下的独立子目录。按城市和岗位记录已入选的笔记 ID，默认位于 `~/.xhs-job-finder/seen/`；`--state` 可指定历史目录，`--new` 只导出新增候选，`--out` 指定导出目录。运行产生的笔记、历史和密钥留在使用者本机。
