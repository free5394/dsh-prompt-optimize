export type SizeEntry = { file: string; bytes: number }
export type SizeReportInput = {
  files: SizeEntry[]
  modules: SizeEntry[]
  baselineModules?: SizeEntry[]
  limit: number
}
export function formatSizeReport(input: SizeReportInput): string
export function collectSizes(sourceDir: string): Promise<{ files: SizeEntry[]; modules: SizeEntry[] }>
