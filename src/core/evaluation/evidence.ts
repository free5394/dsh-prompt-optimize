import { wrapEvidenceJson } from '../template/render.ts'

/** 评估证据块：把待评提示词（与实测输入/输出）序列化为不可逃逸的数据块。 */
export type EvaluationEvidencePayload = {
  prompt: string
  testInput?: string
  modelOutput?: string
}

export function buildEvaluationEvidence(payload: EvaluationEvidencePayload): string {
  const body: Record<string, string> = { prompt: payload.prompt }
  if (payload.testInput !== undefined) body.testInput = payload.testInput
  if (payload.modelOutput !== undefined) body.modelOutput = payload.modelOutput
  return wrapEvidenceJson(body)
}
