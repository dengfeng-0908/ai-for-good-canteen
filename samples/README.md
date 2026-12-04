# 示意样例图

这里的 16 张图**全部是编的**，不来自任何真实截图或面单。人名一律打码（「张**」「某**」），电话只写成「138****0000」这种，地址是虚构的村镇（青山村、桃源村、石桥村、柳溪村、某某镇），运单号和取件码按真实格式编造，界面是通用样式，没有用任何真实 App 的图标或商标。每张图右上角都有「示意」标记。

用途：公开演示、Pitch 截图，以及公开的回归评测集（模型改动后拿它重跑，对照 `truth.json` 看准确率有没有变差）。

## 每张图是什么

| 图 | 类型 | 难点 |
|---|---|---|
| s01_station_card | 驿站通知 | 干净的单张驿站卡片，取件码「月-日-序号」 |
| s02_station_list | 驿站通知 | 一张图两个包裹，取件码格式不同（「月-日-序号」和「柜号-层-序号」） |
| s03_logistics_pickup | 物流详情 | 拆单（包裹1 共 2 件 + 补发包裹），快递柜取件码，打码收件人 |
| s04_logistics_stored | 物流详情 | 没有取件码，只有「已暂存……找人帮取」 |
| s05_orders_pending | 订单列表 | 两个包裹分在两个取件点，一个已超 1 天未取，下有商品卡 |
| s06_sms_pickup_code | 取件短信 | 署名「申通快递」，取件点却是「韵达快递超市」（真实情况，故意保留）；只有运单尾号 |
| s07_sms_locker_tail | 取件短信 | 6 位纯数字柜机取件码；「凭运单尾号取件」 |
| s08_label_flat | 面单照片 | 正面平拍，条码可扫，件数 1/1 |
| s09_label_handwriting | 面单照片 | 旋转约 4 度、带阴影，件数 2/3，手写笔迹压住地址后半段（不挡条码和运单号） |
| s10_arrival_list | 到货清单 | 规整的聊天长文本，8 条「品名：数量单位（规格）」 |
| s11_arrival_list_messy | 到货清单 | 漏写单位「1（20kg）」、漏写数量「瓶（900毫升）」、「鸡蛋 1 件」、「每箱 20 公斤」、中英文标点混用、多余空格 |
| s12_fundraise_notice | 筹物通知 | 中心账号的固定格式筹物消息 |
| s13_pledge_sheet | 认捐表 | 表格（电脑端截图，宽 1800 像素），合并单元格，认捐合计 350 超过需求 300 |
| s14_group_chat | 其他 | 群聊里口头认捐（「两桶」「2 袋」），夹一条中心模板回复 |
| s15_logistics_signed | 物流详情 | 换一种界面风格（绿色），极兔，已签收 |
| s16_orders_blurry | 订单列表 | s05 缩小再放大，小字认不全；标准答案里认不全的字段为 null，并写进「看不清」 |

手机截图都是 390×844 CSS 像素、2 倍缩放出图（宽 780 像素），高度按内容定。

## 标准答案

`truth.json` 是一个数组，每张图一条，格式就是要求模型输出的格式。数量和单位照原文，不换算；短信里只有运单尾号的，运单号写「尾号XXXX」；图里没有或看不清的字段为 null。

## 重新生成

在仓库根目录（Mac）运行：

```
/usr/bin/python3 samples/src/build.py
```

只用 Python 标准库、本机 Google Chrome 无界面模式，以及 macOS 自带的 `sips`（s16 缩图用）。会覆盖 `samples/images/` 和 `samples/truth.json`。

- `src/samples.py`：16 张图的页面和标准答案，数据和答案写在一起；
- `src/style.css`：通用界面样式；
- `src/code128.py`：Code128 条码编码（面单条码可以真的扫出运单号）；
- `src/build.py`：构建脚本；
- `src/check_barcodes.swift`：自查用，用 macOS 自带的 Vision 识别条码：`swift samples/src/check_barcodes.swift samples/images/s08_label_flat.png samples/images/s09_label_handwriting.png`。
