/** True when a mistake card's prompt is the default: the same text as 'What I said'. */
export function promptFollowsMistake(content: { readonly prompt: string; readonly mistake?: string | undefined }): boolean {
  return content.mistake !== undefined && content.mistake.trim() !== '' && content.prompt === content.mistake
}
