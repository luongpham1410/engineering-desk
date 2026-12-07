/* 界面语言切换（中文 / English）。
 *
 * 做法：页面和后台仍然只输出中文，这个脚本在浏览器里把界面文字换成英文。
 * 词典在 i18n-en.js，键是界面上原样出现的中文，值是英文；键里的 {} 表示会变化的部分
 * （数字、姓名、项目名等）。词典里没有的文字保持中文显示，不会出错。
 * 新增或修改界面文字后，只需要在 i18n-en.js 里补一行，不用改这个文件。
 * 在浏览器控制台运行 I18N.missing() 可以列出当前页面出现过、但词典里还没有的中文。
 */
(function () {
  'use strict';
  const KEY = 'engineering.lang';
  const CJK = /[\u3400-\u9fff]/;
  const ATTRS = ['title', 'aria-label', 'placeholder', 'alt', 'aria-valuetext', 'label'];
  const CONTEXTS = [['@nav ', '.lk-nav a, .page-head h1, .mw-group h3, .home-head h2, .home-bar h2, .pp-tabs button span, .crumb a, .pc-k, .pp-fact dt, .home-tabs button span, th.pl-h, .sub-section h3 > span, .dc-head h3, .hf-list strong, .hc-actions .button, .hc-head strong, .hc-stats dt, .wk-group h3 span, .sn-name'], ['@weekday ', '.op-days > small, .cal-week > span, .hw-week > span'], ['@button ', 'button, .button'], ['@title ', '.dialog-head h2']];
  const SKIP = { SCRIPT: 1, STYLE: 1, TEXTAREA: 1, NOSCRIPT: 1 };
  const exact = new Map(), patterns = [], cache = new Map(), missing = new Set();
  const textMemo = new WeakMap(), attrMemo = new WeakMap();
  let lang = 'zh';
  try { if (localStorage.getItem(KEY) === 'en') lang = 'en'; } catch (error) { /* 无本地存储时按中文显示 */ }

  const norm = value => String(value).replace(/\s+/g, ' ').trim();
  const escapeRe = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  function compile(zh, en) {
    const parts = zh.split('{}');
    const last = parts.length - 2;
    // 英文里带 {s} 复数标记的位置只可能是数量：只匹配数字，免得把姓名等数据误当成界面文字。
    const numeric = new Set();
    let cursor = 0, slot = -1;
    en.replace(/\{(\d?|s|ies)\}/g, (token, name) => {
      if (name === 's' || name === 'ies') numeric.add(slot);
      else slot = name === '' ? cursor++ : Number(name);
      return token;
    });
    let source = '^';
    parts.forEach((literal, index) => {
      source += escapeRe(literal);
      if (index < parts.length - 1) source += numeric.has(index) ? '(\\d+(?:\\.\\d+)?)' : index === last && parts[parts.length - 1] === '' ? '(.+)' : '([^，。；！？]+?)';
    });
    patterns.push({ re: new RegExp(source + '$'), en, weight: zh.replace(/\{\}/g, '').length, slots: parts.length - 1 });
  }
  function register(zh, en) {
    zh = norm(zh);
    if (!zh || !en) return;
    if (!zh.includes('{}')) { if (!exact.has(zh)) exact.set(zh, en); return; }
    compile(zh, en);
    // 开头或结尾的 {} 常常是图标或另一个元素，页面上的文字节点里并没有它：再登记一份去掉它的写法。
    let bare = zh, text = en, changed = false;
    if (/^\{\}/.test(bare) && /^\{0?\}/.test(text)) { bare = bare.replace(/^\{\}\s*/, ''); text = text.replace(/^\{0?\}\s*/, ''); changed = true; }
    if (/\{\}$/.test(bare) && /\{\d?\}[.]?$/.test(text) && !/\{[a-z]+\}/.test(text)) { bare = bare.replace(/\s*\{\}$/, ''); text = text.replace(/\s*\{\d?\}([.]?)$/, '$1'); changed = true; }
    if (changed && CJK.test(bare) && !bare.includes('{}') && !/\{/.test(text)) register(bare, text);
  }
  Object.entries(window.I18N_EN || {}).forEach(([zh, en]) => register(zh, en));
  patterns.sort((a, b) => b.weight - a.weight || a.slots - b.slots);

  function fill(template, captures, depth) {
    let cursor = 0, lastNumber = null;
    return template.replace(/\{(\d?|s|ies)\}/g, (token, name, offset) => {
      if (name === 's') return lastNumber === 1 ? '' : 's';
      if (name === 'ies') return lastNumber === 1 ? 'y' : 'ies';
      const raw = captures[name === '' ? cursor++ : Number(name)];
      if (raw == null) return '';
      const value = raw.trim();
      if (/^\d+(\.\d+)?$/.test(value)) lastNumber = Number(value);
      // 单个汉字多半是姓名或数据的一部分，不单独翻译。
      let translated = value.length > 1 ? translate(value, depth + 1) : null;
      if (translated == null) return value;
      // 句子中间的名词改成小写开头（专有名词、缩写除外）。
      if (/[a-z,] $/.test(template.slice(0, offset)) && /^[A-Z][a-z][^A-Z]*$/.test(translated)) translated = translated[0].toLowerCase() + translated.slice(1);
      return translated;
    });
  }
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const DAYS = { 一: 'Monday', 二: 'Tuesday', 三: 'Wednesday', 四: 'Thursday', 五: 'Friday', 六: 'Saturday', 日: 'Sunday', 天: 'Sunday' };
  function dates(text) {
    let m;
    if ((m = /^(\d{4}) ?年 ?(\d{1,2}) ?月 ?(\d{1,2}) ?日 ?星期([一二三四五六日天])$/.exec(text))) return `${DAYS[m[4]]}, ${+m[3]} ${MONTHS[m[2] - 1]} ${m[1]}`;
    if ((m = /^(\d{1,2}) ?月 ?(\d{1,2}) ?日 ?星期([一二三四五六日天])$/.exec(text))) return `${DAYS[m[3]]}, ${+m[2]} ${MONTHS[m[1] - 1]}`;
    if ((m = /^(\d{4}) ?年 ?(\d{1,2}) ?月 ?(\d{1,2}) ?日$/.exec(text))) return `${+m[3]} ${MONTHS[m[2] - 1]} ${m[1]}`;
    if ((m = /^(\d{4}) ?年 ?(\d{1,2}) ?月$/.exec(text))) return `${MONTHS[m[2] - 1]} ${m[1]}`;
    if ((m = /^(\d{1,2}) ?月 ?(\d{1,2}) ?日$/.exec(text))) return `${+m[2]} ${MONTHS[m[1] - 1]}`;
    if ((m = /^星期([一二三四五六日天])$/.exec(text))) return DAYS[m[1]];
    return null;
  }
  const JOINERS = [[' · ', ' · ', false], [' / ', ' / ', false], ['：', ': ', false], ['；', '; ', true], ['。', '. ', true], ['，', ', ', true]];
  function bySeparators(text, depth) {
    const tail = /[。：…]$/.exec(text);
    if (tail && text.length > 1) {
      const inner = translate(text.slice(0, -1), depth + 1);
      if (inner != null) return inner.replace(/[.:]$/, '') + (tail[0] === '。' ? '.' : tail[0] === '：' ? ':' : '…');
    }
    const bracket = /^(.+?)（(.+)）$/.exec(text);
    if (bracket) {
      const a = translate(bracket[1], depth + 1), b = translate(bracket[2], depth + 1);
      if (a != null || b != null) return `${a ?? bracket[1]} (${b ?? bracket[2]})`;
    }
    // 「2026-11-22 任务截止」这类：前面是数字或拉丁字符，后面才是界面文字。
    const lead = /^([^\u3400-\u9fff]*[^\u3400-\u9fff\s]) (.+)$/.exec(text);
    if (lead) {
      const rest = translate(lead[2], depth + 1);
      if (rest != null) return `${lead[1]} ${/^[A-Z][a-z][^A-Z]*$/.test(rest) && !/[·:：\/|]$/.test(lead[1]) ? rest[0].toLowerCase() + rest.slice(1) : rest}`;   // 分隔号（·、冒号）后面是另起的一项，保留大写
    }
    // 「机械、电气、暖通」这类并列的短名词：逐个翻译，用逗号连接；整句话不拆。
    if (text.includes('、')) {
      const items = text.split('、').map(item => item.trim());
      if (items.every(item => item && item.length <= 12)) {
        const done = items.map(item => translate(item, depth + 1));
        if (done.some(value => value != null)) return items.map((item, index) => done[index] ?? item).join(', ');
      }
    }
    for (const [mark, joiner, strict] of JOINERS) {
      if (!text.includes(mark)) continue;
      const pieces = text.split(mark);
      const done = pieces.map(piece => piece.trim() ? translate(piece, depth + 1) : '');
      const untranslated = pieces.some((piece, index) => done[index] == null && CJK.test(piece));
      if (done.every(value => value == null) || (strict && untranslated)) continue;
      return pieces.map((piece, index) => done[index] ?? piece.trim()).join(joiner).trim();
    }
    return null;
  }
  function translate(value, depth = 0) {
    const text = norm(value);
    if (!text || !CJK.test(text)) return null;
    if (cache.has(text)) return cache.get(text);
    let result = exact.get(text) ?? dates(text);
    if (result == null && depth < 5) {
      for (const pattern of patterns) {
        const match = pattern.re.exec(text);
        if (match) { result = fill(pattern.en, match.slice(1), depth); break; }
      }
      if (result == null) result = bySeparators(text, depth);
    }
    result = result == null ? null : result;
    cache.set(text, result);
    if (result == null && depth === 0) missing.add(text);
    return result;
  }

  function blocked(node) {
    for (let el = node.nodeType === 1 ? node : node.parentElement; el; el = el.parentElement) {
      // .avatar 里是姓名的后两个字，属于数据，不翻译。
      if (SKIP[el.tagName] || el.getAttribute('translate') === 'no' || el.classList.contains('avatar')) return true;
    }
    return false;
  }
  function applyText(node) {
    const memo = textMemo.get(node);
    if (lang === 'zh') { if (memo && node.data === memo.en) node.data = memo.zh; return; }
    if (memo && node.data === memo.en) return;
    if (!CJK.test(node.data) || blocked(node)) return;
    // 同一个词在不同位置意思不同时，词典里用「@button 原文」「@weekday 原文」给该位置单独的译法。
    let english = null;
    for (const [prefix, selector] of CONTEXTS) {
      if (node.parentElement && node.parentElement.closest(selector)) english = exact.get(prefix + norm(node.data));
      if (english != null) break;
    }
    if (english == null) english = translate(node.data);
    if (english == null) return;
    const source = node.data;
    const shown = /^\s*/.exec(source)[0] + english + /\s*$/.exec(source)[0];
    textMemo.set(node, { zh: source, en: shown });
    node.data = shown;
  }
  function applyAttrs(el) {
    let memo = attrMemo.get(el);
    const names = el.tagName === 'INPUT' && /^(button|submit|reset)$/i.test(el.type) ? ATTRS.concat('value') : ATTRS;
    for (const name of names) {
      const current = el.getAttribute(name);
      if (current == null) continue;
      const kept = memo && memo[name];
      if (lang === 'zh') { if (kept && current === kept.en) el.setAttribute(name, kept.zh); continue; }
      // 输入框里的字不翻（那是使用的人写的），但它的占位提示和朗读名称要翻。
      if ((kept && current === kept.en) || !CJK.test(current) || (blocked(el) && el.tagName !== 'TEXTAREA')) continue;
      const english = translate(current);
      if (english == null) continue;
      if (!memo) attrMemo.set(el, memo = {});
      memo[name] = { zh: current, en: english };
      el.setAttribute(name, english);
    }
  }
  function label(el) {
    el.setAttribute('translate', 'no');
    el.textContent = lang === 'en' ? '中文' : 'English';
    el.setAttribute('lang', lang === 'en' ? 'zh-CN' : 'en');
    el.title = lang === 'en' ? '切换为中文界面' : 'Switch the interface to English';
  }
  function walk(root) {
    if (root.nodeType === 3) return applyText(root);
    if (root.nodeType !== 1 && root.nodeType !== 9) return;
    if (root.nodeType === 1) {
      if (root.matches('[data-lang-switch]')) label(root);
      applyAttrs(root);
    }
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.nodeType === 3) applyText(node);
      else { if (node.matches('[data-lang-switch]')) label(node); applyAttrs(node); }
    }
  }
  function refresh() {
    document.documentElement.lang = lang === 'en' ? 'en' : 'zh-CN';
    walk(document);
  }
  function set(next) {
    next = next === 'en' ? 'en' : 'zh';
    if (next === lang) return;
    lang = next;
    try { localStorage.setItem(KEY, lang); } catch (error) { /* 仅本次生效 */ }
    refresh();
    document.dispatchEvent(new CustomEvent('i18n:change', { detail: lang }));
  }

  new MutationObserver(records => {
    for (const record of records) {
      if (record.type === 'characterData') applyText(record.target);
      else if (record.type === 'attributes') applyAttrs(record.target);
      else record.addedNodes.forEach(walk);
    }
  }).observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS.concat('value') });
  // 手机宽度下顶栏放不下语言按钮：收起它，设置里仍然可以切换。
  const style = document.createElement('style');
  style.textContent = '@media (max-width:560px){.workspace-tools [data-lang-switch]{display:none}}';
  (document.head || document.documentElement).appendChild(style);
  refresh();
  document.addEventListener('DOMContentLoaded', refresh);
  document.addEventListener('click', event => {
    const button = event.target.closest && event.target.closest('[data-lang-switch]');
    if (!button) return;
    event.preventDefault();
    set(lang === 'en' ? 'zh' : 'en');
  }, true);
  window.addEventListener('storage', event => { if (event.key === KEY) set(event.newValue === 'en' ? 'en' : 'zh'); });
  for (const name of ['alert', 'confirm', 'prompt']) {
    const native = window[name];
    window[name] = function (message, ...rest) {
      return native.call(window, lang === 'en' && typeof message === 'string' ? (translate(message) ?? message) : message, ...rest);
    };
  }
  window.I18N = {
    lang: () => lang,
    set,
    toggle: () => set(lang === 'en' ? 'zh' : 'en'),
    t: value => (lang === 'en' ? translate(value) ?? value : value),
    missing: () => [...missing],
  };
})();
