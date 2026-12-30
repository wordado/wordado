export interface ImportResult {
  readonly added: number
  readonly updated: number
  readonly studyAgain: number
}

let noted: ImportResult | null = null

/** Keeps the result of the import just applied, for the library to announce once. A later call replaces it. */
export function noteImport(result: ImportResult): void {
  noted = result
}

/** The result noted and not yet taken, then nothing: a second call returns null. */
export function takeImportNotice(): ImportResult | null {
  const result = noted
  noted = null
  return result
}
