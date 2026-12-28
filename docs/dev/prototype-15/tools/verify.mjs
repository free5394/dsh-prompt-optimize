#!/usr/bin/env node
// 原型浏览器门禁：228 组合矩阵 + 交互/双语/响应式断言（使用开发依赖 playwright-core，需本机 Chromium/Chrome）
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

const SCENES = ['workbench-empty', 'workbench-result', 'workbench-running', 'workbench-interrupted', 'workbench-micro', 'evaluate', 'evaluate-stale', 'evaluate-partial', 'compare', 'history', 'templates', 'confirm-overwrite', 'confirm-refill', 'diff', 'shortcuts', 'boundary', 'error', 'patch-preview', 'compare-override'];
const VIEWPORTS = { desktop: { width: 1440, height: 1000 }, narrow: { width: 960, height: 900 }, phone: { width: 390, height: 844 } };
const THEMES = ['light', 'dark'];
const LANGS = ['zh', 'en'];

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
            ({ scene, lang }) => {
              const frame = document.querySelector('#frame');
              const fr = frame.getBoundingClientRect();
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
                const cjk = /[\u3400-\u9fff]/;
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


let checks = 0, failures = [], errors = [], external = [];
function ok(cond, msg) { checks++; if (!cond) failures.push(msg); }
function eq(actual, expected, msg) { checks++; if (actual !== expected) failures.push(msg + ' | got=' + JSON.stringify(actual) + ' expected=' + JSON.stringify(expected)); }
function has(text, sub, msg) { checks++; if (String(text).indexOf(sub) === -1) failures.push(msg + ' | missing=' + sub + ' in ' + JSON.stringify(String(text).slice(0, 260))); }
function notHas(text, sub, msg) { checks++; if (String(text).indexOf(sub) !== -1) failures.push(msg + ' | unexpected=' + sub); }
const CJK = /[\u4e00-\u9fff]/;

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
  eq(await page.locator('.screen-history .histitem').count(), 5, '历史页 5 条示例记录');
  eq(await page.locator('.screen-history .histtools input').count(), 1, '历史页搜索框');
  eq(await page.locator('.screen-history .histtools select').count(), 1, '历史页时间范围');
  has(await text(page, '.screen-history'), '共 12 条 · 上限 100 条 · 隐私模式下不落盘', '历史页底部说明');
  await click(page, '.screen-history .histitem [data-toast="已打开历史记录"]');
  eq(await text(page, '#toast'), '已打开历史记录', '历史页打开记录 Toast');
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
  eq(await page.locator('.screen-history .histitem').count(), 5, '手机历史页 5 条');
  of = await overflow(page);
  ok(of.doc <= of.inner + 1 && of.frame <= of.frameC + 1, '手机历史页无横向溢出: ' + JSON.stringify(of));
  await click(page, '.bottomnav [data-go="workbench-empty"]');
  eq(await view(page), 'workbench-result', '手机底栏工作台回到上次工作台视图');
  eq(await ctlHidden(page), false, '手机回到工作台恢复控制条');
  await page.close();

  await browser.close();
  console.log('checks=' + checks + ' failures=' + failures.length + ' errors=' + errors.length + ' external=' + external.length);
  if (failures.length) { console.log('--- FAILURES ---'); failures.forEach(f => console.log('FAIL ' + f)); }
  if (errors.length) { console.log('--- ERRORS ---'); errors.forEach(e => console.log('ERR ' + e)); }
  if (external.length) { console.log('--- EXTERNAL ---'); external.forEach(e => console.log('EXT ' + e)); }
  process.exit(failures.length || errors.length || external.length ? 1 : 0);
})().catch(e => { console.error('SCRIPT_ERROR', e); process.exit(2); });
