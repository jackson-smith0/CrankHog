// A stroke in a kit colour on a slightly wider one in ink-faint, so a black
// frame or black bibs still read on the Night road, and white ones by day.

export const EDGE = 'var(--color-ink-faint)'
export const EDGE_W = 1.4

export function Edged({ d, colour, width, dash, part }: { d: string; colour: string; width: number; dash?: string; part?: string }) {
  return (
    <>
      <path d={d} stroke={EDGE} strokeWidth={width + EDGE_W} strokeLinecap="round" strokeLinejoin="round" fill="none" data-edge={part} />
      <path d={d} stroke={colour} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={dash} fill="none" data-part={part} />
    </>
  )
}
