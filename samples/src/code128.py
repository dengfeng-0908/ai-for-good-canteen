"""Code128 编码（只用标准库），输出 SVG 条码。

纯数字用 Code C（奇数位时最后一位切到 Code B），含字母的用 Code B。
"""

PATTERNS = """
212222 222122 222221 121223 121322 131222 122213 122312 132212 221213
221312 231212 112232 122132 122231 113222 123122 123221 223211 221132
221231 213212 223112 312131 311222 321122 321221 312212 322112 322211
212123 212321 232121 111323 131123 131321 112313 132113 132311 211313
231113 231311 112133 112331 132131 113123 113321 133121 313121 211331
231131 213113 213311 213131 311123 311321 331121 312113 312311 332111
314111 221411 431111 111224 111422 121124 121421 141122 141221 112214
112412 122114 122411 142112 142211 241211 221114 413111 241112 134111
111242 121142 121241 114212 124112 124211 411212 421112 421211 212141
214121 412121 111143 111341 131141 114113 114311 411113 411311 113141
114131 311141 411131 211412 211214 211232 2331112
""".split()
assert len(PATTERNS) == 107
assert all(sum(map(int, p)) == 11 for p in PATTERNS[:106]) and sum(map(int, PATTERNS[106])) == 13

START_B, START_C, CODE_B, STOP = 104, 105, 100, 106


def encode(text):
    """返回符号值列表（含起始符、校验符、终止符）。"""
    if text.isdigit() and len(text) >= 4:
        values = [START_C]
        even = len(text) - len(text) % 2
        values += [int(text[i:i + 2]) for i in range(0, even, 2)]
        if len(text) % 2:
            values += [CODE_B, ord(text[-1]) - 32]
    else:
        assert all(32 <= ord(c) < 127 for c in text)
        values = [START_B] + [ord(c) - 32 for c in text]
    check = (values[0] + sum(i * v for i, v in enumerate(values[1:], 1))) % 103
    return values + [check, STOP]


def modules(text):
    """返回 (是否为条, 模块宽) 的序列。"""
    runs = []
    for v in encode(text):
        for i, w in enumerate(PATTERNS[v]):
            runs.append((i % 2 == 0, int(w)))
    return runs


def svg(text, module=2.0, height=70, quiet=10):
    runs = modules(text)
    total = sum(w for _, w in runs) + 2 * quiet
    x = quiet
    rects = []
    for bar, w in runs:
        if bar:
            rects.append(f'<rect x="{x * module:g}" y="0" width="{w * module:g}" height="{height}"/>')
        x += w
    width = total * module
    return (f'<svg class="barcode" xmlns="http://www.w3.org/2000/svg" width="{width:g}" height="{height}" '
            f'viewBox="0 0 {width:g} {height}" shape-rendering="crispEdges">'
            f'<rect width="100%" height="100%" fill="#fff"/><g fill="#000">{"".join(rects)}</g></svg>')
