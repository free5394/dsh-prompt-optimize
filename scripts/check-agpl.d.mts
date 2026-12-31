export declare const UPSTREAM: Record<string, string | number>
export declare const DEFAULT_ARCHIVE: string
export declare function loadAllowlist(path?: string): Set<string>
export declare function classifyHit(
  value: string,
  allowlist?: Set<string>,
): 'allowlisted' | 'generic-token' | 'code-fragment' | 'prose'
export declare function tarExtractArgs(archive: string, scratch: string, tarVersion: string): string[]
export declare function scanAgpl(upstreamDir: string, options?: { allowlist?: Set<string> }): Record<string, unknown>
