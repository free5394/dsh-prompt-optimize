export declare const BROWSER_SHARED_MODULES: Set<string>
export declare const ALLOWED_CLIENT_INJECT: Set<string>
export declare function findExternalSpecifiers(source: string): string[]
export declare function checkHostDeps(options: { root: string; distDir?: string; manifestPath?: string }): Promise<{
  errors: string[]
  files: string[]
  imports: Record<string, string[]>
}>
