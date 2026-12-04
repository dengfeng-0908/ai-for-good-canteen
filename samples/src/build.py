#!/usr/bin/python3
"""一条命令重新生成全部示意样例图和标准答案：

    /usr/bin/python3 samples/src/build.py

只用标准库；截图用本机 Google Chrome 无界面模式，s16 的缩小用 macOS 自带的 sips。
输出：samples/images/s01_*.png … s16_*.png，samples/truth.json。
"""
import html
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
SAMPLES = os.path.dirname(HERE)
IMAGES = os.path.join(SAMPLES, "images")
CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
SCALE = 2
WIDE = {"s13": 900}  # 电脑端截图；其余按手机 390 CSS 像素
S16_SHRINK_WIDTH = 120  # s05 先缩到这么宽（像素）再放大回 390 CSS 像素

sys.path.insert(0, HERE)
import samples  # noqa: E402

CSS = open(os.path.join(HERE, "style.css"), encoding="utf-8").read()


def chrome(*args):
    cmd = [CHROME, "--headless=new", "--hide-scrollbars", "--force-color-profile=srgb",
           "--disable-gpu", "--no-first-run", "--no-default-browser-check", *args]
    return subprocess.run(cmd, check=True, capture_output=True, text=True).stdout


def write_page(tmp, name, theme, body, width):
    wide = "wide" if width != 390 else ""
    doc = (f'<!doctype html><html class="{wide}"><head><meta charset="utf-8"><style>{CSS}</style></head>'
           f'<body class="{theme} {wide}">{body}'
           '<script>document.body.setAttribute("data-h", Math.ceil(document.body.getBoundingClientRect().height))</script>'
           '</body></html>')
    path = os.path.join(tmp, name + ".html")
    with open(path, "w", encoding="utf-8") as f:
        f.write(doc)
    return path


def shoot(page, out, width):
    dom = chrome("--dump-dom", f"--window-size={width},844", "file://" + page)
    height = int(re.search(r'data-h="(\d+)"', dom).group(1))
    chrome(f"--screenshot={out}", f"--window-size={width},{height}",
           f"--force-device-scale-factor={SCALE}", "file://" + page)
    return height


def main():
    os.makedirs(IMAGES, exist_ok=True)
    tmp = tempfile.mkdtemp(prefix="canteen_samples_")
    truths = []
    try:
        s05_out = s05_height = None
        for fn in samples.ALL:
            name, theme, body, truth = fn()
            sid = name[:3]
            width = WIDE.get(sid, 390)
            out = os.path.join(IMAGES, name + ".png")
            h = shoot(write_page(tmp, name, theme, body, width), out, width)
            if sid == "s05":
                s05_out, s05_height = out, h
            truths.append(truth)
            print(f"{name}.png  {width * SCALE}x{h * SCALE}")

        # s16：把 s05 缩到很小再放大回去，模拟群里被压缩过的截图
        small = os.path.join(tmp, "s05_small.png")
        subprocess.run(["sips", "--resampleWidth", str(S16_SHRINK_WIDTH), s05_out, "--out", small],
                       check=True, capture_output=True)
        body = (samples.MARK + f'<img src="{html.escape("file://" + small)}" '
                f'style="display:block;width:390px;height:{s05_height}px">')
        name = "s16_orders_blurry"
        h = shoot(write_page(tmp, name, "orange", body, 390), os.path.join(IMAGES, name + ".png"), 390)
        truths.append(samples.s16_truth())
        print(f"{name}.png  {390 * SCALE}x{h * SCALE}")
    finally:
        shutil.rmtree(tmp, ignore_errors=True)

    with open(os.path.join(SAMPLES, "truth.json"), "w", encoding="utf-8") as f:
        json.dump(truths, f, ensure_ascii=False, indent=2)
        f.write("\n")
    print(f"truth.json  {len(truths)} 条")


if __name__ == "__main__":
    main()
