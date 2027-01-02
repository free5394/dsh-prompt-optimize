export declare const EVIDENCE_REFRESH_STEPS: readonly string[]
export declare const EVIDENCE_SUITES: Record<string, readonly string[]>
export declare function selectSuitesForChanges(files: readonly string[]): string[] | undefined
export declare function selectEvidenceSteps(
  argv?: readonly string[],
  changedFiles?: readonly string[],
): readonly string[]
export declare const EVIDENCE_REFRESH_NEXT_STEP: string
