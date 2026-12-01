// Rider standards for power skills: W/kg by category at four anchor durations,
// from the power profile table in Hunter Allen and Andrew Coggan, "Training and
// Racing with a Power Meter" (VeloPress). The numbers were checked against two
// published copies that agree cell for cell: Coggan's own spreadsheet
// (media.trainingpeaks.com/documents/powerprofile-allrounder-v4.xls, linked from
// the TrainingPeaks article "Power Profiling") and the book's chart reproduced
// by High North Performance ("Cycling Power Profiling Explained"). Neither
// gives the edition or page.
//
// The table has 52 rows running in equal steps from its top row (world class)
// to its bottom row (untrained), so a row is a straight line between the two.
// The book marks its eight categories with braces that overlap by a row or
// two; each category's floor here is the middle of the overlap below it.

export type Sex = 'female' | 'male'

/** 5 s (neuromuscular), 1 min (anaerobic), 5 min (VO2 max), functional threshold (about an hour). */
export const STANDARD_ANCHORS_S: readonly number[] = [5, 60, 300, 3600]

type Row = readonly [number, number, number, number]

/** The table's top row (index 0) and bottom row (index 51), W/kg at each anchor. */
export const TABLE_EDGES: Readonly<Record<Sex, { top: Row; bottom: Row }>> = {
  male: { top: [24.04, 11.5, 7.6, 6.4], bottom: [10.17, 5.64, 2.33, 1.86] },
  female: { top: [19.42, 9.29, 6.61, 5.69], bottom: [8.43, 4.67, 1.89, 1.5] },
}

export const TABLE_ROWS = 52

/** W/kg at each anchor for a row of the table (0 = top). Rows between whole numbers interpolate. */
export function tableRow(sex: Sex, row: number): number[] {
  const { top, bottom } = TABLE_EDGES[sex]
  const f = row / (TABLE_ROWS - 1)
  return top.map((t, i) => t - (t - bottom[i]!) * f)
}

/** Lowest first, as the rings go outward. */
export const TIER_NAMES: readonly string[] = ['Untrained', 'Fair', 'Moderate', 'Good', 'Very good', 'Excellent', 'Exceptional', 'World class']

/** What the book gives as an example of each tier, lowest first. */
export const TIER_EXAMPLES: readonly string[] = ['non-racer', 'cat. 5', 'cat. 4', 'cat. 3', 'cat. 2', 'cat. 1', 'domestic pro', 'international pro']

/** The table row where each tier starts, lowest first: the bottom row, then the overlap midpoints. */
export const TIER_FLOOR_ROWS: readonly number[] = [51, 44, 38, 32, 25.5, 19, 13, 7]

export interface StandardsTable {
  tiers: readonly string[]
  /** For each tier, lowest first, its floor in W/kg at each anchor. */
  floors: readonly (readonly number[])[]
}

const table = (sex: Sex): StandardsTable => ({ tiers: TIER_NAMES, floors: TIER_FLOOR_ROWS.map((r) => tableRow(sex, r)) })

export const STANDARDS: Readonly<Record<Sex, StandardsTable>> = { male: table('male'), female: table('female') }
