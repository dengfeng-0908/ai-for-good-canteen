# 长辈食堂物资工具 demo（示意）

按 [PRD](../docs/prd.md) 第 11 节「12-06 晚初版反馈前」那 6 步做的演示版。数据全部来自 `samples/` 或照它的风格编的，每个页面右上角标「示意」。

## 技术栈

- **Node 22，零依赖**：`node:http` 起服务，`node:sqlite`（Node 22.13 起自带）存数据，不用 `npm install`。VPS 只有 892MB 内存，常驻约 50–90MB。
- **前端是静态页面，不用构建**：原生 ES module，能在微信内置浏览器里打开。所有读写只经 `public/js/api.js` 一个模块，以后搬到 WorkBuddy（静态页 + 云数据库）只改这个文件。
- **照片**：手机上先压成 JPEG、长边不超过 1600px 再上传，服务器只存压缩后的，放在 `data/photos/`。
- **看图模型**：服务器这一侧调 WorkBuddy 的模型网关（积分记在 WorkBuddy 上），见下文。

## 目录

| 路径 | 干什么 |
|---|---|
| `server.js` | 服务端：路由、身份（中心密码 / 志愿者令牌 / 捐赠人不登录）、所有接口、静态文件、照片权限 |
| `lib/db.js` | SQLite 表结构；老库缺的列启动时自动加（`ADD_COLUMNS`，不动原有数据）；手机号、尾号加密存（AES-256-GCM）；操作记录只能加（触发器拦住改和删） |
| `lib/domain.js` | 业务规则：状态只往前走、到站时间换算、接龙表解析、进度汇总、公开页字段白名单、回执和草稿 |
| `lib/vision.js` | WorkBuddy 看图接口、提示词、把模型输出排成卡片并标出拿不准的字段 |
| `lib/guard.js` | 公网保护：取客户端 IP、计次限流、中心登录锁定、按文件头认图片、数据目录占用、安全响应头 |
| `public/donor.html` + `js/donor.js` | 捐赠人：批次进度页（首屏「寄到这里」、筹满的提示「暂时不需要再寄」和还缺同一样的别家批次）+ 登记 + 尾号找回 |
| `public/volunteer.html` + `js/volunteer.js` | 志愿者（大字模式）：去驿站取件（点「取到了」就记，4 秒内可撤销）、传取件短信、在食堂清点（拍面单、拍物资、填实收一页做完；先数后对，页面拿不到登记数）、请食堂确认 |
| `public/center.html` + `js/center.js` | 中心工作台：总览（待办卡片、各食堂累计）、发布新批次（含寄到哪）、批次（收件信息、出累计公示、物资进度与导入、全部包裹、认捐明细、本批待发消息）、待处理清单、核对、待发消息、志愿者链接；清单和全部包裹能下载表格。电脑上铺开，手机上宽表变卡片 |
| `public/js/api.js` | 前端唯一的数据模块 |
| `public/js/ui.js` | 页面小工具：底部弹层（代替浏览器自带的 confirm / prompt）、带撤销的提示条、照片压缩、手指涂抹遮挡、可原位改的识别卡片（读准的收成摘要，没读准的标橙展开） |
| `public/js/icons.js` | 内联图标、顶栏标志（饭碗 + 爱心）、捐赠人首屏插图；不联网加载，都是装饰（`aria-hidden`） |
| `public/js/fx.js` | 特效层（改自组员的特效层）：完成时一次暖色彩带、中心待办数滚动、进度条生长一次、首屏一轮小爱心、中心电脑端待办卡聚光。系统设了减少动态效果、无头浏览器（`navigator.webdriver`）、网址带 `?nofx=1` 时整层关掉；录演示用 `?fx=force` 绕过无头判断 |
| `public/icons/` | 第三方图标的许可证全文 |
| `public/demo/` | 演示用的示意在线表（照 s13）和群聊文字（照 s14） |
| `smoke.js` | 冒烟测试 |
| `vision-eval.js` | 看图评测：拿 `samples/` 的示意图对照 `truth.json` 逐字段比对（会真的扣积分） |
| `deploy/canteen-demo.service` | systemd 服务单元 |

## 启动、重启

服务名 `canteen-demo`，以 azureuser 身份运行，只听 `127.0.0.1:3110`，数据在 `app/data/`（不进 git）。

```bash
sudo systemctl restart canteen-demo      # 改了代码或环境变量后
systemctl status canteen-demo
journalctl -u canteen-demo -n 50
```

环境变量在 `~/.config/canteen-demo/env`（权限 600，不进 git）：

| 变量 | 说明 |
|---|---|
| `CENTER_PASSWORD` | 中心密码（已随机生成，看这个文件） |
| `DATA_SECRET` | 加密手机号、尾号用的密钥，**生成后别改**，改了旧数据解不开 |
| `PUBLIC_BASE_URL` | 对外域名，写进批次链接、志愿者链接和草稿里。接好域名后改成 `https://…` 再重启 |
| `WB_ENDPOINT` | WorkBuddy 应用地址（`https://….app.workbuddy.host`），空着时识别不可用 |
| `WB_PUBLISHABLE_KEY` | WorkBuddy 的 publishable key（`wbpk_…`），空着时识别不可用 |
| `WB_MODEL` | 默认 `glm-5.3-flash`。别用 `auto`：实测读一张图 90 秒、1.1 积分 |
| `VISION_TIMEOUT_MS` | 一次识别最多等多久，默认 `30000`（30 秒），超时提示「识别没成功，请手动填写」 |

公网保护的几项限额也在这个文件里改，见下文「公网保护」。

## 三个入口

- **中心**：`<域名>/c/`，输入中心密码。
- **志愿者**：中心在「志愿者」页填称呼和手机号，点「生成专属链接」，得到 `<域名>/v/<随机令牌>`。换人时再生成一次，这家食堂的旧链接作废。
- **捐赠人**：中心发布新批次后，批次页上有 `<域名>/b/<批次随机码>`，既是进度页也是登记入口。

## 看图模型（WorkBuddy）

- 接口：`POST {WB_ENDPOINT}/.cloud/llm/chat/completions`，请求头 `x-wb-webapp-access-key: {WB_PUBLISHABLE_KEY}`，OpenAI 兼容的对话补全格式，**只支持流式（SSE）返回**；最后一块里的 `usage.credit` 是这次扣的积分。模型目录：`GET {WB_ENDPOINT}/.cloud/llm/models`（带积分倍率）。
- 不装 `@tencent-ai/workbuddy-cloud-sdk`，直接用 Node 自带的 `fetch` 发请求、自己读 SSE：接口只有一个，几十行就够；SDK 现在是 dev 版（0.1.4-dev），跟着它升级反而多一份风险；服务保持零依赖、不用 `npm install`。
- 模型 `glm-5.3-flash`，`reasoning_effort: low`（这个模型不能关思考）。图片按 `messages[].content[]` 里的 `image_url`（Base64 Data URL）传。模型输出只取第一个 `{` 到最后一个 `}` 当 JSON 读。
- 发给模型的只有页面上遮过、压缩过、存下来的那张图。demo 只用 `samples/` 里的示意图。
- 读不成（连不上、出错、超过 `VISION_TIMEOUT_MS`、输出读不懂）：提示「识别没成功，请手动填写」，卡片是空的，手动填写照样能走完。没配置、今天的次数用完了，也一样改成手动填写。
- 捐赠人一次传几张截图时，几张同时读，拼成一张卡片。
- 每次调用（成没成都算）记进 `vision_usage` 表：哪天、谁（捐赠人 / 中心和志愿者）、用时、积分。不记 IP。中心总览上显示今天用了几次、扣了多少积分。
- 模型输出的字段名照 `samples/truth.json`，方便拿它做回归评测；服务本身不读 `truth.json`。

### 看图评测

```bash
cd app && set -a && . ~/.config/canteen-demo/env && set +a && npm run eval            # 默认 s05 s06 s07 s08 s14 s13
node --disable-warning=ExperimentalWarning vision-eval.js s05 s08                      # 只跑几张
```

逐字段打印对错、每张用时和积分。s14 送的是 `public/demo/s14_chat.txt`（和中心「导入接龙」粘群聊文字同一条路）；s13 走表格解析、不调模型。真的会扣积分，每张约 0.03–0.06。

## 公网保护

站点在公网上，谁都能打开，捐赠人不登录。下面这些数字都从环境变量读（写进 `~/.config/canteen-demo/env` 后 `sudo systemctl restart canteen-demo`），括号里是默认值。

| 防什么 | 怎么做 | 环境变量（默认） |
|---|---|---|
| 刷识别、耗光积分 | 捐赠人：同一 IP 每小时最多识别几张 | `RECOG_PER_IP_HOUR`（10） |
| | 中心、志愿者：同一 IP 每小时最多几张 | `RECOG_STAFF_PER_HOUR`（60） |
| | 捐赠人全站每天合计最多几张；到了就对捐赠人关掉识别，提示手动填写 | `RECOG_PUBLIC_PER_DAY`（150） |
| | 全站每天合计最多几张（含中心、志愿者）；到了就全关，第二天（北京时间）恢复 | `RECOG_PER_DAY`（200） |
| 刷上传、塞满磁盘 | 单张照片上限（手机上已压成长边 1600px 的 JPEG，一般几百 KB） | `PHOTO_MAX_KB`（2048） |
| | 只收真的 JPEG：看文件头（`FF D8 FF`），不看扩展名和 data URL 里写的类型 | — |
| | 捐赠人：同一 IP 每小时最多传几张 | `UPLOAD_PER_IP_HOUR`（20） |
| | 中心、志愿者：同一 IP 每小时最多传几张 | `UPLOAD_STAFF_PER_HOUR`（120） |
| | 数据目录（数据库 + 照片）总大小上限，到了就拒收照片；中心总览上显示用了多少 | `DATA_MAX_MB`（1024） |
| 猜中心密码 | 同一 IP 连续输错几次就锁；锁着的时候密码对了也进不去；登录成功清零 | `LOGIN_MAX_FAILS`（5）、`LOGIN_LOCK_MIN`（15 分钟） |
| 被搜索引擎收录 | `/robots.txt` 全部禁止；所有响应带 `X-Robots-Tag: noindex, nofollow` | — |
| 被别的网站嵌进去 | 所有响应带 `X-Frame-Options: DENY`、`Content-Security-Policy: frame-ancestors 'none'`、`X-Content-Type-Options: nosniff` | — |

- 客户端 IP：服务只听 `127.0.0.1`，前面是 Caddy。只有请求来自本机（`127.0.0.1` / `::1`）时才信 `X-Forwarded-For`，取最后一段（离服务最近那层代理写的）；不是本机来的，直接用连接的对端地址。
- 每小时的计次和登录锁在内存里，重启服务就清零；每天的识别次数记在数据库里，重启不清零。
- 估算：全站每天上限 200 次 × 每次约 0.05 积分 ≈ 每天最多 10 积分。

## 图标和插图出处

- 图标：[Lucide](https://lucide.dev) v1.88.0（npm 包 `lucide-static` 里的 SVG 原样拷入），ISC 许可证（其中由 Feather 派生的图标另附 MIT），全文见 `public/icons/LICENSE-lucide.txt`。用到的：`map-pin`、`phone`、`heart-handshake`、`circle-check`、`heart`、`package`、`clipboard-check`、`message-square-text`、`alarm-clock`、`triangle-alert`、`package-search`、`file-check-2`、`soup`、`package-open`。
- 首屏插图里的两位长辈：Google [Material Symbols](https://github.com/google/material-design-icons) 的 `elderly`、`elderly_woman`（Rounded、实心，取自官方仓库 `symbols/web/`），Apache-2.0，全文见 `public/icons/LICENSE-material-symbols.txt`；只改了填充色。
- 顶栏标志和首屏插图的其余部分：Gemini 按本项目配色画的（12-07），本项目自有。

## 冒烟测试

```bash
cd app && npm run smoke
```

起一个临时服务（端口 3199、临时数据目录；老库加列另起 3196），看图接本机一个假的 WorkBuddy 网关（端口 3197，同样的 SSE 格式，可以切成出错、超时，不花积分），经接口把第 11 节 6 步走一遍，再查：

- 公开页、回执、找回、草稿里没有取件码、完整运单号、手机号、尾号；实收提交前是空的；状态不能往回走；操作记录不能改、不能删；手机号和尾号加密存；面单照片不公开。
- 识别出错、超时都提示「识别没成功，请手动填写」，流程照样走。
- 先数后对：志愿者的「待取件」「这趟带来的」接口在提交实收前不含登记数、认捐数（只给品名、单位、规格）；对不上时只告诉页面是第几项要选原因，不带登记的数。
- 页面脚本能按 ES module 解析；页面里没有浏览器自带的 confirm / prompt / alert；三个页面都引入了 `fx.js`，`fx.js`、`icons.js` 里没有 `http://`、`https://`（不联网）。
- 中心改包裹字段（改前改后进操作记录、重复运单号拦住、已取不能改取件码、清点过不能改登记物品）；没清点的「待认领」包裹认领到认捐；清除「有问题」要写原因。
- 收件信息：第一批默认用志愿者的称呼、电话和食堂地址，下一批带上上一批的；公开接口只多收件三项；中心改了，没发的筹物通知跟着改。
- 到货清单（一趟清点的包裹都核对过才出，用实收数）、累计公示（只算核对过的；再点更新没发的那条）。
- 导出表格：没登录拿不到；UTF-8 带 BOM；待领取是所有待取的、按到站天数倒序；以 `= + - @` 开头的格子加 `'`；没有手机号、取件码、收件人。
- 筹满：登记照常成功；推荐别家只给食堂名、批次和还差多少。各食堂累计只算核对过的。
- 老库：造一个没有收件三列的库，启动两次，列加上了、原来的批次还在。
- 公网保护每一条：把限额调小（每小时识别 3 次、上传 3 张、单张 64KB、输错 3 次就锁），验证到了上限确实拦；再起一个服务（端口 3198）验证全站每天识别上限和存储上限。

跑完删掉临时数据。

## 演示顺序（第 11 节）

1. 中心 →「＋ 发布新批次」→ 点「演示用：照 s12 示意筹物通知填」→「发布这一批」，得到「柳溪1201」。在批次页「物资进度」的「导入接龙」点「演示用：粘贴示意在线表」→「识别内容」→「确认导入」；再点「演示用：粘贴示意群聊」→「识别内容」→「确认导入」。鸡蛋显示「超出 50 枚」，大米 2 袋单列一行「需填换算」，可以填「1 袋 = 20 斤」→「保存换算」。
2. 手机打开批次链接 →「我寄了，登记一下」→ 选 `samples/images/s05_orders_pending.png` → 看一眼遮挡 → 下一步 → 核对卡片、改一个字段 → 写称呼、留尾号 → 确认。
3. 志愿者链接 →「传取件短信」传 s06、s07 →「去驿站取件」按取件点归好，取件码大字 → 对 s05 的两件点「取到了」（4 秒内可撤销）。
4. 「在食堂清点」→「清点这件」：同一页里拍面单（s08，运单号和包裹对不上会提示）、拍物资、填实收（页面上不显示登记的数；故意少填一桶，点「记好了」后提示「和登记的不一样」，选原因「少了」再点一次）→ 请食堂确认，写称呼，「食堂确认收到」。
5. 中心「待处理」：s06 的包裹在「待认领」，到站满 3 天的在「没人取」（s07 的柜机件 12 月 3 日到站，12-06 当天就满 3 天），少一桶的在「对不上 / 有问题」。点「去核对」→ 勾照片 →（可点推荐认捐旁的「用这条」）→「确认核对并公开」，回执写进「待发消息」。
6. 手机打开批次链接：看得到尾号、走到哪一步、核对过的清点数，看不到取件码；输入第 2 步留的尾号找回包裹和回执。
