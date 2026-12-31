export declare const HIT_KIND_FIELDS: Record<string, string>
export declare function classifyHit(
  value: string,
  allowlist?: Set<string>,
): 'allowlisted' | 'generic-token' | 'code-fragment' | 'prose'
export declare function tarExtractArgs(archive: string, scratch: string, tarVersion: string): string[]
export type AgplInput = {
  upstreamDir?: string | null
  archive?: string | null
  out?: string
  check?: boolean
}
export declare function resolveInput(
  options: AgplInput,
  environment?: NodeJS.ProcessEnv,
  defaultArchive?: string,
): AgplInput
