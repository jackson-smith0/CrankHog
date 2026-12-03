// Reporting and blocking from anywhere in Community: a card's menu, a comment,
// a friend's ride, the Friends tab. One report form and one block question
// (features/community/safety.tsx) serve them all, so the content a rider
// reports can disappear behind the form without taking the form with it.
import { createStore, useStore } from 'zustand'
import type { ReportKind } from '@core/community/safety'

export interface RiderRef {
  userId: string
  name: string
}

export interface ReportTarget {
  kind: ReportKind
  /** The ride's activity id, the comment's id, or the rider's user id. */
  id: string
  /** Whose it is. */
  rider: RiderRef
}

interface SafetyState {
  report: (ReportTarget & { onDone?: (blocked: boolean) => void }) | null
  block: (RiderRef & { onDone?: () => void }) | null
}

export const safetyStore = createStore<SafetyState>(() => ({ report: null, block: null }))
export const useSafety = <T>(selector: (s: SafetyState) => T): T => useStore(safetyStore, selector)

/** Opens the report form. `onDone` runs once the report is in, to hide what was reported (and everything of the rider's when they were blocked too). */
export function openReport(target: ReportTarget, onDone?: (blocked: boolean) => void): void {
  safetyStore.setState({ report: { ...target, onDone } })
}

/** Asks whether to block a rider. `onDone` runs once they're blocked. */
export function openBlock(rider: RiderRef, onDone?: () => void): void {
  safetyStore.setState({ block: { ...rider, onDone } })
}
