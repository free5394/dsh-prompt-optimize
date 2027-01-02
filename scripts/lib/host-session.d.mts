export declare function redact(value: unknown): string
export declare function serverLogTail(stderr?: string, stdout?: string, maxChars?: number): string
export declare function retryStart<T>(
  operation: (attempt: number) => Promise<T> | T,
  options?: {
    attempts?: number
    label?: string
    onRetry?: (info: { attempt: number; total: number; error: unknown }) => unknown | Promise<unknown>
  },
): Promise<T>
export declare function dshGlobalRootCandidates(env?: NodeJS.ProcessEnv): string[]
export declare function requireDshPackagePath(
  env?: NodeJS.ProcessEnv,
  options?: { autoDetect?: boolean; searchRoots?: string[] },
): {
  installed: string
  binPath: string
  pkgPath: string
}
export declare const dismissHostOverlaysExpression: string
export declare function dismissHostOverlays(
  evaluate: (expression: string) => Promise<unknown>,
  options?: { maxRounds?: number; requireClear?: boolean },
): Promise<boolean>
export declare function domDiagnostics(selectors?: string[], expression?: string): string
export declare function waitForValue<T>(
  read: () => Promise<T>,
  accept: (value: T) => boolean,
  label: string,
  timeout?: number,
  diagnose?: (value: T) => unknown | Promise<unknown>,
): Promise<T>
