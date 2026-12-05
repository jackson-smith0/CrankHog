import type { Unlock } from './unlock'

// The early colours: plain jerseys and bibs that come in the first weeks of
// riding, so a new rider has choices fast. Each reads on both the Night and
// Track day grounds, and none is pink (that's Sir Loin's).

/** The same steps for both slots: a jersey colour and a bib colour at each. */
export const EARLY_COLOURS: readonly { unlock: Unlock; jersey: [string, string]; pants: [string, string] }[] = [
  { unlock: { kind: 'rides', count: 1 }, jersey: ['Red', '#d7263d'], pants: ['Grey', '#5b616b'] },
  { unlock: { kind: 'rides', count: 3 }, jersey: ['Blue', '#2456c9'], pants: ['White', '#ecebe6'] },
  { unlock: { kind: 'hours', hours: 5 }, jersey: ['Green', '#1f9d55'], pants: ['Red', '#b8232f'] },
  { unlock: { kind: 'distance', km: 100 }, jersey: ['Yellow', '#f2c230'], pants: ['Blue', '#23408e'] },
  { unlock: { kind: 'rides', count: 10 }, jersey: ['Black', '#1b1d22'], pants: ['Green', '#1d6b3f'] },
  { unlock: { kind: 'hours', hours: 10 }, jersey: ['White', '#f2f2ee'], pants: ['Brown', '#6b4a2e'] },
  { unlock: { kind: 'distance', km: 250 }, jersey: ['Orange', '#ec7a1c'], pants: ['Olive', '#5d6232'] },
  { unlock: { kind: 'hours', hours: 20 }, jersey: ['Purple', '#6b3fb3'], pants: ['Burgundy', '#6e1f2e'] },
]
