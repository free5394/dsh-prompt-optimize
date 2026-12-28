(function () {
  'use strict';

  var DEMO = {
    zh: {
      original: '把下面这段产品需求整理成给研发的任务：用户可以导出账单，支持按月份筛选，还要能搜索。',
      outputMarker: '【输出结构】',
      v1: '你是一名资深产品经理。请把下面的产品需求整理成可直接交给研发的任务说明。\n\n【背景】\n用户在账单中心查找历史账单的成本很高。\n\n【需求】\n1. 用户可以在账单中心导出账单。\n2. 支持按月份筛选。\n3. 支持按关键词搜索。\n\n【输出结构】\n1. 目标（一句话）\n2. 用户故事（As a …, I want …, so that …）\n3. 验收标准（编号、可测试）\n4. 不在范围内\n5. 待确认问题（最多 3 个）\n\n【约束】\n不编造数据；缺失信息请标为「假设」。',
      editTarget: '请把下面的产品需求整理成可直接交给研发的任务说明。',
      editInsert: '（语气保持正式、简洁）',
      patches: [
        { id: 'acceptance', title: '补上可测试的验收标准', desc: '为三条需求各加一条 Given / When / Then 验收句。', block: '【验收标准】\n1. Given 用户在账单中心，When 选择月份并点击导出，Then 30 秒内下载 CSV 文件。\n2. Given 用户已打开账单中心，When 选择月份筛选，Then 只显示该月账单。\n3. Given 用户输入关键词，When 执行搜索，Then 结果只包含匹配账单。' },
        { id: 'edges', title: '补充边界条件与待确认问题', desc: '写明导出格式、权限、空结果，以及最多 3 个待确认问题。', block: '【边界与待确认】\n- 导出格式默认为 CSV，编码 UTF-8；空结果也导出表头。\n- 仅账单所有者可导出；无权限时提示并记录审计。\n- 待确认：导出上限、是否支持 ZIP、搜索是否区分大小写。' }
      ],
      labels: ['把一句模糊需求改清楚', '把产品需求整理成研发任务', '让 AI 扮演面试官'],
      samples: [
        '帮我把这个需求写清楚一点，我想让开发能直接照着做。',
        '把下面这段产品需求整理成给研发的任务：用户可以导出账单，支持按月份筛选，还要能搜索。',
        '请扮演一位资深面试官，针对我的简历逐题追问，并给出改进建议。'
      ],
      compareInput: '把下面这段产品需求整理成给研发的任务：用户可以导出账单，支持按月份筛选，还要能搜索。',
      compareOriginal: '好的，可以整理成任务：1）导出账单 2）月份筛选 3）搜索。请研发评估。',
      compareOriginalAfter: '可以。需求包括导出账单、按月筛选和关键词搜索，请研发评估工作量。',
      compareCurrentAfter: '你是一名资深产品经理。请把下面的产品需求整理成可直接交给研发的任务说明（本次实测输出）。\n\n【背景】\n用户在账单中心查找历史账单的成本很高。\n\n【需求】\n1. 用户可以在账单中心导出账单。\n2. 支持按月份筛选。\n3. 支持按关键词搜索。\n\n【输出结构】\n1. 目标（一句话）\n2. 用户故事（As a …, I want …, so that …）\n3. 验收标准（编号、可测试）\n4. 不在范围内\n5. 待确认问题（最多 3 个）\n\n【约束】\n不编造数据；缺失信息请标为「假设」。',
      defects: ['输出缺少可测试的验收标准', '简洁度 3/5 偏低，句子偏长']
    },
    en: {
      original: 'Turn this product need into a task brief for engineers: users can export their bills, filter by month, and search.',
      outputMarker: '[Output structure]',
      v1: 'You are a senior product manager. Turn the product need below into a task brief engineers can act on directly.\n\n[Context]\nFinding past bills in the billing center is costly for users.\n\n[Needs]\n1. Users can export bills from the billing center.\n2. Support filtering by month.\n3. Support keyword search.\n\n[Output structure]\n1. Goal (one sentence)\n2. User stories (As a …, I want …, so that …)\n3. Acceptance criteria (numbered, testable)\n4. Out of scope\n5. Open questions (at most 3)\n\n[Constraints]\nDo not invent data; mark missing information as “assumption”.',
      editTarget: 'Turn the product need below into a task brief engineers can act on directly.',
      editInsert: ' (keep the tone formal and concise)',
      patches: [
        { id: 'acceptance', title: 'Add testable acceptance criteria', desc: 'Add one Given / When / Then sentence for each of the three needs.', block: '[Acceptance criteria]\n1. Given the user is in the billing center, When they pick a month and click export, Then a CSV file downloads within 30 seconds.\n2. Given the user has opened the billing center, When they filter by month, Then only that month’s bills are shown.\n3. Given the user enters a keyword, When they search, Then only matching bills are returned.' },
        { id: 'edges', title: 'Add edge cases and open questions', desc: 'Cover export format, permissions, empty results, and at most three open questions.', block: '[Edge cases & open questions]\n- Export defaults to CSV in UTF-8; an empty result still exports the header row.\n- Only the bill owner can export; show a notice and write an audit entry otherwise.\n- Open questions: export limit, ZIP support, case sensitivity of search.' }
      ],
      labels: ['Sharpen a vague request', 'Turn a product need into an engineering brief', 'Let AI interview you'],
      samples: [
        'Make this request clearer so the team can act on it directly.',
        'Turn this product need into a task brief for engineers: users can export their bills, filter by month, and search.',
        'Act as a senior interviewer and question me on my resume, then suggest improvements.'
      ],
      compareInput: 'Turn this product need into a task brief for engineers: users can export their bills, filter by month, and search.',
      compareOriginal: 'Sure, this can be a task: 1) export bills 2) filter by month 3) search. Please have engineering estimate it.',
      compareOriginalAfter: 'Sure. The needs are bill export, filtering by month, and keyword search. Please have engineering estimate the effort.',
      compareCurrentAfter: 'You are a senior product manager. Turn the product need below into a task brief engineers can act on directly (this live run).\n\n[Context]\nFinding past bills in the billing center is costly for users.\n\n[Needs]\n1. Users can export bills from the billing center.\n2. Support filtering by month.\n3. Support keyword search.\n\n[Output structure]\n1. Goal (one sentence)\n2. User stories (As a …, I want …, so that …)\n3. Acceptance criteria (numbered, testable)\n4. Out of scope\n5. Open questions (at most 3)\n\n[Constraints]\nDo not invent data; mark missing information as “assumption”.',
      defects: ['Output lacks testable acceptance criteria', 'Conciseness 3/5 is low; sentences run long']
    }
  };

  var UI = {
    zh: {
      tabs: ['优化与迭代', '评估报告', '对比实测'],
      emptyTitle: '右边还空着。',
      emptySub: '在左侧写一句想改的话，点「开始优化」。或先点一个零 Token 示例，看看这间工坊的样子。',
      sampleCapLeft: '零 Token 一键示例',
      sampleCapRight: '零 Token 一键示例 · 不消耗 Token',
      emptyFoot: '提示：按 Ctrl+Enter 可直接开始优化',
      sourceModel: '来源 · 模型生成', sourcePatch: '来源 · 补丁', sourceRewrite: '来源 · 评估重写',
      nodeOriginal: '原文', nodeV1: 'v1 · 优化', nodeV2: 'v2 · 补丁', versionCount: '版本链 · 2 个版本',
      copy: '复制', diff: 'Diff',
      thinkSummary: '思考过程 · 1,028 字 · 已折叠（流式时展开，不混入正文）',
      thinkBody: '原句只有意图，没有角色、受众和验收标准。先补角色与输出结构，再把三条需求拆成可测试的验收标准；对缺失信息标「假设」，不编造数据。',
      editBanner: '✎ 已微调 · 仅更新当前版本 · ', resetV1: '重置为生成原文',
      stopBanner: '已停止生成 · 已保留 62% 内容 · ', resume: '继续生成', stopTail: ' · 已用的 Token 不退回',
      iterPlaceholder: '输入本轮修改方向… 例如：再精简 30%', iterAria: '迭代意见', iterBtn: '继续优化',
      evalBtn: '发起评估', refillBtn: '回填到对话',
      resultAria: '优化结果正文', resultFootLeft: '本轮 1.2s · 1,205 Token · TTFT 0.38s', resultFootRight: '本地演示数据',
      diffTitleV1: 'Diff · 原文 → v1', diffTitleV2: 'Diff · v1 → v2', diffTitleMicro: 'Diff · 生成原文 → 已微调文本', diffNone: '没有差异',
      runningTitle: '正在生成 v1 · 已接收 48%', runningFootLeft: '流式运行中 · 可展开思考过程', runningFootRight: '0.8s · 已用 640 Token', runningTime: '0.8s',
      errTitle: '优化失败：模型响应超时', errDesc: '30 秒内没有收到任何响应。已保留输入，可直接重试。', errCode: 'ERROR GATEWAY_TIMEOUT · 已重试 0 次 · 未消耗 Token', retry: '重试', details: '查看详情',
      judgeModel: '裁判模型', follow: '跟随主模型', overrideModel: '独立指定',
      levelAria: '评估档位', standard: '标准', strict: '严格', mult: '3× Judge', levelNote: '档位仅影响评估与对比，不改变提示词方向',
      staleBanner: '评估结果已过期：提示词在评估后被修改。', reEval: '重新评估',
      partialBanner: '局部降级 · status: partial · 3 个 Judge 中 1 个超时（Judge 2）。已展示可用维度。', retryFailed: '↻ 重试失败项',
      scoreLabel: '总分 · SCORE', scoreLabelPartial: '总分 · 暂不可用', fullEval: '完整评估', complete: '完整', partialEval: '局部评估 · 不出总分',
      standardJudge: '1 次综合 Judge', strictJudge: '3 次 Judge',
      scoreMeta: 'stopRecommendation: review · 置信度 中', scoreMetaPartial: 'stopRecommendation: review · 置信度 低',
      dimNames: ['清晰度', '完整度', '可执行性', '简洁度'], pending: '待重试',
      adviceHead: '改进建议 · 2 条', adviceHeadPartial: '改进建议 · 1 条（基于可用维度）', conflict: '冲突信号 · 0', stopSig: '停止信号 · 0',
      advices: ['补上「验收标准要可测试」：现在只有输出结构，没有判断标准。', '句子偏长：合并重复表述，保留验收标准。'], adviceBadges: ['高置信', '建议'],
      ppHead: 'patchPlan · 2 条 · 逐条勾选预览', preview: '预览 Diff', hidePreview: '收起预览', previewCap: '预览：v1 → v2（仅已勾选补丁）', previewEmpty: '先勾选至少一条补丁再预览。',
      applyPatches: '一键应用补丁 → 生成新版本', selectedCount: function (n) { return '勾选 ' + n + ' / 2 · 将新建 v2'; },
      rewriteBtn: '基于评估结果定向重写 → 生成新版本',
      footStd: '评估 1.4s · 980 Token（1 次综合 Judge）', footStrict: '评估 2.1s · 2,806 Token（3× Judge）', footPartial: '评估 2.1s · 已用 1,870 Token（3× Judge，1 项超时）',
      footStale: '过期于 14:32 · 引用 v1', footDemo: '引用 v1 · 本地演示数据', footPartialRight: 'status: partial · 引用 v1', partialNote: '完整评估后才能生成补丁计划。',
      testModel: '测试模型', inherit: '继承主模型', overrideLabel: '右列单独覆写模型', rightAria: '右列模型', sameModel: '同主模型', modelB: '备用模型 B', modelC: '备用模型 C',
      compareNote: '同一输入 · 两次调用', cmpSample: '同输入测试样本（可编辑）', cmpAria: '同输入测试样本',
      cmpOrigTitle: '原始提示词 · 实测输出', cmpOrigTag: '原始', cmpCurTitle: '当前版本 · 实测输出', cmpCurTag: '当前 v1 ✓',
      runCompare: '运行双栏实测', sendCompare: '送入对比评估', sendStd: '送入对比评估（标准）', sendStrict: '送入对比评估（严格）',
      verdictStrongStrict: '当前版本胜 · 3 : 0', verdictTailStrict: ' · 3× Judge 一致 · AB/BA 顺序无翻转 · 置信度 高', verdictStrongStd: '当前版本胜 · 1 次综合 Judge', verdictTailStd: ' · 置信度 中',
      defectsHead: '实测缺陷 · 2', bringAll: '一键带入迭代 →', bringOne: '带入迭代',
      cmpFootStd: '双栏实测 1.9s · 1,020 Token（1 次综合 Judge）', cmpFootStrict: '双栏实测 2.8s · 2,840 Token（3× Judge）', cmpFootStdRan: '双栏实测 2.1s · 1,080 Token（1 次综合 Judge）', cmpFootStrictRan: '双栏实测 3.0s · 2,910 Token（3× Judge）', ttft: 'TTFT 0.42s / 0.39s', rightModelPrefix: '右列：',
      tplPromptLabels: { all: '全部', system: '系统提示词', user: '用户提示词' },
      tplPurposeLabels: { all: '全部', opt: '优化模板', iter: '迭代模板' },
      tplDimPrompt: '提示词类型', tplDimPurpose: '模板用途',
      tplOptPrefix: '优化模板：', tplIterPrefix: '迭代模板：', tplPickOptAria: '选择优化模板', tplPickIterAria: '选择迭代模板',
      tplOwnerBuiltin: '内置', tplOwnerCustom: '自定义', tplClone: '克隆', tplEdit: '编辑', tplDelete: '删除', tplLocked: '内置模板不可修改',
      tplEmpty: '没有匹配的模板。换个关键词或筛选条件试试。',
      tplDropEmpty: '当前提示词模式下没有匹配的模板。',
      runHints: { empty: '默认最短主路径', result: '继续优化或重新开始', evaluate: '可重新开始优化', compare: '可重新开始优化', error: '已保留输入，可直接重试', micro: '已就地更新当前版本', interrupted: '已保留部分内容', running: '正在流式生成' }
    },
    en: {
      tabs: ['Optimize & iterate', 'Evaluation', 'Compare'],
      emptyTitle: 'The right side is still empty.',
      emptySub: 'Write something to improve on the left, then hit “Optimize”. Or try a zero-token example first to see around the workshop.',
      sampleCapLeft: 'Zero-token examples',
      sampleCapRight: 'Zero-token examples · no tokens used',
      emptyFoot: 'Tip: press Ctrl+Enter to start optimizing',
      sourceModel: 'Source · Model generated', sourcePatch: 'Source · Patch', sourceRewrite: 'Source · Eval rewrite',
      nodeOriginal: 'Original', nodeV1: 'v1 · Optimized', nodeV2: 'v2 · Patch', versionCount: 'Version chain · 2 versions',
      copy: 'Copy', diff: 'Diff',
      thinkSummary: 'Reasoning · 1,028 chars · collapsed (expands while streaming, kept out of output)',
      thinkBody: 'The original only states intent — no role, audience, or acceptance criteria. Add role and output structure first, then turn the three needs into testable acceptance criteria. Mark missing details as “assumption”; never invent data.',
      editBanner: '✎ Edited · updates the current version only · ', resetV1: 'Reset to generated text',
      stopBanner: 'Generation stopped · 62% kept · ', resume: 'Resume', stopTail: ' · Used tokens are not refunded',
      iterPlaceholder: 'Describe the change for this round… e.g. trim another 30%', iterAria: 'Iteration feedback', iterBtn: 'Keep optimizing',
      evalBtn: 'Run evaluation', refillBtn: 'Fill back to chat',
      resultAria: 'Optimized result body', resultFootLeft: 'This run 1.2s · 1,205 tokens · TTFT 0.38s', resultFootRight: 'Local demo data',
      diffTitleV1: 'Diff · Original → v1', diffTitleV2: 'Diff · v1 → v2', diffTitleMicro: 'Diff · Generated text → Edited text', diffNone: 'No differences',
      runningTitle: 'Generating v1 · 48% received', runningFootLeft: 'Streaming · reasoning can be expanded', runningFootRight: '0.8s · 640 tokens used', runningTime: '0.8s',
      errTitle: 'Optimization failed: model timed out', errDesc: 'No response within 30 seconds. Your input is kept — retry directly.', errCode: 'ERROR GATEWAY_TIMEOUT · 0 retries · 0 tokens used', retry: 'Retry', details: 'View details',
      judgeModel: 'Judge model', follow: 'Follow main model', overrideModel: 'Override',
      levelAria: 'Evaluation effort', standard: 'Standard', strict: 'Strict', mult: '3× Judge', levelNote: 'Effort only affects evaluation and comparison, not the prompt direction',
      staleBanner: 'Evaluation is stale: the prompt changed after it ran.', reEval: 'Re-evaluate',
      partialBanner: 'Partially degraded · status: partial · 1 of 3 Judges timed out (Judge 2). Available dimensions are shown.', retryFailed: '↻ Retry failed item',
      scoreLabel: 'Overall · SCORE', scoreLabelPartial: 'Overall · unavailable', fullEval: 'Complete evaluation', complete: 'Complete', partialEval: 'Partial evaluation · no overall score',
      standardJudge: '1 comprehensive Judge', strictJudge: '3 Judges',
      scoreMeta: 'stopRecommendation: review · confidence medium', scoreMetaPartial: 'stopRecommendation: review · confidence low',
      dimNames: ['Clarity', 'Completeness', 'Actionability', 'Conciseness'], pending: 'Retry pending',
      adviceHead: 'Suggestions · 2', adviceHeadPartial: 'Suggestions · 1 (from available dimensions)', conflict: 'Conflict signals · 0', stopSig: 'Stop signals · 0',
      advices: ['Add testable acceptance criteria: right now only the output structure is defined, with no pass criteria.', 'Sentences run long: merge repeated wording and keep the acceptance criteria.'], adviceBadges: ['High confidence', 'Suggestion'],
      ppHead: 'patchPlan · 2 items · tick to preview', preview: 'Preview Diff', hidePreview: 'Hide preview', previewCap: 'Preview: v1 → v2 (selected patches only)', previewEmpty: 'Tick at least one patch to preview.',
      applyPatches: 'Apply patches → new version', selectedCount: function (n) { return n + ' / 2 selected · creates v2'; },
      rewriteBtn: 'Rewrite from evaluation → new version',
      footStd: 'Evaluated in 1.4s · 980 tokens (1 comprehensive Judge)', footStrict: 'Evaluated in 2.1s · 2,806 tokens (3× Judge)', footPartial: 'Evaluated in 2.1s · 1,870 tokens used (3× Judge, 1 timed out)',
      footStale: 'Stale since 14:32 · refers to v1', footDemo: 'Refers to v1 · local demo data', footPartialRight: 'status: partial · refers to v1', partialNote: 'A patch plan is available only after a complete evaluation.',
      testModel: 'Test model', inherit: 'Inherit main model', overrideLabel: 'Override model for right column', rightAria: 'Right-column model', sameModel: 'Same as main', modelB: 'Backup model B', modelC: 'Backup model C',
      compareNote: 'One input · two calls', cmpSample: 'Shared test input (editable)', cmpAria: 'Shared test input',
      cmpOrigTitle: 'Original prompt · live output', cmpOrigTag: 'Original', cmpCurTitle: 'Current version · live output', cmpCurTag: 'Current v1 ✓',
      runCompare: 'Run side-by-side test', sendCompare: 'Send to comparative evaluation', sendStd: 'Send to comparative evaluation (Standard)', sendStrict: 'Send to comparative evaluation (Strict)',
      verdictStrongStrict: 'Current version wins · 3 : 0', verdictTailStrict: ' · 3× Judge agree · no AB/BA order flip · confidence high', verdictStrongStd: 'Current version wins · 1 comprehensive Judge', verdictTailStd: ' · confidence medium',
      defectsHead: 'Observed gaps · 2', bringAll: 'Send all to iteration →', bringOne: 'Send to iteration',
      cmpFootStd: 'Side-by-side 1.9s · 1,020 tokens (1 comprehensive Judge)', cmpFootStrict: 'Side-by-side 2.8s · 2,840 tokens (3× Judge)', cmpFootStdRan: 'Side-by-side 2.1s · 1,080 tokens (1 comprehensive Judge)', cmpFootStrictRan: 'Side-by-side 3.0s · 2,910 tokens (3× Judge)', ttft: 'TTFT 0.42s / 0.39s', rightModelPrefix: 'Right column: ',
      tplPromptLabels: { all: 'All', system: 'System prompt', user: 'User prompt' },
      tplPurposeLabels: { all: 'All', opt: 'Optimization template', iter: 'Iteration template' },
      tplDimPrompt: 'Prompt type', tplDimPurpose: 'Template purpose',
      tplOptPrefix: 'Optimization template: ', tplIterPrefix: 'Iteration template: ', tplPickOptAria: 'Choose optimization template', tplPickIterAria: 'Choose iteration template',
      tplOwnerBuiltin: 'Built-in', tplOwnerCustom: 'Custom', tplClone: 'Clone', tplEdit: 'Edit', tplDelete: 'Delete', tplLocked: 'Built-in templates cannot be modified',
      tplEmpty: 'No matching templates. Try another keyword or filter.',
      tplDropEmpty: 'No matching templates for this prompt type.',
      runHints: { empty: 'Default shortest path', result: 'Keep optimizing or start over', evaluate: 'You can start optimizing again', compare: 'You can start optimizing again', error: 'Input kept — retry directly', micro: 'Current version updated in place', interrupted: 'Partial content kept', running: 'Streaming' }
    }
  };

  var TEMPLATES = [
    { id: 'general', promptType: 'user', purpose: 'opt', owner: 'readonly', name: { zh: '默认通用', en: 'General default' }, desc: { zh: '通用改写：补角色、补结构、补约束。', en: 'General rewrite: add a role, structure, and constraints.' } },
    { id: 'academic', promptType: 'user', purpose: 'opt', owner: 'builtin', name: { zh: '学术写作', en: 'Academic writing' }, desc: { zh: '论文段落润色与论证检查。', en: 'Polish paper paragraphs and check the argument.' } },
    { id: 'weekly', promptType: 'user', purpose: 'opt', owner: 'mine', name: { zh: '周报小秘书', en: 'Weekly report helper' }, desc: { zh: '从流水账里提炼三件成果。', en: 'Distill three outcomes from a brain dump.' } },
    { id: 'sys-role', promptType: 'system', purpose: 'opt', owner: 'readonly', name: { zh: '系统角色设定', en: 'System role setup' }, desc: { zh: '明确角色边界、语气与拒答规则。', en: 'Define role boundaries, tone, and refusal rules.' } },
    { id: 'code-review', promptType: 'system', purpose: 'opt', owner: 'builtin', name: { zh: '代码审查', en: 'Code review' }, desc: { zh: '按严重度列缺陷，给可复现命令。', en: 'List defects by severity with reproducible commands.' } },
    { id: 'iter-targeted', promptType: 'user', purpose: 'iter', owner: 'readonly', name: { zh: '默认定向迭代', en: 'Targeted iteration' }, desc: { zh: '围绕一条明确反馈做最小改写。', en: 'Make the smallest rewrite around one clear piece of feedback.' } },
    { id: 'iter-concise', promptType: 'user', purpose: 'iter', owner: 'mine', name: { zh: '精简收敛', en: 'Tighten and converge' }, desc: { zh: '删重复、压篇幅，保留可执行约束。', en: 'Cut repetition and length while keeping actionable constraints.' } },
    { id: 'iter-regression', promptType: 'system', purpose: 'iter', owner: 'readonly', name: { zh: '系统约束回归', en: 'Constraint regression' }, desc: { zh: '核对角色、安全与输出约束是否仍成立。', en: 'Check that role, safety, and output constraints still hold.' } },
    { id: 'iter-tools', promptType: 'system', purpose: 'iter', owner: 'mine', name: { zh: '工具规则迭代', en: 'Tool rule iteration' }, desc: { zh: '收紧工具调用条件与失败兜底规则。', en: 'Tighten tool-call conditions and failure fallbacks.' } }
  ];

  var VIEWS = {
    'workbench-empty': { screen: 'workbench', tab: 'iteration', flags: ['empty'], nav: 'workbench' },
    'workbench-result': { screen: 'workbench', tab: 'iteration', flags: ['result'], nav: 'workbench' },
    'workbench-running': { screen: 'workbench', tab: 'iteration', flags: ['running'], nav: 'workbench' },
    'workbench-interrupted': { screen: 'workbench', tab: 'iteration', flags: ['interrupted'], nav: 'workbench' },
    'workbench-micro': { screen: 'workbench', tab: 'iteration', flags: ['micro'], nav: 'workbench' },
    'evaluate': { screen: 'workbench', tab: 'evaluate', flags: ['eval'], nav: 'workbench' },
    'evaluate-stale': { screen: 'workbench', tab: 'evaluate', flags: ['eval', 'stale'], nav: 'workbench' },
    'evaluate-partial': { screen: 'workbench', tab: 'evaluate', flags: ['eval', 'partial'], nav: 'workbench' },
    'compare': { screen: 'workbench', tab: 'compare', flags: ['compare'], nav: 'workbench' },
    'history': { screen: 'history', tab: '', flags: [], nav: 'history' },
    'templates': { screen: 'templates', tab: '', flags: [], nav: 'templates' },
    'confirm-overwrite': { screen: 'workbench', tab: 'iteration', flags: ['result', 'confirmoverwrite'], nav: 'workbench', dismissTo: 'workbench-result' },
    'confirm-refill': { screen: 'workbench', tab: 'iteration', flags: ['result', 'confirmrefill'], nav: 'workbench', dismissTo: 'workbench-result' },
    'diff': { screen: 'workbench', tab: 'iteration', flags: ['result', 'diff'], nav: 'workbench' },
    'shortcuts': { screen: 'shortcuts', tab: '', flags: [], nav: null, dismissTo: 'workbench-result' },
    'boundary': { screen: 'boundary', tab: '', flags: [], nav: null },
    'error': { screen: 'workbench', tab: 'iteration', flags: ['error'], nav: 'workbench' },
    'patch-preview': { screen: 'workbench', tab: 'evaluate', flags: ['eval', 'patchpreview'], nav: 'workbench' },
    'compare-override': { screen: 'workbench', tab: 'compare', flags: ['compare', 'override'], nav: 'workbench' }
  };

  var I18N = __I18N__;
  var lang = 'zh';
  var state = {
    view: 'workbench-empty', theme: 'light', vp: 'desktop', promptMode: 'user', level: 'standard',
    optTemplate: { user: 'general', system: 'sys-role' }, iterTemplate: { user: 'iter-targeted', system: 'iter-regression' },
    templateFilter: { promptType: 'all', purpose: 'all' }, templateQuery: '',
    pageReturn: null, tplDrop: null, tplDropQuery: '', lastWorkbench: 'workbench-empty',
    inputValue: '', inputBuiltin: true, originalOverride: null,
    editedV1: null, microEdited: false, currentVersion: 'v1', diffOpen: false,
    v2Source: 'patch', v2Selected: ['acceptance', 'edges'],
    selectedPatches: { acceptance: true, edges: true }, patchPreviewOpen: false,
    iterationNote: '', compare: { override: false, ran: false, rightModel: 'b', input: '', inputDirty: false }
  };

  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function T() { return UI[lang]; }
  function D() { return DEMO[lang]; }
  function findTemplate(id) {
    for (var i = 0; i < TEMPLATES.length; i++) if (TEMPLATES[i].id === id) return TEMPLATES[i];
    return null;
  }
  function updateTemplateControls() {
    var t = T(), mode = state.promptMode;
    var opt = findTemplate(state.optTemplate[mode]);
    var iter = findTemplate(state.iterTemplate[mode]);
    var ol = $('#optTemplateLabel');
    if (ol) ol.textContent = t.tplOptPrefix + (opt ? opt.name[lang] : '');
    var il = $('#iterTemplateLabel');
    if (il) il.textContent = t.tplIterPrefix + (iter ? iter.name[lang] : '');
  }
  function ownerLabel(owner) {
    var t = T();
    return owner === 'mine' ? t.tplOwnerCustom : t.tplOwnerBuiltin;
  }
  /* 模板库页：提示词类型（系统/用户）× 模板用途（优化/迭代）两组独立筛选，AND 组合 + 搜索 */
  function renderTemplateModal() {
    var t = T();
    var filters = $('#templateFilters'), grid = $('#templateGrid');
    if (!filters || !grid) return;
    var dims = [
      { key: 'promptType', label: t.tplDimPrompt, labels: t.tplPromptLabels, values: ['all', 'system', 'user'] },
      { key: 'purpose', label: t.tplDimPurpose, labels: t.tplPurposeLabels, values: ['all', 'opt', 'iter'] }
    ];
    filters.innerHTML = dims.map(function (d) {
      var lid = 'tplFilter-' + d.key;
      return '<div class="tplfilterrow"><span class="tplfilterlabel" id="' + lid + '">' + esc(d.label) + '</span><div class="chips" role="group" aria-labelledby="' + lid + '">' +
        d.values.map(function (v) {
          var on = state.templateFilter[d.key] === v;
          return '<button type="button" class="chip' + (on ? ' is-on' : '') + '" data-template-filter="' + d.key + '" data-template-value="' + v + '" aria-pressed="' + on + '">' + esc(d.labels[v]) + '</button>';
        }).join('') + '</div></div>';
    }).join('');
    var q = state.templateQuery.trim().toLowerCase();
    var list = TEMPLATES.filter(function (tpl) {
      if (state.templateFilter.promptType !== 'all' && tpl.promptType !== state.templateFilter.promptType) return false;
      if (state.templateFilter.purpose !== 'all' && tpl.purpose !== state.templateFilter.purpose) return false;
      if (!q) return true;
      return [tpl.name.zh, tpl.name.en, tpl.desc.zh, tpl.desc.en, tpl.promptType, tpl.purpose, t.tplPromptLabels[tpl.promptType], t.tplPurposeLabels[tpl.purpose]].join(' ').toLowerCase().indexOf(q) !== -1;
    });
    if (!list.length) {
      grid.innerHTML = '<p class="setnote tmempty">' + esc(t.tplEmpty) + '</p>';
      return;
    }
    grid.innerHTML = list.map(function (tpl) {
      var selected = tpl.purpose === 'opt' ? state.optTemplate[tpl.promptType] === tpl.id : state.iterTemplate[tpl.promptType] === tpl.id;
      var locked = tpl.owner !== 'mine';
      var lockAttrs = locked ? ' disabled aria-disabled="true" title="' + esc(t.tplLocked) + '"' : '';
      return '<article class="tmcard' + (selected ? ' is-on' : '') + '" data-template-id="' + tpl.id + '" data-template-prompt="' + tpl.promptType + '" data-template-purpose="' + tpl.purpose + '">' +
        '<span class="tmtags"><span class="badge badge-dim">' + esc(t.tplPromptLabels[tpl.promptType]) + '</span><span class="badge badge-info">' + esc(t.tplPurposeLabels[tpl.purpose]) + '</span><span class="badge badge-ghost">' + esc(ownerLabel(tpl.owner)) + '</span></span>' +
        '<h3>' + esc(tpl.name[lang]) + '</h3><p>' + esc(tpl.desc[lang]) + '</p>' +
        '<footer><button type="button" class="btn btn-xs" data-action="clone-template" data-template="' + tpl.id + '">' + esc(t.tplClone) + '</button>' +
        '<button type="button" class="linkbtn" data-action="edit-template" data-template="' + tpl.id + '"' + lockAttrs + '>' + esc(t.tplEdit) + '</button>' +
        '<button type="button" class="linkbtn" data-action="delete-template" data-template="' + tpl.id + '"' + lockAttrs + '>' + esc(t.tplDelete) + '</button></footer></article>';
    }).join('');
  }

  /* 模板下拉选择器：只列当前提示词模式下、对应槽位（优化/迭代）的模板，支持搜索 */
  function templateDropHtml(kind) {
    var t = T(), mode = state.promptMode, purpose = kind === 'opt' ? 'opt' : 'iter';
    var q = state.tplDropQuery.trim().toLowerCase();
    var cur = purpose === 'opt' ? state.optTemplate[mode] : state.iterTemplate[mode];
    var list = TEMPLATES.filter(function (tpl) {
      if (tpl.promptType !== mode || tpl.purpose !== purpose) return false;
      if (!q) return true;
      return [tpl.name.zh, tpl.name.en, tpl.desc.zh, tpl.desc.en].join(' ').toLowerCase().indexOf(q) !== -1;
    });
    if (!list.length) return '<p class="setnote tmempty">' + esc(t.tplDropEmpty) + '</p>';
    return list.map(function (tpl) {
      var on = tpl.id === cur;
      return '<button type="button" class="tpldropitem' + (on ? ' is-on' : '') + '" role="option" aria-selected="' + on + '" data-pick-template="' + tpl.id + '"><span class="tpldropname">' + esc(tpl.name[lang]) + '</span><span class="tpldropmeta">' + esc(ownerLabel(tpl.owner)) + (on ? ' ✓' : '') + '</span></button>';
    }).join('');
  }
  function positionTemplateDropdown() {
    var kind = state.tplDrop, dd = $('#tplDropdown'), frame = $('#frame');
    if (!kind || !dd || !frame) return;
    var trig = kind === 'opt' ? $('#optTemplateBtn') : $('#iterTemplateBtn');
    if (!trig) { closeTemplateDropdown(); return; }
    var fr = frame.getBoundingClientRect(), tr = trig.getBoundingClientRect();
    var w = Math.max(tr.width, 240), maxW = fr.width - 16;
    if (w > maxW) w = maxW;
    var left = tr.left - fr.left;
    if (left + w > fr.width - 8) left = fr.width - 8 - w;
    if (left < 8) left = 8;
    dd.style.left = Math.round(left) + 'px';
    dd.style.top = Math.round(tr.bottom - fr.top + 4) + 'px';
    dd.style.width = Math.round(w) + 'px';
  }
  function renderTemplateDropdown() {
    var kind = state.tplDrop, dd = $('#tplDropdown'), list = $('#tplDropList');
    if (!dd || !list) return;
    if (!kind) { dd.hidden = true; return; }
    dd.hidden = false;
    list.innerHTML = templateDropHtml(kind);
    positionTemplateDropdown();
  }
  function openTemplateDropdown(kind) {
    state.tplDrop = kind === 'iter' ? 'iter' : 'opt';
    state.tplDropQuery = '';
    var inp = $('#tplDropSearch'); if (inp) inp.value = '';
    renderTemplateDropdown();
    if (inp) inp.focus();
  }
  function closeTemplateDropdown() {
    state.tplDrop = null;
    state.tplDropQuery = '';
    var dd = $('#tplDropdown'); if (dd) dd.hidden = true;
  }

  /* 收集静态文本节点：EN 用字典替换，ZH 还原原文；动态右栏由 renderRight 重绘 */
  var textNodes = [];
  (function collectTextNodes() {
    var walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null);
    var n;
    while ((n = walker.nextNode())) {
      var p = n.parentElement;
      if (!p || p.closest('script,style') || p.closest('#rightPane') || p.closest('#sampleRow') || p.closest('.proto-bar')) continue;
      if (['toast', 'langToggle', 'themeToggle', 'charCount', 'overHint', 'optTemplateLabel'].indexOf(p.id) !== -1) continue;
      var key = n.nodeValue.replace(/\s+/g, ' ').trim();
      if (!key) continue;
      textNodes.push({ node: n, key: key, lead: (n.nodeValue.match(/^\s*/) || [''])[0], trail: (n.nodeValue.match(/\s*$/) || [''])[0], zh: n.nodeValue });
    }
  })();

  function editedText(l) { var d = DEMO[l]; return d.v1.replace(d.editTarget, d.editTarget + d.editInsert); }
  function currentV1() {
    if (state.editedV1 !== null) return state.editedV1;
    return state.microEdited ? editedText(lang) : D().v1;
  }
  function getOriginal() { return state.originalOverride || D().original; }
  function buildV2(l, ids) {
    var d = DEMO[l];
    var blocks = d.patches.filter(function (p) { return ids.indexOf(p.id) !== -1; }).map(function (p) { return p.block; });
    if (!blocks.length) return d.v1;
    return d.v1.replace(d.outputMarker, blocks.join('\n\n') + '\n\n' + d.outputMarker);
  }
  function getV2() { return buildV2(lang, state.v2Selected); }
  function getCurrentText() {
    if (state.currentVersion === 'original') return getOriginal();
    if (state.currentVersion === 'v2') return getV2();
    return currentV1();
  }
  function matchFlags(spec, flags) {
    if (!spec) return true;
    return spec.split(/\s+/).some(function (s) { return flags.indexOf(s) !== -1; });
  }

  function calcScore() { return Math.round(((4 * 0.25 + 3 * 0.25 + 4 * 0.30 + 3 * 0.20) / 5) * 100); }

  function lineDiff(a, b) {
    var A = a.split('\n'), B = b.split('\n');
    var dp = [];
    for (var i = 0; i <= A.length; i++) { dp.push(new Array(B.length + 1).fill(0)); }
    for (var i2 = A.length - 1; i2 >= 0; i2--) for (var j = B.length - 1; j >= 0; j--) {
      dp[i2][j] = A[i2] === B[j] ? dp[i2 + 1][j + 1] + 1 : Math.max(dp[i2 + 1][j], dp[i2][j + 1]);
    }
    var out = [], x = 0, y = 0;
    while (x < A.length && y < B.length) {
      if (A[x] === B[y]) { out.push({ t: 'same', s: A[x] }); x++; y++; }
      else if (dp[x + 1][y] >= dp[x][y + 1]) { out.push({ t: 'del', s: A[x] }); x++; }
      else { out.push({ t: 'add', s: B[y] }); y++; }
    }
    while (x < A.length) { out.push({ t: 'del', s: A[x] }); x++; }
    while (y < B.length) { out.push({ t: 'add', s: B[y] }); y++; }
    return out;
  }
  function diffHtml(base, target, title) {
    var rows = lineDiff(base, target).map(function (r) {
      var sign = r.t === 'add' ? '+' : r.t === 'del' ? '−' : ' ';
      var body = r.s === '' ? '&nbsp;' : esc(r.s);
      return '<span class="diffline ' + r.t + '">' + sign + ' ' + body + '</span>';
    }).join('');
    return '<div class="diffpanel"><div class="diffhead">' + esc(title) + '</div><div class="difflines">' + rows + '</div></div>';
  }
  function highlightEdits(base, edited) {
    var p = 0, maxP = Math.min(base.length, edited.length);
    while (p < maxP && base.charAt(p) === edited.charAt(p)) p++;
    var s = 0, maxS = Math.min(base.length - p, edited.length - p);
    while (s < maxS && base.charAt(base.length - 1 - s) === edited.charAt(edited.length - 1 - s)) s++;
    var mid = edited.slice(p, edited.length - s);
    if (!mid) return esc(edited);
    return esc(edited.slice(0, p)) + '<span class="rtedit">' + esc(mid) + '</span>' + esc(edited.slice(edited.length - s));
  }

  function samplePills(cap, capClass) {
    var t = T(), d = D();
    return '<span class="' + capClass + '">' + esc(cap) + '</span>' + d.labels.map(function (label, i) {
      return '<button type="button" class="pill" data-example="' + i + '">' + esc(label) + '</button>';
    }).join('');
  }
  function renderSamples() {
    var row = $('#sampleRow');
    if (row) row.innerHTML = samplePills(T().sampleCapLeft, 'sample-cap');
  }

  function levelSeg(ariaLabel, standardDisabled) {
    var t = T();
    var std = state.level === 'standard', strict = state.level === 'strict';
    return '<div class="seg" role="group" aria-label="' + esc(ariaLabel) + '">' +
      '<button type="button" data-level="standard" class="' + (std ? 'is-on' : '') + '" aria-pressed="' + std + '"' + (standardDisabled ? ' disabled' : '') + '>' + esc(t.standard) + '</button>' +
      '<button type="button" data-level="strict" class="' + (strict ? 'is-on' : '') + '" aria-pressed="' + strict + '">' + esc(t.strict) + (strict ? '<span class="mult">' + esc(t.mult) + '</span>' : '') + '</button>' +
      '</div>';
  }

  function renderEmpty() {
    var t = T();
    return '<div class="pane pane-empty">' +
      '<svg class="emptyart" viewBox="0 0 112 112" role="img" aria-label="' + esc(lang === 'en' ? 'A sheet of paper and a star sparkle' : '一张纸和一枚星芒') + '"><rect x="27" y="17" width="58" height="76" rx="10" fill="none" stroke="currentColor" stroke-width="2"/><path d="M41 39h30M41 50h30M41 61h18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M85 22l3.2 8.6L97 34l-8.8 3.4L85 46l-3.2-8.6L73 34l8.8-3.4z" fill="currentColor" opacity=".7"/></svg>' +
      '<h2 class="empty-title">' + esc(t.emptyTitle) + '</h2><p class="empty-sub">' + esc(t.emptySub) + '</p>' +
      '<div class="empty-pills">' + samplePills(t.sampleCapRight, 'sample-cap') + '</div>' +
      '<div class="emptyfoot">' + esc(t.emptyFoot) + '</div></div>';
  }

  function renderRunning() {
    var t = T(), d = D();
    var lines = d.v1.split('\n');
    var head = lines.slice(0, Math.min(8, lines.length)).join('\n');
    return '<div class="pane"><div class="runhead"><span class="spinner" aria-hidden="true"></span><strong>' + esc(t.runningTitle) + '</strong><span class="grow"></span><span>' + esc(t.runningTime) + '</span></div>' +
      '<div class="progressbar" role="progressbar" aria-valuenow="48" aria-valuemin="0" aria-valuemax="100"><i></i></div>' +
      '<div class="streamtext" aria-live="polite">' + esc(head) + '\n' + (lang === 'en' ? '...' : '……') + '<span class="caret"></span></div>' +
      '<div class="panefoot"><span>' + esc(t.runningFootLeft) + '</span><span>' + esc(t.runningFootRight) + '</span></div></div>';
  }

  function renderError() {
    var t = T();
    return '<div class="pane"><div class="errcard" role="alert"><h2>' + esc(t.errTitle) + '</h2><p>' + esc(t.errDesc) + '</p><div class="ernote">' + esc(t.errCode) + '</div>' +
      '<div style="margin-top:10px"><button type="button" class="btn btn-primary" data-go="workbench-running">' + esc(t.retry) + '</button> <button type="button" class="btn btn-ghost" data-toast="已展开错误详情">' + esc(t.details) + '</button></div></div></div>';
  }

  function renderResult(v) {
    var t = T(), d = D();
    var flags = v.flags;
    var interrupted = flags.indexOf('interrupted') !== -1;
    var micro = state.microEdited || flags.indexOf('micro') !== -1;
    var cur = state.currentVersion;
    var v2SourceText = state.v2Source === 'rewrite' ? t.sourceRewrite : t.sourcePatch;
    var node = function (id, label) {
      var on = cur === id;
      return '<button type="button" class="vnode' + (on ? ' is-active' : '') + '" data-version="' + id + '" aria-pressed="' + on + '"' + (on ? ' aria-current="true"' : '') + '>' + esc(label) + '</button>';
    };
    var verline = '<div class="verline"><div class="verchain" role="group" aria-label="' + esc(t.versionCount) + '">' +
      node('original', t.nodeOriginal) + '<span class="varrow" aria-hidden="true">→</span>' +
      node('v1', t.nodeV1) + '<span class="origin">' + esc(t.sourceModel) + '</span>' +
      '<span class="varrow" aria-hidden="true">→</span>' + node('v2', t.nodeV2) + '<span class="origin">' + esc(v2SourceText) + '</span>' +
      '<span class="varstate">' + esc(t.versionCount) + '</span></div>' +
      '<span class="push"><button type="button" class="btn btn-xs" data-action="copy-result">' + esc(t.copy) + '</button>' +
      '<button type="button" class="btn btn-xs" data-action="toggle-diff" aria-expanded="' + (state.diffOpen || flags.indexOf('diff') !== -1) + '"' + (cur === 'original' ? ' disabled' : '') + '>' + esc(t.diff) + '</button></span></div>';

    var diffOpen = state.diffOpen || flags.indexOf('diff') !== -1;
    var diffBlock = '';
    if (diffOpen && cur !== 'original') {
      if (micro) diffBlock = diffHtml(d.v1, currentV1(), t.diffTitleMicro);
      else if (cur === 'v2') diffBlock = diffHtml(d.v1, getV2(), t.diffTitleV2);
      else diffBlock = diffHtml(getOriginal(), d.v1, t.diffTitleV1);
    }

    var banner = '<div class="editbanner" id="editBanner"' + (micro ? '' : ' hidden') + '>' + esc(t.editBanner) + '<button type="button" class="linkbtn" data-action="reset-v1">' + esc(t.resetV1) + '</button></div>' +
      (interrupted ? '<div class="banner banner-warn">' + esc(t.stopBanner) + '<button type="button" class="linkbtn" data-go="workbench-result">' + esc(t.resume) + '</button>' + esc(t.stopTail) + '</div>' : '');

    var text = cur === 'original' ? getOriginal() : cur === 'v2' ? getV2() : currentV1();
    var editable = cur === 'v1' && !interrupted;
    var bodyHtml;
    if (interrupted) {
      var cut = Math.floor(text.length * 0.62);
      bodyHtml = esc(text.slice(0, cut)) + '\n' + (lang === 'en' ? '...' : '……');
    } else if (micro) {
      bodyHtml = highlightEdits(d.v1, text);
    } else {
      bodyHtml = esc(text);
    }
    var iterTpl = findTemplate(state.iterTemplate[state.promptMode]);

    return '<div class="pane">' + verline +
      '<details class="think"><summary>' + esc(t.thinkSummary) + '</summary><div class="thinkbody">' + esc(t.thinkBody) + '</div></details>' +
      banner + diffBlock +
      '<div class="resulttext" id="resultText" contenteditable="' + editable + '" spellcheck="false" role="textbox" aria-multiline="true" aria-readonly="' + !editable + '" aria-label="' + esc(t.resultAria) + '">' + bodyHtml + '</div>' +
      '<div class="iter-tplrow"><button type="button" class="selectline" id="iterTemplateBtn" data-tpl-drop="iter" aria-label="' + esc(t.tplPickIterAria) + '"><span id="iterTemplateLabel">' + esc(t.tplIterPrefix + (iterTpl ? iterTpl.name[lang] : '')) + '</span> <span aria-hidden="true">▾</span></button></div>' +
      '<div class="iterline"><input type="text" id="iterInput" value="' + esc(state.iterationNote) + '" placeholder="' + esc(t.iterPlaceholder) + '" aria-label="' + esc(t.iterAria) + '"></div>' +
      '<div class="result-actions"><button type="button" class="btn" data-action="iterate">' + esc(t.iterBtn) + '</button>' +
      '<button type="button" class="btn" data-go="evaluate">' + esc(t.evalBtn) + '</button><span class="sp"></span>' +
      '<button type="button" class="btn btn-primary" data-go="confirm-refill">' + esc(t.refillBtn) + '</button></div>' +
      '<div class="panefoot"><span>' + esc(t.resultFootLeft) + '</span><span>' + esc(t.resultFootRight) + '</span></div></div>';
  }

  function renderIteration(v) {
    var flags = v.flags;
    if (flags.indexOf('empty') !== -1) return renderEmpty();
    if (flags.indexOf('running') !== -1) return renderRunning();
    if (flags.indexOf('error') !== -1) return renderError();
    return renderResult(v);
  }

  function renderEvaluate(v) {
    var t = T(), d = D();
    var flags = v.flags;
    var partial = flags.indexOf('partial') !== -1;
    var stale = flags.indexOf('stale') !== -1;
    var level = partial ? 'strict' : state.level;
    var total = calcScore();
    var dims = [
      { name: t.dimNames[0], level: 4, pending: false },
      { name: t.dimNames[1], level: 3, pending: partial },
      { name: t.dimNames[2], level: 4, pending: partial },
      { name: t.dimNames[3], level: 3, pending: false }
    ];
    var dimRows = dims.map(function (dm) {
      if (dm.pending) return '<div class="dimrow pending"><span class="dimname">' + esc(dm.name) + '</span><div class="dimbar"><i style="width:0%"></i></div><span class="dimval">' + esc(t.pending) + '</span></div>';
      return '<div class="dimrow"><span class="dimname">' + esc(dm.name) + '</span><div class="dimbar"><i style="width:' + (dm.level / 5 * 100) + '%"></i></div><span class="dimval">' + dm.level + '/5</span></div>';
    }).join('');
    var advice = partial
      ? '<div class="advicehead">' + esc(t.adviceHeadPartial) + '</div><ol class="advicelist"><li>' + esc(t.advices[0]) + ' <span class="badge badge-ghost">' + esc(t.adviceBadges[0]) + '</span></li></ol>'
      : '<div class="advicehead">' + esc(t.adviceHead) + ' <span class="badge badge-ghost">' + esc(t.conflict) + '</span> <span class="badge badge-ghost">' + esc(t.stopSig) + '</span></div><ol class="advicelist"><li>' + esc(t.advices[0]) + ' <span class="badge badge-ghost">' + esc(t.adviceBadges[0]) + '</span></li><li>' + esc(t.advices[1]) + ' <span class="badge badge-ghost">' + esc(t.adviceBadges[1]) + '</span></li></ol>';

    var scoreCard;
    if (partial) {
      scoreCard = '<div class="scorecard"><div class="score-ring partial"><span>—<small>/100</small></span></div><div><div class="scorelabel">' + esc(t.scoreLabelPartial) + '</div>' +
        '<div class="scorestatus">' + esc(t.partialEval) + ' <span class="badge badge-warn">partial</span></div><div class="scoremeta">' + esc(t.scoreMetaPartial) + '</div></div></div>';
    } else {
      scoreCard = '<div class="scorecard"><div class="score-ring" style="background:conic-gradient(var(--dsw-alias-state-success-primary) 0 ' + total + '%, var(--dsw-alias-border-l2) ' + total + '% 100%)"><span>' + total + '<small>/100</small></span></div><div><div class="scorelabel">' + esc(t.scoreLabel) + '</div>' +
        '<div class="scorestatus">' + esc(t.fullEval) + ' <span class="badge badge-ok">' + esc(t.complete) + '</span> <span class="badge badge-ghost">' + esc(level === 'strict' ? t.strictJudge : t.standardJudge) + '</span></div><div class="scoremeta">' + esc(t.scoreMeta) + '</div></div></div>';
    }

    var pp = '';
    if (!partial) {
      var selectedIds = ['acceptance', 'edges'].filter(function (id) { return state.selectedPatches[id]; });
      var count = selectedIds.length;
      var previewOpen = state.patchPreviewOpen || flags.indexOf('patchpreview') !== -1;
      var preview = '';
      if (previewOpen) {
        if (count === 0) preview = '<div class="pppreview"><div class="diffempty">' + esc(t.previewEmpty) + '</div></div>';
        else preview = '<div class="pppreview"><div class="prevcap">' + esc(t.previewCap) + '</div>' + diffHtml(d.v1, buildV2(lang, selectedIds), t.previewCap) + '</div>';
      }
      var items = d.patches.map(function (p) {
        return '<label class="ppitem"><input type="checkbox" data-patch="' + p.id + '"' + (state.selectedPatches[p.id] ? ' checked' : '') + '><span class="pptext"><strong>' + esc(p.title) + '</strong><p>' + esc(p.desc) + '</p></span></label>';
      }).join('');
      pp = '<div class="pp"><div class="pphead"><span>' + esc(t.ppHead) + '</span><span class="push"><button type="button" class="linkbtn" data-action="toggle-preview" aria-expanded="' + previewOpen + '">' + esc(previewOpen ? t.hidePreview : t.preview) + '</button></span></div>' + items + preview +
        '<div class="ppfoot"><button type="button" class="btn btn-primary" data-action="apply-patches"' + (count === 0 ? ' disabled' : '') + '>' + esc(t.applyPatches) + '</button><span class="dim">' + esc(t.selectedCount(count)) + '</span></div></div>' +
        '<div style="margin-top:8px"><button type="button" class="btn" data-action="rewrite">' + esc(t.rewriteBtn) + '</button></div>';
    } else {
      pp = '<p class="setnote">' + esc(t.partialNote) + '</p>';
    }

    var footLeft = partial ? t.footPartial : (level === 'strict' ? t.footStrict : t.footStd);
    var footRight = stale ? t.footStale : (partial ? t.footPartialRight : t.footDemo);
    var staleBanner = stale ? '<div class="banner banner-warn">' + esc(t.staleBanner) + ' <button type="button" class="linkbtn" data-action="re-evaluate">' + esc(t.reEval) + '</button></div>' : '';
    var partialBanner = partial ? '<div class="banner banner-warn">' + esc(t.partialBanner) + ' <button type="button" class="linkbtn" data-action="retry-partial">' + esc(t.retryFailed) + '</button></div>' : '';

    return '<div class="pane"><div class="evalbar"><label>' + esc(t.judgeModel) + ' <select><option>' + esc(t.follow) + '</option><option>' + esc(t.overrideModel) + '</option></select></label>' +
      levelSeg(t.levelAria, partial) + '<span class="evalnote">' + esc(t.levelNote) + '</span></div>' + staleBanner + partialBanner + scoreCard +
      '<div class="dims">' + dimRows + '</div><div class="advice">' + advice + '</div>' + pp +
      '<div class="panefoot"><span>' + esc(footLeft) + '</span><span>' + esc(footRight) + '</span></div></div>';
  }

  function renderCompare(v) {
    var t = T(), d = D();
    var c = state.compare;
    var level = state.level;
    var ran = c.ran;
    var override = c.override;
    var rm = c.rightModel || 'b';
    var origOut = ran ? d.compareOriginalAfter : d.compareOriginal;
    var curOut = ran ? d.compareCurrentAfter : d.v1;
    var verdict = level === 'strict'
      ? '<strong>' + esc(t.verdictStrongStrict) + '</strong>' + esc(t.verdictTailStrict)
      : '<strong>' + esc(t.verdictStrongStd) + '</strong>' + esc(t.verdictTailStd);
    var defects = d.defects.map(function (text, i) {
      return '<li>' + esc(text) + ' — <button type="button" class="linkbtn" data-action="bring-defect" data-index="' + i + '">' + esc(t.bringOne) + '</button></li>';
    }).join('');
    var footLeft = level === 'strict' ? (ran ? t.cmpFootStrictRan : t.cmpFootStrict) : (ran ? t.cmpFootStdRan : t.cmpFootStd);
    var footRight = t.ttft + (override ? ' · ' + t.rightModelPrefix + (rm === 'c' ? t.modelC : rm === 'same' ? t.sameModel : t.modelB) : '');
    var modelOptions = '<option value="same"' + (rm === 'same' ? ' selected' : '') + '>' + esc(t.sameModel) + '</option>' +
      '<option value="b"' + (rm === 'b' ? ' selected' : '') + '>' + esc(t.modelB) + '</option>' +
      '<option value="c"' + (rm === 'c' ? ' selected' : '') + '>' + esc(t.modelC) + '</option>';
    var sendLabel = level === 'strict' ? t.sendStrict : t.sendStd;
    return '<div class="pane"><div class="cmpbar"><label>' + esc(t.testModel) + ' <select><option>' + esc(t.inherit) + '</option></select></label>' +
      '<label><input type="checkbox" id="overrideToggle"' + (override ? ' checked' : '') + '> ' + esc(t.overrideLabel) + '</label>' +
      '<select id="rightModelSelect" aria-label="' + esc(t.rightAria) + '"' + (override ? '' : ' disabled') + '>' + modelOptions + '</select>' +
      levelSeg(t.levelAria, false) + '<span class="evalnote">' + esc(t.compareNote) + '</span></div>' +
      '<div class="cmpinput"><label for="cmpInput">' + esc(t.cmpSample) + '</label><textarea id="cmpInput" aria-label="' + esc(t.cmpAria) + '">' + esc(c.input) + '</textarea></div>' +
      '<div class="cmpgrid"><article class="cmpcard"><h3>' + esc(t.cmpOrigTitle) + ' <span class="cmptag">' + esc(t.cmpOrigTag) + '</span></h3><p>' + esc(origOut) + '</p></article>' +
      '<article class="cmpcard win"><h3>' + esc(t.cmpCurTitle) + ' <span class="cmptag">' + esc(t.cmpCurTag) + '</span></h3><p>' + esc(curOut) + '</p></article></div>' +
      '<div class="cmpacts"><button type="button" class="btn btn-primary" data-action="run-compare">' + esc(t.runCompare) + '</button>' +
      '<button type="button" class="btn" data-action="send-compare">' + esc(sendLabel) + '</button></div>' +
      '<div class="verdict">' + verdict + '</div>' +
      '<div class="defects"><strong>' + esc(t.defectsHead) + '</strong> <button type="button" class="linkbtn" data-action="bring-all">' + esc(t.bringAll) + '</button><ul class="advicelist">' + defects + '</ul></div>' +
      '<div class="panefoot"><span>' + esc(footLeft) + '</span><span>' + esc(footRight) + '</span></div></div>';
  }

  function renderRight() {
    var v = VIEWS[state.view];
    var rp = $('#rightPane');
    if (!rp) return;
    if (state.tplDrop === 'iter') closeTemplateDropdown();
    if (v.screen !== 'workbench') { rp.innerHTML = ''; return; }
    var t = T();
    var tabs = ['iteration', 'evaluate', 'compare'].map(function (tab, i) {
      var on = v.tab === tab;
      return '<button type="button" class="tab' + (on ? ' is-active' : '') + '" role="tab" id="tab-' + tab + '" aria-controls="pane-' + tab + '" aria-selected="' + on + '" tabindex="' + (on ? '0' : '-1') + '" data-tab-go="' + tab + '"><span class="tabnum">' + (i + 1) + '</span>' + esc(t.tabs[i]) + '</button>';
    }).join('');
    var iter = v.tab === 'iteration' ? renderIteration(v) : '<div class="pane"></div>';
    var ev = v.tab === 'evaluate' ? renderEvaluate(v) : '<div class="pane"></div>';
    var cmp = v.tab === 'compare' ? renderCompare(v) : '<div class="pane"></div>';
    rp.innerHTML = '<div class="tabs" role="tablist" aria-label="' + esc(lang === 'en' ? 'Result tabs' : '结果页签') + '">' + tabs + '</div>' +
      '<div class="tabpane" role="tabpanel" id="pane-iteration" aria-labelledby="tab-iteration"' + (v.tab === 'iteration' ? '' : ' hidden') + '>' + iter + '</div>' +
      '<div class="tabpane" role="tabpanel" id="pane-evaluate" aria-labelledby="tab-evaluate"' + (v.tab === 'evaluate' ? '' : ' hidden') + '>' + ev + '</div>' +
      '<div class="tabpane" role="tabpanel" id="pane-compare" aria-labelledby="tab-compare"' + (v.tab === 'compare' ? '' : ' hidden') + '>' + cmp + '</div>';
  }

  function updatePromptMode() {
    $$('[data-prompt-mode]').forEach(function (b) {
      var on = b.dataset.promptMode === state.promptMode;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    updateTemplateControls();
  }

  function updateCount() {
    var ta = $('#promptInput'), cc = $('#charCount'), hint = $('#overHint');
    if (!ta || !cc) return;
    var n = ta.value.length;
    cc.textContent = n.toLocaleString('en-US') + ' / 20,000 ' + (lang === 'en' ? 'chars' : '字');
    var over = n > 20000;
    cc.classList.toggle('over', over);
    $('#textareaShell').classList.toggle('is-over', over);
    ta.setAttribute('aria-invalid', over ? 'true' : 'false');
    if (hint) {
      hint.hidden = !over;
      hint.textContent = over ? (lang === 'en' ? (n - 20000) + ' over — trim to start.' : '超出 ' + (n - 20000) + ' 字，请精简后再开始') : '';
    }
    var run = $('#runBtn'), ev = $('#evalOnlyBtn');
    if (run) run.disabled = over;
    if (ev) ev.disabled = over;
  }

  function setTheme(theme) {
    state.theme = theme === 'dark' ? 'dark' : 'light';
    document.documentElement.dataset.theme = state.theme;
    $$('[data-theme-btn]').forEach(function (b) { b.classList.toggle('is-on', b.dataset.themeBtn === state.theme); });
    var tg = $('#themeToggle');
    if (tg) tg.textContent = state.theme === 'dark' ? '☀' : '◐';
  }

  function translateAttrs() {
    $$('[placeholder]').forEach(function (el) {
      if (el.closest('.proto-bar')) return;
      if (el.dataset.zhPlaceholder === undefined) el.dataset.zhPlaceholder = el.placeholder;
      var key = el.dataset.zhPlaceholder;
      el.placeholder = lang === 'en' && I18N.placeholder[key] ? I18N.placeholder[key] : key;
    });
    $$('[aria-label]').forEach(function (el) {
      if (el.closest('.proto-bar')) return;
      if (el.dataset.zhAria === undefined) el.dataset.zhAria = el.getAttribute('aria-label');
      var key = el.dataset.zhAria;
      el.setAttribute('aria-label', lang === 'en' && I18N.aria[key] ? I18N.aria[key] : key);
    });
    $$('[data-en-value]').forEach(function (el) {
      if (el.closest('.proto-bar')) return;
      if (el.dataset.zhValue === undefined) el.dataset.zhValue = el.defaultValue || el.value;
      el.value = lang === 'en' ? el.dataset.enValue : el.dataset.zhValue;
    });
  }

  function applyLang(next) {
    lang = next === 'en' ? 'en' : 'zh';
    document.documentElement.lang = lang === 'en' ? 'en-US' : 'zh-CN';
    var pInput = $('#promptInput');
    if (pInput && state.inputBuiltin) {
      state.inputValue = D().original;
      pInput.value = state.inputValue;
    }
    textNodes.forEach(function (item) {
      if (lang === 'en' && I18N.text[item.key] !== undefined) item.node.nodeValue = item.lead + I18N.text[item.key] + item.trail;
      else item.node.nodeValue = item.zh;
    });
    translateAttrs();
    $$('[data-lang-btn]').forEach(function (b) { b.classList.toggle('is-on', b.dataset.langBtn === lang); });
    var lt = $('#langToggle'); if (lt) lt.textContent = lang === 'en' ? 'English' : '中文';
    document.title = lang === 'en' ? 'Prompt Studio · Workspace hi-fi prototype · #15' : 'Prompt Studio · 工作台高保真交互原型 · #15';
    var liveToast = $('#toast');
    if (liveToast && liveToast.classList.contains('show') && liveToast.dataset.raw) {
      var rawKey = liveToast.dataset.raw;
      liveToast.textContent = lang === 'en' && I18N.toast[rawKey] ? I18N.toast[rawKey] : rawKey;
    }
    if (!state.compare.inputDirty) state.compare.input = D().compareInput;
    var keepDrop = state.tplDrop;
    renderSamples();
    renderRight();
    if (keepDrop) state.tplDrop = keepDrop;
    updateCount();
    updateTemplateControls();
    renderTemplateModal();
    renderTemplateDropdown();
  }

  var toastTimer = null;
  function toast(msg, rawKey) {
    var el = $('#toast');
    if (!el) return;
    if (rawKey !== undefined) el.dataset.raw = rawKey;
    el.textContent = msg;
    el.classList.add('show');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('show'); }, 1800);
  }
  function rawToast(key) { toast(lang === 'en' && I18N.toast[key] ? I18N.toast[key] : key, key); }

  function resetScene(name) {
    state.level = (name === 'evaluate-partial' || name === 'compare' || name === 'compare-override') ? 'strict' : 'standard';
    state.selectedPatches = name === 'patch-preview' ? { acceptance: true, edges: false } : { acceptance: true, edges: true };
    state.patchPreviewOpen = name === 'patch-preview';
    state.compare = { override: name === 'compare-override', ran: name === 'compare-override', rightModel: 'b', input: D().compareInput, inputDirty: false };
    state.currentVersion = 'v1';
    state.diffOpen = name === 'diff';
    state.microEdited = name === 'workbench-micro';
    state.editedV1 = null;
    state.v2Source = 'patch';
    state.v2Selected = ['acceptance', 'edges'];
    state.originalOverride = null;
    state.iterationNote = '';
    state.promptMode = 'user';
    state.optTemplate = { user: 'general', system: 'sys-role' };
    state.iterTemplate = { user: 'iter-targeted', system: 'iter-regression' };
    state.templateFilter = { promptType: 'all', purpose: 'all' };
    state.templateQuery = '';
    state.pageReturn = null;
    state.tplDrop = null;
    state.tplDropQuery = '';
    state.lastWorkbench = VIEWS[name] && VIEWS[name].screen === 'workbench' && name.indexOf('confirm-') !== 0 ? name : 'workbench-result';
    var tsearch = $('#templateSearch'); if (tsearch) tsearch.value = '';
    var dsearch = $('#tplDropSearch'); if (dsearch) dsearch.value = '';
    var ddrop = $('#tplDropdown'); if (ddrop) ddrop.hidden = true;
    state.inputBuiltin = true;
    state.inputValue = name === 'workbench-empty' ? '' : D().original;
  }

  function leavePage() {
    var back = state.pageReturn && state.pageReturn !== 'history' && state.pageReturn !== 'templates' ? state.pageReturn : 'workbench-result';
    state.pageReturn = null;
    setView(back);
  }

  function setView(name) {
    if (!VIEWS[name]) name = 'workbench-empty';
    closeTemplateDropdown();
    state.view = name;
    var v = VIEWS[name];
    if (v.screen === 'workbench' && name.indexOf('confirm-') !== 0) state.lastWorkbench = name;
    document.body.dataset.view = name;
    var ss = $('#viewSelect'); if (ss) ss.value = name;
    $$('[data-screen]').forEach(function (el) { el.hidden = el.dataset.screen !== v.screen; });
    $$('[data-show]').forEach(function (el) { el.hidden = !matchFlags(el.dataset.show, v.flags); });
    $$('.tab[data-tab]').forEach(function (el) { el.classList.toggle('is-active', el.dataset.tab === v.tab); });
    $$('[data-nav]').forEach(function (el) { el.classList.toggle('is-active', v.nav !== null && el.dataset.nav === v.nav); });
    var cb = $('#controlbar'); if (cb) cb.hidden = v.screen !== 'workbench';
    var idle = $('#actionIdle'), runRow = $('#actionRun');
    if (idle) idle.hidden = name === 'workbench-running';
    if (runRow) runRow.hidden = name !== 'workbench-running';
    var run = $('#runBtn');
    if (run) run.classList.toggle('btn-primary', name === 'workbench-empty');
    var hint = $('#runHint');
    if (hint) {
      var key = name === 'workbench-empty' ? 'empty' : name === 'workbench-result' ? 'result' : name === 'evaluate' ? 'evaluate' : name === 'compare' ? 'compare' : name === 'error' ? 'error' : name === 'workbench-micro' ? 'micro' : name === 'workbench-interrupted' ? 'interrupted' : name === 'workbench-running' ? 'running' : 'result';
      hint.textContent = T().runHints[key];
    }
    var ta = $('#promptInput');
    if (ta) ta.value = state.inputValue;
    updatePromptMode();
    updateCount();
    renderRight();
    if (name === 'templates') renderTemplateModal();
  }
  function selectScene(name) { resetScene(name); setView(name); }

  function isBuiltinText(val) {
    if (val === DEMO.zh.original || val === DEMO.en.original) return true;
    return DEMO[lang].samples.indexOf(val) !== -1 || DEMO.zh.samples.indexOf(val) !== -1 || DEMO.en.samples.indexOf(val) !== -1;
  }
  function syncInputFromDom() {
    var ta = $('#promptInput'); if (!ta) return;
    state.inputValue = ta.value;
    state.originalOverride = (ta.value && !isBuiltinText(ta.value)) ? ta.value : null;
  }
  function clearInput() {
    var ta = $('#promptInput');
    if (ta) ta.value = '';
    state.inputValue = ''; state.inputBuiltin = true; state.originalOverride = null;
    updateCount();
  }
  function startRun() {
    var ta = $('#promptInput'); if (!ta) return;
    if (ta.value.length > 20000) { updateCount(); return; }
    syncInputFromDom();
    state.currentVersion = 'v1'; state.editedV1 = null; state.microEdited = false; state.diffOpen = false;
    setView('workbench-running');
  }
  function startEvalOnly() {
    var ta = $('#promptInput'); if (!ta) return;
    if (ta.value.length > 20000) { updateCount(); return; }
    syncInputFromDom();
    setView('evaluate');
  }
  function resetV1() {
    state.editedV1 = null; state.microEdited = false; state.currentVersion = 'v1';
    setView('workbench-result');
  }
  function copyText(text) {
    function fallback() {
      var ta = document.createElement('textarea');
      ta.value = text; ta.setAttribute('readonly', 'readonly');
      ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); } catch (err) { /* 仅本地演示：剪贴板不可用时忽略 */ }
      ta.remove();
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).catch(fallback);
    } else fallback();
  }

  function handleAction(action, el) {
    var t = T(), d = D();
    switch (action) {
      case 'restore': {
        var ta = $('#promptInput'); if (ta) ta.value = d.original;
        state.inputValue = d.original; state.inputBuiltin = true; state.originalOverride = null; updateCount(); rawToast('已恢复草稿快照'); break;
      }
      case 'eval-only': startEvalOnly(); break;
      case 'toggle-diff': state.diffOpen = !state.diffOpen; renderRight(); break;
      case 'copy-result': copyText(getCurrentText()); rawToast('已复制优化结果'); break;
      case 'reset-v1': resetV1(); break;
      case 'iterate': {
        var it = $('#iterInput'); if (it) state.iterationNote = it.value;
        state.currentVersion = 'v1'; state.diffOpen = false; setView('workbench-running'); break;
      }
      case 're-evaluate': setView('evaluate'); break;
      case 'toggle-preview': state.patchPreviewOpen = !state.patchPreviewOpen; renderRight(); break;
      case 'apply-patches': {
        var ids = ['acceptance', 'edges'].filter(function (id) { return state.selectedPatches[id]; });
        if (!ids.length) break;
        state.v2Selected = ids; state.v2Source = 'patch'; state.currentVersion = 'v2'; state.microEdited = false; state.editedV1 = null; state.diffOpen = false; state.patchPreviewOpen = false;
        setView('workbench-result'); break;
      }
      case 'rewrite': {
        state.v2Selected = ['acceptance', 'edges']; state.v2Source = 'rewrite'; state.currentVersion = 'v2'; state.microEdited = false; state.editedV1 = null; state.diffOpen = false;
        setView('workbench-result'); break;
      }
      case 'retry-partial': state.level = 'strict'; setView('evaluate'); rawToast('已重试失败项，评估完整'); break;
      case 'run-compare': {
        var ci = $('#cmpInput'); if (ci) state.compare.input = ci.value;
        state.compare.ran = true; renderRight(); rawToast('已完成双栏实测'); break;
      }
      case 'send-compare': rawToast('已进入对比评估'); break;
      case 'bring-defect': {
        var idx = Number(el.dataset.index) || 0;
        state.iterationNote = d.defects[idx] || d.defects[0];
        state.currentVersion = 'v1'; state.microEdited = false; state.editedV1 = null; state.diffOpen = false;
        setView('workbench-result');
        var inp = $('#iterInput'); if (inp) inp.focus();
        break;
      }
      case 'bring-all': {
        state.iterationNote = d.defects.join(lang === 'en' ? '; ' : '；');
        state.currentVersion = 'v1'; state.microEdited = false; state.editedV1 = null; state.diffOpen = false;
        setView('workbench-result');
        var inp2 = $('#iterInput'); if (inp2) inp2.focus();
        break;
      }
      case 'copy-only': copyText(currentV1()); setView('workbench-result'); rawToast('已仅复制文本'); break;
      case 'fill-back': setView('workbench-result'); rawToast('已回填到对话'); break;
      case 'clone-template': {
        if (!findTemplate(el.dataset.template)) break;
        rawToast('已打开克隆模板');
        break;
      }
      case 'edit-template': {
        var editTpl = findTemplate(el.dataset.template);
        if (!editTpl) break;
        if (editTpl.owner !== 'mine') { rawToast('内置模板不可修改'); break; }
        rawToast('已打开编辑模板');
        break;
      }
      case 'delete-template': {
        var delTpl = findTemplate(el.dataset.template);
        if (!delTpl) break;
        if (delTpl.owner !== 'mine') { rawToast('内置模板不可修改'); break; }
        var defaults = { 'user-opt': 'general', 'system-opt': 'sys-role', 'user-iter': 'iter-targeted', 'system-iter': 'iter-regression' };
        var fallbackId = defaults[delTpl.promptType + '-' + delTpl.purpose];
        var fellBack = false;
        if (delTpl.purpose === 'opt' && state.optTemplate[delTpl.promptType] === delTpl.id) { state.optTemplate[delTpl.promptType] = fallbackId; fellBack = true; }
        if (delTpl.purpose === 'iter' && state.iterTemplate[delTpl.promptType] === delTpl.id) { state.iterTemplate[delTpl.promptType] = fallbackId; fellBack = true; }
        TEMPLATES.splice(TEMPLATES.indexOf(delTpl), 1);
        updateTemplateControls();
        renderTemplateModal();
        if (state.tplDrop) renderTemplateDropdown();
        rawToast(fellBack ? '已删除模板，已回退为默认' : '已删除自定义模板');
        break;
      }
      default: break;
    }
  }

  /* ---------- 事件委托 ---------- */
  document.addEventListener('click', function (e) {
    var target = e.target;
    if (!target || !target.closest) return;
    var dropBtn = target.closest('[data-tpl-drop]');
    if (dropBtn) {
      e.preventDefault();
      var dk = dropBtn.dataset.tplDrop;
      if (state.tplDrop === dk) closeTemplateDropdown(); else openTemplateDropdown(dk);
      return;
    }
    var pick = target.closest('[data-pick-template]');
    if (pick) {
      e.preventDefault();
      var picked = findTemplate(pick.dataset.pickTemplate);
      if (picked) {
        state.promptMode = picked.promptType;
        if (picked.purpose === 'opt') state.optTemplate[picked.promptType] = picked.id;
        else state.iterTemplate[picked.promptType] = picked.id;
        updatePromptMode();
        closeTemplateDropdown();
        rawToast('已应用模板');
      }
      return;
    }
    if (state.tplDrop && !target.closest('#tplDropdown') && !target.closest('[data-prompt-mode]')) closeTemplateDropdown();
    var go = target.closest('[data-go]');
    if (go) {
      e.preventDefault();
      var dest = go.dataset.go;
      if (go.dataset.keep === '1' && dest === 'workbench-empty') {
        setView(state.lastWorkbench || 'workbench-empty');
        return;
      }
      if (dest === 'history' || dest === 'templates') {
        if (state.view !== 'history' && state.view !== 'templates') state.pageReturn = state.view;
      }
      if (dest === 'workbench-empty') {
        if (go.dataset.clear || state.view !== 'workbench-empty') clearInput();
        state.currentVersion = 'v1'; state.microEdited = false; state.editedV1 = null; state.diffOpen = false;
      }
      setView(dest);
      return;
    }
    var ex = target.closest('[data-example]');
    if (ex) {
      var ta = $('#promptInput'), idx = Number(ex.dataset.example) || 0;
      var val = D().samples[idx] || D().samples[0];
      if (ta) ta.value = val;
      state.inputValue = val; state.inputBuiltin = true; state.originalOverride = null;
      updateCount();
      return;
    }
    var th = target.closest('[data-theme-btn]');
    if (th) { setTheme(th.dataset.themeBtn); return; }
    var la = target.closest('[data-lang-btn]');
    if (la) { applyLang(la.dataset.langBtn); return; }
    var lv = target.closest('[data-level]');
    if (lv) {
      if (lv.disabled) return;
      state.level = lv.dataset.level === 'strict' ? 'strict' : 'standard';
      renderRight();
      return;
    }
    var pm = target.closest('[data-prompt-mode]');
    if (pm) {
      state.promptMode = pm.dataset.promptMode === 'system' ? 'system' : 'user';
      updatePromptMode();
      if (state.tplDrop) {
        state.tplDropQuery = '';
        var dsi = $('#tplDropSearch'); if (dsi) dsi.value = '';
        renderTemplateDropdown();
      }
      return;
    }
    var tf = target.closest('[data-template-filter]');
    if (tf) { state.templateFilter[tf.dataset.templateFilter] = tf.dataset.templateValue; renderTemplateModal(); return; }
    var tab = target.closest('[data-tab-go]');
    if (tab) {
      var name = tab.dataset.tabGo === 'iteration' ? 'workbench-result' : tab.dataset.tabGo === 'evaluate' ? 'evaluate' : 'compare';
      state.diffOpen = false;
      setView(name);
      return;
    }
    var ver = target.closest('[data-version]');
    if (ver) {
      state.currentVersion = ver.dataset.version;
      if (state.currentVersion === 'original') state.diffOpen = false;
      renderRight();
      return;
    }
    var actionEl = target.closest('[data-action]');
    if (actionEl) { e.preventDefault(); handleAction(actionEl.dataset.action, actionEl); return; }
    var tst = target.closest('[data-toast]');
    if (tst) { rawToast(tst.dataset.toast); return; }
  });

  document.addEventListener('change', function (e) {
    var t = e.target;
    if (!t) return;
    if (t.id === 'viewSelect') { selectScene(t.value); return; }
    if (t.id === 'viewportSelect') { setViewport(t.value); return; }
    if (t.id === 'overrideToggle') { state.compare.override = t.checked; if (t.checked && state.compare.rightModel === 'same') state.compare.rightModel = 'b'; renderRight(); return; }
    if (t.id === 'rightModelSelect') { state.compare.rightModel = t.value; renderRight(); return; }
    var patch = t.closest('[data-patch]');
    if (patch) {
      state.selectedPatches[patch.dataset.patch] = patch.checked;
      renderRight();
      return;
    }
  });

  document.addEventListener('input', function (e) {
    var t = e.target;
    if (!t) return;
    if (t.id === 'tplDropSearch') { state.tplDropQuery = t.value; renderTemplateDropdown(); return; }
    if (t.id === 'templateSearch') { state.templateQuery = t.value; renderTemplateModal(); return; }
    if (t.id === 'promptInput') {
      state.inputValue = t.value; state.inputBuiltin = false; state.originalOverride = null;
      updateCount();
      return;
    }
    if (t.id === 'resultText') {
      state.editedV1 = t.innerText; state.microEdited = true; state.currentVersion = 'v1';
      var eb = $('#editBanner'); if (eb) eb.hidden = false;
      if (window.__editTimer) clearTimeout(window.__editTimer);
      window.__editTimer = setTimeout(function () {
        if (state.view !== 'workbench-running' && state.currentVersion === 'v1') renderRight();
      }, 900);
      return;
    }
    if (t.id === 'cmpInput') { state.compare.input = t.value; state.compare.inputDirty = true; return; }
    if (t.id === 'iterInput') { state.iterationNote = t.value; return; }
  });

  function setViewport(vp) {
    var ok = ['desktop', 'narrow', 'phone'];
    closeTemplateDropdown();
    state.vp = ok.indexOf(vp) !== -1 ? vp : 'desktop';
    var stage = $('#stage'); if (stage) stage.dataset.vp = state.vp;
    var vs = $('#viewportSelect'); if (vs) vs.value = state.vp;
  }

  document.addEventListener('keydown', function (e) {
    var t = e.target;
    var editing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      if (VIEWS[state.view].screen !== 'workbench' || state.view === 'workbench-running') return;
      e.preventDefault();
      var ta = $('#promptInput');
      if (ta && ta.value.length > 20000) { updateCount(); return; }
      startRun();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && (e.key === 'z' || e.key === 'Z') && !editing && VIEWS[state.view].screen === 'workbench' && (state.microEdited || state.editedV1 !== null)) {
      e.preventDefault(); resetV1(); return;
    }
    if (e.key === 'Escape') {
      if (state.tplDrop) { closeTemplateDropdown(); return; }
      if (state.view === 'patch-preview') { state.patchPreviewOpen = false; setView('evaluate'); return; }
      if (state.view === 'evaluate' && state.patchPreviewOpen) { state.patchPreviewOpen = false; renderRight(); return; }
      if (state.view === 'templates' || state.view === 'history') { leavePage(); return; }
      var dismiss = VIEWS[state.view].dismissTo;
      if (dismiss) { setView(dismiss); return; }
      return;
    }
    if (editing) return;
    if (e.key === '?') {
      if (VIEWS[state.view].screen === 'workbench') { setView('shortcuts'); return; }
      if (state.view === 'shortcuts') { setView('workbench-result'); return; }
    }
    if ((e.key === '1' || e.key === '2' || e.key === '3') && VIEWS[state.view].screen === 'workbench') {
      e.preventDefault();
      setView(e.key === '1' ? 'workbench-result' : e.key === '2' ? 'evaluate' : 'compare');
    }
  });

  /* ---------- 静态按钮 ---------- */
  var viewSel = $('#viewSelect'); if (viewSel) viewSel.addEventListener('change', function () { selectScene(viewSel.value); });
  var vpSel = $('#viewportSelect'); if (vpSel) vpSel.addEventListener('change', function () { setViewport(vpSel.value); });
  var themeToggle = $('#themeToggle'); if (themeToggle) themeToggle.addEventListener('click', function () { setTheme(state.theme === 'dark' ? 'light' : 'dark'); });
  var langToggle = $('#langToggle'); if (langToggle) langToggle.addEventListener('click', function () { applyLang(lang === 'zh' ? 'en' : 'zh'); });
  var runBtn = $('#runBtn'); if (runBtn) runBtn.addEventListener('click', startRun);
  var evalOnly = $('#evalOnlyBtn'); if (evalOnly) evalOnly.addEventListener('click', startEvalOnly);
  var promptInput = $('#promptInput');
  if (promptInput) promptInput.addEventListener('input', function () {
    state.inputValue = promptInput.value; state.inputBuiltin = false; state.originalOverride = null; updateCount();
  });

  /* ---------- URL 参数白名单：?theme=dark&lang=en&vp=phone#evaluate ---------- */
  var q = new URLSearchParams(location.search);
  var qTheme = q.get('theme'); if (qTheme === 'light' || qTheme === 'dark') setTheme(qTheme);
  var qVp = q.get('vp'); if (qVp === 'desktop' || qVp === 'narrow' || qVp === 'phone') setViewport(qVp);
  var qLang = q.get('lang'); if (qLang === 'en') applyLang('en');
  var hashName = location.hash.slice(1);
  selectScene(VIEWS[hashName] ? hashName : 'workbench-empty');
})();
