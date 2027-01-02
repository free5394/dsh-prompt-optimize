export declare const PRODUCT_LIMIT: number
export declare const PRODUCT_HEADROOM_WARNING_BYTES: number
export declare function productSizeWarning(total: number, limit: number, format?: (value: number) => string): string
export declare function serverBuildOptions(
  sourceDir: string,
  outfile: string,
  overrides?: Record<string, unknown>,
): Record<string, unknown>
export declare function clientBuildOptions(
  sourceDir: string,
  overrides?: Record<string, unknown>,
): Record<string, unknown>
export declare function wrapClientBundle(code: string, packageName: string): string
