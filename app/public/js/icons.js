// 图标、标志和捐赠人首屏插图：全部内联，不联网加载；都是装饰，默认 aria-hidden。
// 图标取自 Lucide v1.88.0（lucide-static 包，ISC 许可证，全文见 /static/icons/LICENSE-lucide.txt），只收用到的这些。
// 首屏插图里的两位长辈取自 Google Material Symbols 的 elderly、elderly_woman（Rounded、实心，Apache-2.0，见 /static/icons/LICENSE-material-symbols.txt）。
// 标志和插图其余部分是 Gemini 按我们配色画的（12-07 方案附录 1、2）。
// 不写 xmlns：用 <template> 按 HTML 解析，<svg> 自动归到 SVG 命名空间。
const LUCIDE = {
  'heart': '<path d="M2 9.5a5.5 5.5 0 0 1 9.591-3.676.56.56 0 0 0 .818 0A5.49 5.49 0 0 1 22 9.5c0 2.29-1.5 4-3 5.5l-5.492 5.313a2 2 0 0 1-3 .019L5 15c-1.5-1.5-3-3.2-3-5.5"/>',
  'map-pin': '<path d="M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0"/><circle cx="12" cy="10" r="3"/>',
  'phone': '<path d="M13.832 16.568a1 1 0 0 0 1.213-.303l.355-.465A2 2 0 0 1 17 15h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2A18 18 0 0 1 2 4a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v3a2 2 0 0 1-.8 1.6l-.468.351a1 1 0 0 0-.292 1.233 14 14 0 0 0 6.392 6.384"/>',
  'heart-handshake': '<path d="M19.414 14.414C21 12.828 22 11.5 22 9.5a5.5 5.5 0 0 0-9.591-3.676.6.6 0 0 1-.818.001A5.5 5.5 0 0 0 2 9.5c0 2.3 1.5 4 3 5.5l5.535 5.362a2 2 0 0 0 2.879.052 2.12 2.12 0 0 0-.004-3 2.124 2.124 0 1 0 3-3 2.124 2.124 0 0 0 3.004 0 2 2 0 0 0 0-2.828l-1.881-1.882a2.41 2.41 0 0 0-3.409 0l-1.71 1.71a2 2 0 0 1-2.828 0 2 2 0 0 1 0-2.828l2.823-2.762"/>',
  'circle-check': '<circle cx="12" cy="12" r="10"/><path d="m16 9-5.5 5.5L8 12"/>',
  'package': '<path d="M11 21.73a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73z"/><path d="M12 22V12"/><polyline points="3.29 7 12 12 20.71 7"/><path d="m7.5 4.27 9 5.15"/>',
  'clipboard-check': '<rect width="8" height="4" x="8" y="2" rx="1" ry="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="m9 14 2 2 4-4"/>',
  'message-square-text': '<path d="M22 17a2 2 0 0 1-2 2H6.828a2 2 0 0 0-1.414.586l-2.202 2.202A.71.71 0 0 1 2 21.286V5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2z"/><path d="M7 11h10"/><path d="M7 15h6"/><path d="M7 7h8"/>',
  'alarm-clock': '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2 2"/><path d="M5 3 2 6"/><path d="m22 6-3-3"/><path d="M6.38 18.7 4 21"/><path d="M17.64 18.67 20 21"/>',
  'triangle-alert': '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
  'package-search': '<path d="M12 22V12"/><path d="M20.27 18.27 22 20"/><path d="M21 10.498V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.729l7 4a2 2 0 0 0 2 .001l.98-.559"/><path d="M3.29 7 12 12l8.71-5"/><path d="m7.5 4.27 8.997 5.148"/><circle cx="18.5" cy="16.5" r="2.5"/>',
  'file-check-2': '<path d="M10.5 22H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.706.706l3.588 3.588A2.4 2.4 0 0 1 20 8v6"/><path d="M14 2v5a1 1 0 0 0 1 1h5"/><path d="m14 20 2 2 4-4"/>',
  'soup': '<path d="M11.248 3c.273.1.808.53.747 1.36-.05.83-.938 1.2-.989 2.02-.06.78.333 1.24.727 1.62"/><path d="M16.252 3c.268.1.794.53.745 1.36-.06.83-.923 1.2-.993 2.02-.05.78.338 1.24.725 1.62"/><path d="M19.5 12 22 6"/><path d="M4 12a1 1 0 0 0-.99 1.133A9 9 0 0 0 12 21a9 9 0 0 0 8.99-7.867A1 1 0 0 0 20 12z"/><path d="M6.252 3c.268.1.794.53.745 1.36-.06.83-.923 1.2-.993 2.02-.05.78.338 1.24.735 1.62"/><path d="M7 21h10"/>',
  'package-open': '<path d="M12 22v-9"/><path d="M15.17 2.21a1.67 1.67 0 0 1 1.63 0L21 4.57a1.93 1.93 0 0 1 0 3.36L8.82 14.79a1.66 1.66 0 0 1-1.64 0L3 12.43a1.93 1.93 0 0 1 0-3.36z"/><path d="M20 13v3.87a2.06 2.06 0 0 1-1.11 1.83l-6 3.08a1.93 1.93 0 0 1-1.78 0l-6-3.08A2.06 2.06 0 0 1 4 16.87V13"/><path d="M21 12.43a1.93 1.93 0 0 0 0-3.36L8.83 2.2a1.64 1.64 0 0 0-1.63 0L3 4.57a1.93 1.93 0 0 0 0 3.36l12.18 6.86a1.64 1.64 0 0 0 1.63 0z"/>',
};
const parse = s => { const t = document.createElement('template'); t.innerHTML = s.trim(); return t.content.firstElementChild; };

// icon('map-pin', 16) → <svg class="ico">，颜色跟着文字走（currentColor）
export function icon(name, size = 20, cls = '') {
  return parse(`<svg class="ico${cls ? ' ' + cls : ''}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${LUCIDE[name]}</svg>`);
}

// 顶栏标志：饭碗 + 爱心
export const logo = (size = 28) => parse(`<svg class="brand-logo" width="${size}" height="${size}" viewBox="0 0 28 28" fill="none" aria-hidden="true" focusable="false">
  <rect width="28" height="28" rx="7" fill="#176042"/>
  <path d="M14 11.4c-.3 0-.6-.1-.8-.3l-1.9-1.8a2.1 2.1 0 0 1 2.7-3.2 2.1 2.1 0 0 1 2.7 3.2l-1.9 1.8c-.2.2-.5.3-.8.3Z" fill="#FDE68A"/>
  <path d="M6.5 14h15a.5.5 0 0 1 .5.5A7.5 7.5 0 0 1 14.5 22h-1A7.5 7.5 0 0 1 6 14.5a.5.5 0 0 1 .5-.5Z" fill="#FFFFFF"/>
  <rect x="10.5" y="21.5" width="7" height="2" rx="1" fill="#B8DCC7"/>
</svg>`);

const ELDERLY = 'M540-740q-33 0-56.5-23.5T460-820q0-33 23.5-56.5T540-900q33 0 56.5 23.5T620-820q0 33-23.5 56.5T540-740Zm160 350q-8 0-14-6t-6-14v-19q-54-23-84-51.5T543-557q-11 28-17.5 68.5T521-412l72 102q4 5 5.5 11t1.5 12v207q0 17-11.5 28.5T560-40q-17 0-28.5-11.5T520-80v-160l-71-102-8 130q0 4-8 22L344-72q-10 14-26 16t-30-8q-14-10-16-26t8-30l80-107v-213q0-31 5-67.5t15-67.5l-60 33v102q0 17-11.5 28.5T280-400q-17 0-28.5-11.5T240-440v-125q0-11 5-20.5t15-14.5l156-88q25-14 43.5-21.5T494-717q25 0 45.5 21.5T587-628q32 54 58 81t56 41q11-8 19-11t19-3q25 0 43 18t18 42v400q0 8-6 14t-14 6q-8 0-14-6t-6-14v-400q0-8-6-14t-14-6q-8 0-14 6t-6 14v50q0 8-6 14t-14 6Z';
const ELDERLY_WOMAN = 'M540-740q-33 0-56.5-23.5T460-820q0-8 4-24-11-5-17.5-14.5T440-880q0-17 11.5-28.5T480-920q12 0 21.5 6.5T516-896q6-2 12-3t12-1q33 0 56.5 23.5T620-820q0 33-23.5 56.5T540-740Zm160 350q-8 0-14-6t-6-14v-19q-38-21-78-54.5T543-557l-23 117 80 239v161h-80v-160h-80L344-72q-10 14-26 16t-30-8q-14-10-16-26t8-30l60-80h-49q-18 0-28.5-15T252-250q0-35 13.5-95.5T313-495q34-90 80.5-157.5T494-720q37 0 51.5 23t41.5 69q32 54 58 81t56 41q11-8 19-11t19-3q25 0 43 18t18 42v400q0 8-6 14t-14 6q-8 0-14-6t-6-14v-400q0-8-6-14t-14-6q-8 0-14 6t-6 14v50q0 8-6 14t-14 6Z';
// 捐赠人批次页首屏插图：暖阳、食堂屋檐、米袋和油桶、一碗热饭，左边两位长辈往食堂走
export const heroArt = () => parse(`<svg class="hero-art" viewBox="0 0 200 120" fill="none" aria-hidden="true" focusable="false">
  <g transform="translate(20 0)">
    <circle cx="132" cy="46" r="36" fill="#FEF3C7" opacity=".85"/>
    <path d="M-20 118c20-30 60-40 104-38 34 0 60 10 96 30v8H-20Z" fill="#EEF6F1"/>
    <path d="M88 44l44-22 38 19" stroke="#B8DCC7" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
    <rect x="134" y="64" width="24" height="32" rx="5" fill="#FDE68A" stroke="#176042" stroke-width="1.8" opacity=".9"/>
    <path d="M141 64v-4h10v4M140 78h12" stroke="#176042" stroke-width="1.8" stroke-linecap="round"/>
    <path d="M52 74c0-7 5-12 12-12h6c7 0 12 5 12 12v22H52V74Z" fill="#FFFFFF" stroke="#B8DCC7" stroke-width="2"/>
    <path d="M61 62l-3-6h18l-3 6" fill="#EEF6F1" stroke="#B8DCC7" stroke-width="1.8" stroke-linejoin="round"/>
    <path d="M74 84h54a27 27 0 0 1-54 0Z" fill="#176042"/>
    <path d="M80 84c3-9 11-15 21-15s18 6 21 15H80Z" fill="#FFFFFF" stroke="#176042" stroke-width="1.8"/>
    <rect x="91" y="109" width="20" height="4" rx="2" fill="#176042" opacity=".75"/>
    <path d="M90 61c0-5 4-6 4-11M112 61c0-5 4-6 4-11" stroke="#5BB98C" stroke-width="2" stroke-linecap="round"/>
    <path d="M101 58l-4.2-4a3.2 3.2 0 0 1 4.2-4.8 3.2 3.2 0 0 1 4.2 4.8L101 58Z" fill="#F59E0B"/>
    <path d="M-12 113h180" stroke="#B8DCC7" stroke-width="2" stroke-linecap="round"/>
  </g>
  <svg x="-4" y="70" width="44" height="44" viewBox="0 -960 960 960"><path d="${ELDERLY_WOMAN}" fill="#D97706"/></svg>
  <svg x="22" y="68" width="46" height="46" viewBox="0 -960 960 960"><path d="${ELDERLY}" fill="#5BB98C"/></svg>
</svg>`);
