import { describe, expect, it } from 'vitest'
import { noteImport, takeImportNotice } from './importNotice'

describe('importNotice', () => {
  it('take returns the noted result, then null', () => {
    noteImport({ added: 2, updated: 1, studyAgain: 0 })
    expect(takeImportNotice()).toEqual({ added: 2, updated: 1, studyAgain: 0 })
    expect(takeImportNotice()).toBeNull()
  })

  it('a later note replaces an untaken one', () => {
    noteImport({ added: 1, updated: 0, studyAgain: 0 })
    noteImport({ added: 5, updated: 0, studyAgain: 0 })
    expect(takeImportNotice()).toEqual({ added: 5, updated: 0, studyAgain: 0 })
  })
})
