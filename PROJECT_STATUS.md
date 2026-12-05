# 当前状态

更新：2026-12-05 23:30

## 阶段

Day 2 晚。产品说明第二版写好了：[docs/prd.md](docs/prd.md)。README、统一标准、requirements 已跟它对齐。代码还没开始写，下一步做 demo，卡在放哪。

## 下次从这里接着做

0. demo 第二版已上线：`https://canteen-demo.duckdns.org`（中心 `/c/`，密码在 VPS `~/.config/canteen-demo/env` 的 `CENTER_PASSWORD`）。代码在 VPS `~/projects/ai-for-good-canteen` 的 `demo` 分支（0f8ed44），线上从独立工作区 `~/apps/canteen-demo` 跑，更新 = 在那里 `git checkout --detach demo` 后 `sudo systemctl restart canteen-demo`。看图已改用 WorkBuddy 的 glm-5.3-flash（测试应用 canteen-test 的 endpoint 和 publishableKey 在 env 里，不进 git），6 张示意图各跑 2 轮，82/82 字段对，每轮共 0.18 积分。已加公网保护（识别和上传限流、全站每日上限、登录锁定、防收录），默认数字见 `app/README.md`。冒烟测试 125 项全过。还差：负责人在手机微信里实际打开（自建域名在微信里会不会被拦，还没测）、在电脑上走一遍。
0.5. Gemini 的独立方案在 `.local-state/handoff/20261206_gemini_plan.md`（本机），对比结论已给负责人。WorkBuddy 探针已做（12-06 凌晨，canteen-test 应用）：敏感字段拆表 + SECURITY DEFINER 函数可行，未登录读不到私密表；文件存储不能公开读、未登录不能上传，公开照片和捐赠人截图搬过去后要压小存数据库；大模型可设成仅登录可调，但没有每日积分上限。现在不要开「仅登录可调」，VPS demo 是匿名调用的。待负责人定：什么时候搬 WorkBuddy；捐赠人那一端在 WorkBuddy 上是否改成粘贴单号文字、看图只给登录用户。
0.6. 界面改版（负责人 12-06 凌晨：「这 demo 咋这么丑呢？而且感觉好难用啊」，三类用户都要好看好用，参考 GitHub 上的设计项目和 skills）。现状截图 20 张和小克2 自挑的 10 个问题在 `.local-state/ui/v2/`；种子脚本 `app/tools/seed-demo.js`（demo 分支 304b73b）。Gemini 的改版方案（含三张样稿）已回来，在 `.local-state/ui/gemini-redesign-20261206.md`，**小克1 还没读、没核实**。下一步：小克1 核实方案（按功能实际用法，不收编出来的功能，守住硬规矩；另加一条：清点要先数后对，填实收时不显示登记数，现在 10 号截图里显示了「登记写的数量」），写任务书派小克2 重做；参考 WeUI（Tencent/weui）、Anthropic 的 frontend-design skill、ui-ux-pro-max、awesome-design-md。小克2 上一个会话的记录已有 17MB，下一轮开新会话，不要 resume。改完重新截图，小克1 逐张看过、再请 Gemini 挑一遍，才给负责人。

1. 问部署过 WorkBuddy 托管的队友两件事：能不能存照片；能不能在服务器一侧调智谱接口（不把密钥放进网页）。两条都行，demo 直接做在 WorkBuddy 托管上；有一条不行，先放大阪 VPS（要改那台机器的 Caddy，先备份、验配置再重载，可回滚），最终交付再搬。
2. 负责人定 PRD 第 14 节剩下的两条：demo 路线按第 11 节走（`samples/` 里不同村的包裹当成一批）；三个可选的隐私项收不收（捐赠人手机尾号、志愿者手机号、食堂电话，小克2 建议都收）。
3. 部署定了以后，小克1 写任务书，demo 交小克2 做，小克1 验收，上线前在手机和电脑上各走一遍。
4. 赛程上 12-05 要交可运行初版（第 2 笔 500 积分）。负责人说不急，截止时间还没问小善。
5. 本地 main 比 GitHub 多 17 个提交，推不推要负责人点头。
6. 还没答复的两条建议：识别复测（前三名模型在 `samples/` 上各跑 2–3 次看稳不稳）；`docs/requirements.md` 要不要改成平实写法。

## 已定的决定（负责人 12-04、12-05）

- 单独做一个新产品，机构原型和队友 demo 的代码都不用。
- 三个入口：捐赠人（不登录，可以匿名）、志愿者（每家食堂一位，专属链接）、中心（加密码）。食堂不单设入口，食堂的人在志愿者手机上确认。理由见 PRD 第 2 节。
- 捐赠人登记强烈引导、不强制，引导放在群公告、筹物通知和接龙里的链接上。没登记的包裹照样收下，进待认领。
- 捐赠人尽量能看到能公开的信息：每批一个公开进度页（到哪一步、清点结果、使用情况、照片）。哪些个人信息收、谁能看，按 PRD 第 5 节。README 的本期范围已经跟着扩大。
- 清点：志愿者把包裹带到食堂，和食堂的人一起拆包核对，实收由人逐项填。
- 接龙以金山文档或 WPS 的共享表格为主，复制粘贴或上传导入；群里的文字作补充。
- 批次编号不写进收件人名字（快递员和驿站不容易接受）。包裹归哪一批，按食堂加时间给候选，由人确认。
- 做结构化回执；有统一标准（[docs/data-standard.md](docs/data-standard.md)，和 PRD 不一致的以 PRD 为准）。
- 看图模型：产品直接接智谱的接口。初测 glm-5.3-flash 最好，记录在 `materials/recognition-test/RESULTS.md`。发给模型前遮掉姓名电话；demo 只用 `samples/` 的示意样例。价格和接法还没查。
- 部署：demo 先放在不用备案的地方。比赛最终希望放在 WorkBuddy 上，还不急。队友的中心端已经跑在 WorkBuddy 托管上（云端数据库加手机号登录），说明托管能用，能力边界见上面第 1 条。
- 其他细节（时限天数、单位换算、公开页显示到哪一级等）先按 PRD 里的默认值做，用起来再调。

## 材料在哪

- 示意样例 16 张：`samples/`，`/usr/bin/python3 samples/src/build.py` 重建，`truth.json` 是标准答案。公开演示、Pitch 截图和公开评测都用它。
- 识别测试的图、提示词、评分和脚本：`materials/recognition-test/`。
- 群聊导出和机构转发的聊天截图：`materials/wechat/`。`merged-records/` 里的截图没有完全脱敏，只能留在本机，发给识别服务前要先打码。
- 机构讲解材料：`materials/briefing/`；12-04 访谈原始记录：`materials/interview-notes-2026-12-04.md`。
- 队友的 demo：`materials/teammate-demo/`，只作参考。
- 机构负责人的原型 v1.0 源码（12-05，负责人 12-06 转来）：`materials/org-prototype/src-v1.0/`，只作参考。单文件 HTML 加 WorkBuddy 云服务（PostgreSQL 加行级权限、手机验证码登录），识别用浏览器里的 Tesseract 只读运单号，物流查询走快递100。`数据字典.md`、`database.sql` 是搬到 WorkBuddy 时的现成样板。它的权限设置不照抄，按 PRD 第 5 节的隐私规则来。
- 派活任务书在 `.local-state/handoff/`（本机，不进 git）。小克2 在 VPS 上用 `~/tasks/*.sh` 起，经 `ssh mac` 读写本仓库。

## 后面几天

- 12-06：demo 跑起来；用同一批样例写测试记录（准确率、用时）；20:00 初版反馈（腾讯会议 538-435-961）；提交反馈与迭代记录。
- 12-07 12:00 前：补使用反馈、回执和公示草稿，更新《交卷表单》，交预审。
- 12-08 23:59 前：交公开网址、封面图与界面截图、使用说明、项目 Pitch。

## 还不知道

- 队长是谁，5 个人怎么分工；队友的 GitHub 用户名。
- 比赛发的 WorkBuddy 积分进哪个账号；第 1 笔 500 积分（发口令、邮箱验证、账号登记）领了没有。
- 机构原型里有「收货点」（片区中转站，志愿者在那收件清点，再分发到几家食堂）。真实群聊里是各食堂各有地址。以后是不是改成走中转站，要问机构，这会改志愿者那条路。
