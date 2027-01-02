export declare const CI_STEPS: readonly string[]
export declare const CI_FAST_STEPS: readonly string[]
export declare const CI_REMAINING_STEPS: readonly string[]
export declare function findToolBin(start?: string): string | null
export declare function ciEnvironment(source?: NodeJS.ProcessEnv, start?: string): NodeJS.ProcessEnv
export declare function defaultRunStep(step: string): number
export declare function runPnpmSteps(
  steps: readonly string[],
  options?: { onStep?: (step: string) => void; runStep?: (step: string) => number },
): number
export declare function runPnpmStepsBatch(
  steps: readonly string[],
  options?: { onStep?: (step: string) => void; runStep?: (step: string) => number },
): { status: number; failed: { step: string; status: number }[] }
export declare function runCheck(options?: {
  fast?: boolean
  onStep?: (step: string) => void
  runStep?: (step: string) => number
  log?: (line: string) => void
}): number
