export declare function redact(value: unknown): string
export declare function requireDshPackagePath(env?: NodeJS.ProcessEnv): {
  installed: string
  binPath: string
  pkgPath: string
}
