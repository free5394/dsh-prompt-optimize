import { useEffect, useState, useSyncExternalStore } from 'react'
import { CONFIG_DEFAULTS, type PromptMode, type RewriteEvaluationContext } from '../../shared/contract.ts'
import type { CustomTemplate } from '../../shared/custom-templates.ts'
import { type WorkbenchAction } from '../../core/state/workbench.ts'
import type { VersionChain } from '../../core/state/versions.ts'
import type { RpcConnection, RuntimeConfigPatch } from '../api.ts'
import type { Translate } from '../locales.ts'
import {
  PromptStudioController,
  type CopyState,
  type PromptStudioControllerOptions,
  type PromptStudioSnapshot,
} from './controller.ts'

export type { CopyState }

/**
 * 工作台状态与运行控制。传入外部 controller 时与插件级长驻实例共享状态（切面板不丢流）；
 * 不传时创建随组件挂载期存活的本地实例（独立页面与既有组件测试）。
 */
export function usePromptStream(
  language: 'zh' | 'en',
  connection: RpcConnection | undefined,
  t: Translate,
  external?: PromptStudioController,
) {
  const [controller] = useState<PromptStudioController>(() => {
    if (external) return external
    return new PromptStudioController({ connection, language, translate: t })
  })
  controller.setConnection(connection)
  controller.setLanguage(language)
  controller.setTranslate(t)

  useEffect(() => {
    controller.start()
    return () => {
      if (!external && controller !== external) controller.dispose()
    }
  }, [controller, external])

  const snapshot: PromptStudioSnapshot = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
    controller.getSnapshot,
  )
  const { state, catalog, catalogLoading, catalogErrorReason, copyState, historySaveError } = snapshot
  const models = catalog?.models ?? []
  const maxInputChars = catalog?.maxInputChars ?? CONFIG_DEFAULTS.maxInputChars
  const modelIndex =
    state.provider.length > 0 && state.model.length > 0
      ? models.findIndex((item) => item.provider === state.provider && item.model === state.model)
      : -1
  return {
    state,
    dispatch: controller.dispatch as (action: WorkbenchAction) => void,
    catalog,
    catalogLoading,
    catalogErrorReason,
    copyState,
    maxInputChars,
    models,
    modelIndex,
    startOptimization: () => controller.startOptimization(),
    startIteration: (overrideBaseVersionId?: string) => controller.startIteration(overrideBaseVersionId),
    startRewrite: (rewriteContext: RewriteEvaluationContext) => controller.startRewrite(rewriteContext),
    applyPatches: (versionId: string | null, text: string, patchIds: string[]) =>
      controller.applyPatches(versionId, text, patchIds),
    retryLastRun: () => controller.retryLastRun(),
    copyChainFromVersion: (versionId: string) => controller.copyChainFromVersion(versionId),
    stopOptimization: () => controller.stopOptimization(),
    clearInputOnly: () => controller.clearInputOnly(),
    pasteFromClipboard: () => controller.pasteFromClipboard(),
    handleCopy: () => controller.handleCopy(),
    selectMode: (mode: PromptMode) => controller.selectMode(mode),
    selectTemplate: (templateId: string) => controller.selectTemplate(templateId),
    selectIterationTemplate: (templateId: string) => controller.selectIterationTemplate(templateId),
    updateTemplates: (templates: CustomTemplate[]) => controller.updateTemplates(templates),
    selectModel: (selection: { provider: string; model: string; reasoningEffort: string | null }) =>
      controller.selectModel(selection),
    markUserTouchedMode: () => controller.markUserTouchedMode(),
    restoreHistoryChain: (chain: VersionChain, versionId?: string) => controller.restoreHistoryChain(chain, versionId),
    copyHistoryVersion: (chain: VersionChain, versionId: string) => controller.copyHistoryVersion(chain, versionId),
    saveConfig: (patch: RuntimeConfigPatch) => controller.saveConfig(patch),
    refreshCatalog: (force?: boolean) => controller.refreshCatalog(force),
    flushPendingSave: () => controller.flushPendingSave(),
    waitForPendingSaves: () => controller.waitForPendingSaves(),
    historySaveError,
    frozenDraft: snapshot.frozenDraft,
    pendingOverwrite: snapshot.pendingOverwrite,
    refillConflict: snapshot.refillConflict,
    refillError: snapshot.refillError,
    notice: snapshot.notice,
    restoreFrozenDraft: () => controller.restoreFrozenDraft(),
    confirmOverwrite: () => controller.confirmOverwrite(),
    cancelOverwrite: () => controller.cancelOverwrite(),
    requestRefill: () => controller.requestRefill(),
    confirmRefillOverwrite: () => controller.confirmRefillOverwrite(),
    copyRefillTextOnly: () => controller.copyRefillTextOnly(),
    cancelRefill: () => controller.cancelRefill(),
  }
}

export type PromptStreamBinding = ReturnType<typeof usePromptStream>
export type { PromptStudioControllerOptions }
