// 特效层（纯装饰），改自组员的特效层（12-07），按 Gemini 的精简方案和小克1 的任务书删减：
// 只留 ① 完成时放一次暖色彩带 ② 中心总览待办数 350ms 滚上去 ③ 进度条、分段条出现时生长一次（CSS，见 app.css「特效」）
// ④ 捐赠人首屏头图飘一轮小爱心（约 4 秒就停） ⑤ 中心电脑端待办卡鼠标聚光（只要光，不倾斜） ⑥ 电脑端顶部导航与页签指示条切换时滑过去。
// 不做：滚动浮现、按钮波纹、卡片倾斜、无限循环的流光 / 呼吸光 / 脉冲。志愿者页面只有完成彩带。
// 总开关：系统设了减少动态效果、无头浏览器（navigator.webdriver，截图用）、网址带 ?nofx=1，任一命中整层关掉，<html> 加 .no-fx。
// 录演示 GIF 时网址带 ?fx=force 可绕过 navigator.webdriver（只在这里认）。
// 完成页想放彩带：给那个元素加 data-celebrate 属性（出现时放一次）。任何一步出错都只是少个效果，不碰业务。
import { icon } from './icons.js';

const q = location.search;
const off = /[?&]nofx=1/.test(q) || matchMedia('(prefers-reduced-motion: reduce)').matches || (navigator.webdriver && !/[?&]fx=force/.test(q));
document.documentElement.classList.add(off ? 'no-fx' : 'fx-on');

const safe = fn => (...a) => { try { return fn(...a); } catch { /* 特效出错不影响页面 */ } };

// ---------- 中心待办数：350ms 从 0 滚到真值 ----------
const countUp = safe(el => {
  if (el.dataset.fxn) return; el.dataset.fxn = '1';
  const raw = el.textContent.trim();
  if (!/^\d{1,5}$/.test(raw) || !+raw) return;
  const to = +raw, dur = 350, t0 = performance.now();
  const fallback = setTimeout(() => { el.textContent = raw; }, dur + 300); // 标签页在后台时动画不走，保底显示真值
  (function tick(now) {
    const k = Math.min(1, (now - t0) / dur);
    el.textContent = k < 1 ? String(Math.round(to * (1 - (1 - k) ** 3))) : raw;
    if (k < 1) requestAnimationFrame(tick); else clearTimeout(fallback);
  })(t0);
});

// ---------- 彩带：约 50 粒、1.5 秒，用我们的配色 ----------
const COLORS = ['#176042', '#5BB98C', '#F59E0B', '#FDE68A', '#EA580C', '#B8DCC7'];
const celebrate = safe(() => {
  const dpr = Math.min(2, devicePixelRatio || 1);
  const cv = document.createElement('canvas');
  cv.setAttribute('aria-hidden', 'true');
  cv.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:120';
  cv.width = innerWidth * dpr; cv.height = innerHeight * dpr;
  document.body.append(cv);
  const ctx = cv.getContext('2d'); ctx.scale(dpr, dpr);
  const parts = Array.from({ length: 50 }, () => {
    const a = -Math.PI / 2 + (Math.random() - .5) * Math.PI * 1.1, v = 5 + Math.random() * 9;
    return { x: innerWidth / 2, y: innerHeight * .35, vx: Math.cos(a) * v, vy: Math.sin(a) * v, rot: Math.random() * 6.28, vr: (Math.random() - .5) * .25,
      s: 6 + Math.random() * 5, c: COLORS[(Math.random() * COLORS.length) | 0], life: 65 + Math.random() * 25 };
  });
  let f = 0;
  (function frame() {
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    let alive = 0;
    for (const p of parts) {
      if (f > p.life) continue; alive++;
      p.vx *= .985; p.vy = p.vy * .985 + .26; p.x += p.vx; p.y += p.vy; p.rot += p.vr;
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
      ctx.globalAlpha = Math.max(0, Math.min(1, (p.life - f) / 25));
      ctx.fillStyle = p.c; ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); ctx.restore();
    }
    if (alive && ++f < 95) requestAnimationFrame(frame); else cv.remove();
  })();
});

// ---------- 捐赠人头图：从插图那边飘起几颗小爱心，只飘一轮 ----------
const hearts = safe(el => {
  if (el.dataset.fxh) return; el.dataset.fxh = '1';
  const made = [];
  for (let i = 0; i < 6; i++) {
    const s = document.createElement('i');
    s.className = 'fx-heart'; s.setAttribute('aria-hidden', 'true');
    const svg = icon('heart', 24); svg.setAttribute('fill', 'currentColor'); svg.setAttribute('stroke', 'none'); s.append(svg);
    const size = 9 + Math.random() * 7, dur = 2.2 + Math.random() * .8, delay = i * .18 + Math.random() * .15; // 最晚约 4 秒飘完
    s.style.cssText = `right:${18 + Math.random() * 96}px;width:${size}px;height:${size}px;animation-duration:${dur.toFixed(2)}s;animation-delay:${delay.toFixed(2)}s`;
    el.append(s); made.push(s);
  }
  setTimeout(() => made.forEach(s => s.remove()), 4300);
});

// ---------- 中心电脑端：待办卡鼠标聚光（只设光的位置，不倾斜） ----------
const fineHover = matchMedia('(hover: hover) and (pointer: fine)').matches;
const spot = () => {
  if (!fineHover) return;
  let cur = null;
  const leave = c => { c.style.removeProperty('--mx'); c.style.removeProperty('--my'); };
  document.addEventListener('pointermove', safe(e => {
    if (e.pointerType !== 'mouse') return;
    const c = e.target.closest && e.target.closest('.todo-card');
    if (cur && cur !== c) leave(cur);
    cur = c; if (!c) return;
    const r = c.getBoundingClientRect();
    c.style.setProperty('--mx', `${e.clientX - r.left}px`); c.style.setProperty('--my', `${e.clientY - r.top}px`);
  }), { passive: true });
};

// ---------- 中心电脑端：导航与页签底下的指示条切换时滑过去 ----------
const tabPos = new Map();
const tabKey = bar => {
  if (bar.classList.contains('nav-links')) return 'nav';
  const a = bar.querySelector('a[href]');
  if (!a) return '';
  const href = a.getAttribute('href') || '';
  const m = href.match(/^#\/(batch\/\d+|lists|drafts)/);
  return m ? m[1] : href;
};
const syncTabBar = safe((bar, animate = true) => {
  if (!fineHover) return;
  const key = tabKey(bar); if (!key) return;
  const on = bar.querySelector('.on');
  if (!on) { bar.classList.remove('fx-ind', 'fx-ind-init'); tabPos.delete(key); return; }
  const x = on.offsetLeft, w = on.offsetWidth;
  if (!w) return;
  const prev = tabPos.get(key);
  tabPos.set(key, { x, w });
  bar.classList.add('fx-ind', 'fx-ind-init');
  if (animate && prev && (prev.x !== x || prev.w !== w)) {
    bar.style.setProperty('--ind-x', `${prev.x}px`);
    bar.style.setProperty('--ind-s', String(prev.w / 100));
    requestAnimationFrame(() => requestAnimationFrame(() => {
      bar.classList.remove('fx-ind-init');
      bar.style.setProperty('--ind-x', `${x}px`);
      bar.style.setProperty('--ind-s', String(w / 100));
    }));
  } else {
    bar.style.setProperty('--ind-x', `${x}px`);
    bar.style.setProperty('--ind-s', String(w / 100));
    requestAnimationFrame(() => bar.classList.remove('fx-ind-init'));
  }
});

// ---------- 接到页面上：每次页面重画，对新出现的节点各做一遍 ----------
if (!off) {
  const scan = safe(root => {
    if (root.nodeType !== 1) return;
    const all = sel => [...(root.matches(sel) ? [root] : []), ...root.querySelectorAll(sel)];
    all('.todo-card .n').forEach(countUp);
    all('.batch-hero').forEach(hearts);
    all('.nav-links, .tabs').forEach(b => syncTabBar(b, true));
    all('[data-celebrate]').forEach(el => { if (!el.dataset.fxc) { el.dataset.fxc = '1'; setTimeout(celebrate, 220); } });
  });
  const app = document.getElementById('app');
  if (app) {
    new MutationObserver(ms => ms.forEach(m => m.addedNodes.forEach(scan))).observe(app, { childList: true, subtree: true });
    scan(app);
  }
  if (document.body.classList.contains('wide')) spot();
  if (fineHover) window.addEventListener('resize', safe(() => document.querySelectorAll('.nav-links.fx-ind, .tabs.fx-ind').forEach(b => syncTabBar(b, false))), { passive: true });
}
