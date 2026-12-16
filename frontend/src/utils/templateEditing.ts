import type { LeadField, LeadFieldKey } from './leadFields'

export type TextRange = { start: number; end: number }

// The `{token` around the caret, up to and including its closing brace if there is one.
export const findOpenToken = (text: string, caret: number): (TextRange & { query: string }) | null => {
  const before = /\{(\w*)$/.exec(text.slice(0, caret))
  if (!before) return null
  const closing = /^\w*\}/.exec(text.slice(caret))
  return { start: before.index, end: caret + (closing?.[0].length ?? 0), query: before[1] }
}

export const replaceWithToken = (
  text: string,
  { start, end }: TextRange,
  key: LeadFieldKey
): { text: string; caret: number } => {
  const token = `{${key}}`
  return { text: text.slice(0, start) + token + text.slice(end), caret: start + token.length }
}

const normalizeQuery = (query: string) => query.trim().toLowerCase()

export const filterFields = (fields: readonly LeadField[], query: string): LeadField[] => {
  const normalized = normalizeQuery(query)
  return fields.filter(({ key, label, group }) =>
    [key, label, group].some((text) => text.toLowerCase().includes(normalized))
  )
}

// Which result to highlight first: one whose own name starts with the query, otherwise the first.
export const getBestMatchIndex = (fields: readonly LeadField[], query: string): number => {
  const normalized = normalizeQuery(query)
  const index = fields.findIndex(({ key, label }) =>
    [key, label].some((text) => text.toLowerCase().startsWith(normalized))
  )
  return Math.max(index, 0)
}
