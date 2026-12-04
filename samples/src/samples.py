"""16 张示意样例：每个函数返回页面 HTML 片段和标准答案。数据全部编造。

人名一律打码，电话只写 138****0000 这种，地址是虚构村镇，运单号和取件码是编的。
"""
from code128 import svg as barcode_svg

MARK = '<div class="mark">示意</div>'


# ---------- 标准答案 ----------

def pkg(**kw):
    base = dict.fromkeys(["快递公司", "运单号", "取件码", "取件地点", "状态", "时间", "送至", "备注"])
    assert set(kw) <= set(base), kw
    base.update(kw)
    return base


def item(name, qty, unit, spec):
    return {"品名": name, "数量": qty, "单位": unit, "规格": spec}


def truth(sid, kind, 包裹=(), 物品=(), 筹物=None, 认捐=(), 看不清=()):
    return {"图": sid, "类型": kind, "包裹": list(包裹), "物品": list(物品),
            "筹物": 筹物, "认捐": list(认捐), "看不清": list(看不清)}


# ---------- 通用界面零件 ----------

def statusbar(time="9:41"):
    return (f'<div class="sb"><span>{time}</span><span class="sb-r"><span class="sig">'
            '<i style="height:4px"></i><i style="height:6px"></i><i style="height:8px"></i><i style="height:11px"></i>'
            '</span><span class="tiny bold">5G</span><span class="bat"><i></i></span></span></div>')


def nav(title, more=True):
    return (f'<div class="nav"><span class="back">‹</span>{title}'
            + ('<span class="more">···</span>' if more else '') + '</div>')


def phone(title, body, time="9:41"):
    return MARK + statusbar(time) + (nav(title) if title else '') + body


def map_area(route_color):
    return f'''<div class="map"><svg width="390" height="170" xmlns="http://www.w3.org/2000/svg">
<g stroke="#fff" stroke-width="9" fill="none"><path d="M-10 40 L400 70"/><path d="M60 -10 L110 180"/><path d="M250 -10 L210 180"/><path d="M-10 130 L400 150"/></g>
<g stroke="#f7f7f2" stroke-width="4" fill="none"><path d="M-10 100 Q150 90 400 115"/><path d="M330 -10 L340 180"/></g>
<rect x="140" y="80" width="40" height="28" fill="#d5dccf"/><rect x="270" y="20" width="34" height="34" fill="#d5dccf"/>
<path d="M40 150 L95 112 L170 118 L215 74 L300 62" stroke="{route_color}" stroke-width="4" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
<circle cx="40" cy="150" r="6" fill="#fff" stroke="#999" stroke-width="3"/>
<circle cx="300" cy="62" r="9" fill="{route_color}"/><circle cx="300" cy="62" r="3.5" fill="#fff"/>
</svg></div>'''


def goods(name, spec, price, qty, color):
    return f'''<div class="goods"><div class="pic" style="background:{color}"></div><div class="info">
<div class="row"><span>{name}</span><span>¥{price}</span></div>
<div class="row gray small"><span>规格：{spec}</span><span>×{qty}</span></div></div></div>'''


def chat_page(title, inner, time="9:41"):
    return phone(title, f'<div class="chat">{inner}</div>', time)


def msg(who, text, color, initial, me=False, show_name=True):
    name = f'<div class="who">{who}</div>' if show_name and not me else ''
    return (f'<div class="msg{" me" if me else ""}"><div class="avatar" style="background:{color}">{initial}</div>'
            f'<div>{name}<div class="bubble">{text}</div></div></div>')


# ---------- 16 张图 ----------

def s01():
    body = '''<div class="page">
<div class="card">
  <div class="row"><span class="bold">某某镇便民驿站</span><span class="gray tiny">营业时间 08:00-20:00</span></div>
  <div class="hr"></div>
  <div class="gray small">取件码</div>
  <div class="code-big">12-3-0417</div>
  <div style="margin-top:8px">淘宝 | 买给【张*】的东北珍珠大米 10kg</div>
  <div class="gray small" style="margin-top:4px">中通快递 | 已入站 1 天</div>
  <div style="margin-top:12px;text-align:right"><span class="btn">查看位置</span> <span class="btn fill">复制取件码</span></div>
</div>
<div class="gray tiny" style="text-align:center;margin-top:6px">请凭取件码到驿站取件</div>
</div>'''
    t = truth("s01", "驿站通知",
              [pkg(快递公司="中通快递", 取件码="12-3-0417", 取件地点="某某镇便民驿站", 状态="已入站 1 天",
                   备注="淘宝 | 买给【张*】的东北珍珠大米 10kg")],
              [item("东北珍珠大米", None, None, "10kg")])
    return "s01_station_card", "orange", phone("我的包裹", body), t


def s02():
    body = '''<div class="page">
<div class="gray small" style="margin:2px 2px 8px">待取件（2）</div>
<div class="card">
  <div class="row"><span class="bold">某某镇便民驿站</span><span class="tag">待取件</span></div>
  <div class="hr"></div>
  <div class="gray small">取件码</div>
  <div class="code-big">12-4-2081</div>
  <div style="margin-top:8px">拼多多 | 买给【李*】的压榨菜籽油 5L×2</div>
  <div class="gray small" style="margin-top:4px">韵达快递 | 已入站 2 天</div>
</div>
<div class="card">
  <div class="row"><span class="bold">石桥村智能快递柜</span><span class="tag">待取件</span></div>
  <div class="hr"></div>
  <div class="gray small">取件码</div>
  <div class="code-big">A12-3-015</div>
  <div style="margin-top:8px">淘宝 | 买给【李*】的农家土鸡蛋 30枚</div>
  <div class="gray small" style="margin-top:4px">申通快递 | 今天 09:12 已入柜</div>
</div>
</div>'''
    t = truth("s02", "驿站通知",
              [pkg(快递公司="韵达快递", 取件码="12-4-2081", 取件地点="某某镇便民驿站", 状态="已入站 2 天",
                   备注="拼多多 | 买给【李*】的压榨菜籽油 5L×2"),
               pkg(快递公司="申通快递", 取件码="A12-3-015", 取件地点="石桥村智能快递柜", 状态="已入柜",
                   时间="今天 09:12", 备注="淘宝 | 买给【李*】的农家土鸡蛋 30枚")],
              [item("压榨菜籽油", "2", None, "5L"), item("农家土鸡蛋", None, None, "30枚")])
    return "s02_station_list", "orange", phone("我的包裹", body), t


def s03():
    body = map_area("#f2711c") + '''<div class="page" style="margin-top:-24px;position:relative">
<div class="card">
  <div style="display:flex;gap:8px;margin-bottom:10px">
    <span class="tag" style="font-size:13px;line-height:24px;padding:0 10px">包裹1（共2件）</span>
    <span style="font-size:13px;line-height:24px;padding:0 10px;color:#666;background:#f3f3f3;border-radius:4px">补发包裹（共1件）</span>
  </div>
  <div class="row small"><span class="gray">圆通速递 <span class="mono" style="color:#333">YT7524186093321</span></span><span class="btn" style="padding:0 8px;font-size:12px">复制</span></div>
  <div class="hr"></div>
  <div><span class="bold acc" style="font-size:18px">待取件</span> <span class="gray small">2026-12-03 15:42</span></div>
  <div style="margin-top:6px">您的快递已到桃源村惠民超市 2 号快递柜，请及时领取</div>
  <div style="background:var(--accent-soft);border-radius:10px;padding:10px 14px;margin-top:12px">
    <div class="gray small">取件码</div><div class="code-big" style="font-size:36px">2-3-1056</div>
  </div>
  <div class="tl" style="margin-top:14px">
    <div class="it"><div class="small">运输中 <span class="gray">12-03 08:10</span></div><div class="gray tiny">快件已从某某县转运中心发出，正在派送途中</div></div>
    <div class="it"><div class="small">已发货 <span class="gray">12-01 19:27</span></div><div class="gray tiny">商家已发货，快递员已揽收</div></div>
  </div>
</div>
<div class="card">
  <div><span class="gray small">送至</span> <span class="bold">桃源村长辈食堂</span></div>
  <div class="gray small" style="margin-top:4px">张** 138****0000 <span class="tag" style="background:#f3f3f3;color:#888">号码保护中</span></div>
</div>
</div>'''
    t = truth("s03", "物流详情",
              [pkg(快递公司="圆通速递", 运单号="YT7524186093321", 取件码="2-3-1056",
                   取件地点="桃源村惠民超市 2 号快递柜", 状态="待取件", 时间="2026-12-03 15:42",
                   送至="桃源村长辈食堂", 备注="包裹1（共2件）；补发包裹（共1件）")])
    return "s03_logistics_pickup", "orange", phone("物流详情", body), t


def s04():
    body = map_area("#f2711c") + '''<div class="page" style="margin-top:-24px;position:relative">
<div class="card">
  <div class="row small"><span class="gray">中通快递 <span class="mono" style="color:#333">78512063984417</span></span><span class="btn" style="padding:0 8px;font-size:12px">复制</span></div>
  <div class="hr"></div>
  <div><span class="bold acc" style="font-size:18px">已暂存</span> <span class="gray small">12-02 11:08</span></div>
  <div style="margin-top:6px">已暂存至石桥村小卖部快递点，找人帮取 <span class="acc">›</span></div>
  <div style="margin-top:12px;text-align:right"><span class="btn acc-b">找人帮取</span> <span class="btn">联系快递点</span></div>
  <div class="tl" style="margin-top:14px">
    <div class="it"><div class="small">派送中 <span class="gray">12-02 08:31</span></div><div class="gray tiny">快件已到达某某镇网点，正在派送</div></div>
    <div class="it"><div class="small">运输中 <span class="gray">12-01 21:05</span></div><div class="gray tiny">快件已从某某市分拨中心发出</div></div>
  </div>
</div>
<div class="card">
  <div><span class="gray small">送至</span> <span class="bold">石桥村长辈食堂</span></div>
  <div class="gray small" style="margin-top:4px">李** 138****0000 <span class="tag" style="background:#f3f3f3;color:#888">号码保护中</span></div>
</div>
</div>'''
    t = truth("s04", "物流详情",
              [pkg(快递公司="中通快递", 运单号="78512063984417", 取件地点="石桥村小卖部快递点",
                   状态="已暂存", 时间="12-02 11:08", 送至="石桥村长辈食堂", 备注="找人帮取")])
    return "s04_logistics_stored", "orange", phone("物流详情", body), t


S05_PACKAGES = [
    dict(point="柳溪村便民驿站", code="12-4-3315", company="韵达快递", waybill="4320587963421",
         when="昨天 16:23", note="已超 1 天未取"),
    dict(point="某某镇快递超市", code="8-2-1093", company="申通快递", waybill="772039584716205",
         when="今天 14:09", note=None),
]
S05_GOODS = [("压榨一级花生油", "5L", "139.80", "2", "#f4e3b5"),
             ("东北大米", "10kg", "59.90", "1", "#e8e4da"),
             ("农家土鸡蛋", "30枚装", "32.50", "1", "#f3d9c4")]


def s05_page():
    tabs = ''.join(f'<span style="padding:10px 0;{"color:var(--accent);font-weight:600;border-bottom:2px solid var(--accent)" if t == "待收货" else "color:#555"}">{t}</span>'
                   for t in ["全部", "待付款", "待发货", "待收货", "评价"])
    blocks = ''
    for p in S05_PACKAGES:
        line = f'{p["when"]} 送达' + (f'，<span class="red">{p["note"]}</span>' if p["note"] else '')
        blocks += f'''<div class="card">
  <div class="row"><span class="bold">{p["point"]}</span><span class="tag">待取件</span></div>
  <div class="row" style="margin-top:6px"><span class="gray small">取件码</span><span class="code-big" style="font-size:26px">{p["code"]}</span></div>
  <div class="small" style="margin-top:4px">{p["company"]}: <span class="mono">{p["waybill"]}</span></div>
  <div class="small gray" style="margin-top:2px">{line}</div>
</div>'''
    goods_html = ''.join(goods(*g) for g in S05_GOODS)
    body = f'''<div style="background:#fff;display:flex;justify-content:space-around;border-bottom:1px solid #eee">{tabs}</div>
<div class="page">
<div class="gray small" style="margin:0 2px 8px">2 个包裹待取件</div>
{blocks}
<div class="card"><div class="row"><span class="bold small">淘宝 · 某某粮油旗舰店</span><span class="acc small">待收货</span></div>{goods_html}
<div style="text-align:right;margin-top:4px"><span class="btn">查看物流</span> <span class="btn acc-b">确认收货</span></div></div>
</div>'''
    return phone("我的订单", body)


def s05_truth(sid, unreadable=()):
    pk = [pkg(快递公司=p["company"], 运单号=p["waybill"], 取件码=p["code"], 取件地点=p["point"],
              状态="待取件", 时间=p["when"], 备注=p["note"]) for p in S05_PACKAGES]
    it = [item(n, q, None, s) for n, s, _, q, _ in S05_GOODS]
    return truth(sid, "订单列表", pk, it, 看不清=unreadable)


def s05():
    return "s05_orders_pending", "orange", s05_page(), s05_truth("s05")


SMS_HEAD = '<div style="background:#fff;text-align:center;padding:6px 0 10px;border-bottom:1px solid #eee">' \
           '<div class="avatar" style="background:#b8bcc4;margin:0 auto;border-radius:50%">讯</div>' \
           '<div class="small" style="margin-top:4px">快递通知 ›</div></div>'


def sms_page(items):
    inner = ''.join(f'<div class="time">{t}</div><div class="msg"><div class="bubble">{x}</div></div>' for t, x in items)
    return MARK + statusbar() + '<div class="nav" style="border:none"><span class="back">‹</span></div>' + SMS_HEAD + \
        f'<div class="chat sms" style="background:#fff">{inner}</div>'


def s06():
    m1 = "【申通快递】凭 12-4-5021 到石桥村韵达快递超市取尾号 6372 包裹，营业时间 08:00-20:00，如有疑问请联系驿站。"
    m2 = "【申通快递】凭 12-4-5088 到石桥村韵达快递超市取尾号 1945 包裹，营业时间 08:00-20:00，如有疑问请联系驿站。"
    html = sms_page([("12月4日 10:21", m1), ("12月4日 16:47", m2)])
    t = truth("s06", "取件短信",
              [pkg(快递公司="申通快递", 运单号="尾号6372", 取件码="12-4-5021", 取件地点="石桥村韵达快递超市", 时间="12月4日 10:21"),
               pkg(快递公司="申通快递", 运单号="尾号1945", 取件码="12-4-5088", 取件地点="石桥村韵达快递超市", 时间="12月4日 16:47")])
    return "s06_sms_pickup_code", "orange", html, t


def s07():
    m1 = "【中通快递】您的包裹已存入柳溪村村委会智能柜 3 号柜，取件码 802371，请于 12月5日 20:00 前取件，超时将收取保管费。"
    m2 = "【极兔速递】您的包裹已到桃源村代收点（村口小卖部），请凭运单尾号 4417 取件，代收点营业至 19:00。"
    html = sms_page([("12月3日 18:05", m1), ("12月4日 09:40", m2)])
    t = truth("s07", "取件短信",
              [pkg(快递公司="中通快递", 取件码="802371", 取件地点="柳溪村村委会智能柜 3 号柜", 时间="12月3日 18:05",
                   备注="请于 12月5日 20:00 前取件"),
               pkg(快递公司="极兔速递", 运单号="尾号4417", 取件地点="桃源村代收点（村口小卖部）", 时间="12月4日 09:40",
                   备注="凭运单尾号 4417 取件")])
    return "s07_sms_locker_tail", "orange", html, t


S08_WAYBILL = "JD0158729436017"
S09_WAYBILL = "4630918275516"


def s08():
    label = f'''<div class="label" style="width:354px;margin:0 auto">
  <div class="cell row"><span style="font-size:22px;font-weight:800;letter-spacing:2px">京东快递</span>
    <span style="text-align:right"><span style="font-size:12px">特快送</span><br><span style="font-size:22px;font-weight:800">1/1</span></span></div>
  <div class="cell" style="font-size:26px;font-weight:800;text-align:center;letter-spacing:3px">某某-桃源 03</div>
  <div class="cell barcode-wrap">{barcode_svg(S08_WAYBILL, module=1.5, height=78)}<div class="waybill" style="margin-top:4px">{S08_WAYBILL}</div></div>
  <div class="cell side" style="padding:0"><div class="k">收</div><div class="v"><b style="font-size:16px">张**</b> 138****0000<br>某某镇桃源村长辈食堂（村委会旁）</div></div>
  <div class="cell side" style="padding:0"><div class="k">寄</div><div class="v">李** 186****0000<br>某某市某某区物流园 3 号库</div></div>
  <div class="cell row" style="font-size:14px"><span>品名：大米</span><span>件数：1/1</span><span>重量：10.3kg</span></div>
  <div class="cell row tiny"><span>签收人：__________</span><span>打印时间 2026-11-30 21:14</span></div>
</div>'''
    html = MARK + f'<div class="photo" style="background:linear-gradient(160deg,#d8d2c6,#cfc7b8)"><div style="box-shadow:0 2px 6px rgba(0,0,0,.18)">{label}</div></div>'
    t = truth("s08", "面单照片",
              [pkg(快递公司="京东快递", 运单号=S08_WAYBILL, 送至="某某镇桃源村长辈食堂（村委会旁）", 备注="件数：1/1")],
              [item("大米", None, None, None)])
    return "s08_label_flat", "orange", html, t


def s09():
    scribble = '''<svg style="position:absolute;left:40px;top:-6px" width="300" height="96" xmlns="http://www.w3.org/2000/svg">
<path d="M8 64 C40 30, 70 86, 104 52 S160 20, 190 58 S250 84, 290 40" stroke="#1c2f8f" stroke-width="3.2" fill="none" stroke-linecap="round" opacity=".88"/>
<path d="M30 78 L120 70" stroke="#1c2f8f" stroke-width="2.6" fill="none" stroke-linecap="round" opacity=".85"/>
<text x="150" y="88" font-family="Bradley Hand" font-weight="bold" font-size="30" fill="#1c2f8f" opacity=".9" transform="rotate(-8 190 80)">x3  12.4</text>
</svg>'''
    label = f'''<div class="label" style="width:340px;margin:0 auto">
  <div class="cell row"><span style="font-size:22px;font-weight:800;letter-spacing:2px">韵达快递</span>
    <span style="border:2px solid #000;padding:0 8px;font-size:24px;font-weight:800">2/3</span></div>
  <div class="cell" style="font-size:24px;font-weight:800;text-align:center;letter-spacing:2px">某某 柳溪-07</div>
  <div class="cell barcode-wrap">{barcode_svg(S09_WAYBILL, module=2, height=74)}<div class="waybill" style="margin-top:4px">{S09_WAYBILL}</div></div>
  <div class="cell side" style="padding:0;position:relative"><div class="k">收</div><div class="v"><b style="font-size:16px">王**</b> 138****0000<br>柳溪村长辈食堂<br>某某镇柳溪村 3 组 18 号</div>{scribble}</div>
  <div class="cell side" style="padding:0"><div class="k">寄</div><div class="v">某** 159****0000<br>某某市某某区某某路 66 号</div></div>
  <div class="cell row" style="font-size:14px"><span>品名：菜籽油</span><span>件数：2/3</span></div>
</div>'''
    html = MARK + f'''<div class="photo" style="background:radial-gradient(ellipse at 30% 20%,#d4b27f,#b48b55 70%);padding:40px 20px">
<div style="transform:rotate(-4deg);box-shadow:6px 10px 18px rgba(40,25,5,.45)">{label}</div></div>'''
    t = truth("s09", "面单照片",
              [pkg(快递公司="韵达快递", 运单号=S09_WAYBILL, 送至="柳溪村长辈食堂", 备注="件数：2/3")],
              [item("菜籽油", None, None, None)],
              看不清=["收件详细地址被手写笔迹压住"])
    return "s09_label_handwriting", "orange", html, t


S10_ITEMS = [("东北大米", "1", "袋", "10kg"), ("压榨菜籽油", "2", "桶", "5升"), ("土鸡蛋", "60", "枚", None),
             ("面粉", "3", "袋", "5斤"), ("食盐", "4", "包", "400克"), ("挂面", "2", "箱", "每箱6斤"),
             ("白砂糖", "1", "袋", "1kg"), ("生抽", "2", "瓶", "500毫升")]


def s10():
    lines = ''.join(f'\n{i}. {n}：{q}{u}' + (f'（{s}）' if s else '') for i, (n, q, u, s) in enumerate(S10_ITEMS, 1))
    text = "2026年12月1日 青山村收到长辈食堂项目爱心人士捐赠物资清单：" + lines + "\n感谢各位爱心人士的支持！"
    inner = '<div class="time">12月1日 下午5:12</div>' + msg("青山村食堂 王**", text, "#7aa37a", "王")
    t = truth("s10", "到货清单", 物品=[item(*x) for x in S10_ITEMS])
    return "s10_arrival_list", "green", chat_page("青山村长辈食堂物资群（38）", inner), t


def s11():
    text = ("12月3日 桃源村食堂收到：\n1、大米：1（20kg）\n2、鸡蛋 1 件\n3、菜籽油:2桶(5L)\n"
            "4、面粉：2箱，每箱 20 公斤\n5、酱油：瓶（900毫升）\n6、食盐，5包（400g）\n7、挂面：  3袋\n都已入库，谢谢大家")
    inner = '<div class="time">12月3日 晚上7:46</div>' + msg("桃源村 赵**", text, "#c58b5a", "赵")
    t = truth("s11", "到货清单", 物品=[
        item("大米", "1", None, "20kg"), item("鸡蛋", "1", "件", None), item("菜籽油", "2", "桶", "5L"),
        item("面粉", "2", "箱", "每箱 20 公斤"), item("酱油", None, "瓶", "900毫升"), item("食盐", "5", "包", "400g"),
        item("挂面", "3", "袋", None)])
    return "s11_arrival_list_messy", "green", chat_page("桃源村长辈食堂物资群（26）", inner), t


def s12():
    text = ("筹物｜为 36 名乡村高龄老人筹集物资，诚邀各位伸出援手。\n"
            "1. 所需物资清单\n油 5 桶\n米 200 斤\n鸡蛋 300 枚\n"
            "2. 物资寄送地址\n某某县某某镇柳溪村村委会 柳溪村长辈食堂\n收件人 某** 138****0000\n"
            "3. 认捐登记\n请在下方 WPS 表格里填写认捐数量，下单后把物流截图发到群里，谢谢！")
    card = ('<div class="bubble" style="margin-top:6px;display:flex;gap:10px;align-items:center;width:250px">'
            '<div style="width:40px;height:40px;border-radius:6px;background:#2f9e6b;color:#fff;display:flex;align-items:center;justify-content:center;font-weight:700">表</div>'
            '<div><div class="small">【WPS】柳溪村长辈食堂认捐表</div><div class="gray tiny">所有人可编辑</div></div></div>')
    inner = ('<div class="time">12月1日 上午9:30</div>' + msg("长辈食堂中心", text, "#f2711c", "中")
             + f'<div class="msg"><div class="avatar" style="background:#f2711c">中</div><div>{card}</div></div>')
    t = truth("s12", "筹物通知",
              筹物={"日期": "12月1日", "受益人数": "36", "食堂": "柳溪村长辈食堂",
                  "寄送地址": "某某县某某镇柳溪村村委会",
                  "需求": [{"品名": "油", "数量": "5", "单位": "桶"}, {"品名": "米", "数量": "200", "单位": "斤"},
                         {"品名": "鸡蛋", "数量": "300", "单位": "枚"}],
                  "已认捐合计": None})
    return "s12_fundraise_notice", "orange", chat_page("长辈食堂爱心捐赠群（286）", inner), t


S13_DONORS = [("小鹿", "30", "已寄送"), ("阿May", "60", ""), ("九月", "30", "已寄送"), ("青禾", "50", ""),
              ("大橙子", "30", ""), ("木木", "60", "已寄送"), ("晚风", "30", ""), ("柚子", "60", "")]


def s13():
    total = sum(int(q) for _, q, _ in S13_DONORS)
    head = ["筹集日期", "受益人", "食堂名称", "筹集地址", "需求物资", "食堂需求数量", "已填数量合计", "捐赠人名称", "捐赠数量", "备注"]
    widths = [80, 86, 104, 150, 66, 76, 76, 84, 66, 70]
    cols = "ABCDEFGHIJ"
    n = len(S13_DONORS)
    td = 'style="border:1px solid #d9d9d9;padding:4px 6px;font-size:13px;height:30px;vertical-align:middle"'
    rows = f'<tr><th class="rh"></th>' + ''.join(f'<th class="ch" style="width:{w}px">{c}</th>' for c, w in zip(cols, widths)) + '</tr>'
    rows += '<tr><th class="rh">1</th>' + ''.join(f'<td {td} class="hd">{h}</td>' for h in head) + '</tr>'
    merged = ["2026/12/1", "柳溪村 36 位老人", "柳溪村长辈食堂", "某某镇柳溪村村委会<br>收件人 某** 138****0000", "鸡蛋", "300枚", str(total)]
    for i, (name, qty, note) in enumerate(S13_DONORS):
        cells = ''
        if i == 0:
            cells = ''.join(f'<td {td} rowspan="{n}" class="mg">{m}</td>' for m in merged)
        cells += f'<td {td}>{name}</td><td {td} style="text-align:right">{qty}</td><td {td} class="gray">{note}</td>'
        rows += f'<tr><th class="rh">{i + 2}</th>{cells}</tr>'
    for r in range(n + 2, n + 5):
        rows += f'<tr><th class="rh">{r}</th>' + f'<td {td}></td>' * len(cols) + '</tr>'
    html = MARK + f'''<style>
.xl {{ border-collapse: collapse; table-layout: fixed; background: #fff; }}
.xl .ch, .xl .rh {{ background: #f3f4f6; color: #666; font-weight: 400; font-size: 12px; border: 1px solid #d9d9d9; height: 22px; text-align: center; }}
.xl .rh {{ width: 32px; }}
.xl .hd {{ background: #fff3d6; font-weight: 600; text-align: center; }}
.xl .mg {{ text-align: center; }}
</style>
<div style="background:#fff;border-bottom:1px solid #e5e5e5;padding:10px 16px;display:flex;align-items:center;gap:12px">
  <div style="width:26px;height:26px;border-radius:5px;background:#2f9e6b;color:#fff;font-size:14px;display:flex;align-items:center;justify-content:center;font-weight:700">表</div>
  <div><div style="font-size:15px;font-weight:600">柳溪村长辈食堂认捐表</div><div class="gray tiny">最近编辑 12月3日 22:18 · 所有人可编辑</div></div>
  <div style="margin-left:auto;padding-right:44px" class="gray small">分享　协作</div>
</div>
<div style="background:#fafafa;border-bottom:1px solid #e5e5e5;padding:6px 16px;color:#555;font-size:13px;display:flex;gap:18px">
  <span>开始</span><span>插入</span><span>公式</span><span>数据</span><span>审阅</span><span>视图</span></div>
<div style="background:#fff;border-bottom:1px solid #e5e5e5;padding:4px 16px;font-size:13px;display:flex;gap:10px">
  <span class="gray" style="width:40px">G2</span><span class="gray">fx</span><span>=SUM(I2:I{n + 1})</span></div>
<div style="padding:0 0 12px;background:#fff"><table class="xl">{rows}</table></div>
<div style="background:#f3f4f6;border-top:1px solid #e5e5e5;padding:6px 16px;font-size:13px"><span style="background:#fff;padding:3px 12px;border:1px solid #ddd;border-top:none">柳溪村</span>　<span class="gray">桃源村</span>　<span class="gray">青山村</span></div>'''
    t = truth("s13", "认捐表",
              筹物={"日期": "2026/12/1", "受益人数": "36", "食堂": "柳溪村长辈食堂", "寄送地址": "某某镇柳溪村村委会",
                  "需求": [{"品名": "鸡蛋", "数量": "300", "单位": "枚"}], "已认捐合计": str(total)},
              认捐=[{"捐赠人": nm, "物品": "鸡蛋", "数量": q} for nm, q, _ in S13_DONORS])
    return "s13_pledge_sheet", "green", html, t


def s14():
    center = ("长辈食堂中心", "#f2711c", "中")
    inner = ('<div class="time">12月2日 晚上8:03</div>'
             + msg("小鹿", "已买两桶菜籽油 @长辈食堂中心", "#e8a0bf", "鹿")
             + msg("阿May", "我下单了大米 2 袋，寄柳溪村的", "#7fa7d8", "M")
             + msg(center[0], "收到，我去同步，感谢您对长辈食堂的支持", center[1], center[2])
             + msg("九月", "这个和下面的是不同的需求吧？地址不一样", "#9c8ade", "九")
             + msg("小鹿", "我看表里有柳溪村和桃源村两个", "#e8a0bf", "鹿"))
    t = truth("s14", "其他", 认捐=[{"捐赠人": "小鹿", "物品": "菜籽油", "数量": "两桶"},
                                {"捐赠人": "阿May", "物品": "大米", "数量": "2 袋"}])
    return "s14_group_chat", "orange", chat_page("长辈食堂爱心捐赠群（286）", inner), t


def s15():
    body = '''<div class="page">
<div class="card" style="background:var(--accent);color:#fff">
  <div style="font-size:22px;font-weight:700">已签收</div>
  <div style="font-size:13px;opacity:.9;margin-top:2px">2026-12-02 17:36 · 拼多多订单</div>
</div>
<div class="card">
  <div class="row small"><span class="gray">极兔速递 <span class="mono" style="color:#333">JT5203817466250</span></span><span class="btn" style="padding:0 8px;font-size:12px">复制</span></div>
  <div class="hr"></div>
  <div class="tl">
    <div class="it on"><div class="small bold acc">已签收 <span class="gray" style="font-weight:400">2026-12-02 17:36</span></div><div class="tiny" style="color:#555">您的快递已签收，签收人：桃源村长辈食堂 张**（本人签收）</div></div>
    <div class="it"><div class="small">派送中 <span class="gray">2026-12-02 09:15</span></div><div class="gray tiny">快递员 刘** 正在派送，电话 139****0000</div></div>
    <div class="it"><div class="small">运输中 <span class="gray">2026-12-01 22:40</span></div><div class="gray tiny">快件已到达某某县分拨中心</div></div>
    <div class="it"><div class="small">已揽收 <span class="gray">2026-11-30 18:02</span></div><div class="gray tiny">某某市网点已揽收</div></div>
  </div>
</div>
<div class="card">
  <div><span class="gray small">送至</span> <span class="bold">桃源村长辈食堂</span></div>
  <div class="gray small" style="margin-top:4px">张** 138****0000</div>
</div>
<div class="card">''' + goods("农家土鸡蛋", "30枚装", "35.80", "2", "#f3d9c4") + '''</div>
</div>'''
    t = truth("s15", "物流详情",
              [pkg(快递公司="极兔速递", 运单号="JT5203817466250", 状态="已签收", 时间="2026-12-02 17:36", 送至="桃源村长辈食堂")],
              [item("农家土鸡蛋", "2", None, "30枚装")])
    return "s15_logistics_signed", "green", phone("物流详情", body), t


# s16 由构建脚本把 s05 的截图缩小再放大得到；这里只给标准答案。
# 大字（取件码、商品名）还认得出，小字全部按看不清处理。
S16_UNREADABLE_PKG = ("快递公司", "运单号", "取件地点", "状态", "时间", "备注")


def s16_truth():
    t = s05_truth("s16", ["两个包裹的快递公司和运单号", "两个包裹的取件地点", "送达时间和超时提示",
                          "包裹状态标签", "商品规格和数量"])
    for p in t["包裹"]:
        for f in S16_UNREADABLE_PKG:
            p[f] = None
    for it in t["物品"]:
        it["数量"] = it["规格"] = None
    return t


ALL = [s01, s02, s03, s04, s05, s06, s07, s08, s09, s10, s11, s12, s13, s14, s15]
