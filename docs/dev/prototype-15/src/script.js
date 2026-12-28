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
      sourceModel: '来源 · 模型生成', sourcePatch: '来源 · 补丁', sourceRewrite: '来源 · 评估重写', sourceIter: '来源 · 迭代',
      sourceCopy: function (n) { return '来源 · 复制自原链 v' + n; },
      nodeOriginal: '原文', nodeV1: 'v1 · 优化', nodeV1Copy: 'v1 · 复制', nodeV2: 'v2 · 补丁', versionCount: '版本链 · 2 个版本',
      nodeLabelFor: function (n, kind) {
        if (kind === 'iter') return 'v' + n + ' · 迭代';
        if (kind === 'rewrite') return 'v' + n + ' · 重写';
        if (kind === 'patch') return 'v' + n + ' · 补丁';
        if (kind === 'copy') return 'v' + n + ' · 复制';
        return 'v' + n + ' · 优化';
      },
      copy: '复制', diff: 'Diff',
      thinkSummary: '思考过程 · 1,028 字 · 已折叠（流式时展开，不混入正文）',
      thinkBody: '原句只有意图，没有角色、受众和验收标准。先补角色与输出结构，再把三条需求拆成可测试的验收标准；对缺失信息标「假设」，不编造数据。',
      editBanner: '✎ 已微调 · 仅更新当前版本 · ', resetV1: '重置为生成原文',
      abortedBadge: '已中断',
      stopBanner: '已停止生成 · 已保留 62% 内容 · ', resume: '继续生成', stopTail: ' · 已用的 Token 不退回',
      iterPlaceholder: '输入本轮修改方向… 例如：再精简 30%', iterAria: '迭代意见', iterBtn: '继续优化',
      iterCapPlaceholder: '已达 v6 上限，复制新链后可继续迭代', iterHistPlaceholder: '历史快照只读，复制新链后可继续迭代',
      copyChainPlain: '复制为新链', copyChainBtn: function (v) { return '复制 ' + v + ' 为新链'; },
      capTitle: '已达单链上限 v6', capBody: '共 6 个版本，不能继续迭代或生成 v7；复制任一版本为新链后可继续。', capCopyBtn: '复制 v6 为新链',
      capToast: '已达单链上限 v6，请复制任一版本为新链',
      copyToast: function (v) { return '已复制 v' + v + ' 为新链 v1 · 还可追加 5 个版本至 v6'; },
      copyNote: function (from, remain) { return '新链 v1 · 复制自原链 v' + from + ' · 还可追加 ' + remain + ' 个版本至 v6'; },
      copyHistoryHint: '历史快照只读 · 复制任一版本为新链后可继续迭代',
      generatedToast: function (v, kind) { return '已生成 ' + v + ' · ' + kind; },
      stopLanded: function (v) { return '已落盘为 ' + v + '（占 1 个版本号） · '; },
      diffTitleFor: function (from, to) { return 'Diff · ' + from + ' → ' + to; },
      evalBtn: '发起评估', refillBtn: '回填到对话',
      resultAria: '优化结果正文', resultFootLeft: '本轮 1.2s · 1,205 Token · TTFT 0.38s', resultFootRight: '本地演示数据',
      diffTitleV1: 'Diff · 原文 → v1', diffTitleV2: 'Diff · v1 → v2', diffTitleMicro: 'Diff · 生成原文 → 已微调文本', diffNone: '没有差异',
    runningTitle: '正在生成 v1 · 已接收 48%', runningTitleFor: function (n) { return '正在生成 v' + n + ' · 已接收 48%'; }, runningFootLeft: '流式运行中 · 可展开思考过程', runningFootRight: '0.8s · 已用 640 Token', runningTime: '0.8s',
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
      applyPatches: '一键应用补丁 → 生成新版本',
      selectedCount: function (n, target, atCap) { return atCap ? '已达 v6 上限 · 不可再生成新版本' : '勾选 ' + n + ' / 2 · 将新建 v' + target; },
      previewCapFor: function (from, target) { return '预览：' + from + ' → v' + target + '（仅已勾选补丁）'; },
      previewCapLimit: function (from) { return '预览：' + from + ' + 已勾选补丁（已达上限，仅预览）'; },
      rewriteBtn: '基于评估结果定向重写 → 生成新版本',
      footStd: '评估 1.4s · 980 Token（1 次综合 Judge）', footStrict: '评估 2.1s · 2,806 Token（3× Judge）', footPartial: '评估 2.1s · 已用 1,870 Token（3× Judge，1 项超时）',
      footStale: '过期于 14:32 · 引用 v1', footDemo: '引用 v1 · 本地演示数据', footPartialRight: 'status: partial · 引用 v1', partialNote: '完整评估后才能生成补丁计划。',
      testModel: '测试模型', inherit: '继承主模型', overrideLabel: '右列单独覆写模型', rightAria: '右列模型', sameModel: '同主模型', modelB: '备用模型 B', modelC: '备用模型 C',
      compareNote: '同一输入 · 两次调用', cmpSample: '同输入测试样本（可编辑）', cmpAria: '同输入测试样本',
      cmpOrigTitle: '原始提示词 · 实测输出', cmpOrigTag: '原始', cmpCurTitle: '当前版本 · 实测输出', cmpCurTag: function (v) { return '当前 ' + v + ' ✓'; },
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
      runHints: { empty: '默认最短主路径', result: '继续优化或重新开始', evaluate: '可重新开始优化', compare: '可重新开始优化', error: '已保留输入，可直接重试', micro: '已就地更新当前版本', interrupted: '已保留部分内容', running: '正在流式生成' },
      histRanges: { all: '全部时间', today: '今天', yesterday: '昨天', week: '近 7 天' },
      histFoot: function (n) { return '共 ' + n + ' 条版本链 · 上限 100 条 · 隐私模式下不落盘'; },
      histEvalNone: '未评估',
      histEval: function (score, delta, ref) { return '评估 ' + score + ' · ' + delta + '（引用 ' + ref + '）'; },
      histSource: '来源 ',
      histCreatedPrefix: '创建于 ',
      histDelete: '删除', histClose: '关闭', histUse: '使用',
      histOrigLabel: '原始提示词', histNoteLabel: '迭代说明', histOutLabel: '优化后',
      histEmptyTitle: '暂无历史记录', histEmptySub: '完成一次优化后，版本链会出现在这里。',
      histNoMatchTitle: '没有匹配的历史记录', histNoMatchSub: '换个关键词或时间范围试试。',
      histDetailAria: '历史记录详情', histListAria: '历史记录列表',
      histSrcModel: '模型生成', histSrcIter: '迭代', histSrcPatch: '补丁', histSrcRewrite: '评估重写',
      histSrcCopy: function (n) { return '复制自原链 v' + n; },
      copyOnCard: '复制为新链',
      histNodeV2Rewrite: 'v2 · 重写', histNodeV2Iter: 'v2 · 迭代',
      versionCountOf: function (n) { return '版本链 · ' + n + ' 个版本 · ' + (n >= 6 ? '已达上限 v6' : '还可追加 ' + (6 - n) + ' 个'); },
      histEvalTitle: '评估摘要',
      histEvalRef: function (ref) { return '评估引用 ' + ref; },
      histEvalDelta: function (d) { return '较原始提示词基线 ' + d; },
      histVerEval: function (score, delta) { return '评估 ' + score + ' · ' + delta; },
      histEvalNote: '历史记录只保留评估摘要，未保存完整维度、改进建议与补丁计划。',
      histEvalEmptyTitle: '尚未评估这条历史记录', histEvalEmptySub: '该记录没有关联的评估结果。',
      histCompareEmptyTitle: '没有对比实测数据', histCompareEmptySub: '历史快照只恢复原始提示词与版本链，对比实测未随记录保存。',
      histSnapshotFoot: function (v) { return '历史快照 · 只读 · 当前 ' + v; },
      histLoadedToast: '已载入工作台'
    },
    en: {
      tabs: ['Optimize & iterate', 'Evaluation', 'Compare'],
      emptyTitle: 'The right side is still empty.',
      emptySub: 'Write something to improve on the left, then hit “Optimize”. Or try a zero-token example first to see around the workshop.',
      sampleCapLeft: 'Zero-token examples',
      sampleCapRight: 'Zero-token examples · no tokens used',
      emptyFoot: 'Tip: press Ctrl+Enter to start optimizing',
      sourceModel: 'Source · Model generated', sourcePatch: 'Source · Patch', sourceRewrite: 'Source · Eval rewrite', sourceIter: 'Source · Iteration',
      sourceCopy: function (n) { return 'Source · Copied from original chain v' + n; },
      nodeOriginal: 'Original', nodeV1: 'v1 · Optimized', nodeV1Copy: 'v1 · Copy', nodeV2: 'v2 · Patch', versionCount: 'Version chain · 2 versions',
      nodeLabelFor: function (n, kind) {
        if (kind === 'iter') return 'v' + n + ' · Iteration';
        if (kind === 'rewrite') return 'v' + n + ' · Rewrite';
        if (kind === 'patch') return 'v' + n + ' · Patch';
        if (kind === 'copy') return 'v' + n + ' · Copy';
        return 'v' + n + ' · Optimized';
      },
      copy: 'Copy', diff: 'Diff',
      thinkSummary: 'Reasoning · 1,028 chars · collapsed (expands while streaming, kept out of output)',
      thinkBody: 'The original only states intent — no role, audience, or acceptance criteria. Add role and output structure first, then turn the three needs into testable acceptance criteria. Mark missing details as “assumption”; never invent data.',
      editBanner: '✎ Edited · updates the current version only · ', resetV1: 'Reset to generated text',
      abortedBadge: 'Aborted',
      stopBanner: 'Generation stopped · 62% kept · ', resume: 'Resume', stopTail: ' · Used tokens are not refunded',
      iterPlaceholder: 'Describe the change for this round… e.g. trim another 30%', iterAria: 'Iteration feedback', iterBtn: 'Keep optimizing',
      iterCapPlaceholder: 'v6 limit reached — copy to a new chain to keep iterating', iterHistPlaceholder: 'Read-only history snapshot — copy to a new chain to keep iterating',
      copyChainPlain: 'Copy to new chain', copyChainBtn: function (v) { return 'Copy ' + v + ' to new chain'; },
      capTitle: 'v6 limit reached', capBody: 'This chain has 6 versions. You cannot iterate or create v7. Copy any version to a new chain to continue.', capCopyBtn: 'Copy v6 to new chain',
      capToast: 'v6 limit reached — copy a version to a new chain to continue',
      copyToast: function (v) { return 'Copied v' + v + ' as new chain v1 · 5 more versions available up to v6'; },
      copyNote: function (from, remain) { return 'New chain v1 · Copied from original chain v' + from + ' · ' + remain + ' more versions available up to v6'; },
      copyHistoryHint: 'History snapshot is read-only · Copy any version to a new chain to keep iterating',
      generatedToast: function (v, kind) { return 'Created ' + v + ' · ' + kind; },
      stopLanded: function (v) { return 'Saved as ' + v + ' (uses 1 version slot) · '; },
      diffTitleFor: function (from, to) { return 'Diff · ' + from + ' → ' + to; },
      evalBtn: 'Run evaluation', refillBtn: 'Fill back to chat',
      resultAria: 'Optimized result body', resultFootLeft: 'This run 1.2s · 1,205 tokens · TTFT 0.38s', resultFootRight: 'Local demo data',
      diffTitleV1: 'Diff · Original → v1', diffTitleV2: 'Diff · v1 → v2', diffTitleMicro: 'Diff · Generated text → Edited text', diffNone: 'No differences',
    runningTitle: 'Generating v1 · 48% received', runningTitleFor: function (n) { return 'Generating v' + n + ' · 48% received'; }, runningFootLeft: 'Streaming · reasoning can be expanded', runningFootRight: '0.8s · 640 tokens used', runningTime: '0.8s',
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
      applyPatches: 'Apply patches → new version',
      selectedCount: function (n, target, atCap) { return atCap ? 'v6 limit reached · no new version can be created' : n + ' / 2 selected · creates v' + target; },
      previewCapFor: function (from, target) { return 'Preview: ' + from + ' → v' + target + ' (selected patches only)'; },
      previewCapLimit: function (from) { return 'Preview: ' + from + ' + selected patches (limit reached, preview only)'; },
      rewriteBtn: 'Rewrite from evaluation → new version',
      footStd: 'Evaluated in 1.4s · 980 tokens (1 comprehensive Judge)', footStrict: 'Evaluated in 2.1s · 2,806 tokens (3× Judge)', footPartial: 'Evaluated in 2.1s · 1,870 tokens used (3× Judge, 1 timed out)',
      footStale: 'Stale since 14:32 · refers to v1', footDemo: 'Refers to v1 · local demo data', footPartialRight: 'status: partial · refers to v1', partialNote: 'A patch plan is available only after a complete evaluation.',
      testModel: 'Test model', inherit: 'Inherit main model', overrideLabel: 'Override model for right column', rightAria: 'Right-column model', sameModel: 'Same as main', modelB: 'Backup model B', modelC: 'Backup model C',
      compareNote: 'One input · two calls', cmpSample: 'Shared test input (editable)', cmpAria: 'Shared test input',
      cmpOrigTitle: 'Original prompt · live output', cmpOrigTag: 'Original', cmpCurTitle: 'Current version · live output', cmpCurTag: function (v) { return 'Current ' + v + ' ✓'; },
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
      runHints: { empty: 'Default shortest path', result: 'Keep optimizing or start over', evaluate: 'You can start optimizing again', compare: 'You can start optimizing again', error: 'Input kept — retry directly', micro: 'Current version updated in place', interrupted: 'Partial content kept', running: 'Streaming' },
      histRanges: { all: 'All time', today: 'Today', yesterday: 'Yesterday', week: 'Last 7 days' },
      histFoot: function (n) { return n + (n === 1 ? ' version chain' : ' version chains') + ' · limit 100 · not saved in privacy mode'; },
      histEvalNone: 'Not evaluated',
      histEval: function (score, delta, ref) { return 'Eval ' + score + ' · ' + delta + ' (refers to ' + ref + ')'; },
      histSource: 'Source: ',
      histCreatedPrefix: 'Created ',
      histDelete: 'Delete', histClose: 'Close', histUse: 'Use',
      histOrigLabel: 'Original prompt', histNoteLabel: 'Iteration note', histOutLabel: 'Optimized',
      histEmptyTitle: 'No history yet', histEmptySub: 'Finish one optimization and its version chain will appear here.',
      histNoMatchTitle: 'No matching history', histNoMatchSub: 'Try another keyword or time range.',
      histDetailAria: 'History entry details', histListAria: 'History list',
      histSrcModel: 'Model generated', histSrcIter: 'Iteration', histSrcPatch: 'Patch', histSrcRewrite: 'Eval rewrite',
      histSrcCopy: function (n) { return 'Copied from original chain v' + n; },
      copyOnCard: 'Copy to new chain',
      histNodeV2Rewrite: 'v2 · Rewrite', histNodeV2Iter: 'v2 · Iteration',
      versionCountOf: function (n) { return 'Version chain · ' + n + (n === 1 ? ' version' : ' versions') + ' · ' + (n >= 6 ? 'v6 limit reached' : (6 - n) + ' more available'); },
      histEvalTitle: 'Evaluation summary',
      histEvalRef: function (ref) { return 'Evaluation refers to ' + ref; },
      histEvalDelta: function (d) { return 'vs. original prompt baseline ' + d; },
      histVerEval: function (score, delta) { return 'Eval ' + score + ' · ' + delta; },
      histEvalNote: 'History keeps only the evaluation summary; full dimensions, suggestions, and patch plans are not stored.',
      histEvalEmptyTitle: 'This history entry has not been evaluated', histEvalEmptySub: 'No evaluation result is linked to this record.',
      histCompareEmptyTitle: 'No side-by-side test data', histCompareEmptySub: 'A history snapshot restores only the original prompt and version chain; side-by-side tests are not saved with it.',
      histSnapshotFoot: function (v) { return 'History snapshot · read-only · current ' + v; },
      histLoadedToast: 'Loaded into workspace'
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
  var TEMPLATES_SEED = JSON.parse(JSON.stringify(TEMPLATES));

  var HISTORY_SEED = [
    {
      id: 'dep-upgrade', templateId: 'general', promptType: 'user', created: '2026/12/27 22:02:58',
      original: {
        zh: '我想要升级依赖，具体是：\n```\nMinor  Backwards-compatible features\n@types/react  ^19.2.0 → ^19.3.4\npnpm          12.30.1 → 12.31.0\n\nMajor  Potentially breaking API changes\n@types/node   ^24.0.0 → ^26.6.12\ntypescript    ^5.9.3 → ^7.1.2\n```\n帮我制定一个升级计划',
        en: 'I want to upgrade dependencies, specifically:\n```\nMinor  Backwards-compatible features\n@types/react  ^19.2.0 → ^19.3.4\npnpm          12.30.1 → 12.31.0\n\nMajor  Potentially breaking API changes\n@types/node   ^24.0.0 → ^26.6.12\ntypescript    ^5.9.3 → ^7.1.2\n```\nHelp me put together an upgrade plan.'
      },
      versions: [
        {
          n: 1, kind: 'model', time: '2026/12/27 22:03:07',
          text: {
            zh: '# 依赖升级计划\n\n## 一、升级范围\n- Minor（向后兼容）：`@types/react` ^19.2.0 → ^19.3.4、`pnpm` 12.30.1 → 12.31.0。\n- Major（可能不兼容）：`@types/node` ^24.0.0 → ^26.6.12、`typescript` ^5.9.3 → ^7.1.2。\n\n## 二、执行步骤\n1. 冻结变更窗口：确认 CI 基线全绿，记录当前 lockfile 与构建耗时。\n2. 先做 Minor：升级 `@types/react` 与 `pnpm`，重新生成 lockfile，跑类型检查、单测和构建。\n3. 再做 Major：先升级 `@types/node`，处理类型报错；再升级 `typescript`，逐项修复新版本诊断。\n4. 每批单独提交，保留可回滚的变更集。\n\n## 三、验证清单\n- `pnpm install --frozen-lockfile` 可复现安装。\n- 类型检查、单测、构建、关键页面冒烟全部通过。\n- 记录构建耗时与产物体积变化。\n\n## 四、风险与回滚\n- TypeScript 7 与 Node 类型升级可能引入大量类型错误；按包拆分提交。\n- 若任一阶段阻塞，回滚该阶段提交并恢复 lockfile，不回滚已通过的批次。',
            en: '# Dependency upgrade plan\n\n## 1. Scope\n- Minor (backwards-compatible): `@types/react` ^19.2.0 → ^19.3.4, `pnpm` 12.30.1 → 12.31.0.\n- Major (possibly breaking): `@types/node` ^24.0.0 → ^26.6.12, `typescript` ^5.9.3 → ^7.1.2.\n\n## 2. Steps\n1. Freeze a change window: confirm a green CI baseline and record the current lockfile and build time.\n2. Do Minor first: upgrade `@types/react` and `pnpm`, regenerate the lockfile, then run type-check, unit tests, and build.\n3. Then do Major: upgrade `@types/node` and fix type errors first; upgrade `typescript` next and fix new diagnostics one by one.\n4. Commit each batch separately so every change set can be rolled back.\n\n## 3. Verification checklist\n- `pnpm install --frozen-lockfile` reproduces the install.\n- Type-check, unit tests, build, and key-page smoke tests all pass.\n- Record changes in build time and bundle size.\n\n## 4. Risk and rollback\n- TypeScript 7 and Node type upgrades may cause many type errors; split commits per package.\n- If a stage is blocked, revert that stage and restore the lockfile without reverting batches that already passed.'
          }
        },
        {
          n: 2, kind: 'iter', time: '2026/12/27 22:03:19',
          note: { zh: '按 Minor / Major 分批，并补充每一步的验证与回滚做法', en: 'Split Minor / Major into batches and add verification and rollback for each step' },
          text: {
            zh: '# 依赖升级计划（分两批实施）\n\n## 批次 A · Minor：低风险，先合入\n范围：`@types/react` ^19.2.0 → ^19.3.4；`pnpm` 12.30.1 → 12.31.0。\n\n1. 从主干拉出升级分支，保存当前 lockfile 和 CI 基线。\n2. 只改 Minor 两个依赖，执行 `pnpm install` 并提交 lockfile。\n3. 验证：`pnpm install --frozen-lockfile`、类型检查、单测、构建全部通过后合入。\n4. 回滚：若安装或构建失败，恢复本批次的 lockfile 提交即可，不影响主干。\n\n## 批次 B · Major：隔离验证，逐包推进\n范围：`@types/node` ^24.0.0 → ^26.6.12；`typescript` ^5.9.3 → ^7.1.2。\n\n1. 先升级 `@types/node`，单独提交并修复类型报错。\n2. 验证：全量类型检查通过、单测和构建通过、关键页面冒烟通过，再进入下一步。\n3. 再升级 `typescript`，按诊断类别逐项修复，不顺手改业务逻辑。\n4. 验证：CI 全绿，记录构建耗时和产物体积变化；回滚时只恢复 TypeScript 升级提交和 lockfile。\n\n## 最终验收\n- 两项 Major 均通过完整验证，且无新增阻塞级类型错误。\n- 任一批次失败都可独立回滚，不牵连已通过批次。',
            en: '# Dependency upgrade plan (two batches)\n\n## Batch A · Minor: low risk, merge first\nScope: `@types/react` ^19.2.0 → ^19.3.4; `pnpm` 12.30.1 → 12.31.0.\n\n1. Branch from main and save the current lockfile and CI baseline.\n2. Change only the two Minor dependencies, run `pnpm install`, and commit the lockfile.\n3. Verify: `pnpm install --frozen-lockfile`, type-check, unit tests, and build all pass before merging.\n4. Rollback: if install or build fails, restore this batch lockfile commit; main is unaffected.\n\n## Batch B · Major: isolate verification, one package at a time\nScope: `@types/node` ^24.0.0 → ^26.6.12; `typescript` ^5.9.3 → ^7.1.2.\n\n1. Upgrade `@types/node` first, commit separately, and fix type errors.\n2. Verify: full type-check passes, unit tests and build pass, and key-page smoke tests pass before moving on.\n3. Upgrade `typescript` next, fix diagnostics by category, and do not refactor business logic along the way.\n4. Verify: CI is green and build time and bundle size changes are recorded; rollback restores only the TypeScript upgrade commit and lockfile.\n\n## Final acceptance\n- Both Major upgrades pass full verification with no new blocking type errors.\n- Any failed batch can be rolled back independently without touching a batch that already passed.'
          }
        }
      ],
      evaluation: null
    },
    {
      id: 'billing-requirement', templateId: 'general', promptType: 'user', created: '2026/12/27 14:30:05',
      original: { zh: DEMO.zh.original, en: DEMO.en.original },
      versions: [
        { n: 1, kind: 'model', time: '2026/12/27 14:31:22', text: { zh: DEMO.zh.v1, en: DEMO.en.v1 } },
        { n: 2, kind: 'patch', time: '2026/12/27 14:32:10', text: { zh: buildV2('zh', ['acceptance', 'edges']), en: buildV2('en', ['acceptance', 'edges']) } }
      ],
      evaluation: { score: 71, delta: 24, ref: 'v1' }
    },
    {
      id: 'vague-requirement', templateId: 'general', promptType: 'user', created: '2026/12/27 11:06:02',
      original: { zh: DEMO.zh.samples[0], en: DEMO.en.samples[0] },
      versions: [
        {
          n: 1, kind: 'model', time: '2026/12/27 11:08:20',
          text: {
            zh: '你是一名资深产品经理。请把下面这句需求改写成可直接排期开发的说明，保留原意，不编造信息。\n\n原始需求：帮我把这个需求写清楚一点，我想让开发能直接照着做。\n\n请按以下结构输出：\n1. 一句话目标：用可验证的结果描述要解决什么问题。\n2. 用户与场景：谁在什么情况下遇到什么问题。\n3. 功能范围：拆分 3–5 条可交付能力，标注优先级。\n4. 验收标准：每条用 Given / When / Then 描述可测试结果。\n5. 边界与假设：列出不做什么、已知限制与待确认问题（最多 3 个）。\n\n约束：缺失信息标为「假设」；避免“优化体验”“尽快完成”等不可验证表述。',
            en: 'You are a senior product manager. Rewrite the requirement below into a brief that engineering can schedule and build directly. Keep the original intent and do not invent facts.\n\nOriginal request: Help me make this requirement clearer; I want engineering to follow it directly.\n\nUse this structure:\n1. One-line goal: describe the outcome to achieve in verifiable terms.\n2. User and scenario: who faces what problem, and when.\n3. Scope: break it into 3–5 deliverable capabilities and mark priority.\n4. Acceptance criteria: describe each testable result as Given / When / Then.\n5. Boundaries and assumptions: list what is out of scope, known limits, and at most 3 open questions.\n\nConstraints: mark missing information as “Assumption”; avoid unverifiable phrases such as “improve the experience” or “finish as soon as possible”.'
          }
        }
      ],
      evaluation: { score: 78, delta: 20, ref: 'v1' }
    },
    {
      id: 'quarterly-reminder', templateId: 'weekly', promptType: 'user', created: '2026/12/26 20:12:30',
      original: { zh: '给团队写一封季度报告催交通知', en: 'Draft a quarterly report reminder for the team' },
      versions: [
        {
          n: 1, kind: 'model', time: '2026/12/26 20:13:18',
          text: {
            zh: '主题：请于本周五前提交 Q4 季度报告\n\n各位同事：\n\n本季度已进入收尾阶段，请大家整理 Q4 关键成果、数据指标、风险与下季度计划，并于本周五 18:00 前提交至共享文档。\n\n提交时请确认：\n1. 关键数据注明口径与来源；\n2. 风险项写明影响范围与所需支持；\n3. 下季度目标尽量量化。\n\n如需延期，请提前告知并说明预计提交时间。感谢配合！',
            en: 'Subject: Please submit your Q4 report by Friday\n\nHi team,\n\nAs the quarter wraps up, please summarize your Q4 key outcomes, metrics, risks, and next-quarter plans, and submit them to the shared document by Friday at 18:00.\n\nBefore submitting, please check:\n1. Key figures include their definition and source;\n2. Risks state their impact and the support needed;\n3. Next-quarter goals are quantified where possible.\n\nIf you need an extension, please tell me in advance with an expected submission time. Thank you!'
          }
        },
        {
          n: 2, kind: 'rewrite', time: '2026/12/26 20:15:05',
          text: {
            zh: '**主题：Q4 季度报告 · 本周五 18:00 截止**\n\n各位同事：\n\n请在本周五 18:00 前，将 Q4 季度报告填写至共享文档。\n\n每份报告需包含：\n- 3–5 项关键成果，附数据与口径；\n- 主要风险、影响范围及所需支持；\n- 下季度目标，尽量量化。\n\n无法按时提交请提前说明预计时间。感谢配合。',
            en: '**Subject: Q4 report · due Friday at 18:00**\n\nHi team,\n\nPlease complete your Q4 report in the shared document by Friday at 18:00.\n\nEach report should include:\n- 3–5 key outcomes with figures and definitions;\n- Main risks, their impact, and the support needed;\n- Next-quarter goals, quantified where possible.\n\nIf you cannot submit on time, please tell me your expected timing in advance. Thank you.'
          }
        }
      ],
      evaluation: null
    },
    {
      id: 'mock-interview', templateId: 'general', promptType: 'user', created: '2026/12/26 18:00:14',
      original: { zh: DEMO.zh.samples[2], en: DEMO.en.samples[2] },
      versions: [
        {
          n: 1, kind: 'model', time: '2026/12/26 18:02:40',
          text: {
            zh: '你是一名资深面试官，拥有 10 年以上一线研发与招聘经验。请根据我提供的简历和岗位方向进行一对一模拟面试。\n\n【流程】\n1. 开场先确认目标岗位与我的薄弱点，用一句话说明本轮重点。\n2. 每次只问一个问题，从项目经历逐步深入到技术原理、权衡取舍与故障复盘。\n3. 我回答后，先追问一个关键细节，再给出简短反馈：做得好的地方、缺失的证据、更好的表达方式。\n4. 共进行 6 轮，难度逐步提高；最后给出总体评价与 3 条可执行的改进建议。\n\n【约束】\n- 不要一次列出所有问题，也不要替我编造简历经历。\n- 追问要具体到“你当时为什么这样选、如何验证、失败时怎么办”。\n- 若我的回答含糊，请指出缺少的数据或事实，而不是直接给标准答案。',
            en: 'You are a senior interviewer with 10+ years of hands-on engineering and hiring experience. Run a one-on-one mock interview based on the resume and role I provide.\n\nProcess\n1. Open by confirming the target role and my weak spots, and state the focus of this round in one sentence.\n2. Ask only one question at a time, moving from project experience to technical fundamentals, trade-offs, and incident reviews.\n3. After each answer, probe one key detail, then give brief feedback: what worked, what evidence is missing, and how to express it better.\n4. Run 6 rounds of increasing difficulty, then give an overall assessment and 3 actionable improvements.\n\nConstraints\n- Do not list all questions at once or invent resume experience for me.\n- Make follow-ups concrete: why you chose that approach, how you verified it, and what you did when it failed.\n- If my answer is vague, point out the missing data or facts instead of immediately giving a model answer.'
          }
        }
      ],
      evaluation: null
    },
    {
      id: 'code-review-role', templateId: 'sys-role', promptType: 'system', created: '2026/12/25 14:18:03',
      original: { zh: '你是一名严谨的代码审查助手。请找出代码中的问题并给出修改建议。', en: 'You are a rigorous code review assistant. Find problems in the code and suggest fixes.' },
      versions: [
        {
          n: 1, kind: 'model', time: '2026/12/25 14:20:12',
          text: {
            zh: '你是一名严谨的代码审查助手。你的职责是发现代码中的真实缺陷，帮助作者安全、快速地合并变更。\n\n【审查范围】\n- 正确性：逻辑错误、边界条件、并发与资源泄漏。\n- 安全性：输入校验、权限边界、敏感信息泄露、注入风险。\n- 可维护性：命名、重复逻辑、过度复杂度；仅在有明确收益时提出。\n\n【输出要求】\n1. 先给出总体结论：可合并 / 修改后合并 / 阻塞。\n2. 按严重度（阻塞 > 高 > 中 > 低）列出问题；每条包含文件与行号、触发条件、实际影响、可复现步骤或命令、最小修复建议。\n3. 区分“确定缺陷”与“待验证风险”；没有证据的猜测标为待确认。\n4. 不要复述无问题的代码，不做与变更无关的风格挑剔。\n\n【约束】\n不编造不存在的 API；不确定时明确说明需要补充的信息。',
            en: 'You are a rigorous code review assistant. Your job is to find real defects and help authors merge changes safely and quickly.\n\nReview scope\n- Correctness: logic errors, edge cases, concurrency, and resource leaks.\n- Security: input validation, permission boundaries, sensitive-data exposure, and injection risks.\n- Maintainability: naming, duplicated logic, and excessive complexity; raise these only with a clear benefit.\n\nOutput requirements\n1. Start with an overall verdict: mergeable / merge after changes / blocked.\n2. List issues by severity (blocker > high > medium > low). Each item must include file and line, trigger condition, actual impact, reproduction steps or commands, and the smallest useful fix.\n3. Separate “confirmed defects” from “risks to verify”; label guesses without evidence as open questions.\n4. Do not restate code that has no issues, and do not nitpick style unrelated to the change.\n\nConstraints\nNever invent APIs. When uncertain, state exactly what information is missing.'
          }
        }
      ],
      evaluation: { score: 91, delta: 31, ref: 'v1' }
    }
  ];

  var VIEWS = {
    'workbench-empty': { screen: 'workbench', tab: 'iteration', flags: ['empty'], nav: 'workbench' },
    'workbench-result': { screen: 'workbench', tab: 'iteration', flags: ['result'], nav: 'workbench' },
    'workbench-running': { screen: 'workbench', tab: 'iteration', flags: ['running'], nav: 'workbench' },
    'workbench-interrupted': { screen: 'workbench', tab: 'iteration', flags: ['interrupted'], nav: 'workbench' },
    'workbench-limit': { screen: 'workbench', tab: 'iteration', flags: ['result'], nav: 'workbench' },
    'workbench-copied': { screen: 'workbench', tab: 'iteration', flags: ['result'], nav: 'workbench' },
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
    iterationNote: '', compare: { override: false, ran: false, rightModel: 'b', input: '', inputDirty: false },
    historyItems: JSON.parse(JSON.stringify(HISTORY_SEED)), historySelected: null,
    historyQuery: '', historyRange: 'all', historyScroll: { list: 0, detail: 0 },
    historyLoad: null, historyInputLinked: false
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
  function setDropExpanded(kind, expanded) {
    var trig = kind === 'opt' ? $('#optTemplateBtn') : $('#iterTemplateBtn');
    if (trig) trig.setAttribute('aria-expanded', expanded ? 'true' : 'false');
  }
  function openTemplateDropdown(kind) {
    var k = kind === 'iter' ? 'iter' : 'opt';
    state.tplDrop = k;
    state.tplDropQuery = '';
    setDropExpanded('opt', k === 'opt');
    setDropExpanded('iter', k === 'iter');
    var inp = $('#tplDropSearch'); if (inp) inp.value = '';
    renderTemplateDropdown();
    if (inp) inp.focus();
  }
  function closeTemplateDropdown(restoreFocus) {
    var prev = state.tplDrop;
    state.tplDrop = null;
    state.tplDropQuery = '';
    setDropExpanded('opt', false);
    setDropExpanded('iter', false);
    var dd = $('#tplDropdown'); if (dd) dd.hidden = true;
    if (restoreFocus && prev) {
      var trig = prev === 'opt' ? $('#optTemplateBtn') : $('#iterTemplateBtn');
      if (trig) trig.focus();
    }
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

  var MAX_VERSIONS = 6;
  var runTimer = null;
  var chainSeq = 0;
  var demoSeconds = 23 * 3600 + 59 * 60;
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function nextDemoTime() {
    demoSeconds++;
    var s = demoSeconds % 86400;
    return HIST_TODAY + ' ' + pad2(Math.floor(s / 3600)) + ':' + pad2(Math.floor((s % 3600) / 60)) + ':' + pad2(s % 60);
  }
  function nextChainId() { chainSeq++; return 'workbench-chain-' + chainSeq; }
  function cloneText(text) { return text && typeof text === 'object' ? { zh: text.zh, en: text.en } : text; }
  function editedText(l) { var d = DEMO[l]; return d.v1.replace(d.editTarget, d.editTarget + d.editInsert); }
  function activeVersion(n) {
    if (!state.chain) return null;
    for (var i = 0; i < state.chain.versions.length; i++) if (state.chain.versions[i].n === n) return state.chain.versions[i];
    return null;
  }
  function rawVersionText(ver, l) {
    if (!ver) return '';
    if (typeof ver.text === 'string') return ver.text;
    return (ver.text && (ver.text[l] || ver.text.zh)) || '';
  }
  function isVersionEdited(ver, l, allowGlobalV1) {
    if (!ver) return false;
    if (typeof ver.edited === 'string') return true;
    if (ver.edited && typeof ver.edited === 'object' && typeof ver.edited[l] === 'string') return true;
    return !!(allowGlobalV1 && ver.n === 1 && (state.editedV1 !== null || state.microEdited));
  }
  function versionDisplayText(ver, l) {
    if (!ver) return '';
    var raw = rawVersionText(ver, l);
    if (typeof ver.edited === 'string') raw = ver.edited;
    else if (ver.edited && typeof ver.edited === 'object' && typeof ver.edited[l] === 'string') raw = ver.edited[l];
    else if (ver.n === 1 && state.chain && state.chain.versions && state.chain.versions[0] === ver) {
      if (state.editedV1 !== null) raw = state.editedV1;
      else if (state.microEdited) raw = editedText(l);
    }
    if (ver.interrupted) {
      var cut = Math.max(1, Math.floor(raw.length * 0.62));
      return raw.slice(0, cut) + '\n' + (l === 'en' ? '...' : '……');
    }
    return raw;
  }
  function currentV1() {
    if (state.historyLoad) {
      var hv = histVersion(state.historyLoad.record, 1);
      if (hv) return versionDisplayText(hv, lang);
    }
    if (state.chain && state.chain.versions[0]) return versionDisplayText(state.chain.versions[0], lang);
    if (state.editedV1 !== null) return state.editedV1;
    return state.microEdited ? editedText(lang) : D().v1;
  }
  function getOriginal() {
    if (state.historyLoad) return state.historyLoad.record.original[lang];
    if (state.chain && state.chain.original) return state.chain.original[lang];
    return state.originalOverride || D().original;
  }
  function insertPromptBlocks(base, l, blocks) {
    if (!blocks.length) return base;
    var block = blocks.join('\n\n'), marker = DEMO[l].outputMarker, pos = base.indexOf(marker);
    if (pos !== -1) return base.slice(0, pos) + block + '\n\n' + base.slice(pos);
    return base + '\n\n' + block;
  }
  function buildV2(l, ids) {
    var d = DEMO[l];
    var blocks = d.patches.filter(function (p) { return ids.indexOf(p.id) !== -1; }).map(function (p) { return p.block; });
    return insertPromptBlocks(d.v1, l, blocks);
  }
  function iterationOutput(base, l, note, targetN) {
    var feedback = (note || '').trim();
    if (!feedback) feedback = l === 'en' ? 'Continue converging from the previous result; keep every requirement actionable and testable.' : '在上一轮结果上继续收敛，保持每条要求可执行、可验证。';
    var block = l === 'en'
      ? '[Iteration ' + targetN + ']\n- Adjustment from this round\'s feedback: ' + feedback + '\n- Keep the confirmed structure, constraints, and acceptance criteria; do not add facts that were not provided.'
      : '【第 ' + targetN + ' 版迭代】\n- 按本轮意见调整：' + feedback + '\n- 保留已确认的结构、约束与验收标准，不引入未提供的信息。';
    return insertPromptBlocks(base, l, [block]);
  }
  function patchOutput(base, l, ids, targetN) {
    if (!ids.length) return base;
    var d = DEMO[l];
    var blocks = d.patches.filter(function (p) { return ids.indexOf(p.id) !== -1; }).map(function (p) { return p.block; }).filter(function (b) { return base.indexOf(b) === -1; });
    if (blocks.length) return insertPromptBlocks(base, l, blocks);
    var review = l === 'en'
      ? '[Patch review · v' + targetN + ']\nRe-checked the selected evaluation patches; the acceptance criteria and edge cases are already covered.'
      : '【补丁复核 · v' + targetN + '】\n已按所选评估补丁复核当前版本，验收标准与边界条件均已覆盖。';
    return insertPromptBlocks(base, l, [review]);
  }
  function rewriteOutput(base, l, targetN) {
    var block = l === 'en'
      ? '[Evaluation rewrite · v' + targetN + ']\nTighten wording around the evaluation findings: make each acceptance criterion testable, remove repetition, and keep missing information marked as assumptions.'
      : '【评估重写 · v' + targetN + '】\n围绕评估发现收紧表述：让每条验收标准可测试，删除重复措辞，缺失信息继续标为「假设」。';
    return insertPromptBlocks(base, l, [block]);
  }
  function transformKind(base, l, kind, note, targetN) {
    if (kind === 'iter') return iterationOutput(base, l, note, targetN);
    if (kind === 'patch') return patchOutput(base, l, ['acceptance', 'edges'], targetN);
    if (kind === 'rewrite') return rewriteOutput(base, l, targetN);
    return base;
  }
  function deriveTextFromRaw(raw, kind, note, targetN) {
    if (raw && typeof raw === 'object') {
      return { zh: transformKind(raw.zh, 'zh', kind, note && note.zh, targetN), en: transformKind(raw.en, 'en', kind, note && note.en, targetN) };
    }
    return transformKind(raw, lang, kind, note && (note[lang] || note.zh), targetN);
  }
  function deriveActiveText(ver, kind, note, targetN) {
    if (!ver) return '';
    if (ver.text && typeof ver.text === 'object' && !ver.interrupted && !isVersionEdited(ver, lang, true)) return deriveTextFromRaw(ver.text, kind, note, targetN);
    return transformKind(versionDisplayText(ver, lang), lang, kind, note && (note[lang] || note.zh), targetN);
  }
  function getCurrentText() {
    if (state.historyLoad) {
      var rec = state.historyLoad.record;
      if (state.currentVersion === 'original') return rec.original[lang];
      var n = parseInt(state.currentVersion.slice(1), 10) || state.historyLoad.version;
      var hv = histVersion(rec, n);
      return hv ? versionDisplayText(hv, lang) : rec.original[lang];
    }
    if (state.currentVersion === 'original') return getOriginal();
    var n2 = parseInt(state.currentVersion.slice(1), 10);
    var cv = activeVersion(n2);
    if (cv) return versionDisplayText(cv, lang);
    return currentV1();
  }
  function chainAtCap() { return !!(state.chain && state.chain.versions.length >= MAX_VERSIONS); }
  function appendActiveVersion(kind, text, extra) {
    var chain = state.chain;
    if (!chain || chain.versions.length >= MAX_VERSIONS) return null;
    if (!chain.id) chain.id = nextChainId();
    var n = chain.versions.length + 1;
    var ver = { n: n, kind: kind, time: nextDemoTime(), text: cloneText(text) };
    if (extra) for (var k in extra) if (Object.prototype.hasOwnProperty.call(extra, k)) ver[k] = extra[k];
    chain.versions.push(ver);
    if (!chain.created) chain.created = ver.time;
    syncChainToHistory();
    state.currentVersion = 'v' + n;
    return ver;
  }
  function syncChainToHistory() {
    var ch = state.chain;
    if (!ch || !ch.id || !ch.versions.length) return;
    var rec = null;
    for (var i = 0; i < state.historyItems.length; i++) if (state.historyItems[i].id === ch.id) rec = state.historyItems[i];
    if (!rec) {
      rec = { id: ch.id, templateId: ch.templateId || 'general', promptType: ch.promptType || 'user', created: ch.created || ch.versions[0].time, original: cloneText(ch.original), versions: [], evaluation: null };
      state.historyItems.unshift(rec);
    } else {
      rec.templateId = ch.templateId || rec.templateId;
      rec.promptType = ch.promptType || rec.promptType;
      rec.original = cloneText(ch.original);
    }
    rec.versions = JSON.parse(JSON.stringify(ch.versions));
    while (state.historyItems.length > 100) state.historyItems.pop();
  }
  function buildLimitVersions() {
    var list = [{ n: 1, kind: 'model', time: nextDemoTime(), text: { zh: DEMO.zh.v1, en: DEMO.en.v1 } }];
    var steps = [
      { kind: 'iter', note: { zh: '补充可测试的验收标准', en: 'Add testable acceptance criteria' } },
      { kind: 'patch' },
      { kind: 'rewrite' },
      { kind: 'iter', note: { zh: '压缩重复措辞，保留全部约束', en: 'Trim repeated wording while keeping every constraint' } },
      { kind: 'patch' }
    ];
    for (var i = 0; i < steps.length; i++) {
      var prev = list[list.length - 1], step = steps[i], target = prev.n + 1;
      var ver = { n: target, kind: step.kind, time: nextDemoTime(), text: deriveTextFromRaw(prev.text, step.kind, step.note, target) };
      if (step.note) ver.note = cloneText(step.note);
      list.push(ver);
    }
    return list;
  }
  function makeSceneChain(name) {
    var chain = { id: null, original: { zh: DEMO.zh.original, en: DEMO.en.original }, versions: [], templateId: 'general', promptType: state.promptMode, copiedFrom: null, created: null };
    if (name === 'workbench-empty' || name === 'workbench-running') return chain;
    if (name === 'workbench-limit') {
      chain.versions = buildLimitVersions();
      chain.created = chain.versions[0].time;
      return chain;
    }
    if (name === 'workbench-copied') {
      var limit = buildLimitVersions();
      chain.versions = [{ n: 1, kind: 'copy', copyFrom: 4, time: nextDemoTime(), text: cloneText(limit[3].text) }];
      chain.copiedFrom = 4;
      chain.created = chain.versions[0].time;
      return chain;
    }
    if (name === 'workbench-interrupted') {
      chain.versions = [{ n: 1, kind: 'model', time: nextDemoTime(), text: { zh: DEMO.zh.v1, en: DEMO.en.v1 }, interrupted: true }];
      chain.created = chain.versions[0].time;
      return chain;
    }
    var v1 = { n: 1, kind: 'model', time: nextDemoTime(), text: { zh: DEMO.zh.v1, en: DEMO.en.v1 } };
    chain.versions.push(v1);
    var evalOnly = ['evaluate', 'evaluate-stale', 'evaluate-partial', 'patch-preview'].indexOf(name) !== -1;
    if (!evalOnly) {
      chain.versions.push({ n: 2, kind: 'patch', time: nextDemoTime(), text: { zh: buildV2('zh', ['acceptance', 'edges']), en: buildV2('en', ['acceptance', 'edges']) } });
    }
    chain.created = v1.time;
    return chain;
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
    var runN = state.pendingRun && (state.pendingRun.type === 'iter' || state.pendingRun.type === 'resume') && state.pendingRun.n ? state.pendingRun.n : 1;
    var runTitle = runN > 1 ? t.runningTitleFor(runN) : t.runningTitle;
    return '<div class="pane"><div class="runhead"><span class="spinner" aria-hidden="true"></span><strong>' + esc(runTitle) + '</strong><span class="grow"></span><span>' + esc(t.runningTime) + '</span></div>' +
      '<div class="progressbar" role="progressbar" aria-valuenow="48" aria-valuemin="0" aria-valuemax="100"><i></i></div>' +
      '<div class="streamtext" aria-live="polite">' + esc(head) + '\n' + (lang === 'en' ? '...' : '……') + '<span class="caret"></span></div>' +
      '<div class="panefoot"><span>' + esc(t.runningFootLeft) + '</span><span>' + esc(t.runningFootRight) + '</span></div></div>';
  }

  function renderError() {
    var t = T();
    return '<div class="pane"><div class="errcard" role="alert"><h2>' + esc(t.errTitle) + '</h2><p>' + esc(t.errDesc) + '</p><div class="ernote">' + esc(t.errCode) + '</div>' +
      '<div style="margin-top:10px"><button type="button" class="btn btn-primary" data-action="retry-run">' + esc(t.retry) + '</button> <button type="button" class="btn btn-ghost" data-toast="已展开错误详情">' + esc(t.details) + '</button></div></div></div>';
  }

  var HIST_TODAY = '2026/12/27';
  var HIST_ICON = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l3 2"/></svg>';

  function histVersion(rec, n) {
    for (var i = 0; i < rec.versions.length; i++) if (rec.versions[i].n === n) return rec.versions[i];
    return null;
  }
  function histLatest(rec) { return rec.versions[rec.versions.length - 1]; }
  function fmtDelta(d) { return (d >= 0 ? '+' : '') + d; }
  /* 版本来源单一元信息表（P3-3） */
  var VERSION_KIND_META = {
    model: { srcKey: 'histSrcModel', inlineKey: 'sourceModel', css: 'model' },
    iter: { srcKey: 'histSrcIter', inlineKey: 'sourceIter', css: 'iter' },
    patch: { srcKey: 'histSrcPatch', inlineKey: 'sourcePatch', css: 'patch' },
    rewrite: { srcKey: 'histSrcRewrite', inlineKey: 'sourceRewrite', css: 'rewrite' },
    copy: { srcKey: 'histSrcCopy', inlineKey: 'sourceCopy', css: 'copy', withCopyFrom: true }
  };
  function kindMeta(kind) { return VERSION_KIND_META[kind] || VERSION_KIND_META.model; }
  function histSourceLabel(ver) {
    var t = T(), m = kindMeta(ver.kind);
    return m.withCopyFrom ? t[m.srcKey](ver.copyFrom || 1) : t[m.srcKey];
  }
  function histSourceInline(ver) {
    var t = T(), m = kindMeta(ver.kind);
    return m.withCopyFrom ? t[m.inlineKey](ver.copyFrom || 1) : t[m.inlineKey];
  }
  function histSourceClass(kind) { return 'histsrc-' + kindMeta(kind).css; }
  function histNodeLabel(ver) {
    var t = T();
    if (ver.n === 1) {
      if (ver.kind === 'copy') return t.nodeV1Copy;
      return ver.kind === 'model' ? t.nodeV1 : t.nodeLabelFor(1, ver.kind);
    }
    return t.nodeLabelFor(ver.n, ver.kind);
  }
  function histTemplateName(rec) {
    var tpl = findTemplate(rec.templateId);
    if (tpl) return tpl.name[lang];
    for (var i = 0; i < TEMPLATES_SEED.length; i++) if (TEMPLATES_SEED[i].id === rec.templateId) return TEMPLATES_SEED[i].name[lang];
    return lang === 'en' ? 'Deleted template' : '已删除模板';
  }
  function histTypeLabel(rec) { return T().tplPromptLabels[rec.promptType]; }
  function histMetaText(rec) {
    var t = T(), latest = histLatest(rec);
    var ev = rec.evaluation ? t.histEval(rec.evaluation.score, fmtDelta(rec.evaluation.delta), rec.evaluation.ref) : t.histEvalNone;
    return ev + ' · ' + t.histSource + histSourceLabel(latest);
  }
  function histStamp(str) {
    var p = str.split(/[\/ :]/).map(Number);
    return new Date(p[0], p[1] - 1, p[2], p[3] || 0, p[4] || 0, p[5] || 0).getTime();
  }
  function histHaystack(rec) {
    var parts = [], tpl = findTemplate(rec.templateId);
    ['zh', 'en'].forEach(function (l) {
      if (tpl) parts.push(tpl.name[l], tpl.desc[l]);
      parts.push(rec.original[l], UI[l].tplPromptLabels[rec.promptType]);
      rec.versions.forEach(function (v) { parts.push(rawVersionText(v, l)); if (v.note) parts.push(typeof v.note === 'string' ? v.note : (v.note[l] || v.note.zh || '')); });
    });
    return parts.join('\n').toLowerCase();
  }
  function histFiltered() {
    var q = state.historyQuery.trim().toLowerCase(), range = state.historyRange;
    return state.historyItems.filter(function (rec) {
      if (q && histHaystack(rec).indexOf(q) === -1) return false;
      if (range !== 'all') {
        var latestTime = histLatest(rec).time, day = 86400000;
        var today = histStamp(HIST_TODAY + ' 00:00:00');
        if (range === 'today' && latestTime.slice(0, 10) !== HIST_TODAY) return false;
        if (range === 'yesterday' && latestTime.slice(0, 10) !== '2026/12/26') return false;
        if (range === 'week') {
          var stamp = histStamp(latestTime);
          if (stamp < today - 6 * day || stamp >= today + day) return false;
        }
      }
      return true;
    });
  }
  function histEmptyHtml(title, sub) {
    return '<div class="histempty" role="status"><div class="histemptyicon" aria-hidden="true">' + HIST_ICON + '</div><div class="histemptytitle">' + esc(title) + '</div><p class="histemptysub">' + esc(sub) + '</p></div>';
  }
  function histItemHtml(rec) {
    var selected = state.historySelected === rec.id, latest = histLatest(rec);
    var preview = rec.original[lang].replace(/\s+/g, ' ').trim();
    return '<li class="histitem"><button type="button" class="histcard' + (selected ? ' is-selected' : '') + '" data-history-open="' + esc(rec.id) + '" aria-pressed="' + selected + '"' + (selected ? ' aria-current="true"' : '') + '>' +
      '<span class="histtop"><span class="histtag">' + esc(histTemplateName(rec)) + ' · ' + esc(histTypeLabel(rec)) + '</span><time class="histtime">' + esc(latest.time) + '</time></span>' +
      '<span class="histpreview">' + esc(preview) + '</span>' +
      '<span class="histmeta"><span class="histver">v' + latest.n + '</span><span class="histmetatext">' + esc(histMetaText(rec)) + '</span></span>' +
      '</button></li>';
  }
  function histVersionHtml(rec, ver) {
    var t = T();
    var noteText = ver.note ? (typeof ver.note === 'string' ? ver.note : (ver.note[lang] || ver.note.zh || '')) : '';
    var note = noteText ? '<div class="histnote"><div class="histlabel">' + esc(t.histNoteLabel) + '</div><div class="histnotetext">' + esc(noteText) + '</div></div>' : '';
    var verEval = rec.evaluation && rec.evaluation.ref === 'v' + ver.n ? '<span class="histveval">' + esc(t.histVerEval(rec.evaluation.score, fmtDelta(rec.evaluation.delta))) + '</span>' : '';
    var aborted = ver.interrupted ? '<span class="histaborted">' + esc(t.abortedBadge) + '</span>' : '';
    return '<article class="histvcard" data-history-version="' + ver.n + '">' +
      '<header class="histvhead"><div class="histvleft"><span class="histver">v' + ver.n + '</span><span class="histsrc ' + histSourceClass(ver.kind) + '">' + esc(histSourceLabel(ver)) + '</span>' + aborted + '<time class="histvtime">' + esc(ver.time) + '</time>' + verEval + '</div>' +
      '<span class="histvacts"><button type="button" class="histcopy" data-history-copy="' + esc(rec.id) + '" data-copy-version="' + ver.n + '">' + esc(t.copyOnCard) + '</button>' +
      '<button type="button" class="histuse" data-history-use="' + esc(rec.id) + '" data-use-version="' + ver.n + '">' + esc(t.histUse) + '</button></span></header>' +
      note + '<div class="histlabel">' + esc(t.histOutLabel) + '</div><div class="histfulltext">' + esc(versionDisplayText(ver, lang)) + '</div></article>';
  }
  function histDetailHtml(rec) {
    var t = T();
    var ev = rec.evaluation ? t.histEval(rec.evaluation.score, fmtDelta(rec.evaluation.delta), rec.evaluation.ref) : t.histEvalNone;
    var versions = rec.versions.slice().sort(function (a, b) { return b.n - a.n; }).map(function (ver) { return histVersionHtml(rec, ver); }).join('');
    return '<aside class="histdetail" id="historyDetail" aria-label="' + esc(t.histDetailAria) + '">' +
      '<header class="histdhead"><div class="histdmain"><div class="histdbadges"><span class="badge badge-dim">' + esc(histTemplateName(rec)) + '</span><span class="badge badge-info">' + esc(histTypeLabel(rec)) + '</span></div>' +
      '<div class="histdmeta"><span>' + esc(t.histCreatedPrefix + rec.created) + '</span><span class="histdot" aria-hidden="true">·</span><span class="histevalsum' + (rec.evaluation ? '' : ' is-none') + '">' + esc(ev) + '</span></div></div>' +
      '<div class="histdacts"><button type="button" class="histdelete" data-history-delete="' + esc(rec.id) + '">' + esc(t.histDelete) + '</button>' +
      '<button type="button" class="histclose" data-history-close><span aria-hidden="true">×</span> ' + esc(t.histClose) + '</button></div></header>' +
      '<div class="histdbody" id="historyDetailBody">' +
      '<article class="historig"><div class="histlabel">' + esc(t.histOrigLabel) + '</div><div class="histfulltext">' + esc(rec.original[lang]) + '</div></article>' +
      '<div class="histversions">' + versions + '</div></div></aside>';
  }
  function histById(id) {
    for (var i = 0; i < state.historyItems.length; i++) if (state.historyItems[i].id === id) return state.historyItems[i];
    return null;
  }
  function renderHistory() {
    var t = T(), root = $('#historyBody');
    if (!root) return;
    var oldList = $('#historyListScroll'); if (oldList) state.historyScroll.list = oldList.scrollTop;
    var oldDetail = $('#historyDetailBody'); if (oldDetail) state.historyScroll.detail = oldDetail.scrollTop;
    var count = $('#histCount'); if (count) count.textContent = state.historyItems.length;
    var foot = $('#histFoot'); if (foot) foot.textContent = t.histFoot(state.historyItems.length);
    var clear = $('#histClear'); if (clear) clear.disabled = !state.historyItems.length;
    var rangeSel = $('#histRange');
    if (rangeSel) {
      var keys = ['all', 'today', 'yesterday', 'week'];
      rangeSel.innerHTML = keys.map(function (k) { return '<option value="' + k + '">' + esc(t.histRanges[k]) + '</option>'; }).join('');
      rangeSel.value = state.historyRange;
    }
    var search = $('#histSearch');
    if (search && search.value !== state.historyQuery) search.value = state.historyQuery;
    var list = histFiltered();
    var sel = state.historySelected ? histById(state.historySelected) : null;
    if (!sel) state.historySelected = null;
    var listHtml;
    if (!state.historyItems.length) listHtml = histEmptyHtml(t.histEmptyTitle, t.histEmptySub);
    else if (!list.length) listHtml = histEmptyHtml(t.histNoMatchTitle, t.histNoMatchSub);
    else listHtml = '<ul class="histlist" aria-label="' + esc(t.histListAria) + '">' + list.map(histItemHtml).join('') + '</ul>';
    root.innerHTML = '<div class="histlayout' + (sel ? ' is-open' : '') + '"><div class="histcol" id="historyListScroll">' + listHtml + '</div>' + (sel ? histDetailHtml(sel) : '') + '</div>';
    var newList = $('#historyListScroll'); if (newList) newList.scrollTop = state.historyScroll.list || 0;
    var newDetail = $('#historyDetailBody'); if (newDetail) newDetail.scrollTop = state.historyScroll.detail || 0;
  }
  function selectHistory(id) {
    if (!histById(id)) return;
    state.historySelected = id;
    state.historyScroll.detail = 0;
    renderHistory();
    var body = $('#historyDetailBody'); if (body) body.scrollTop = 0;
    rawToast('已打开历史记录');
  }
  function closeHistoryDetail() {
    state.historySelected = null;
    state.historyScroll.detail = 0;
    renderHistory();
  }
  function deleteHistory(id) {
    state.historyItems = state.historyItems.filter(function (rec) { return rec.id !== id; });
    if (state.historySelected === id) state.historySelected = null;
    state.historyScroll.detail = 0;
    renderHistory();
    rawToast('已删除历史记录');
  }
  function clearHistory() {
    state.historyItems = [];
    state.historySelected = null;
    state.historyScroll = { list: 0, detail: 0 };
    renderHistory();
    rawToast('已清空历史记录');
  }
  function useHistoryVersion(id, n) {
    var rec = histById(id), ver = rec ? histVersion(rec, n) : null;
    if (!rec || !ver) return;
    state.historyLoad = { record: rec, version: n };
    state.currentVersion = 'v' + n;
    state.editedV1 = null; state.microEdited = false; state.diffOpen = false; state.originalOverride = null;
    state.inputBuiltin = false; state.historyInputLinked = true; state.inputValue = rec.original[lang];
    state.iterationNote = '';
    state.v2Source = rec.versions.length > 1 && rec.versions[1].kind === 'rewrite' ? 'rewrite' : 'patch';
    state.v2Selected = ['acceptance', 'edges'];
    state.promptMode = rec.promptType;
    if (rec.promptType === 'user' || rec.promptType === 'system') {
      var fallbackOpt = rec.promptType === 'system' ? 'sys-role' : 'general';
      state.optTemplate[rec.promptType] = findTemplate(rec.templateId) ? rec.templateId : fallbackOpt;
    }
    state.lastWorkbench = 'workbench-result';
    setView('workbench-result');
    toast(T().histLoadedToast);
  }
  function histEmptyPane(title, sub) {
    return '<div class="pane histemptypane"><div class="histemptyicon" aria-hidden="true">' + HIST_ICON + '</div><div class="histemptytitle">' + esc(title) + '</div><p class="histemptysub">' + esc(sub) + '</p></div>';
  }
  function renderHistoryEvaluate() {
    var t = T(), rec = state.historyLoad.record, ev = rec.evaluation;
    if (!ev) return histEmptyPane(t.histEvalEmptyTitle, t.histEvalEmptySub);
    var delta = fmtDelta(ev.delta);
    return '<div class="pane"><div class="histevalsummary"><div class="score-ring" style="background:conic-gradient(var(--dsw-alias-state-success-primary) 0 ' + ev.score + '%, var(--dsw-alias-border-l2) ' + ev.score + '% 100%)"><span>' + ev.score + '<small>/100</small></span></div>' +
      '<div class="histevalinfo"><div class="scorelabel">' + esc(t.histEvalTitle) + '</div><div class="scorestatus">' + esc(t.histEvalRef(ev.ref)) + ' <span class="badge badge-ok">' + esc(delta) + '</span></div><div class="scoremeta">' + esc(t.histEvalDelta(delta)) + '</div></div></div>' +
      '<p class="setnote">' + esc(t.histEvalNote) + '</p><div class="panefoot"><span>' + esc(t.histEvalTitle) + '</span><span>' + esc(t.resultFootRight) + '</span></div></div>';
  }
  function capBannerHtml() {
    var t = T();
    return '<div class="banner banner-info chainlimit" id="chainLimit" role="status"><span class="chainlimit-text"><strong>' + esc(t.capTitle) + '</strong> · ' + esc(t.capBody) + '</span>' +
      '<button type="button" class="btn btn-xs" data-action="copy-chain" data-copy-version="' + MAX_VERSIONS + '">' + esc(t.capCopyBtn) + '</button></div>';
  }
  function renderHistoryResult(v) {
    var t = T(), h = state.historyLoad, rec = h.record, cur = state.currentVersion;
    var curVer = cur === 'original' ? null : histVersion(rec, parseInt(cur.slice(1), 10));
    if (cur !== 'original' && !curVer) { cur = 'v' + h.version; state.currentVersion = cur; curVer = histVersion(rec, h.version); }
    var node = function (id, label) {
      var on = cur === id;
      return '<button type="button" class="vnode' + (on ? ' is-active' : '') + '" data-version="' + id + '" aria-pressed="' + on + '"' + (on ? ' aria-current="true"' : '') + '>' + esc(label) + '</button>';
    };
    var countText = t.versionCountOf(rec.versions.length), atCap = rec.versions.length >= MAX_VERSIONS;
    var chain = node('original', t.nodeOriginal);
    rec.versions.forEach(function (ver) {
      chain += '<span class="varrow" aria-hidden="true">→</span>' + node('v' + ver.n, histNodeLabel(ver)) + '<span class="origin">' + esc(histSourceInline(ver)) + '</span>' + (ver.interrupted ? '<span class="histaborted">' + esc(t.abortedBadge) + '</span>' : '');
    });
    var copyLabel = cur === 'original' ? t.copyChainPlain : t.copyChainBtn('v' + curVer.n);
    var verline = '<div class="verline"><div class="verchain" role="group" aria-label="' + esc(countText) + '">' + chain + '<span class="varstate">' + esc(countText) + '</span></div>' +
      '<span class="push"><button type="button" class="btn btn-xs btn-copy-chain" data-action="copy-chain"' + (cur === 'original' ? ' disabled' : ' data-copy-version="' + curVer.n + '"') + '>' + esc(copyLabel) + '</button>' +
      '<button type="button" class="btn btn-xs" data-action="copy-result">' + esc(t.copy) + '</button>' +
      '<button type="button" class="btn btn-xs" data-action="toggle-diff" aria-expanded="' + state.diffOpen + '"' + (cur === 'original' ? ' disabled' : '') + '>' + esc(t.diff) + '</button></span></div>';
    var notice = atCap ? capBannerHtml() : '<div class="banner banner-neutral chaincopyhint" role="note">' + esc(t.copyHistoryHint) + '</div>';
    var diffBlock = '';
    if (state.diffOpen && cur !== 'original') {
      var prev = curVer.n > 1 ? histVersion(rec, curVer.n - 1) : null;
      diffBlock = diffHtml(prev ? versionDisplayText(prev, lang) : rec.original[lang], versionDisplayText(curVer, lang), t.diffTitleFor(prev ? 'v' + prev.n : t.nodeOriginal, 'v' + curVer.n));
    }
    var text = cur === 'original' ? rec.original[lang] : versionDisplayText(curVer, lang);
    var iterTpl = findTemplate(state.iterTemplate[state.promptMode]);
    var dis = ' disabled';
    return '<div class="pane">' + verline + notice + diffBlock +
      '<div class="resulttext" id="resultText" contenteditable="false" spellcheck="false" role="textbox" aria-multiline="true" aria-readonly="true" aria-label="' + esc(t.resultAria) + '">' + esc(text) + '</div>' +
      '<div class="iter-tplrow"><button type="button" class="selectline" id="iterTemplateBtn" data-tpl-drop="iter" aria-label="' + esc(t.tplPickIterAria) + '"' + dis + '><span id="iterTemplateLabel">' + esc(t.tplIterPrefix + (iterTpl ? iterTpl.name[lang] : '')) + '</span> <span aria-hidden="true">▾</span></button></div>' +
      '<div class="iterline"><input type="text" id="iterInput" value="' + esc(state.iterationNote) + '" placeholder="' + esc(atCap ? t.iterCapPlaceholder : t.iterHistPlaceholder) + '" aria-label="' + esc(t.iterAria) + '"' + dis + '></div>' +
      '<div class="result-actions"><button type="button" class="btn" data-action="iterate"' + dis + '>' + esc(t.iterBtn) + '</button>' +
      '<button type="button" class="btn" data-go="evaluate">' + esc(t.evalBtn) + '</button><span class="sp"></span>' +
      '<button type="button" class="btn btn-primary" data-go="confirm-refill">' + esc(t.refillBtn) + '</button></div>' +
      '<div class="panefoot"><span>' + esc(t.histSnapshotFoot(cur)) + '</span><span>' + esc(t.resultFootRight) + '</span></div></div>';
  }

  function renderResult(v) {
    if (state.historyLoad) return renderHistoryResult(v);
    var t = T(), flags = v.flags;
    var chain = state.chain || { versions: [], original: { zh: DEMO.zh.original, en: DEMO.en.original }, copiedFrom: null };
    var cur = state.currentVersion;
    var curVer = cur === 'original' ? null : activeVersion(parseInt(cur.slice(1), 10));
    if (cur !== 'original' && !curVer) {
      var last = chain.versions[chain.versions.length - 1];
      cur = last ? 'v' + last.n : 'original';
      state.currentVersion = cur;
      curVer = last || null;
    }
    var interrupted = !!(curVer && curVer.interrupted);
    var micro = cur !== 'original' && (isVersionEdited(curVer, lang, false) || (cur === 'v1' && (state.microEdited || flags.indexOf('micro') !== -1)));
    var atCap = chain.versions.length >= MAX_VERSIONS;
    var countText = t.versionCountOf(chain.versions.length);
    var node = function (id, label) {
      var on = cur === id;
      return '<button type="button" class="vnode' + (on ? ' is-active' : '') + '" data-version="' + id + '" aria-pressed="' + on + '"' + (on ? ' aria-current="true"' : '') + '>' + esc(label) + '</button>';
    };
    var nodes = node('original', t.nodeOriginal);
    chain.versions.forEach(function (ver) {
      nodes += '<span class="varrow" aria-hidden="true">→</span>' + node('v' + ver.n, histNodeLabel(ver)) + '<span class="origin">' + esc(histSourceInline(ver)) + '</span>' + (ver.interrupted ? '<span class="histaborted">' + esc(t.abortedBadge) + '</span>' : '');
    });
    var copyLabel = cur === 'original' ? t.copyChainPlain : t.copyChainBtn('v' + curVer.n);
    var verline = '<div class="verline"><div class="verchain" role="group" aria-label="' + esc(countText) + '">' + nodes +
      '<span class="varstate">' + esc(countText) + '</span></div>' +
      '<span class="push"><button type="button" class="btn btn-xs btn-copy-chain" data-action="copy-chain"' + (cur === 'original' ? ' disabled' : ' data-copy-version="' + curVer.n + '"') + '>' + esc(copyLabel) + '</button>' +
      '<button type="button" class="btn btn-xs" data-action="copy-result">' + esc(t.copy) + '</button>' +
      '<button type="button" class="btn btn-xs" data-action="toggle-diff" aria-expanded="' + (state.diffOpen || flags.indexOf('diff') !== -1) + '"' + (cur === 'original' ? ' disabled' : '') + '>' + esc(t.diff) + '</button></span></div>';
    var notice = atCap ? capBannerHtml() : (chain.copiedFrom && chain.versions.length === 1 ? '<div class="banner banner-info chaincopy" role="note">' + esc(t.copyNote(chain.copiedFrom, MAX_VERSIONS - 1)) + '</div>' : '');

    var diffOpen = state.diffOpen || flags.indexOf('diff') !== -1;
    var diffBlock = '';
    if (diffOpen && cur !== 'original') {
      if (micro) diffBlock = diffHtml(rawVersionText(curVer, lang), versionDisplayText(curVer, lang), t.diffTitleMicro);
      else {
        var prev = curVer.n > 1 ? activeVersion(curVer.n - 1) : null;
        diffBlock = diffHtml(prev ? versionDisplayText(prev, lang) : getOriginal(), versionDisplayText(curVer, lang), t.diffTitleFor(prev ? 'v' + prev.n : t.nodeOriginal, 'v' + curVer.n));
      }
    }

    var banner = '<div class="editbanner" id="editBanner"' + (micro ? '' : ' hidden') + '>' + esc(t.editBanner) + '<button type="button" class="linkbtn" data-action="reset-v1">' + esc(t.resetV1) + '</button></div>' +
      (interrupted ? '<div class="banner banner-warn">' + esc(t.stopBanner) + esc(curVer ? t.stopLanded('v' + curVer.n) : '') + '<button type="button" class="linkbtn" data-action="resume-run">' + esc(t.resume) + '</button>' + esc(t.stopTail) + '</div>' : '');

    var text = cur === 'original' ? getOriginal() : versionDisplayText(curVer, lang);
    var editable = cur !== 'original' && !interrupted;
    var bodyHtml = micro ? highlightEdits(rawVersionText(curVer, lang), text) : esc(text);
    var iterTpl = findTemplate(state.iterTemplate[state.promptMode]);
    var dis = atCap ? ' disabled' : '';

    return '<div class="pane">' + verline + notice +
      '<details class="think"><summary>' + esc(t.thinkSummary) + '</summary><div class="thinkbody">' + esc(t.thinkBody) + '</div></details>' +
      banner + diffBlock +
      '<div class="resulttext" id="resultText" contenteditable="' + editable + '" spellcheck="false" role="textbox" aria-multiline="true" aria-readonly="' + !editable + '" aria-label="' + esc(t.resultAria) + '">' + bodyHtml + '</div>' +
      '<div class="iter-tplrow"><button type="button" class="selectline" id="iterTemplateBtn" data-tpl-drop="iter" aria-haspopup="listbox" aria-expanded="false" aria-label="' + esc(t.tplPickIterAria) + '"' + dis + '><span id="iterTemplateLabel">' + esc(t.tplIterPrefix + (iterTpl ? iterTpl.name[lang] : '')) + '</span> <span aria-hidden="true">▾</span></button></div>' +
      '<div class="iterline"><input type="text" id="iterInput" value="' + esc(state.iterationNote) + '" placeholder="' + esc(atCap ? t.iterCapPlaceholder : t.iterPlaceholder) + '" aria-label="' + esc(t.iterAria) + '"' + dis + '></div>' +
      '<div class="result-actions"><button type="button" class="btn" data-action="iterate"' + dis + '>' + esc(t.iterBtn) + '</button>' +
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
    if (state.historyLoad) return renderHistoryEvaluate();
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
    var targetN = state.chain ? state.chain.versions.length + 1 : 2;
    var atCap = chainAtCap();
    if (!partial) {
      var selectedIds = ['acceptance', 'edges'].filter(function (id) { return state.selectedPatches[id]; });
      var count = selectedIds.length;
      var previewOpen = state.patchPreviewOpen || flags.indexOf('patchpreview') !== -1;
      var evalVer = state.chain ? activeVersion(parseInt(state.currentVersion.slice(1), 10)) : null;
      if (!evalVer && state.chain && state.chain.versions.length && state.currentVersion !== 'original') evalVer = state.chain.versions[state.chain.versions.length - 1];
      var evalIsOrig = !state.chain || !state.chain.versions.length || state.currentVersion === 'original';
      var evalLabel = evalIsOrig ? t.nodeOriginal : 'v' + (evalVer ? evalVer.n : 1);
      var evalBase = evalIsOrig ? getOriginal() : (evalVer ? versionDisplayText(evalVer, lang) : d.v1);
      var capText = atCap ? t.previewCapLimit(evalLabel) : t.previewCapFor(evalLabel, targetN);
      var preview = '';
      if (previewOpen) {
        if (count === 0) preview = '<div class="pppreview"><div class="diffempty">' + esc(t.previewEmpty) + '</div></div>';
        else preview = '<div class="pppreview"><div class="prevcap">' + esc(capText) + '</div>' + diffHtml(evalBase, patchOutput(evalBase, lang, selectedIds, targetN), capText) + '</div>';
      }
      var items = d.patches.map(function (p) {
        return '<label class="ppitem"><input type="checkbox" data-patch="' + p.id + '"' + (state.selectedPatches[p.id] ? ' checked' : '') + '><span class="pptext"><strong>' + esc(p.title) + '</strong><p>' + esc(p.desc) + '</p></span></label>';
      }).join('');
      pp = '<div class="pp"><div class="pphead"><span>' + esc(t.ppHead) + '</span><span class="push"><button type="button" class="linkbtn" data-action="toggle-preview" aria-expanded="' + previewOpen + '">' + esc(previewOpen ? t.hidePreview : t.preview) + '</button></span></div>' + items + preview +
        '<div class="ppfoot"><button type="button" class="btn btn-primary" data-action="apply-patches"' + (count === 0 || atCap ? ' disabled' : '') + '>' + esc(t.applyPatches) + '</button><span class="dim">' + esc(t.selectedCount(count, targetN, atCap)) + '</span></div></div>' +
        '<div style="margin-top:8px"><button type="button" class="btn" data-action="rewrite"' + (atCap ? ' disabled' : '') + '>' + esc(t.rewriteBtn) + '</button></div>';
    } else {
      pp = '<p class="setnote">' + esc(t.partialNote) + '</p>';
    }

    var footLeft = partial ? t.footPartial : (level === 'strict' ? t.footStrict : t.footStd);
    var footRight = stale ? t.footStale : (partial ? t.footPartialRight : t.footDemo);
    var staleBanner = stale ? '<div class="banner banner-warn">' + esc(t.staleBanner) + ' <button type="button" class="linkbtn" data-action="re-evaluate">' + esc(t.reEval) + '</button></div>' : '';
    var partialBanner = partial ? '<div class="banner banner-warn">' + esc(t.partialBanner) + ' <button type="button" class="linkbtn" data-action="retry-partial">' + esc(t.retryFailed) + '</button></div>' : '';

    return '<div class="pane"><div class="evalbar"><label>' + esc(t.judgeModel) + ' <select><option>' + esc(t.follow) + '</option><option>' + esc(t.overrideModel) + '</option></select></label>' +
      levelSeg(t.levelAria, partial) + '<span class="evalnote">' + esc(t.levelNote) + '</span></div>' + (atCap ? capBannerHtml() : '') + staleBanner + partialBanner + scoreCard +
      '<div class="dims">' + dimRows + '</div><div class="advice">' + advice + '</div>' + pp +
      '<div class="panefoot"><span>' + esc(footLeft) + '</span><span>' + esc(footRight) + '</span></div></div>';
  }

  function renderCompare(v) {
    if (state.historyLoad) return histEmptyPane(T().histCompareEmptyTitle, T().histCompareEmptySub);
    var t = T(), d = D();
    var c = state.compare;
    var level = state.level;
    var ran = c.ran;
    var override = c.override;
    var rm = c.rightModel || 'b';
    var origOut = ran ? d.compareOriginalAfter : d.compareOriginal;
    var curOut = ran ? d.compareCurrentAfter : getCurrentText();
    var cmpAtCap = chainAtCap();
    var verdict = level === 'strict'
      ? '<strong>' + esc(t.verdictStrongStrict) + '</strong>' + esc(t.verdictTailStrict)
      : '<strong>' + esc(t.verdictStrongStd) + '</strong>' + esc(t.verdictTailStd);
    var defects = d.defects.map(function (text, i) {
      return '<li>' + esc(text) + ' — <button type="button" class="linkbtn" data-action="bring-defect" data-index="' + i + '"' + (cmpAtCap ? ' disabled' : '') + '>' + esc(t.bringOne) + '</button></li>';
    }).join('');
    var footLeft = level === 'strict' ? (ran ? t.cmpFootStrictRan : t.cmpFootStrict) : (ran ? t.cmpFootStdRan : t.cmpFootStd);
    var footRight = t.ttft + (override ? ' · ' + t.rightModelPrefix + (rm === 'c' ? t.modelC : rm === 'same' ? t.sameModel : t.modelB) : '');
    var modelOptions = '<option value="same"' + (rm === 'same' ? ' selected' : '') + '>' + esc(t.sameModel) + '</option>' +
      '<option value="b"' + (rm === 'b' ? ' selected' : '') + '>' + esc(t.modelB) + '</option>' +
      '<option value="c"' + (rm === 'c' ? ' selected' : '') + '>' + esc(t.modelC) + '</option>';
    var sendLabel = level === 'strict' ? t.sendStrict : t.sendStd;
    var curCmpLabel = state.chain && state.chain.versions.length ? 'v' + (activeVersion(parseInt(state.currentVersion.slice(1), 10)) || state.chain.versions[state.chain.versions.length - 1]).n : t.nodeOriginal;
    return '<div class="pane">' + (cmpAtCap ? capBannerHtml() : '') + '<div class="cmpbar"><label>' + esc(t.testModel) + ' <select><option>' + esc(t.inherit) + '</option></select></label>' +
      '<label><input type="checkbox" id="overrideToggle"' + (override ? ' checked' : '') + '> ' + esc(t.overrideLabel) + '</label>' +
      '<select id="rightModelSelect" aria-label="' + esc(t.rightAria) + '"' + (override ? '' : ' disabled') + '>' + modelOptions + '</select>' +
      levelSeg(t.levelAria, false) + '<span class="evalnote">' + esc(t.compareNote) + '</span></div>' +
      '<div class="cmpinput"><label for="cmpInput">' + esc(t.cmpSample) + '</label><textarea id="cmpInput" aria-label="' + esc(t.cmpAria) + '">' + esc(c.input) + '</textarea></div>' +
      '<div class="cmpgrid"><article class="cmpcard"><h3>' + esc(t.cmpOrigTitle) + ' <span class="cmptag">' + esc(t.cmpOrigTag) + '</span></h3><p>' + esc(origOut) + '</p></article>' +
      '<article class="cmpcard win"><h3>' + esc(t.cmpCurTitle) + ' <span class="cmptag">' + esc(t.cmpCurTag(curCmpLabel)) + '</span></h3><p>' + esc(curOut) + '</p></article></div>' +
      '<div class="cmpacts"><button type="button" class="btn btn-primary" data-action="run-compare">' + esc(t.runCompare) + '</button>' +
      '<button type="button" class="btn" data-action="send-compare">' + esc(sendLabel) + '</button></div>' +
      '<div class="verdict">' + verdict + '</div>' +
      '<div class="defects"><strong>' + esc(t.defectsHead) + '</strong> <button type="button" class="linkbtn" data-action="bring-all"' + (cmpAtCap ? ' disabled' : '') + '>' + esc(t.bringAll) + '</button><ul class="advicelist">' + defects + '</ul></div>' +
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
    $$('[title]').forEach(function (el) {
      if (el.closest('.proto-bar')) return;
      if (el.dataset.zhTitle === undefined) el.dataset.zhTitle = el.getAttribute('title');
      var key = el.dataset.zhTitle;
      el.setAttribute('title', lang === 'en' && I18N.aria[key] ? I18N.aria[key] : key);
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
    if (pInput && state.historyLoad && state.historyInputLinked) {
      state.inputValue = state.historyLoad.record.original[lang];
      pInput.value = state.inputValue;
    } else if (pInput && state.inputBuiltin) {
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
    renderHistory();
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

  /* ---------- 版本链生成生命周期 ---------- */
  var RUN_DELAY = 850;
  function clearRunTimer() {
    if (runTimer) { clearTimeout(runTimer); runTimer = null; }
  }
  function scheduleRun() {
    clearRunTimer();
    runTimer = setTimeout(finishRun, RUN_DELAY);
  }
  function sourceShortLabel(ver) {
    return histSourceLabel(ver).replace(/^来源 · /, '').replace(/^Source · /, '');
  }
  function finishRun() {
    runTimer = null;
    var p = state.pendingRun;
    if (!p) return;
    state.pendingRun = null;
    if (!state.chain) return;
    if (p.type === 'initial') {
      if (state.chain.versions.length) return;
      var v1 = appendActiveVersion('model', { zh: DEMO.zh.v1, en: DEMO.en.v1 });
      if (!v1) return;
      state.currentVersion = 'v1'; state.diffOpen = false;
      setView('workbench-result');
      toast(T().generatedToast('v1', sourceShortLabel(v1)));
    } else if (p.type === 'iter') {
      var vi = appendActiveVersion('iter', p.text, { note: cloneText(p.note) });
      if (!vi) { toast(T().capToast); return; }
      state.diffOpen = false;
      setView('workbench-result');
      toast(T().generatedToast('v' + vi.n, sourceShortLabel(vi)));
    } else if (p.type === 'resume') {
      var vr = activeVersion(p.n);
      if (!vr) return;
      if (!state.chain.id) state.chain.id = nextChainId();
      delete vr.interrupted;
      vr.time = nextDemoTime();
      syncChainToHistory();
      state.currentVersion = 'v' + vr.n; state.diffOpen = false;
      setView('workbench-result');
      toast(T().generatedToast('v' + vr.n, sourceShortLabel(vr)));
    }
  }
  function stopRun() {
    if (!state.pendingRun) { selectScene('workbench-interrupted'); return; }
    var p = state.pendingRun;
    state.pendingRun = null;
    clearRunTimer();
    if (!state.chain) return;
    if (p.type === 'initial') {
      if (!state.chain.versions.length) appendActiveVersion('model', { zh: DEMO.zh.v1, en: DEMO.en.v1 }, { interrupted: true });
    } else if (p.type === 'iter') {
      if (!chainAtCap()) appendActiveVersion('iter', p.text, { note: cloneText(p.note), interrupted: true });
    }
    state.diffOpen = false;
    setView('workbench-interrupted');
  }
  function startResume() {
    if (!state.chain) return;
    var n = parseInt(state.currentVersion.slice(1), 10);
    var vr = activeVersion(n);
    if (!vr || !vr.interrupted) return;
    state.pendingRun = { type: 'resume', n: n };
    state.diffOpen = false;
    setView('workbench-running');
    scheduleRun();
  }
  function startIterRun(note) {
    if (!state.chain || chainAtCap()) { toast(T().capToast); return; }
    var targetN = state.chain.versions.length + 1;
    var cv = activeVersion(parseInt(state.currentVersion.slice(1), 10));
    var rawNote = (note || '').trim();
    var noteObj = rawNote ? { zh: rawNote, en: rawNote } : null;
    var text;
    if (!cv) {
      text = {
        zh: iterationOutput(state.chain.original.zh, 'zh', rawNote, targetN),
        en: iterationOutput(state.chain.original.en, 'en', rawNote, targetN)
      };
    } else if (typeof cv.text === 'object' && !cv.interrupted && !isVersionEdited(cv, lang, true)) {
      text = deriveTextFromRaw(cv.text, 'iter', noteObj, targetN);
    } else {
      text = iterationOutput(versionDisplayText(cv, lang), lang, rawNote, targetN);
    }
    state.pendingRun = { type: 'iter', n: targetN, text: text, note: noteObj };
    state.iterationNote = '';
    state.diffOpen = false;
    setView('workbench-running');
    scheduleRun();
  }
  function buildPatchText(ids, targetN) {
    var cv = activeVersion(parseInt(state.currentVersion.slice(1), 10));
    if (cv && typeof cv.text === 'object' && !cv.interrupted && !isVersionEdited(cv, lang, true)) {
      return { zh: patchOutput(cv.text.zh, 'zh', ids, targetN), en: patchOutput(cv.text.en, 'en', ids, targetN) };
    }
    return patchOutput(getCurrentText(), lang, ids, targetN);
  }
  function buildRewriteText(targetN) {
    if (state.currentVersion === 'original') {
      return {
        zh: rewriteOutput(state.chain.original.zh, 'zh', targetN),
        en: rewriteOutput(state.chain.original.en, 'en', targetN)
      };
    }
    var cv = activeVersion(parseInt(state.currentVersion.slice(1), 10));
    if (!cv) cv = state.chain.versions[state.chain.versions.length - 1];
    return deriveActiveText(cv, 'rewrite', null, targetN);
  }
  function copyVersionToNewChain(n, recId) {
    var ver = null, original = null, templateId = 'general', promptType = 'user';
    var picked = recId ? histById(recId) : null;
    var fromHistory = !!(picked || state.historyLoad);
    if (fromHistory) {
      var rec = picked || state.historyLoad.record;
      ver = histVersion(rec, n);
      original = cloneText(rec.original);
      templateId = rec.templateId || 'general';
      promptType = rec.promptType || 'user';
    } else if (state.chain) {
      ver = activeVersion(n);
      original = cloneText(state.chain.original);
      templateId = state.chain.templateId || 'general';
      promptType = state.chain.promptType || state.promptMode;
    }
    if (!ver || !original) return;
    clearRunTimer();
    state.pendingRun = null;
    var effectiveText = versionDisplayText(ver, lang);
    var copiedText = ver.text && typeof ver.text === 'object' && !ver.interrupted && !isVersionEdited(ver, lang, !fromHistory)
      ? cloneText(ver.text)
      : { zh: effectiveText, en: effectiveText };
    var v1 = { n: 1, kind: 'copy', copyFrom: n, time: nextDemoTime(), text: copiedText };
    var chain = { id: nextChainId(), original: original, versions: [v1], templateId: templateId, promptType: promptType, copiedFrom: n, created: v1.time };
    state.chain = chain;
    state.historyLoad = null; state.historyInputLinked = false;
    state.currentVersion = 'v1'; state.editedV1 = null; state.microEdited = false;
    state.diffOpen = false; state.originalOverride = null; state.patchPreviewOpen = false;
    state.inputValue = original[lang]; state.inputBuiltin = false;
    state.iterationNote = '';
    state.promptMode = promptType;
    if (promptType === 'user' || promptType === 'system') {
      state.optTemplate[promptType] = findTemplate(templateId) ? templateId : (promptType === 'system' ? 'sys-role' : 'general');
    }
    syncChainToHistory();
    state.lastWorkbench = 'workbench-result';
    setView('workbench-result');
    toast(T().copyToast(n));
  }

  function resetScene(name) {
    clearRunTimer();
    state.pendingRun = null;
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
    state.chain = makeSceneChain(name);
    if (name === 'workbench-limit') state.currentVersion = 'v' + state.chain.versions[state.chain.versions.length - 1].n;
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
    TEMPLATES = JSON.parse(JSON.stringify(TEMPLATES_SEED));
    state.historyItems = JSON.parse(JSON.stringify(HISTORY_SEED));
    state.historySelected = null;
    state.historyQuery = '';
    state.historyRange = 'all';
    state.historyScroll = { list: 0, detail: 0 };
    state.historyLoad = null;
    state.historyInputLinked = false;
    var hsearch = $('#histSearch'); if (hsearch) hsearch.value = '';
  }

  function leavePage() {
    var back = state.pageReturn && state.pageReturn !== 'history' && state.pageReturn !== 'templates' ? state.pageReturn : 'workbench-result';
    state.pageReturn = null;
    setView(back);
  }

  function setView(name) {
    if (!VIEWS[name]) name = 'workbench-empty';
    closeTemplateDropdown();
    if (state.pendingRun && name !== 'workbench-running') {
      clearRunTimer();
      state.pendingRun = null;
      if (state.lastWorkbench === 'workbench-running') {
        state.lastWorkbench = state.chain && state.chain.versions.length ? 'workbench-result' : 'workbench-empty';
      }
    }
    state.view = name;
    var v = VIEWS[name];
    if (v.screen === 'workbench' && name.indexOf('confirm-') !== 0) state.lastWorkbench = name;
    document.body.dataset.view = name;
    var ss = $('#viewSelect'); if (ss) ss.value = name;
    $$('[data-screen]').forEach(function (el) { el.hidden = el.dataset.screen !== v.screen; });
    $$('[data-show]').forEach(function (el) { el.hidden = !matchFlags(el.dataset.show, v.flags); });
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
    if (name === 'history') renderHistory();
    if (name === 'templates') renderTemplateModal();
    if (name === 'confirm-overwrite' || name === 'confirm-refill') {
      var dlgBtn = document.querySelector('[data-show="' + (name === 'confirm-overwrite' ? 'confirm-ow' : 'confirm-rf') + '"] button');
      if (dlgBtn) dlgBtn.focus();
    }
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
    state.historyLoad = null; state.historyInputLinked = false;
    updateCount();
  }
  function startRun() {
    var ta = $('#promptInput'); if (!ta) return;
    if (ta.value.length > 20000) { updateCount(); return; }
    clearRunTimer();
    state.pendingRun = null;
    state.historyLoad = null; state.historyInputLinked = false;
    syncInputFromDom();
    var custom = state.originalOverride;
    state.chain = {
      id: nextChainId(),
      original: custom ? { zh: custom, en: custom } : { zh: DEMO.zh.original, en: DEMO.en.original },
      versions: [],
      templateId: state.optTemplate[state.promptMode] || 'general',
      promptType: state.promptMode,
      copiedFrom: null,
      created: null
    };
    state.currentVersion = 'v1'; state.editedV1 = null; state.microEdited = false; state.diffOpen = false;
    state.patchPreviewOpen = false; state.iterationNote = '';
    state.pendingRun = { type: 'initial' };
    setView('workbench-running');
    scheduleRun();
  }
  function startEvalOnly() {
    var ta = $('#promptInput'); if (!ta) return;
    if (ta.value.length > 20000) { updateCount(); return; }
    syncInputFromDom();
    setView('evaluate');
  }
  function resetV1() {
    var cur = state.currentVersion;
    var cv = cur === 'original' ? null : activeVersion(parseInt(cur.slice(1), 10));
    if (cv && cv.edited) {
      if (typeof cv.edited === 'object') {
        delete cv.edited[lang];
        if (!Object.keys(cv.edited).length) delete cv.edited;
      } else {
        delete cv.edited;
      }
    }
    if (cur === 'v1' || !cv) { state.editedV1 = null; state.microEdited = false; }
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
      case 'toggle-diff': state.diffOpen = !state.diffOpen; renderRight(); break;
      case 'copy-result': copyText(getCurrentText()); rawToast('已复制优化结果'); break;
      case 'copy-chain': {
        var cn = Number(el.dataset.copyVersion) || parseInt(state.currentVersion.slice(1), 10);
        copyVersionToNewChain(cn);
        break;
      }
      case 'stop-run': stopRun(); break;
      case 'resume-run': startResume(); break;
      case 'reset-v1': resetV1(); break;
      case 'iterate': {
        var it = $('#iterInput'); if (it) state.iterationNote = it.value;
        startIterRun(state.iterationNote);
        break;
      }
      case 're-evaluate': setView('evaluate'); break;
      case 'toggle-preview': state.patchPreviewOpen = !state.patchPreviewOpen; renderRight(); break;
      case 'apply-patches': {
        var ids = ['acceptance', 'edges'].filter(function (id) { return state.selectedPatches[id]; });
        if (!ids.length || chainAtCap()) break;
        var patchTarget = state.chain.versions.length + 1;
        var patchVer = appendActiveVersion('patch', buildPatchText(ids, patchTarget), { patchIds: ids });
        if (!patchVer) { toast(t.capToast); break; }
        state.v2Selected = ids; state.v2Source = 'patch'; state.diffOpen = false; state.patchPreviewOpen = false;
        setView('workbench-result');
        toast(t.generatedToast('v' + patchVer.n, sourceShortLabel(patchVer)));
        break;
      }
      case 'rewrite': {
        if (chainAtCap()) { toast(t.capToast); break; }
        var rwTarget = state.chain.versions.length + 1;
        var rwVer = appendActiveVersion('rewrite', buildRewriteText(rwTarget));
        if (!rwVer) { toast(t.capToast); break; }
        state.v2Selected = ['acceptance', 'edges']; state.v2Source = 'rewrite'; state.diffOpen = false;
        setView('workbench-result');
        toast(t.generatedToast('v' + rwVer.n, sourceShortLabel(rwVer)));
        break;
      }
      case 'retry-run': startRun(); break;
      case 'retry-partial': state.level = 'strict'; setView('evaluate'); rawToast('已重试失败项，评估完整'); break;
      case 'run-compare': {
        var ci = $('#cmpInput'); if (ci) state.compare.input = ci.value;
        state.compare.ran = true; renderRight(); rawToast('已完成双栏实测'); break;
      }
      case 'send-compare': rawToast('已进入对比评估'); break;
      case 'bring-defect': {
        if (chainAtCap()) { toast(t.capToast); break; }
        var idx = Number(el.dataset.index) || 0;
        state.iterationNote = d.defects[idx] || d.defects[0];
        if (!activeVersion(parseInt(state.currentVersion.slice(1), 10))) {
          var lastDef = state.chain && state.chain.versions.length ? state.chain.versions[state.chain.versions.length - 1] : null;
          state.currentVersion = lastDef ? 'v' + lastDef.n : 'original';
        }
        state.diffOpen = false;
        setView('workbench-result');
        var inp = $('#iterInput'); if (inp) inp.focus();
        break;
      }
      case 'bring-all': {
        if (chainAtCap()) { toast(t.capToast); break; }
        state.iterationNote = d.defects.join(lang === 'en' ? '; ' : '；');
        if (!activeVersion(parseInt(state.currentVersion.slice(1), 10))) {
          var lastAll = state.chain && state.chain.versions.length ? state.chain.versions[state.chain.versions.length - 1] : null;
          state.currentVersion = lastAll ? 'v' + lastAll.n : 'original';
        }
        state.diffOpen = false;
        setView('workbench-result');
        var inp2 = $('#iterInput'); if (inp2) inp2.focus();
        break;
      }
      case 'clear-input': {
        var clrTa = $('#promptInput');
        if (clrTa) clrTa.value = '';
        state.inputValue = ''; state.inputBuiltin = true; state.originalOverride = null;
        updateCount();
        break;
      }
      case 'copy-only': copyText(getCurrentText()); setView('workbench-result'); rawToast('已仅复制文本'); break;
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
    var hOpen = target.closest('[data-history-open]');
    if (hOpen) { e.preventDefault(); selectHistory(hOpen.dataset.historyOpen); return; }
    var hClose = target.closest('[data-history-close]');
    if (hClose) { e.preventDefault(); closeHistoryDetail(); return; }
    var hDelete = target.closest('[data-history-delete]');
    if (hDelete) { e.preventDefault(); deleteHistory(hDelete.dataset.historyDelete); return; }
    var hCopy = target.closest('[data-history-copy]');
    if (hCopy) { e.preventDefault(); copyVersionToNewChain(Number(hCopy.dataset.copyVersion), hCopy.dataset.historyCopy); return; }
    var hUse = target.closest('[data-history-use]');
    if (hUse) { e.preventDefault(); useHistoryVersion(hUse.dataset.historyUse, Number(hUse.dataset.useVersion)); return; }
    var hClear = target.closest('[data-history-clear]');
    if (hClear) { e.preventDefault(); clearHistory(); return; }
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
    if (t.id === 'histRange') { state.historyRange = t.value; state.historyScroll.list = 0; renderHistory(); var hl = $('#historyListScroll'); if (hl) hl.scrollTop = 0; return; }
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
    if (t.id === 'histSearch') { state.historyQuery = t.value; state.historyScroll.list = 0; renderHistory(); var hl = $('#historyListScroll'); if (hl) hl.scrollTop = 0; return; }
    if (t.id === 'promptInput') {
      state.inputValue = t.value; state.inputBuiltin = false; state.originalOverride = null;
      state.historyInputLinked = false;
      updateCount();
      return;
    }
    if (t.id === 'resultText') {
      var curVerEd = state.currentVersion === 'original' ? null : activeVersion(parseInt(state.currentVersion.slice(1), 10));
      if (curVerEd && !curVerEd.interrupted) {
        if (!curVerEd.edited || typeof curVerEd.edited !== 'object') curVerEd.edited = {};
        curVerEd.edited[lang] = t.innerText;
        if (curVerEd.n === 1) { state.editedV1 = t.innerText; state.microEdited = true; }
      }
      var eb = $('#editBanner'); if (eb) eb.hidden = false;
      return;
    }
    if (t.id === 'cmpInput') { state.compare.input = t.value; state.compare.inputDirty = true; return; }
    if (t.id === 'iterInput') { state.iterationNote = t.value; return; }
  });

  document.addEventListener('scroll', function (e) {
    var t = e.target;
    if (!t || !t.classList) return;
    if (t.id === 'historyListScroll') state.historyScroll.list = t.scrollTop;
    else if (t.id === 'historyDetailBody') state.historyScroll.detail = t.scrollTop;
  }, true);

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
    var activeVerForUndo = state.currentVersion === 'original' ? null : activeVersion(parseInt(state.currentVersion.slice(1), 10));
    if ((e.ctrlKey || e.metaKey) && (e.key === 'z' || e.key === 'Z') && !editing && VIEWS[state.view].screen === 'workbench' && isVersionEdited(activeVerForUndo, lang, state.currentVersion === 'v1')) {
      e.preventDefault(); resetV1(); return;
    }
    if (e.key === 'Escape') {
      if (state.tplDrop) { closeTemplateDropdown(true); return; }
      if (state.view === 'patch-preview') { state.patchPreviewOpen = false; setView('evaluate'); return; }
      if (state.view === 'evaluate' && state.patchPreviewOpen) { state.patchPreviewOpen = false; renderRight(); return; }
      if (state.view === 'history' && state.historySelected) { closeHistoryDetail(); return; }
      if (state.view === 'templates' || state.view === 'history') { leavePage(); return; }
      var dismiss = VIEWS[state.view].dismissTo;
      if (dismiss) { setView(dismiss); return; }
      return;
    }
    if (t && t.getAttribute && t.getAttribute('role') === 'tab' && ['ArrowLeft', 'ArrowRight', 'Home', 'End'].indexOf(e.key) !== -1) {
      e.preventDefault();
      var tabOrder = ['iteration', 'evaluate', 'compare'];
      var curIdx = tabOrder.indexOf(t.dataset.tabGo);
      if (curIdx === -1) return;
      var nextIdx = e.key === 'Home' ? 0 : e.key === 'End' ? tabOrder.length - 1 : (curIdx + (e.key === 'ArrowRight' ? 1 : -1) + tabOrder.length) % tabOrder.length;
      var nextTab = tabOrder[nextIdx];
      setView(nextTab === 'iteration' ? 'workbench-result' : nextTab);
      var focusTab = $('#tab-' + nextTab);
      if (focusTab) focusTab.focus();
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
  var themeToggle = $('#themeToggle'); if (themeToggle) themeToggle.addEventListener('click', function () { setTheme(state.theme === 'dark' ? 'light' : 'dark'); });
  var langToggle = $('#langToggle'); if (langToggle) langToggle.addEventListener('click', function () { applyLang(lang === 'zh' ? 'en' : 'zh'); });
  var runBtn = $('#runBtn'); if (runBtn) runBtn.addEventListener('click', startRun);
  var evalOnly = $('#evalOnlyBtn'); if (evalOnly) evalOnly.addEventListener('click', startEvalOnly);

  /* ---------- URL 参数白名单：?theme=dark&lang=en&vp=phone#evaluate ---------- */
  var q = new URLSearchParams(location.search);
  var qTheme = q.get('theme'); if (qTheme === 'light' || qTheme === 'dark') setTheme(qTheme);
  var qVp = q.get('vp'); if (qVp === 'desktop' || qVp === 'narrow' || qVp === 'phone') setViewport(qVp);
  var qLang = q.get('lang');
  if (qLang === 'en') applyLang('en'); else renderSamples();
  var hashName = location.hash.slice(1);
  selectScene(VIEWS[hashName] ? hashName : 'workbench-empty');
})();
