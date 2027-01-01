export declare const SCREENSHOT_MANIFESTS: Record<string, string[]>
export declare function screenshotNames(screenshots: readonly unknown[]): string[]
export declare function screenshotManifestErrors(reportFile: string, screenshots: readonly unknown[]): string[]
export declare function assertScreenshotManifest(reportFile: string, screenshots: readonly unknown[]): void
