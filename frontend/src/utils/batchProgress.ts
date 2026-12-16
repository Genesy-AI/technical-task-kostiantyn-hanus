// Progress of a background job that runs on many leads at once, followed across polls.
export type BatchProgress<Outcome extends string> = {
  // Leads seen as pending on the previous poll.
  pendingIds: Set<number>
  // How many leads finished with each outcome since the batch started.
  finished: Record<Outcome, number>
}

// Accumulates outcomes across polls and returns a summary only once no lead is pending anymore,
// so the user gets one "finished" message per batch instead of one per poll.
export const trackBatchProgress = <Lead extends { id: number }, Outcome extends string>(
  state: BatchProgress<Outcome>,
  leads: Lead[],
  getState: (lead: Lead) => Outcome | 'pending' | null
): { state: BatchProgress<Outcome>; summary: Record<Outcome, number> | null } => {
  const finished = { ...state.finished }
  const pendingIds = new Set<number>()
  for (const lead of leads) {
    const current = getState(lead)
    if (current === 'pending') pendingIds.add(lead.id)
    else if (current !== null && state.pendingIds.has(lead.id)) finished[current] += 1
  }

  const outcomes = Object.keys(finished) as Outcome[]
  if (pendingIds.size === 0 && outcomes.some((outcome) => finished[outcome] > 0)) {
    const none = Object.fromEntries(outcomes.map((outcome) => [outcome, 0])) as Record<Outcome, number>
    return { state: { pendingIds, finished: none }, summary: finished }
  }
  return { state: { pendingIds, finished }, summary: null }
}
