#!/usr/bin/env node
// 原型浏览器门禁：252 组合矩阵 + 交互/双语/响应式断言（使用开发依赖 playwright-core，需本机 Chromium/Chrome）
import { chromium } from 'playwright-core';
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const INDEX = path.resolve(HERE, '..', 'index.html');
const BASE = pathToFileURL(INDEX).href;
const buildCheck = spawnSync(process.execPath, [path.join(HERE, 'build.mjs'), '--check'], { encoding: 'utf8' });
if (buildCheck.error) throw buildCheck.error;
if (buildCheck.status !== 0) {
  console.error((buildCheck.stderr || buildCheck.stdout || '').trim());
  process.exit(1);
}

function resolveChromium() {
  const candidates = [];
  if (process.env.PROTOTYPE_CHROMIUM) candidates.push(process.env.PROTOTYPE_CHROMIUM);
  try {
    candidates.push(chromium.executablePath());
  } catch {
    /* playwright-core 未下载浏览器时忽略 */
  }
  const home = os.homedir();
  const caches = [
    process.env.PLAYWRIGHT_BROWSERS_PATH,
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'ms-playwright'),
    path.join(home, 'AppData', 'Local', 'ms-playwright'),
    path.join(home, '.cache', 'ms-playwright'),
    path.join(home, 'Library', 'Caches', 'ms-playwright'),
  ].filter(Boolean);
  for (const cache of caches) {
    if (!existsSync(cache)) continue;
    let dirs = [];
    try {
      dirs = readdirSync(cache)
        .filter((n) => /^chromium-\d+$/.test(n))
        .sort()
        .reverse();
    } catch {
      continue;
    }
    for (const d of dirs) {
      candidates.push(
        path.join(cache, d, 'chrome-win64', 'chrome.exe'),
        path.join(cache, d, 'chrome-win', 'chrome.exe'),
        path.join(cache, d, 'chrome-linux64', 'chrome'),
        path.join(cache, d, 'chrome-linux', 'chrome'),
        path.join(cache, d, 'chrome-mac', 'Chromium.app', 'Contents', 'MacOS', 'Chromium'),
        path.join(cache, d, 'chrome-mac-arm64', 'Google Chrome for Testing.app', 'Contents', 'MacOS', 'Google Chrome for Testing'),
      );
    }
  }
  if (process.platform === 'win32') {
    const roots = [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Google', 'Chrome', 'Application')].filter(Boolean);
    for (const root of roots) {
      candidates.push(
        path.join(root, 'Google', 'Chrome', 'Application', 'chrome.exe'),
        path.join(root, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
        path.join(root, 'chrome.exe'),
        path.join(root, 'msedge.exe'),
      );
    }
  } else if (process.platform === 'darwin') {
    candidates.push('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge');
  } else {
    candidates.push('/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/snap/bin/chromium');
  }
  const found = candidates.find((p) => p && existsSync(p));
  if (!found) throw new Error('找不到 Chromium/Chrome。请设置 PROTOTYPE_CHROMIUM 指向可执行文件，或运行 pnpm exec playwright-core install chromium。');
  return found;
}

const SCENES = ['workbench-empty', 'workbench-result', 'workbench-running', 'workbench-interrupted', 'workbench-micro', 'evaluate', 'evaluate-stale', 'evaluate-partial', 'compare', 'history', 'templates', 'confirm-overwrite', 'confirm-refill', 'diff', 'shortcuts', 'boundary', 'error', 'patch-preview', 'compare-override', 'workbench-limit', 'workbench-copied'];
const VIEWPORTS = { desktop: { width: 1440, height: 1000 }, narrow: { width: 960, height: 900 }, phone: { width: 390, height: 844 } };
const THEMES = ['light', 'dark'];
const LANGS = ['zh', 'en'];
const CJK = /[\u3400-\u9fff\u3000-\u303f\uff01-\uff60]/;
let checks = 0, failures = [], errors = [], external = [];
function ok(cond, msg) { checks++; if (!cond) failures.push(msg); }
function eq(actual, expected, msg) { checks++; if (actual !== expected) failures.push(msg + ' | got=' + JSON.stringify(actual) + ' expected=' + JSON.stringify(expected)); }
function has(text, sub, msg) { checks++; if (String(text).indexOf(sub) === -1) failures.push(msg + ' | missing=' + sub + ' in ' + JSON.stringify(String(text).slice(0, 260))); }
function notHas(text, sub, msg) { checks++; if (String(text).indexOf(sub) !== -1) failures.push(msg + ' | unexpected=' + sub); }

async function runMatrix(browser) {
  const page = await browser.newPage({ viewport: VIEWPORTS.desktop });
  const matrixErrors = [];
  page.on('pageerror', (e) => matrixErrors.push('pageerror: ' + e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') matrixErrors.push('console: ' + m.text());
  });
  page.on('request', (r) => {
    if (!r.url().startsWith('file:') && !r.url().startsWith('data:')) external.push(r.url());
  });
  let combos = 0;
  const overflowCases = [];
  const i18nCases = [];
  const errorCases = [];
  for (const scene of SCENES)
    for (const vp of Object.keys(VIEWPORTS))
      for (const theme of THEMES)
        for (const lang of LANGS) {
          await page.setViewportSize(VIEWPORTS[vp]);
          const before = matrixErrors.length;
          await page.goto(BASE + '?theme=' + theme + '&lang=' + lang + '&vp=' + vp + '#' + scene);
          await page.waitForLoadState('load');
          const r = await page.evaluate(
            ({ lang }) => {
              const frame = document.querySelector('#frame');
              const innerW = window.innerWidth;
              const out = { view: document.body.dataset.view, docW: document.documentElement.scrollWidth, innerW, frameW: frame.scrollWidth, frameCW: frame.clientWidth, overflow: [], cjk: [], attrs: [] };
              if (document.documentElement.scrollWidth > innerW + 1) out.overflow.push('doc ' + document.documentElement.scrollWidth + '>' + innerW);
              if (frame.scrollWidth > frame.clientWidth + 1) out.overflow.push('frame ' + frame.scrollWidth + '>' + frame.clientWidth);
              function clipped(el) {
                let p = el.parentElement;
                while (p && p !== frame) {
                  const cs = getComputedStyle(p);
                  if (cs.overflowX === 'hidden' || cs.overflowX === 'auto' || cs.overflowX === 'scroll') return true;
                  p = p.parentElement;
                }
                return false;
              }
              for (const el of frame.querySelectorAll('*')) {
                const cs = getComputedStyle(el);
                if (cs.display === 'none' || cs.visibility === 'hidden') continue;
                const b = el.getBoundingClientRect();
                if (b.width === 0 || b.height === 0) continue;
                if ((b.right > innerW + 1 || b.left < -1) && !clipped(el)) {
                  out.overflow.push((el.id ? '#' + el.id : el.className && typeof el.className === 'string' ? '.' + el.className.split(' ')[0] : el.tagName) + ' [' + Math.round(b.left) + ',' + Math.round(b.right) + ']');
                }
              }
              if (lang === 'en') {
                const txt = frame.innerText;
                const cjk = /[\u3400-\u9fff\u3000-\u303f\uff01-\uff60]/;
                for (const line of txt.split(/\n+/)) {
                  const s = line.trim();
                  if (s && cjk.test(s)) out.cjk.push(s.slice(0, 90));
                }
                for (const el of frame.querySelectorAll('[placeholder],[aria-label],[title]')) {
                  const cs = getComputedStyle(el);
                  if (cs.display === 'none' || cs.visibility === 'hidden') continue;
                  const b = el.getBoundingClientRect();
                  if (b.width === 0 || b.height === 0) continue;
                  for (const name of ['placeholder', 'aria-label', 'title']) {
                    const v = el.getAttribute(name);
                    if (v && cjk.test(v)) out.attrs.push(name + '=' + v.slice(0, 80));
                  }
                }
              }
              return out;
            },
            { scene, lang },
          );
          combos++;
          if (r.view !== scene) overflowCases.push(scene + '/' + vp + '/' + theme + '/' + lang + ': view=' + r.view);
          if (r.overflow.length) overflowCases.push(scene + '/' + vp + '/' + theme + '/' + lang + ': ' + r.overflow.slice(0, 5).join('; '));
          if (lang === 'en' && r.cjk.length) i18nCases.push(scene + '/' + vp + '/' + theme + '/en text: ' + r.cjk.slice(0, 5).join(' | '));
          if (lang === 'en' && r.attrs.length) i18nCases.push(scene + '/' + vp + '/' + theme + '/en attrs: ' + r.attrs.slice(0, 5).join(' | '));
          if (matrixErrors.length > before) errorCases.push(scene + '/' + vp + '/' + theme + '/' + lang + ': ' + matrixErrors.slice(before).join(' | '));
        }
  await page.close();
  console.log('matrix combos=' + combos + ' overflowCases=' + overflowCases.length + ' i18nCases=' + i18nCases.length + ' errorCases=' + errorCases.length);
  if (overflowCases.length) console.log('MATRIX OVERFLOW:\n' + overflowCases.slice(0, 30).join('\n'));
  if (i18nCases.length) console.log('MATRIX I18N:\n' + i18nCases.slice(0, 30).join('\n'));
  if (errorCases.length) console.log('MATRIX ERRORS:\n' + errorCases.slice(0, 10).join('\n'));
  checks += combos;
  for (const f of overflowCases) failures.push('matrix: ' + f);
  for (const f of i18nCases) failures.push('matrix i18n: ' + f);
  for (const f of errorCases) errors.push('matrix: ' + f);
}

async function boot(browser, hash, opts = {}) {
  const page = await browser.newPage({ viewport: opts.viewport || { width: 1440, height: 1000 } });
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  page.on('request', r => { if (!r.url().startsWith('file:') && !r.url().startsWith('data:')) external.push(r.url()); });
  const q = '?theme=' + (opts.theme || 'light') + '&lang=' + (opts.lang || 'zh') + '&vp=' + (opts.vp || 'desktop');
  await page.goto(BASE + q + '#' + hash);
  await page.waitForLoadState('load');
  return page;
}
const click = async (page, sel) => page.locator(sel).first().evaluate(el => el.click());
const text = async (page, sel) => (await page.locator(sel).first().innerText()).trim();
const attr = async (page, sel, name) => page.locator(sel).first().getAttribute(name);
const view = page => page.evaluate(() => document.body.dataset.view);
const waitView = (page, name) => page.waitForFunction(n => document.body.dataset.view === n, name, { timeout: 8000 });
const verNodes = page => page.locator('.verchain .vnode').evaluateAll(els => els.map(e => e.dataset.version + (e.classList.contains('is-active') ? '*' : '')));
const ddHidden = page => page.locator('#tplDropdown').evaluate(el => el.hidden || getComputedStyle(el).display === 'none');
const dropIds = page => page.locator('#tplDropList [data-pick-template]').evaluateAll(els => els.map(e => e.dataset.pickTemplate));
const dropOn = page => page.locator('#tplDropList .tpldropitem.is-on').evaluateAll(els => els.map(e => e.dataset.pickTemplate));
const dropText = page => text(page, '#tplDropList');
const cardIds = page => page.locator('#templateGrid .tmcard').evaluateAll(els => els.map(e => e.dataset.templateId));
const cardBadges = page => page.locator('#templateGrid .tmcard').evaluateAll(els => els.map(e => ({ id: e.dataset.templateId, badges: Array.from(e.querySelectorAll('.tmtags .badge')).map(b => b.textContent.trim()) })));
const labels = async page => ({ opt: await text(page, '#optTemplateLabel'), iter: await text(page, '#iterTemplateLabel') });
const filterBtn = (dim, value) => '[data-template-filter="' + dim + '"][data-template-value="' + value + '"]';
const ctlHidden = page => page.locator('#controlbar').evaluate(el => el.hidden || getComputedStyle(el).display === 'none');
const screenVisible = (page, name) => page.locator('[data-screen="' + name + '"]').evaluate(el => getComputedStyle(el).display !== 'none' && el.offsetParent !== null);
const setInput = (page, sel, value) => page.evaluate(({ sel, value }) => { const el = document.querySelector(sel); el.value = value; el.dispatchEvent(new Event('input', { bubbles: true })); }, { sel, value });
const overflow = page => page.evaluate(() => ({ doc: document.documentElement.scrollWidth, inner: window.innerWidth, frame: document.querySelector('#frame').scrollWidth, frameC: document.querySelector('#frame').clientWidth }));

(async () => {
  const browser = await chromium.launch({ executablePath: resolveChromium(), headless: true });
  try {
  await runMatrix(browser);

  // ============ 1. 静态结构：三导航、控制条精简、无旧弹层 ============
  let page = await boot(browser, 'workbench-result');
  eq(await page.locator('.navlink').count(), 3, '顶栏导航 3 项');
  eq((await page.locator('.navlink').allInnerTexts()).join('|'), '工作台|历史|模板库', '顶栏导航文案');
  eq((await page.locator('.bottomnav button').allInnerTexts()).map(s => s.replace(/[^\u4e00-\u9fff]/g, '')).join('|'), '工作台|历史|模板库', '底栏导航文案');
  eq(await page.locator('#controlbar [data-open-templates]').count(), 0, '控制条不再有旧模板入口');
  eq(await page.locator('#controlbar [data-go="templates"]').count(), 0, '控制条不再有模板库跳转');
  const cbText = await text(page, '#controlbar');
  notHas(cbText, '管理', '控制条不再有管理按钮');
  notHas(cbText, '历史', '控制条不再有历史计数');
  has(cbText, '优化模板：默认通用', '控制条优化模板选择器');
  eq(await page.locator('#controlbar [data-tpl-drop="opt"]').count(), 1, '优化模板下拉触发器唯一');
  eq(await page.locator('[data-show="drawer"]').count(), 0, '旧历史抽屉 overlay 已移除');
  eq(await page.locator('[data-show="templatemodal"]').count(), 0, '旧模板弹窗 overlay 已移除');
  eq(await page.locator('[data-open-templates]').count(), 0, '全页无旧模板入口');
  has(await page.locator('#viewSelect').innerText(), '10 · 历史记录', '场景下拉 10 改名');
  has(await page.locator('#viewSelect').innerText(), '11 · 模板库', '场景下拉 11 改名');
  eq(await screenVisible(page, 'workbench'), true, '工作台主内容区可见');
  eq(await ctlHidden(page), false, '工作台显示第二行控制条');
  eq(await page.locator('.panel-head [data-clear]').count(), 0, '头部仍无清空');
  eq(await page.locator('.field-foot [data-clear="1"]').count(), 1, '底部保留清空');

  // ============ 2. 迭代模板与继续优化/评估/回填位置 ============
  let L = await labels(page);
  eq(L.opt, '优化模板：默认通用', '默认优化模板标签');
  eq(L.iter, '迭代模板：默认定向迭代', '默认迭代模板标签');
  eq(await attr(page, '#optTemplateBtn', 'aria-label'), '选择优化模板', '优化模板触发器 aria');
  eq(await page.locator('.iterline [data-action="iterate"]').count(), 0, '继续优化已移出输入行');
  eq(await page.locator('.result-actions [data-action="iterate"]').count(), 1, '继续优化位于结果操作行');
  eq(await page.locator('.result-actions [data-go="evaluate"]').count(), 1, '发起评估位于结果操作行');
  eq(await page.locator('.result-actions [data-go="confirm-refill"]').count(), 1, '回填位于结果操作行');
  const geom = await page.evaluate(() => {
    const R = s => document.querySelector(s).getBoundingClientRect();
    const rt = R('#resultText'), btn = R('#iterTemplateBtn'), inp = R('#iterInput');
    const its = ['[data-action="iterate"]', '[data-go="evaluate"]', '[data-go="confirm-refill"]'].map(s => R('.result-actions ' + s));
    return { rtBottom: rt.bottom, btnBottom: btn.bottom, inputTop: inp.top, tops: its.map(r => r.top), lefts: its.map(r => r.left), right: its[2].right, width: innerWidth };
  });
  ok(geom.btnBottom <= geom.inputTop + 1, '迭代模板选择器在迭代输入框上方');
  ok(geom.inputTop - geom.btnBottom < 24, '迭代模板选择器紧贴输入框上方');
  ok(Math.max(...geom.tops) - Math.min(...geom.tops) < 2, '继续优化/评估/回填同一行');
  ok(geom.lefts[0] < geom.lefts[1] && geom.lefts[1] < geom.lefts[2], '继续优化→评估→回填从左到右');

  // ============ 3. 优化模板下拉：按模式过滤、搜索、选中、关闭 ============
  await click(page, '#optTemplateBtn');
  eq(await ddHidden(page), false, '点击优化模板打开下拉');
  eq((await dropIds(page)).join(','), 'general,academic,weekly', '用户模式优化模板只列 3 个用户优化模板');
  eq((await dropOn(page)).join(','), 'general', '默认选中 general');
  eq(await attr(page, '#tplDropList [data-pick-template="general"]', 'role'), 'option', '下拉项 role=option');
  eq(await attr(page, '#tplDropList [data-pick-template="general"]', 'aria-selected'), 'true', '选中项 aria-selected=true');
  let dt = await dropText(page);
  has(dt, '默认通用', '下拉含默认通用'); has(dt, '学术写作', '下拉含学术写作'); has(dt, '周报小秘书', '下拉含周报小秘书');
  notHas(dt, '系统角色设定', '用户模式不列系统优化模板'); notHas(dt, '默认定向迭代', '优化下拉不列迭代模板');
  await page.locator('#tplDropSearch').fill('学术');
  eq((await dropIds(page)).join(','), 'academic', '搜索「学术」命中 academic');
  await page.locator('#tplDropSearch').fill('regression');
  eq(await page.locator('#tplDropList [data-pick-template]').count(), 0, '用户模式搜索 regression 无结果');
  eq(await text(page, '#tplDropList .tmempty'), '当前提示词模式下没有匹配的模板。', '下拉无结果空态文案');
  await page.locator('#tplDropSearch').fill('');
  eq((await dropIds(page)).length, 3, '清空搜索恢复 3 项');
  // Esc 关闭
  await page.keyboard.press('Escape');
  eq(await ddHidden(page), true, 'Esc 关闭优化模板下拉');
  eq(await view(page), 'workbench-result', 'Esc 关闭下拉不离开当前视图');
  // 再次打开→点触发器关闭
  await click(page, '#optTemplateBtn');
  eq(await ddHidden(page), false, '再次打开下拉');
  await click(page, '#optTemplateBtn');
  eq(await ddHidden(page), true, '再点触发器收起下拉');
  // 外点关闭
  await click(page, '#optTemplateBtn');
  await click(page, '#resultText');
  eq(await ddHidden(page), true, '点击下拉外部关闭');
  // 选择 academic
  await click(page, '#optTemplateBtn');
  await click(page, '#tplDropList [data-pick-template="academic"]');
  eq(await ddHidden(page), true, '选择后下拉关闭');
  eq(await text(page, '#optTemplateLabel'), '优化模板：学术写作', '选择后标签更新为学术写作');
  eq(await text(page, '#toast'), '已应用模板', '选择模板 Toast');
  // 模式切换记忆
  await click(page, '#controlbar [data-prompt-mode="system"]');
  eq(await text(page, '#optTemplateLabel'), '优化模板：系统角色设定', '切到系统模式记忆默认优化模板');
  await click(page, '#optTemplateBtn');
  eq((await dropIds(page)).join(','), 'sys-role,code-review', '系统模式只列系统优化模板');
  eq((await dropOn(page)).join(','), 'sys-role', '系统模式默认选中 sys-role');
  await click(page, '#tplDropList [data-pick-template="code-review"]');
  eq(await text(page, '#optTemplateLabel'), '优化模板：代码审查', '系统模式选择代码审查');
  await click(page, '#controlbar [data-prompt-mode="user"]');
  eq(await text(page, '#optTemplateLabel'), '优化模板：学术写作', '切回用户模式恢复已选学术写作');

  // ============ 4. 迭代模板下拉：按模式过滤、搜索、切换、保留输入 ============
  const origPrompt = await page.locator('#promptInput').inputValue();
  const origResult = await text(page, '#resultText');
  await setInput(page, '#promptInput', origPrompt + ' 补充要求：保留表格。');
  await page.locator('#iterInput').fill('只压缩冗余，不要改写结论');
  await setInput(page, '#varAudience', '研发负责人');
  await setInput(page, '#focusBrief', '保留验收标准');
  await click(page, '#iterTemplateBtn');
  eq(await ddHidden(page), false, '点击迭代模板打开下拉');
  eq((await dropIds(page)).join(','), 'iter-targeted,iter-concise', '用户模式迭代模板只列 2 个用户迭代模板');
  eq((await dropOn(page)).join(','), 'iter-targeted', '默认选中默认定向迭代');
  await page.locator('#tplDropSearch').fill('精简');
  eq((await dropIds(page)).join(','), 'iter-concise', '迭代搜索「精简」命中');
  await page.locator('#tplDropSearch').fill('zzz');
  eq(await page.locator('#tplDropList .tmempty').count(), 1, '迭代搜索无结果空态');
  await page.locator('#tplDropSearch').fill('');
  await click(page, '#tplDropList [data-pick-template="iter-concise"]');
  eq(await ddHidden(page), true, '选择迭代模板后关闭');
  eq(await text(page, '#iterTemplateLabel'), '迭代模板：精简收敛', '迭代模板标签更新');
  eq(await text(page, '#toast'), '已应用模板', '迭代模板 Toast');
  eq(await page.locator('#iterInput').inputValue(), '只压缩冗余，不要改写结论', '选择迭代模板不动迭代意见');
  eq(await page.locator('#promptInput').inputValue(), origPrompt + ' 补充要求：保留表格。', '选择迭代模板不动原始提示词');
  eq(await page.locator('#varAudience').inputValue(), '研发负责人', '选择迭代模板不动模板变量');
  eq(await page.locator('#focusBrief').inputValue(), '保留验收标准', '选择迭代模板不动 FocusBrief');
  eq((await text(page, '#resultText')), origResult, '选择迭代模板不重写结果正文');
  // 打开迭代下拉后切换模式：列表随模式刷新并清空搜索
  await click(page, '#iterTemplateBtn');
  await page.locator('#tplDropSearch').fill('精简');
  await click(page, '#controlbar [data-prompt-mode="system"]');
  eq(await page.locator('#tplDropSearch').inputValue(), '', '切换模式清空下拉搜索框');
  eq((await dropIds(page)).join(','), 'iter-regression,iter-tools', '打开状态下切到系统模式列系统迭代模板');
  eq(await text(page, '#iterTemplateLabel'), '迭代模板：系统约束回归', '系统模式记忆默认迭代模板');
  eq(await page.locator('#iterInput').inputValue(), '只压缩冗余，不要改写结论', '切换模式不动迭代意见');
  eq(await page.locator('#promptInput').inputValue(), origPrompt + ' 补充要求：保留表格。', '切换模式不动原始提示词');
  eq(await page.locator('#varAudience').inputValue(), '研发负责人', '切换模式不动模板变量');
  eq(await page.locator('#focusBrief').inputValue(), '保留验收标准', '切换模式不动 FocusBrief');
  eq((await text(page, '#resultText')), origResult, '切换模式不重写结果正文');
  await click(page, '#tplDropList [data-pick-template="iter-tools"]');
  eq(await text(page, '#iterTemplateLabel'), '迭代模板：工具规则迭代', '系统模式选择工具规则迭代');
  eq(await text(page, '#optTemplateLabel'), '优化模板：代码审查', '系统模式优化模板记忆保持');
  await click(page, '#controlbar [data-prompt-mode="user"]');
  eq(await text(page, '#iterTemplateLabel'), '迭代模板：精简收敛', '切回用户模式恢复已选迭代模板');
  eq(await text(page, '#optTemplateLabel'), '优化模板：学术写作', '切回用户模式优化模板仍为学术写作');
  // 外点关闭迭代下拉
  await click(page, '#iterTemplateBtn');
  eq(await ddHidden(page), false, '迭代下拉打开');
  await click(page, '.panefoot');
  eq(await ddHidden(page), true, '点击外部关闭迭代下拉');

  // ============ 5. 三导航切主内容区并保状态 ============
  await click(page, '.navlink[data-go="history"]');
  eq(await view(page), 'history', '顶栏历史进入历史页');
  eq(await screenVisible(page, 'history'), true, '历史主内容区可见');
  eq(await screenVisible(page, 'workbench'), false, '工作台主内容区隐藏');
  eq(await ctlHidden(page), true, '历史页隐藏第二行控制条');
  eq(await page.locator('.navlink.is-active').innerText(), '历史', '顶栏历史高亮');
  eq(await page.locator('.screen-history .histitem').count(), 6, '历史页 6 条示例记录');
  eq(await page.locator('.screen-history .histtools input').count(), 1, '历史页搜索框');
  eq(await page.locator('.screen-history .histtools select').count(), 1, '历史页时间范围');
  has(await text(page, '.screen-history'), '共 6 条版本链 · 上限 100 条 · 隐私模式下不落盘', '历史页底部说明');
  await click(page, '.screen-history .histcard[data-history-open="dep-upgrade"]');
  eq(await text(page, '#toast'), '已打开历史记录', '历史页打开记录 Toast');
  eq(await page.locator('.histlayout.is-open').count(), 1, '点击历史记录后进入左右布局');
  eq(await page.locator('.histlayout.is-open .histcol .histitem').count(), 6, '打开详情后左侧仍保留完整历史列表');
  eq(await page.locator('#historyDetail').count(), 1, '打开详情后右侧出现详情面板');
  eq(await page.locator('#historyDetail [data-history-version]').evaluateAll(els => els.map(e => e.dataset.historyVersion).join(',')), '2,1', '依赖升级记录版本卡倒序 v2→v1');
  await click(page, '[data-history-close]');
  eq(await page.locator('#historyDetail').count(), 0, '关闭详情后详情面板移除');
  eq(await page.locator('.histlayout.is-open').count(), 0, '关闭详情后恢复单列列表');
  eq(await page.locator('.screen-history .histitem').count(), 6, '关闭详情后列表仍为 6 条');
  await click(page, '.navlink[data-go="templates"]');
  eq(await view(page), 'templates', '顶栏模板库进入模板页');
  eq(await screenVisible(page, 'templates'), true, '模板库主内容区可见');
  eq(await ctlHidden(page), true, '模板库页隐藏第二行控制条');
  eq(await page.locator('.navlink.is-active').innerText(), '模板库', '顶栏模板库高亮');
  eq(await page.locator('#templateGrid .tmcard').count(), 9, '模板库默认显示 9 张卡');
  // 回到工作台：保留上次结果视图与输入
  await click(page, '.navlink[data-go="workbench-empty"]');
  eq(await view(page), 'workbench-result', '工作台导航回到上次工作台视图');
  eq(await ctlHidden(page), false, '回到工作台恢复控制条');
  eq(await page.locator('#promptInput').inputValue(), origPrompt + ' 补充要求：保留表格。', '导航切换后原始提示词保留');
  eq(await page.locator('#iterInput').inputValue(), '只压缩冗余，不要改写结论', '导航切换后迭代意见保留');
  eq(await page.locator('#varAudience').inputValue(), '研发负责人', '导航切换后模板变量保留');
  eq(await page.locator('#focusBrief').inputValue(), '保留验收标准', '导航切换后 FocusBrief 保留');
  eq((await labels(page)).opt, '优化模板：学术写作', '导航切换后优化模板选择保留');
  eq((await labels(page)).iter, '迭代模板：精简收敛', '导航切换后迭代模板选择保留');
  eq(await text(page, '#resultText'), origResult, '导航切换后结果正文未被改写');
  eq(await page.locator('#controlbar [data-prompt-mode="user"]').getAttribute('aria-pressed'), 'true', '导航切换后提示词模式保留');

  // ============ 6. 模板库页双维度筛选、搜索、徽标、使用 ============
  await click(page, '.navlink[data-go="templates"]');
  eq(await page.locator('#templateFilters .tplfilterrow').count(), 2, '模板库两行独立筛选');
  const fr = await page.locator('#templateFilters').innerText();
  has(fr, '提示词类型', '筛选维度一标签'); has(fr, '模板用途', '筛选维度二标签');
  eq((await page.locator('[data-template-filter="promptType"]').allInnerTexts()).join('|'), '全部|系统提示词|用户提示词', '提示词类型 chips');
  eq((await page.locator('[data-template-filter="purpose"]').allInnerTexts()).join('|'), '全部|优化模板|迭代模板', '模板用途 chips');
  eq(await page.locator(filterBtn('promptType', 'all')).getAttribute('aria-pressed'), 'true', '类型默认全部');
  eq(await page.locator(filterBtn('purpose', 'all')).getAttribute('aria-pressed'), 'true', '用途默认全部');
  // 已选卡片高亮
  const onCards = await page.locator('#templateGrid .tmcard.is-on').evaluateAll(els => els.map(e => e.dataset.templateId).sort());
  eq(onCards.join(','), 'academic,code-review,iter-concise,iter-tools', '模板库高亮两个模式下已选的四张卡');
  // 徽标三维
  const badges = await cardBadges(page);
  eq(badges.length, 9, '9 张卡徽标采集');
  for (const b of badges) {
    ok(b.badges.length === 3, '卡片应含类型/用途/归属 3 枚徽标: ' + b.id + ' -> ' + JSON.stringify(b.badges));
    ok(b.badges[0] === '用户提示词' || b.badges[0] === '系统提示词', '第一枚徽标是提示词类型: ' + b.id + ' ' + b.badges[0]);
    ok(b.badges[1] === '优化模板' || b.badges[1] === '迭代模板', '第二枚徽标是模板用途: ' + b.id + ' ' + b.badges[1]);
  }
  // 筛选矩阵
  await click(page, filterBtn('promptType', 'system'));
  eq((await cardIds(page)).join(','), 'sys-role,code-review,iter-regression,iter-tools', '系统提示词 4 张');
  await click(page, filterBtn('purpose', 'opt'));
  eq((await cardIds(page)).join(','), 'sys-role,code-review', '系统 × 优化 2 张');
  await click(page, filterBtn('purpose', 'iter'));
  eq((await cardIds(page)).join(','), 'iter-regression,iter-tools', '系统 × 迭代 2 张');
  await click(page, filterBtn('promptType', 'user'));
  eq((await cardIds(page)).join(','), 'iter-targeted,iter-concise', '用户 × 迭代 2 张');
  await click(page, filterBtn('purpose', 'opt'));
  eq((await cardIds(page)).join(','), 'general,academic,weekly', '用户 × 优化 3 张');
  await click(page, filterBtn('purpose', 'all'));
  eq((await cardIds(page)).length, 5, '用户 × 全部 5 张');
  await click(page, filterBtn('promptType', 'all'));
  eq((await cardIds(page)).length, 9, '全部 × 全部 9 张');
  eq(await page.locator(filterBtn('promptType', 'all')).getAttribute('aria-pressed'), 'true', '清回全部后 aria-pressed');
  // 搜索
  await page.locator('#templateSearch').fill('回归');
  eq((await cardIds(page)).join(','), 'iter-regression', '搜索「回归」命中系统迭代模板');
  await page.locator('#templateSearch').fill('regression');
  eq((await cardIds(page)).join(','), 'iter-regression', '搜索英文 regression 命中');
  await page.locator('#templateSearch').fill('工具');
  eq((await cardIds(page)).join(','), 'iter-tools', '搜索「工具」命中');
  await page.locator('#templateSearch').fill('zzz');
  eq(await page.locator('#templateGrid .tmcard').count(), 0, '搜索无结果 0 卡');
  eq(await text(page, '#templateGrid .tmempty'), '没有匹配的模板。换个关键词或筛选条件试试。', '模板库无结果空态');
  await page.locator('#templateSearch').fill('');
  eq(await page.locator('#templateGrid .tmcard').count(), 9, '清空搜索恢复 9 张');
  // 第五轮：内置模板只读（可克隆），自定义模板可克隆/编辑/删除
  await click(page, filterBtn('promptType', 'system'));
  await click(page, filterBtn('purpose', 'iter'));
  eq((await cardIds(page)).join(','), 'iter-regression,iter-tools', '系统 × 迭代两张卡');
  eq(await page.locator('#templateGrid [data-action="use-template"]').count(), 0, '模板库不再有「使用」按钮');
  eq(await page.locator('#templateGrid .tmcard[data-template-id="iter-regression"] [data-action="clone-template"]').isEnabled(), true, '内置模板可克隆');
  eq(await page.locator('#templateGrid .tmcard[data-template-id="iter-regression"] [data-action="edit-template"]').isDisabled(), true, '内置模板编辑禁用');
  eq(await page.locator('#templateGrid .tmcard[data-template-id="iter-regression"] [data-action="delete-template"]').isDisabled(), true, '内置模板删除禁用');
  eq(await attr(page, '#templateGrid .tmcard[data-template-id="iter-regression"] [data-action="edit-template"]', 'title'), '内置模板不可修改', '内置编辑按钮 title');
  eq(await attr(page, '#templateGrid .tmcard[data-template-id="iter-regression"] [data-action="delete-template"]', 'title'), '内置模板不可修改', '内置删除按钮 title');
  eq(await page.locator('#templateGrid .tmcard[data-template-id="iter-tools"] [data-action="edit-template"]').isEnabled(), true, '自定义模板可编辑');
  eq(await page.locator('#templateGrid .tmcard[data-template-id="iter-tools"] [data-action="delete-template"]').isEnabled(), true, '自定义模板可删除');
  // 克隆：只给反馈，不新增卡片、不改槽位
  await click(page, '#templateGrid .tmcard[data-template-id="iter-regression"] [data-action="clone-template"]');
  eq(await text(page, '#toast'), '已打开克隆模板', '克隆模板 Toast');
  eq(await page.locator('#templateGrid .tmcard').count(), 2, '克隆不新增卡片');
  eq(await view(page), 'templates', '克隆后留在模板库');
  // 编辑：自定义模板给反馈；内置模板走守卫
  await click(page, '#templateGrid .tmcard[data-template-id="iter-tools"] [data-action="edit-template"]');
  eq(await text(page, '#toast'), '已打开编辑模板', '编辑自定义模板 Toast');
  eq(await view(page), 'templates', '编辑后留在模板库');
  await page.locator('#templateGrid .tmcard[data-template-id="iter-regression"] [data-action="edit-template"]').evaluate(el => el.dispatchEvent(new MouseEvent('click', { bubbles: true })));
  eq(await text(page, '#toast'), '内置模板不可修改', '内置模板编辑守卫 Toast');
  // 删除当前选中的自定义迭代模板：回退默认
  await click(page, '#templateGrid .tmcard[data-template-id="iter-tools"] [data-action="delete-template"]');
  eq(await text(page, '#toast'), '已删除模板，已回退为默认', '删除已选自定义模板 Toast 回退默认');
  eq((await cardIds(page)).join(','), 'iter-regression', '删除后系统×迭代仅剩内置 iter-regression');
  eq((await page.locator('#templateGrid .tmcard.is-on').evaluateAll(els => els.map(e => e.dataset.templateId))).join(','), 'iter-regression', '删除后槽位回退默认并高亮');
  // 删除未选中的自定义优化模板：只移除卡片，不动当前槽位
  await click(page, filterBtn('promptType', 'user'));
  await click(page, filterBtn('purpose', 'opt'));
  eq((await cardIds(page)).join(','), 'general,academic,weekly', '用户 × 优化三张卡');
  await click(page, '#templateGrid .tmcard[data-template-id="weekly"] [data-action="delete-template"]');
  eq(await text(page, '#toast'), '已删除自定义模板', '删除未选中自定义模板 Toast');
  eq((await cardIds(page)).join(','), 'general,academic', '删除 weekly 后剩两张');
  eq((await page.locator('#templateGrid .tmcard.is-on').evaluateAll(els => els.map(e => e.dataset.templateId))).join(','), 'academic', '删除未选中模板不改当前槽位 academic');
  await page.locator('#templateGrid .tmcard[data-template-id="general"] [data-action="delete-template"]').evaluate(el => el.dispatchEvent(new MouseEvent('click', { bubbles: true })));
  eq(await text(page, '#toast'), '内置模板不可修改', '内置模板删除守卫 Toast');
  eq((await cardIds(page)).join(','), 'general,academic', '内置模板不可删除');
  await click(page, filterBtn('promptType', 'all'));
  await click(page, filterBtn('purpose', 'all'));
  eq(await page.locator('#templateGrid .tmcard').count(), 7, '删除两张自定义模板后剩 7 张');
  eq((await page.locator('#templateGrid .tmcard.is-on').evaluateAll(els => els.map(e => e.dataset.templateId).sort())).join(','), 'academic,code-review,iter-concise,iter-regression', '删除后四个槽位高亮正确');
  // 回工作台：槽位回退与下拉列表同步，输入保持不变
  await click(page, '.navlink[data-go="workbench-empty"]');
  eq(await view(page), 'workbench-result', '模板库操作后回工作台');
  await click(page, '#controlbar [data-prompt-mode="system"]');
  eq((await labels(page)).opt, '优化模板：代码审查', '删除不影响系统优化模板');
  eq((await labels(page)).iter, '迭代模板：系统约束回归', '删除已选迭代模板后系统槽位回退默认');
  await click(page, '#iterTemplateBtn');
  eq((await dropIds(page)).join(','), 'iter-regression', '系统迭代下拉只剩回退默认模板');
  await page.keyboard.press('Escape');
  await click(page, '#optTemplateBtn');
  eq((await dropIds(page)).join(','), 'sys-role,code-review', '系统优化下拉不受删除影响');
  await page.keyboard.press('Escape');
  await click(page, '#controlbar [data-prompt-mode="user"]');
  eq((await labels(page)).opt, '优化模板：学术写作', '删除 weekly 不影响用户优化槽位');
  eq((await labels(page)).iter, '迭代模板：精简收敛', '用户迭代槽位仍为精简收敛');
  await click(page, '#optTemplateBtn');
  eq((await dropIds(page)).join(','), 'general,academic', '用户优化下拉不再列出已删除的 weekly');
  await page.keyboard.press('Escape');
  eq(await page.locator('#promptInput').inputValue(), origPrompt + ' 补充要求：保留表格。', '模板库克隆/编辑/删除不动原始提示词');
  eq(await page.locator('#iterInput').inputValue(), '只压缩冗余，不要改写结论', '模板库克隆/编辑/删除不动迭代意见');
  eq(await page.locator('#varAudience').inputValue(), '研发负责人', '模板库克隆/编辑/删除不动模板变量');
  eq(await text(page, '#resultText'), origResult, '模板库克隆/编辑/删除不重写结果正文');

  // ============ 7. Esc 从独立页返回来源视图 ============
  await click(page, '.navlink[data-go="templates"]');
  eq(await view(page), 'templates', '重新进入模板库');
  await page.keyboard.press('Escape');
  eq(await view(page), 'workbench-result', 'Esc 从模板库返回上次工作台视图');
  await click(page, '.navlink[data-go="history"]');
  await page.keyboard.press('Escape');
  eq(await view(page), 'workbench-result', 'Esc 从历史记录返回上次工作台视图');
  await page.close();
  page = await boot(browser, 'evaluate');
  await click(page, '.navlink[data-go="templates"]');
  eq(await view(page), 'templates', '从评估页进入模板库');
  await page.keyboard.press('Escape');
  eq(await view(page), 'evaluate', 'Esc 从模板库返回评估页');
  await click(page, '.navlink[data-go="history"]');
  await page.keyboard.press('Escape');
  eq(await view(page), 'evaluate', 'Esc 从历史记录返回评估页');
  await page.close();

  // ============ 8. 英文：动态/静态文本与属性无中文残留 ============
  page = await boot(browser, 'workbench-result', { lang: 'en' });
  eq(await text(page, '#optTemplateLabel'), 'Optimization template: General default', '英文默认优化模板标签');
  eq(await text(page, '#iterTemplateLabel'), 'Iteration template: Targeted iteration', '英文默认迭代模板标签');
  eq(await attr(page, '#optTemplateBtn', 'aria-label'), 'Choose optimization template', '英文优化模板 aria');
  ok(!CJK.test(await attr(page, '#iterTemplateBtn', 'aria-label')), '英文迭代模板 aria 无中文');
  await click(page, '#optTemplateBtn');
  eq(await attr(page, '#tplDropList', 'aria-label'), 'Available templates', '英文下拉列表 aria');
  eq(await page.locator('#tplDropSearch').getAttribute('placeholder'), 'Search templates…', '英文下拉搜索 placeholder');
  const enDrop = await text(page, '#tplDropList');
  ok(!CJK.test(enDrop), '英文优化模板下拉无中文残留: ' + enDrop.slice(0, 120));
  has(enDrop, 'Academic writing', '英文下拉含 Academic writing');
  await page.locator('#tplDropSearch').fill('zzz');
  eq(await text(page, '#tplDropList .tmempty'), 'No matching templates for this prompt type.', '英文下拉空态');
  await page.keyboard.press('Escape');
  await click(page, '.navlink[data-go="templates"]');
  const enTpl = await text(page, '.screen-templates');
  ok(!CJK.test(enTpl), '英文模板库页无中文残留: ' + enTpl.slice(0, 200));
  has(enTpl, 'Prompt type', '英文筛选维度一'); has(enTpl, 'Template purpose', '英文筛选维度二');
  has(enTpl, 'System prompt', '英文类型 chip'); has(enTpl, 'Iteration template', '英文用途 chip');
  has(enTpl, 'Built-in', '英文内置归属徽标');
  has(enTpl, 'Custom', '英文自定义归属徽标');
  has(enTpl, 'Clone', '英文克隆按钮');
  has(enTpl, 'Edit', '英文编辑按钮');
  has(enTpl, 'Delete', '英文删除按钮');
  eq(await page.locator('#templateSearch').getAttribute('placeholder'), 'Search templates…', '英文模板库搜索 placeholder');
  eq(await page.locator('#templateSearch').getAttribute('aria-label'), 'Search templates', '英文模板库搜索 aria');
  await click(page, '.navlink[data-go="history"]');
  const enHist = await text(page, '.screen-history');
  ok(!CJK.test(enHist), '英文历史页无中文残留: ' + enHist.slice(0, 200));
  has(enHist, 'History', '英文历史页标题'); has(enHist, 'Clear history', '英文清空历史');
  eq(await page.locator('.screen-history .histtools input').getAttribute('placeholder'), 'Search history…', '英文历史搜索 placeholder');
  eq(await page.locator('.screen-history .histtools input').getAttribute('aria-label'), 'Search history', '英文历史搜索 aria');
  await click(page, '.screen-history .histcard[data-history-open="billing-requirement"]');
  const enDetail = await text(page, '#historyDetail');
  ok(!CJK.test(enDetail), '英文历史详情无中文残留: ' + enDetail.slice(0, 240));
  has(enDetail, 'Original prompt', '英文历史详情原文标签');
  has(enDetail, 'Model generated', '英文来源：模型生成');
  has(enDetail, 'Patch', '英文来源：补丁');
  has(enDetail, 'Use', '英文版本卡使用按钮');
  has(enDetail, 'Eval 71 · +24 (refers to v1)', '英文评估摘要');
  ok(!/deepseek|volc|火山/i.test(enDetail), '英文历史详情不显示提供方或模型');
  await click(page, '[data-history-close]');
  eq(await page.locator('#historyDetail').count(), 0, '英文详情可关闭');
  // 切回中文：动态标签恢复
  await click(page, '#langToggle');
  eq(await text(page, '.navlink[data-go="history"]'), '历史', '切回中文导航恢复');
  await click(page, '.navlink[data-go="workbench-empty"]');
  eq(await text(page, '#optTemplateLabel'), '优化模板：默认通用', '切回中文优化模板标签恢复');
  eq(await text(page, '#iterTemplateLabel'), '迭代模板：默认定向迭代', '切回中文迭代模板标签恢复');
  await page.close();

  // ============ 9. 手机视口：底栏导航、下拉定位、无溢出 ============
  page = await boot(browser, 'workbench-result', { vp: 'phone', viewport: { width: 390, height: 844 } });
  eq(await page.locator('.bottomnav').evaluate(el => getComputedStyle(el).display), 'flex', '手机底部导航显示');
  await click(page, '#optTemplateBtn');
  eq(await ddHidden(page), false, '手机优化模板下拉打开');
  const dg = await page.evaluate(() => {
    const dd = document.querySelector('#tplDropdown').getBoundingClientRect();
    const fr = document.querySelector('#frame').getBoundingClientRect();
    const tr = document.querySelector('#optTemplateBtn').getBoundingClientRect();
    return { ddL: dd.left, ddR: dd.right, ddT: dd.top, ddW: dd.width, frL: fr.left, frR: fr.right, trB: tr.bottom, vw: innerWidth };
  });
  ok(dg.ddL >= dg.frL - 1 && dg.ddR <= dg.frR + 1, '手机下拉横向不越出 frame: ' + JSON.stringify(dg));
  ok(dg.ddT >= dg.trB - 1, '手机下拉位于触发器下方');
  ok(dg.ddW >= 200, '手机下拉宽度合理: ' + dg.ddW);
  eq((await dropIds(page)).join(','), 'general,academic,weekly', '手机下拉 3 项');
  await page.keyboard.press('Escape');
  let of = await overflow(page);
  ok(of.doc <= of.inner + 1 && of.frame <= of.frameC + 1, '手机结果页无横向溢出: ' + JSON.stringify(of));
  await click(page, '.bottomnav [data-go="templates"]');
  eq(await view(page), 'templates', '手机底栏模板库进入模板页');
  eq(await ctlHidden(page), true, '手机模板页隐藏控制条');
  eq(await page.locator('#templateGrid .tmcard').count(), 9, '手机模板页 9 张卡');
  of = await overflow(page);
  ok(of.doc <= of.inner + 1 && of.frame <= of.frameC + 1, '手机模板页无横向溢出: ' + JSON.stringify(of));
  const grid = await page.evaluate(() => {
    const cards = Array.from(document.querySelectorAll('#templateGrid .tmcard')).map(e => e.getBoundingClientRect());
    const g = document.querySelector('#templateGrid').getBoundingClientRect();
    return { cols: new Set(cards.map(r => Math.round(r.left))).size, firstW: cards[0].width, gridW: g.width, minW: Math.min(...cards.map(r => r.width)) };
  });
  eq(grid.cols, 1, '手机模板库单列');
  ok(grid.firstW > grid.gridW * 0.9, '手机卡片占满列宽: ' + JSON.stringify(grid));
  await click(page, '.bottomnav [data-go="history"]');
  eq(await view(page), 'history', '手机底栏历史进入历史页');
  eq(await ctlHidden(page), true, '手机历史页隐藏控制条');
  eq(await page.locator('.screen-history .histitem').count(), 6, '手机历史页 6 条');
  of = await overflow(page);
  ok(of.doc <= of.inner + 1 && of.frame <= of.frameC + 1, '手机历史页无横向溢出: ' + JSON.stringify(of));
  await click(page, '.screen-history .histcard[data-history-open="dep-upgrade"]');
  eq(await page.locator('#historyDetail').count(), 1, '手机打开历史详情');
  eq(await page.locator('.histlayout.is-open .histcol').evaluate(el => getComputedStyle(el).display), 'none', '手机详情视图隐藏左侧列表');
  of = await overflow(page);
  ok(of.doc <= of.inner + 1 && of.frame <= of.frameC + 1, '手机历史详情无横向溢出: ' + JSON.stringify(of));
  await click(page, '[data-history-close]');
  eq(await page.locator('#historyDetail').count(), 0, '手机关闭详情恢复列表');
  eq(await page.locator('.screen-history .histitem').count(), 6, '手机关闭详情后仍为 6 条');
  await click(page, '.bottomnav [data-go="workbench-empty"]');
  eq(await view(page), 'workbench-result', '手机底栏工作台回到上次工作台视图');
  eq(await ctlHidden(page), false, '手机回到工作台恢复控制条');
  await page.close();

  // ============ 10. 历史记录：数据项、筛选、主从详情、载入、删除与清空 ============
  page = await boot(browser, 'history');
  const historyIds = () => page.locator('.screen-history .histcard').evaluateAll(els => els.map(e => e.dataset.historyOpen));
  eq((await historyIds()).join(','), 'dep-upgrade,billing-requirement,vague-requirement,quarterly-reminder,mock-interview,code-review-role', '历史记录按最新版本时间倒序');
  eq(await page.locator('.screen-history .histtag').allInnerTexts().then(a => a.map(s => s.trim()).join('|')), '默认通用 · 用户提示词|默认通用 · 用户提示词|默认通用 · 用户提示词|周报小秘书 · 用户提示词|默认通用 · 用户提示词|系统角色设定 · 系统提示词', '历史记录模板与类型标签');
  const meta = async id => (await page.locator('.histcard[data-history-open="' + id + '"] .histmeta').innerText()).replace(/\s+/g, ' ').trim();
  has(await meta('dep-upgrade'), 'v2 未评估 · 来源 迭代', '依赖升级：v2、未评估、来源迭代');
  has(await meta('billing-requirement'), 'v2 评估 71 · +24（引用 v1） · 来源 补丁', '计费需求：评估摘要与来源补丁');
  has(await meta('vague-requirement'), 'v1 评估 78 · +20（引用 v1） · 来源 模型生成', '模糊需求：v1 评估与模型生成');
  has(await meta('quarterly-reminder'), 'v2 未评估 · 来源 评估重写', '季度报告：未评估与来源评估重写');
  has(await meta('mock-interview'), 'v1 未评估 · 来源 模型生成', '模拟面试：v1 未评估');
  has(await meta('code-review-role'), 'v1 评估 91 · +31（引用 v1） · 来源 模型生成', '代码审查：评估与模型生成');
  const listAllText = await text(page, '.screen-history .histlist');
  ok(!/deepseek|volc|火山/i.test(listAllText), '历史列表不显示提供方或模型');
  eq((await page.locator('#histRange option').allInnerTexts()).join('|'), '全部时间|今天|昨天|近 7 天', '时间范围选项');
  // 搜索
  await page.locator('#histSearch').fill('依赖');
  eq((await historyIds()).join(','), 'dep-upgrade', '搜索「依赖」只命中依赖升级');
  await page.locator('#histSearch').fill('deepseek');
  eq(await page.locator('.screen-history .histitem').count(), 0, '搜索不存在的模型名无结果');
  eq(await text(page, '.screen-history .histempty .histemptytitle'), '没有匹配的历史记录', '搜索无结果空态');
  await page.locator('#histSearch').fill('zzz');
  eq(await text(page, '.screen-history .histempty .histemptytitle'), '没有匹配的历史记录', '搜索 zzz 无结果');
  await page.locator('#histSearch').fill('');
  eq((await historyIds()).length, 6, '清空搜索恢复 6 条');
  // 时间范围（演示基准日 2026-12-27）
  await page.locator('#histRange').selectOption('today');
  eq((await historyIds()).join(','), 'dep-upgrade,billing-requirement,vague-requirement', '今天 3 条');
  await page.locator('#histRange').selectOption('yesterday');
  eq((await historyIds()).join(','), 'quarterly-reminder,mock-interview', '昨天 2 条');
  await page.locator('#histRange').selectOption('week');
  eq((await historyIds()).length, 6, '近 7 天 6 条');
  await page.locator('#histRange').selectOption('all');
  eq((await historyIds()).length, 6, '全部时间 6 条');

  // 打开未评估的依赖升级记录：原文 + 倒序版本卡 + 迭代说明
  await click(page, '.histcard[data-history-open="dep-upgrade"]');
  eq(await page.locator('.histlayout.is-open').count(), 1, '打开依赖升级进入主从布局');
  eq(await page.locator('.histcard.is-selected').getAttribute('data-history-open'), 'dep-upgrade', '左侧选中态跟随详情');
  eq(await attr(page, '.histcard[data-history-open="dep-upgrade"]', 'aria-pressed'), 'true', '选中卡片 aria-pressed=true');
  const depHead = await text(page, '#historyDetail .histdhead');
  has(depHead, '默认通用', '详情头模板标签');
  has(depHead, '用户提示词', '详情头类型标签');
  has(depHead, '创建于 2026/12/27 22:02:58', '详情头创建时间');
  has(depHead, '未评估', '详情头未评估摘要');
  notHas(depHead, '+', '未评估不显示 Delta');
  eq(await page.locator('#historyDetail [data-history-version]').evaluateAll(els => els.map(e => e.dataset.historyVersion).join(',')), '2,1', '版本卡按 vn→…→v1 倒序');
  const depOrig = await text(page, '#historyDetail .historig .histfulltext');
  has(depOrig, 'Minor  Backwards-compatible features', '原始提示词保留代码围栏内容');
  has(depOrig, '@types/react  ^19.2.0 → ^19.3.4', '原始提示词保留依赖行');
  has(depOrig, '帮我制定一个升级计划', '原始提示词保留完整原文');
  const depV2 = await text(page, '[data-history-version="2"]');
  has(depV2, 'v2', 'v2 版本徽标');
  has(depV2, '迭代', 'v2 来源标签：迭代');
  has(depV2, '2026/12/27 22:03:19', 'v2 版本时间');
  has(depV2, '迭代说明', 'v2 显示迭代说明标签');
  has(depV2, '按 Minor / Major 分批，并补充每一步的验证与回滚做法', 'v2 迭代说明正文');
  has(depV2, '优化后', 'v2 显示优化后标签');
  has(depV2, '批次 A · Minor', 'v2 显示优化结果');
  const depV1 = await text(page, '[data-history-version="1"]');
  has(depV1, '模型生成', 'v1 来源标签：模型生成');
  has(depV1, '2026/12/27 22:03:07', 'v1 版本时间');
  has(depV1, '一、升级范围', 'v1 显示初版结果');
  notHas(depV1, '迭代说明', 'v1 无迭代说明');
  const depDetail = await text(page, '#historyDetail');
  ok(!/deepseek|volc|火山/i.test(depDetail), '历史详情不显示提供方或模型');
  // 详情正文滚动与两列布局几何
  const histGeom = await page.evaluate(() => {
    const col = document.querySelector('.histcol').getBoundingClientRect();
    const det = document.querySelector('#historyDetail').getBoundingClientRect();
    const list = document.querySelector('.histlist').getBoundingClientRect();
    const body = document.querySelector('#historyDetailBody');
    return { colW: col.width, colR: col.right, detL: det.left, detW: det.width, listR: list.right, bodyScroll: body.scrollHeight > body.clientHeight, bodyOverflow: getComputedStyle(body).overflowY };
  });
  ok(histGeom.colW > 280 && histGeom.colW < 340, '桌面左侧列表约 312px: ' + JSON.stringify(histGeom));
  ok(histGeom.detL > histGeom.colR, '详情位于列表右侧');
  ok(histGeom.detW > 500, '桌面详情宽度充足: ' + JSON.stringify(histGeom));
  ok(histGeom.bodyScroll && histGeom.bodyOverflow === 'auto', '详情正文独立滚动');
  // Esc：先关详情，再返回工作台
  await page.keyboard.press('Escape');
  eq(await page.locator('#historyDetail').count(), 0, 'Esc 第一下关闭详情');
  eq(await view(page), 'history', '关闭详情后仍在历史页');
  eq(await page.locator('.histlayout.is-open').count(), 0, '关闭详情恢复单列列表');
  await page.keyboard.press('Escape');
  eq(await view(page), 'workbench-result', 'Esc 第二下离开历史页回到工作台');
  await click(page, '.navlink[data-go="history"]');

  // 打开已评估的计费记录：评估摘要 + 补丁来源；载入 v2 到工作台
  await click(page, '.histcard[data-history-open="billing-requirement"]');
  const billHead = await text(page, '#historyDetail .histdhead');
  has(billHead, '创建于 2026/12/27 14:30:05', '计费记录创建时间');
  has(billHead, '评估 71 · +24（引用 v1）', '计费记录头部评估摘要');
  has(await text(page, '[data-history-version="2"]'), '补丁', '计费 v2 来源标签：补丁');
  has(await text(page, '[data-history-version="1"]'), '模型生成', '计费 v1 来源标签：模型生成');
  has(await text(page, '[data-history-version="1"]'), '评估 71 · +24', '被评估的 v1 版本卡显示评估摘要');
  const billOrig = (await page.locator('#historyDetail .historig .histfulltext').innerText()).trim();
  const billV1 = (await page.locator('[data-history-version="1"] .histfulltext').innerText()).trim();
  const billV2 = (await page.locator('[data-history-version="2"] .histfulltext').innerText()).trim();
  await click(page, '[data-history-version="2"] [data-history-use]');
  eq(await view(page), 'workbench-result', '使用 v2 载入工作台结果视图');
  eq(await text(page, '#toast'), '已载入工作台', '载入工作台 Toast');
  eq((await page.locator('#promptInput').inputValue()).trim(), billOrig, '载入后左栏恢复该记录原始提示词');
  eq((await text(page, '#resultText')).trim(), billV2, '载入后右栏默认显示所点 v2');
  eq(await page.locator('.verchain .vnode').evaluateAll(els => els.map(e => e.dataset.version).join(',')), 'original,v1,v2', '载入后右栏版本链包含 original/v1/v2');
  eq(await page.locator('.verchain .vnode.is-active').getAttribute('data-version'), 'v2', '载入后当前版本定位 v2');
  has(await text(page, '.verchain'), '版本链 · 2 个版本', '载入后版本数正确');
  has(await text(page, '#pane-iteration'), '历史快照 · 只读 · 当前 v2', '载入后脚注标识历史快照');
  await click(page, '.verchain .vnode[data-version="v1"]');
  eq((await text(page, '#resultText')).trim(), billV1, '载入后切换 v1 显示初版结果');
  await click(page, '[data-tab-go="compare"]');
  has(await text(page, '#pane-compare'), '没有对比实测数据', '历史快照对比页为空态');
  await click(page, '[data-tab-go="evaluate"]');
  const histEvalText = await text(page, '#pane-evaluate');
  has(histEvalText, '评估摘要', '已评估历史记录评估页显示摘要');
  has(histEvalText, '71', '评估摘要分数');
  has(histEvalText, '+24', '评估摘要 Delta');
  has(histEvalText, '评估引用 v1', '评估摘要引用版本');
  has(histEvalText, '较原始提示词基线 +24', '评估摘要 Delta 定义');
  has(histEvalText, '历史记录只保留评估摘要', '评估摘要边界说明');
  await click(page, '.navlink[data-go="history"]');
  eq(await page.locator('.histcard.is-selected').getAttribute('data-history-open'), 'billing-requirement', '从工作台回历史仍保留选中记录');
  eq(await page.locator('#historyDetail [data-history-version]').evaluateAll(els => els.map(e => e.dataset.historyVersion).join(',')), '2,1', '回历史仍保留详情');

  // 删除选中的整条记录
  await click(page, '[data-history-delete="billing-requirement"]');
  eq(await text(page, '#toast'), '已删除历史记录', '删除历史记录 Toast');
  eq(await page.locator('#historyDetail').count(), 0, '删除选中记录后关闭详情');
  eq((await historyIds()).length, 5, '删除后列表剩 5 条');
  ok(!(await historyIds()).includes('billing-requirement'), '删除后整条版本链移除');
  has(await text(page, '#histFoot'), '共 5 条', '删除后底部计数更新');

  // 未评估记录在评估页显示空态
  await click(page, '.histcard[data-history-open="dep-upgrade"]');
  await click(page, '[data-history-version="1"] [data-history-use]');
  await click(page, '[data-tab-go="evaluate"]');
  has(await text(page, '#pane-evaluate'), '尚未评估这条历史记录', '未评估历史记录评估页显示空态');
  has(await text(page, '#pane-evaluate'), '该记录没有关联的评估结果。', '未评估空态说明');
  await click(page, '.navlink[data-go="history"]');

  // 清空历史：空态、计数、按钮禁用；刷新恢复初始 6 条
  await click(page, '#histClear');
  eq(await text(page, '#toast'), '已清空历史记录', '清空历史 Toast');
  eq(await page.locator('.screen-history .histitem').count(), 0, '清空后无记录');
  eq(await page.locator('#historyDetail').count(), 0, '清空后关闭详情');
  eq(await text(page, '.screen-history .histempty .histemptytitle'), '暂无历史记录', '清空后显示空态标题');
  has(await text(page, '#histFoot'), '共 0 条', '清空后底部计数为 0');
  eq(await page.locator('#histClear').isDisabled(), true, '清空后清空按钮禁用');
  await page.reload();
  await page.waitForLoadState('load');
  eq(await page.locator('.screen-history .histitem').count(), 6, '刷新后历史恢复初始 6 条');
  await page.close();

  // ============ 11. 窄屏控制条：切换提示词类型时模型选择器不漂移 ============
  const optMinW = { zh: 165, en: 320 };
  const sysOptLabel = { zh: '优化模板：系统角色设定', en: 'Optimization template: System role setup' };
  const controlGeom = p => p.evaluate(() => {
    const cbEl = document.querySelector('#controlbar');
    const cb = cbEl.getBoundingClientRect();
    const padR = parseFloat(getComputedStyle(cbEl).paddingRight) || 0;
    const m = document.querySelector('#controlbar .selectline:last-child').getBoundingClientRect();
    const o = document.querySelector('#optTemplateBtn').getBoundingClientRect();
    return {
      cbH: Math.round(cb.height),
      modelX: Math.round(m.x),
      modelY: Math.round(m.y - cb.top),
      modelW: Math.round(m.width),
      modelH: Math.round(m.height),
      optW: Math.round(o.width),
      rightGap: Math.round((cb.right - padR) - m.right),
      wrapped: m.top > o.bottom - 2
    };
  });
  for (const lang of LANGS) {
    for (let w = 300; w <= 960; w += 10) {
      const p = await boot(browser, 'workbench-empty', { lang, viewport: { width: w, height: 900 } });
      const before = await controlGeom(p);
      await click(p, '[data-prompt-mode="system"]');
      const after = await controlGeom(p);
      eq(await text(p, '#optTemplateLabel'), sysOptLabel[lang], lang + '/' + w + 'px 切到系统提示词后优化模板文案更新');
      await click(p, '[data-prompt-mode="user"]');
      const back = await controlGeom(p);
      eq(JSON.stringify([after, back]), JSON.stringify([before, before]), lang + '/' + w + 'px 切换提示词类型时模型选择器与控制条几何保持固定');
      eq(before.optW >= optMinW[lang], true, lang + '/' + w + 'px 优化模板按钮宽度不小于预留值 ' + optMinW[lang]);
      eq(Math.abs(before.rightGap) <= 2, true, lang + '/' + w + 'px 模型选择器贴齐控制条右侧 (gap=' + before.rightGap + ')');
      await p.close();
    }
    const phone = await boot(browser, 'workbench-empty', { lang, vp: 'phone', viewport: { width: 390, height: 844 } });
    const before = await controlGeom(phone);
    await click(phone, '[data-prompt-mode="system"]');
    const after = await controlGeom(phone);
    eq(JSON.stringify(after), JSON.stringify(before), lang + '/phone 390px 切换提示词类型时模型选择器保持固定');
    eq(Math.abs(before.rightGap) <= 2, true, lang + '/phone 390px 模型选择器贴齐控制条右侧 (gap=' + before.rightGap + ')');
    await phone.close();
  }

  // ============ 12. 动态版本链：生成、迭代、中断续生成、复制新链、补丁与重写 ============
  let dp = await boot(browser, 'workbench-empty');
  await click(dp, '#runBtn');
  eq(await view(dp), 'workbench-running', '首次生成进入运行态');
  eq(await text(dp, '#pane-iteration .runhead strong'), '正在生成 v1 · 已接收 48%', '首次运行标题为 v1');
  await waitView(dp, 'workbench-result');
  eq(await text(dp, '#toast'), '已生成 v1 · 模型生成', '首次生成完成 Toast');
  eq((await verNodes(dp)).join(','), 'original,v1*', '首次生成版本链 original/v1');
  has(await text(dp, '.verchain'), '版本链 · 1 个版本 · 还可追加 5 个', '首次生成动态版本计数');
  has(await text(dp, '.verchain'), '来源 · 模型生成', '首次生成来源标签');
  has(await text(dp, '#resultText'), '【输出结构】', '首次生成正文为演示 v1');

  await dp.locator('#iterInput').fill('补充可测试的验收标准');
  await click(dp, '[data-action="iterate"]');
  eq(await view(dp), 'workbench-running', '迭代进入运行态');
  eq(await text(dp, '#pane-iteration .runhead strong'), '正在生成 v2 · 已接收 48%', '迭代运行标题为 v2');
  await waitView(dp, 'workbench-result');
  eq(await text(dp, '#toast'), '已生成 v2 · 迭代', '迭代完成 Toast');
  eq((await verNodes(dp)).join(','), 'original,v1,v2*', '迭代后版本链 original/v1/v2');
  has(await text(dp, '.verchain'), '版本链 · 2 个版本 · 还可追加 4 个', '迭代后动态版本计数');
  has(await text(dp, '.verchain'), '来源 · 迭代', '迭代版本来源标签');
  const v2Body = await text(dp, '#resultText');
  has(v2Body, '【第 2 版迭代】', '迭代正文包含 v2 区块');
  has(v2Body, '补充可测试的验收标准', '迭代正文保留本轮迭代意见');
  has(v2Body, '【输出结构】', '迭代正文保留 v1 结构');

  await dp.locator('#iterInput').fill('精简措辞，保留约束');
  await click(dp, '[data-action="iterate"]');
  eq(await text(dp, '#pane-iteration .runhead strong'), '正在生成 v3 · 已接收 48%', '第三次运行标题为 v3');
  await click(dp, '[data-action="stop-run"]');
  eq(await view(dp), 'workbench-interrupted', '停止生成进入中断态');
  eq((await verNodes(dp)).join(','), 'original,v1,v2,v3*', '中断仍占用 v3 版本号');
  const stopWarn = await text(dp, '#pane-iteration .banner-warn');
  has(stopWarn, '已停止生成 · 已保留 62% 内容', '中断横幅保留比例');
  has(stopWarn, '已落盘为 v3（占 1 个版本号）', '中断横幅标明落盘版本');
  has(stopWarn, '继续生成', '中断横幅提供继续生成');
  eq(await attr(dp, '#resultText', 'aria-readonly'), 'true', '中断的部分内容只读');
  has(await text(dp, '#resultText'), '……', '中断正文带截断标记');
  await click(dp, '.navlink[data-go="history"]');
  eq(await view(dp), 'history', '中断后可进入历史页');
  eq(await dp.locator('.screen-history .histitem').count(), 7, '中断版本同步进入历史');
  const stoppedCard = await text(dp, '.screen-history .histitem:first-child');
  has(stoppedCard, 'v3', '历史首卡显示中断版本 v3');
  has(stoppedCard, '未评估 · 来源 迭代', '历史首卡显示迭代来源与未评估');
  await click(dp, '.navlink[data-go="workbench-empty"]');
  eq(await view(dp), 'workbench-interrupted', '离开历史后恢复工作台中断态');
  await click(dp, '[data-action="resume-run"]');
  eq(await view(dp), 'workbench-running', '继续生成回到运行态');
  eq(await text(dp, '#pane-iteration .runhead strong'), '正在生成 v3 · 已接收 48%', '继续生成沿用 v3 版本号');
  await waitView(dp, 'workbench-result');
  eq(await text(dp, '#toast'), '已生成 v3 · 迭代', '续生成完成 Toast');
  eq((await verNodes(dp)).join(','), 'original,v1,v2,v3*', '续生成版本链 original/v1/v2/v3');
  eq(await dp.locator('#pane-iteration .banner-warn').count(), 0, '续生成后中断横幅消失');
  const v3Body = await text(dp, '#resultText');
  has(v3Body, '【第 3 版迭代】', '续生成正文包含 v3 区块');
  has(v3Body, '精简措辞，保留约束', '续生成正文包含本轮意见');
  has(v3Body, '补充可测试的验收标准', '续生成保留 v2 意见');
  await click(dp, '.verchain .vnode[data-version="v2"]');
  eq(await text(dp, '#resultText'), v2Body, 'v3 生成后 v2 快照保持不变');
  await click(dp, '.verchain .vnode[data-version="v3"]');
  eq(await text(dp, '#resultText'), v3Body, '切回 v3 显示续生成正文');

  await click(dp, '#pane-iteration .btn-copy-chain');
  eq(await view(dp), 'workbench-result', '复制新链后停留在结果页');
  eq(await text(dp, '#toast'), '已复制 v3 为新链 v1 · 还可追加 5 个版本至 v6', '复制新链 Toast');
  eq((await verNodes(dp)).join(','), 'original,v1*', '复制新链只有 original/v1');
  const copiedChain = await text(dp, '.verchain');
  has(copiedChain, 'v1 · 复制', '新链 v1 标识为复制');
  has(copiedChain, '来源 · 复制自原链 v3', '新链 v1 记录来源版本');
  has(copiedChain, '版本链 · 1 个版本 · 还可追加 5 个', '新链重置版本计数');
  eq(await text(dp, '#resultText'), v3Body, '新链 v1 正文等于原链 v3');
  await click(dp, '.navlink[data-go="history"]');
  eq(await dp.locator('.screen-history .histitem').count(), 8, '复制新链同步追加历史');
  has(await text(dp, '.screen-history .histitem:first-child'), '未评估 · 来源 复制自原链 v3', '历史首卡显示复制来源');
  await click(dp, '.navlink[data-go="workbench-empty"]');
  eq(await view(dp), 'workbench-result', '从历史返回复制后的结果页');

  await click(dp, '[data-tab-go="evaluate"]');
  eq(await view(dp), 'evaluate', '新链进入评估页');
  has(await text(dp, '#pane-evaluate .ppfoot'), '将新建 v2', '新链应用补丁目标为 v2');
  await click(dp, '[data-action="toggle-preview"]');
  has(await text(dp, '#pane-evaluate .prevcap'), '预览：v1 → v2', '补丁预览标注 v1 → v2');
  await click(dp, '[data-action="apply-patches"]');
  eq(await view(dp), 'workbench-result', '应用补丁后返回结果页');
  eq(await text(dp, '#toast'), '已生成 v2 · 补丁', '应用补丁 Toast');
  eq((await verNodes(dp)).join(','), 'original,v1,v2*', '补丁生成 v2');
  has(await text(dp, '.verchain'), 'v2 · 补丁', '补丁版本节点标签');
  has(await text(dp, '.verchain'), '来源 · 补丁', '补丁版本来源标签');
  await click(dp, '[data-tab-go="evaluate"]');
  has(await text(dp, '#pane-evaluate .ppfoot'), '将新建 v3', '补丁后再次评估目标为 v3');
  await click(dp, '[data-action="rewrite"]');
  eq(await view(dp), 'workbench-result', '评估重写后返回结果页');
  eq(await text(dp, '#toast'), '已生成 v3 · 评估重写', '评估重写 Toast');
  eq((await verNodes(dp)).join(','), 'original,v1,v2,v3*', '评估重写生成 v3');
  has(await text(dp, '.verchain'), 'v3 · 重写', '重写版本节点标签');
  has(await text(dp, '.verchain'), '来源 · 评估重写', '重写版本来源标签');
  has(await text(dp, '#resultText'), '【评估重写 · v3】', '重写正文标记 v3');
  await dp.close();

  // ============ 13. 单链上限 v6：禁用续写、保留复制入口、复制后可继续 ============
  dp = await boot(browser, 'workbench-limit');
  eq(await view(dp), 'workbench-limit', '上限示例默认呈现结果页上限态');
  eq((await verNodes(dp)).join(','), 'original,v1,v2,v3,v4,v5,v6*', '上限示例定位到 v6');
  const limitText = await text(dp, '#chainLimit');
  has(limitText, '已达单链上限 v6', '上限提示标题');
  has(limitText, '复制任一版本为新链后可继续', '上限提示给出复制路径');
  has(limitText, '复制 v6 为新链', '上限提示提供 v6 复制按钮');
  eq(await dp.locator('#pane-iteration [data-action="iterate"]').isDisabled(), true, '达到上限禁用继续优化');
  eq(await dp.locator('#iterInput').isDisabled(), true, '达到上限禁用迭代意见输入');
  eq(await dp.locator('#pane-iteration .btn-copy-chain').isDisabled(), false, '达到上限仍可复制新链');
  eq(await text(dp, '#pane-iteration .btn-copy-chain'), '复制 v6 为新链', '达到上限复制按钮标注 v6');
  await click(dp, '[data-tab-go="evaluate"]');
  eq(await view(dp), 'evaluate', '上限态可进入评估页');
  has(await text(dp, '#pane-evaluate'), '已达单链上限 v6', '评估页显示上限提示');
  eq(await dp.locator('#pane-evaluate [data-action="apply-patches"]').isDisabled(), true, '达到上限禁用应用补丁');
  eq(await dp.locator('#pane-evaluate [data-action="rewrite"]').isDisabled(), true, '达到上限禁用评估重写');
  await click(dp, '[data-tab-go="compare"]');
  eq(await view(dp), 'compare', '上限态可进入对比页');
  has(await text(dp, '#pane-compare'), '已达单链上限 v6', '对比页显示上限提示');
  const cmpDisabled = sel => dp.locator(sel).evaluateAll(els => els.length > 0 && els.every(e => e.disabled));
  eq(await cmpDisabled('#pane-compare [data-action="bring-defect"]'), true, '达到上限禁用全部带入迭代按钮');
  eq(await cmpDisabled('#pane-compare [data-action="bring-all"]'), true, '达到上限禁用全部带入按钮');
  await click(dp, '[data-tab-go="iteration"]');
  eq(await view(dp), 'workbench-result', '上限态返回迭代结果页');
  await click(dp, '#pane-iteration .btn-copy-chain');
  eq(await view(dp), 'workbench-result', '上限态复制后停留在结果页');
  eq(await text(dp, '#toast'), '已复制 v6 为新链 v1 · 还可追加 5 个版本至 v6', '上限态复制 Toast');
  eq((await verNodes(dp)).join(','), 'original,v1*', '上限态复制后版本链重置');
  has(await text(dp, '.verchain'), '来源 · 复制自原链 v6', '上限态新链来源为 v6');
  await dp.locator('#iterInput').fill('继续优化新链');
  await click(dp, '[data-action="iterate"]');
  eq(await view(dp), 'workbench-running', '新链恢复迭代能力');
  eq(await text(dp, '#pane-iteration .runhead strong'), '正在生成 v2 · 已接收 48%', '新链从 v2 继续编号');
  await waitView(dp, 'workbench-result');
  eq(await text(dp, '#toast'), '已生成 v2 · 迭代', '新链继续迭代 Toast');
  eq((await verNodes(dp)).join(','), 'original,v1,v2*', '新链生成 original/v1/v2');
  has(await text(dp, '#resultText'), '【第 2 版迭代】', '新链 v2 正文含迭代区块');
  has(await text(dp, '#resultText'), '继续优化新链', '新链 v2 正文含本轮意见');
  await dp.close();

  // ============ 14. 首次生成中断、续生成与历史只读复制 ============
  const sp = await boot(browser, 'workbench-empty');
  await click(sp, '#runBtn');
  eq(await text(sp, '#pane-iteration .runhead strong'), '正在生成 v1 · 已接收 48%', '首次运行标题为 v1 后再中断');
  await click(sp, '[data-action="stop-run"]');
  eq(await view(sp), 'workbench-interrupted', '首次生成可停止进入中断态');
  eq((await verNodes(sp)).join(','), 'original,v1*', '首次生成中断保留 v1');
  has(await text(sp, '#pane-iteration .banner-warn'), '已落盘为 v1（占 1 个版本号）', '首次中断落盘为 v1');
  eq(await attr(sp, '#resultText', 'aria-readonly'), 'true', '首次中断正文只读');
  await click(sp, '[data-action="resume-run"]');
  eq(await view(sp), 'workbench-running', '首次中断可继续生成');
  eq(await text(sp, '#pane-iteration .runhead strong'), '正在生成 v1 · 已接收 48%', '续生成沿用 v1');
  await waitView(sp, 'workbench-result');
  eq(await text(sp, '#toast'), '已生成 v1 · 模型生成', '首次续生成完成 Toast');
  eq((await verNodes(sp)).join(','), 'original,v1*', '首次续生成完成仍为 original/v1');
  eq(await sp.locator('#pane-iteration .banner-warn').count(), 0, '首次续生成后横幅消失');
  has(await text(sp, '#resultText'), '【约束】', '首次续生成恢复完整正文');
  await sp.close();

  const hp = await boot(browser, 'history');
  await click(hp, '.histcard[data-history-open="dep-upgrade"]');
  eq(await hp.locator('.histlayout.is-open').count(), 1, '历史只读复制前已打开依赖升级详情');
  await click(hp, '[data-history-copy="dep-upgrade"][data-copy-version="2"]');
  eq(await view(hp), 'workbench-result', '历史版本复制后进入工作台结果页');
  eq(await text(hp, '#toast'), '已复制 v2 为新链 v1 · 还可追加 5 个版本至 v6', '历史版本复制 Toast');
  eq((await verNodes(hp)).join(','), 'original,v1*', '历史复制得到新链 original/v1');
  const histCopyChain = await text(hp, '.verchain');
  has(histCopyChain, 'v1 · 复制', '历史复制的新链 v1 标识为复制');
  has(histCopyChain, '来源 · 复制自原链 v2', '历史复制记录来源为 v2');
  const copiedPrompt = await hp.locator('#promptInput').inputValue();
  has(copiedPrompt, '我想要升级依赖，具体是：', '历史复制恢复左栏原始提示词');
  has(copiedPrompt, 'Backwards-compatible features', '历史复制保留原文代码围栏内容');
  has(copiedPrompt, '帮我制定一个升级计划', '历史复制保留原文需求结尾');
  const histCopyBody = await text(hp, '#resultText');
  has(histCopyBody, '# 依赖升级计划（分两批实施）', '历史复制正文为依赖 v2 标题');
  has(histCopyBody, '批次 A · Minor', '历史复制正文保留依赖 v2 内容');
  await click(hp, '.navlink[data-go="history"]');
  eq(await hp.locator('.screen-history .histitem').count(), 7, '历史复制追加动态链到历史');
  has(await text(hp, '.screen-history .histitem:first-child'), '未评估 · 来源 复制自原链 v2', '历史复制首卡记录来源');
  eq(await hp.locator('.histcard[data-history-open="dep-upgrade"]').count(), 1, '历史复制不改动原始只读记录');
  await hp.close();

  // ============ 15. 动态文案英文态：上限与复制 ============
  const ep = await boot(browser, 'workbench-limit', { lang: 'en' });
  has(await text(ep, '#chainLimit'), 'v6 limit reached', '英文上限提示');
  eq(await text(ep, '#pane-iteration .btn-copy-chain'), 'Copy v6 to new chain', '英文上限复制按钮');
  await click(ep, '#pane-iteration .btn-copy-chain');
  eq(await text(ep, '#toast'), 'Copied v6 as new chain v1 · 5 more versions available up to v6', '英文复制 Toast');
  eq((await verNodes(ep)).join(','), 'original,v1*', '英文复制后版本链重置');
  has(await text(ep, '.verchain'), 'v1 · Copy', '英文新链 v1 复制标签');
  has(await text(ep, '.verchain'), 'Copied from original chain v6', '英文新链来源');
  eq(await ep.locator('#iterInput').isDisabled(), false, '英文新链恢复迭代输入');
  await ep.close();

  // ============ 16. 批次 A 回归：首载胶囊、历史复制样式、空链防护、运行态恢复 ============
  const apEmpty = await boot(browser, 'workbench-empty');
  eq(await apEmpty.locator('#sampleRow .pill').count(), 3, '默认中文首载左栏显示 3 个示例胶囊');
  await apEmpty.keyboard.press('3');
  eq(await view(apEmpty), 'compare', '空态按 3 进入对比页');
  await click(apEmpty, '[data-action="bring-defect"]');
  eq(await view(apEmpty), 'workbench-result', '空链对比页点带入迭代不崩溃');
  await apEmpty.close();

  const apHist = await boot(browser, 'history');
  await click(apHist, '[data-history-open="dep-upgrade"]');
  const histActsAlign = await apHist.evaluate(() => {
    const acts = document.querySelector('.histvacts');
    const head = acts && acts.closest('.histvhead');
    const btn = document.querySelector('.histcopy');
    const cs = btn && getComputedStyle(btn);
    return {
      actsRightGap: acts && head ? Math.round(head.getBoundingClientRect().right - acts.getBoundingClientRect().right) : 999,
      copyBg: cs ? cs.backgroundColor : '',
      copyRadius: cs ? cs.borderRadius : ''
    };
  });
  eq(Math.abs(histActsAlign.actsRightGap) <= 2, true, '历史版本卡操作组右对齐');
  eq(histActsAlign.copyRadius, '6px', '历史复制按钮已应用圆角样式');
  await apHist.close();

  const apErr = await boot(browser, 'error');
  await click(apErr, '[data-action="retry-run"]');
  eq(await view(apErr), 'workbench-running', '错误态点重试进入运行态');
  await apErr.waitForTimeout(850);
  eq(await view(apErr), 'workbench-result', '错误态重试后可自动完成到结果态');
  await apErr.close();

  const apRun = await boot(browser, 'workbench-empty');
  await click(apRun, '#runBtn');
  eq(await view(apRun), 'workbench-running', '启动运行态');
  await click(apRun, '.navlink[data-go="history"]');
  eq(await view(apRun), 'history', '运行中切到历史页');
  await click(apRun, '.navlink[data-go="workbench-empty"]');
  eq(await view(apRun), 'workbench-empty', '运行中切离再返回工作台不卡死在运行态');
  await apRun.close();

  // ============ 17. 批次 B 回归：无障碍、单一主按钮、版本链与模板删除联动 ============
  const bpA11y = await boot(browser, 'history');
  await bpA11y.locator('#histSearch').focus();
  const histOutline = await bpA11y.locator('#histSearch').evaluate(el => getComputedStyle(el).outlineStyle);
  eq(histOutline !== 'none', true, '历史搜索框聚焦保留焦点环');
  await bpA11y.close();

  const bpTab = await boot(browser, 'workbench-result');
  await bpTab.locator('#tab-iteration').focus();
  await bpTab.keyboard.press('ArrowRight');
  eq(await view(bpTab), 'evaluate', 'Tab 页签 ArrowRight 切换到评估');
  eq(await bpTab.evaluate(() => document.activeElement && document.activeElement.id), 'tab-evaluate', 'Tab 页签 ArrowRight 同步移动焦点');
  await click(bpTab, '[data-action="clear-input"]');
  eq(await bpTab.locator('#promptInput').inputValue(), '', '底部清空清除输入内容');
  eq(await view(bpTab), 'evaluate', '底部清空不改变当前场景');
  await bpTab.close();

  const bpCap = await boot(browser, 'workbench-limit');
  eq(await bpCap.locator('#pane-iteration .btn-primary').count(), 1, 'v6 上限态 Tab 1 仅保留 1 个主按钮');
  await bpCap.locator('#tab-compare').click();
  eq(await bpCap.locator('#pane-compare .btn-primary').count(), 1, 'v6 上限态 Tab 3 仅保留 1 个主按钮');
  await bpCap.close();

  const bpInt = await boot(browser, 'workbench-interrupted');
  eq(await bpInt.locator('.verchain .histaborted').count(), 1, '中断版本显示已中断徽标');
  await click(bpInt, '#pane-iteration .btn-copy-chain');
  eq(await bpInt.locator('.verchain .histaborted').count(), 0, '复制中断版得到的新链 v1 不继承中断态');
  await bpInt.close();

  const bpMicro = await boot(browser, 'workbench-result');
  await click(bpMicro, '[data-version="v2"]');
  eq(await bpMicro.locator('#resultText').getAttribute('contenteditable'), 'true', '动态版本 v2 允许就地微调');
  await bpMicro.locator('#resultText').evaluate(el => { el.innerText = el.innerText + '\nMICRO_EDIT_MARKER'; el.dispatchEvent(new Event('input', { bubbles: true })); });
  eq(await bpMicro.locator('#editBanner').isHidden(), false, '编辑 v2 显示微调提示条');
  await click(bpMicro, '#pane-iteration .btn-copy-chain');
  has(await text(bpMicro, '#resultText'), 'MICRO_EDIT_MARKER', '复制新链保留 v2 手工微调内容');
  await bpMicro.close();

  const bpUndo = await boot(browser, 'workbench-result');
  await click(bpUndo, '[data-version="v2"]');
  await bpUndo.locator('#resultText').evaluate(el => { el.innerText = el.innerText + '\nUNDO_V2_MARKER'; el.dispatchEvent(new Event('input', { bubbles: true })); el.blur(); });
  await bpUndo.keyboard.press('Control+z');
  notHas(await text(bpUndo, '#resultText'), 'UNDO_V2_MARKER', 'v2 微调后 Ctrl+Z 撤销恢复原文');
  await bpUndo.close();

  const bpSync = await boot(browser, 'workbench-result');
  await click(bpSync, '[data-action="iterate"]');
  await bpSync.waitForTimeout(850);
  await click(bpSync, '.navlink[data-go="history"]');
  eq(await bpSync.locator('.screen-history .histitem').count(), 7, '预设结果页继续优化同步新增历史记录');
  await bpSync.close();

  const bpTpl = await boot(browser, 'templates');
  await click(bpTpl, '[data-action="delete-template"][data-template="weekly"]');
  await click(bpTpl, '.navlink[data-go="history"]');
  const qrCard = await text(bpTpl, '.histcard[data-history-open="quarterly-reminder"]');
  has(qrCard, '周报小秘书', '删除自定义模板后历史记录不泄露裸英文 ID');
  await click(bpTpl, '.histcard[data-history-open="quarterly-reminder"]');
  await click(bpTpl, '[data-history-use="quarterly-reminder"][data-use-version="1"]');
  eq(await text(bpTpl, '#optTemplateLabel'), '优化模板：默认通用', '历史载入已删模板时回退默认槽位');
  await bpTpl.selectOption('#viewSelect', 'templates');
  eq(await bpTpl.locator('#templateGrid .tmcard').count(), 9, '切换场景重置后恢复初始 9 张模板');
  await bpTpl.close();

  // ============ 18. 批次 C 回归：ARIA 焦点管理、动态版本文案与术语统一 ============
  const cp = await boot(browser, 'workbench-result');
  eq(await attr(cp, '#optTemplateBtn', 'aria-expanded'), 'false', '下拉初始 aria-expanded=false');
  await click(cp, '#optTemplateBtn');
  eq(await attr(cp, '#optTemplateBtn', 'aria-expanded'), 'true', '下拉打开 aria-expanded=true');
  await cp.keyboard.press('Escape');
  eq(await attr(cp, '#optTemplateBtn', 'aria-expanded'), 'false', '下拉关闭恢复 aria-expanded=false');
  eq(await cp.evaluate(() => document.activeElement && document.activeElement.id), 'optTemplateBtn', 'Esc 关闭下拉焦点归还触发器');
  await cp.close();

  const cpEn = await boot(browser, 'templates', { lang: 'en' });
  has(await text(cpEn, '.navlink[data-go="templates"]'), 'Template library', '英文模板库导航对齐 GLOSSARY');
  await cpEn.close();

  const cpLim = await boot(browser, 'workbench-limit');
  await cpLim.locator('#tab-compare').click();
  has(await text(cpLim, '#pane-compare .cmpcard.win .cmptag'), '当前 v6 ✓', 'v6 上限态对比页标签显示当前 v6');
  await cpLim.close();

  const cpEmpty = await boot(browser, 'workbench-empty');
  await click(cpEmpty, '#evalOnlyBtn');
  await click(cpEmpty, '[data-action="toggle-preview"]');
  has(await text(cpEmpty, '#pane-evaluate .prevcap'), '预览：原文 → v1', '空态仅评估补丁预览基准为原文');
  await cpEmpty.close();

  } finally {
    await browser.close();
  }
  console.log('checks=' + checks + ' failures=' + failures.length + ' errors=' + errors.length + ' external=' + external.length);
  if (failures.length) { console.log('--- FAILURES ---'); failures.forEach(f => console.log('FAIL ' + f)); }
  if (errors.length) { console.log('--- ERRORS ---'); errors.forEach(e => console.log('ERR ' + e)); }
  if (external.length) { console.log('--- EXTERNAL ---'); external.forEach(e => console.log('EXT ' + e)); }
  process.exit(failures.length || errors.length || external.length ? 1 : 0);
})().catch(e => { console.error('SCRIPT_ERROR', e); process.exit(2); });
