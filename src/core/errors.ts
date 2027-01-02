import { ERROR_CODES, type PromptErrorCode } from '../shared/contract.ts'

/** 携带稳定错误码的领域错误；message 只用于日志，不直接回传浏览器。 */
export class PromptError extends Error {
  readonly code: PromptErrorCode
  readonly status: number

  constructor(code: PromptErrorCode, status: number) {
    super(code)
    this.name = 'PromptError'
    this.code = code
    this.status = status
  }
}

export function errorStatus(code: PromptErrorCode): number {
  switch (code) {
    case ERROR_CODES.invalidRequest:
    case ERROR_CODES.emptyInput:
    case ERROR_CODES.inputTooLong:
    case ERROR_CODES.variableInvalid:
    case ERROR_CODES.iterationFeedbackInvalid:
    case ERROR_CODES.templateInvalid:
      return 400
    case ERROR_CODES.templateBuiltinReadonly:
      return 403
    case ERROR_CODES.payloadTooLarge:
      return 413
    case ERROR_CODES.templateNotFound:
      return 404
    case ERROR_CODES.modelUnavailable:
      return 503
    case ERROR_CODES.providerTimeout:
      return 504
    case ERROR_CODES.providerAborted:
      return 499
    case ERROR_CODES.providerError:
      return 502
    case ERROR_CODES.internalError:
      return 500
  }
}
