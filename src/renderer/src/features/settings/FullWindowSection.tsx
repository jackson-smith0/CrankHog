import { RotateCcw } from 'lucide-react'
import type { CockpitPrefs } from '@shared/settings'
import { COCKPIT_CENTRES, COCKPIT_DEFAULT, WIDGET_BY_ID, WIDGET_GROUPS, WIDGETS } from '../../hud/catalog'
import { patchSettings, settingsStore, useSettings } from '../../stores/settings'
import { Button } from '../../ui/Button'
import { Field, Section, Select, Switch } from '../../ui/form'

// What the full-window ride view shows (the expand button on the ride screen's
// map, or F): the big number in the cockpit's middle, the three either side of
// it, and what floats over the road.

const SLOTS = 3

function setCockpit(patch: Partial<CockpitPrefs>) {
  const hud = settingsStore.getState().hud
  void patchSettings({ hud: { ...hud, cockpit: { ...hud.cockpit, ...patch } } })
}

/** Three pickers for one side of the cockpit: any HUD metric in each, or nothing. */
function Side({ side, ids }: { side: 'left' | 'right'; ids: readonly string[] }) {
  const pick = (i: number, id: string) => {
    const next = [...ids]
    if (id === '') next.splice(i, 1)
    else if (i < next.length) next[i] = id
    else next.push(id)
    setCockpit({ [side]: next })
  }
  return (
    <div className="grid gap-2 sm:grid-cols-3">
      {Array.from({ length: SLOTS }, (_, i) => (
        <Select
          key={i}
          aria-label={`${side === 'left' ? 'Left' : 'Right'} of the middle, ${i + 1}`}
          value={ids[i] ?? ''}
          onChange={(e) => pick(i, e.target.value)}
          disabled={i > ids.length}
          data-testid={`cockpit-${side}-${i}`}
        >
          <option value="">Nothing</option>
          {WIDGET_GROUPS.map((g) => (
            <optgroup key={g} label={g}>
              {WIDGETS.filter((w) => w.group === g && (w.id === ids[i] || !ids.includes(w.id))).map((w) => (
                <option key={w.id} value={w.id}>
                  {w.label}
                </option>
              ))}
            </optgroup>
          ))}
        </Select>
      ))}
    </div>
  )
}

export function FullWindowSection() {
  const prefs = useSettings((s) => s.hud.cockpit)
  const left = prefs.left ?? COCKPIT_DEFAULT.left
  const right = prefs.right ?? COCKPIT_DEFAULT.right
  return (
    <Section title="Full-window view" description="The ride screen's map and 3D view filling the window (the expand button, or F), with a cockpit along the bottom. Choose what it shows.">
      <Field label="In the middle" hint="Shown largest, with how it sits against a workout's target.">
        <Select value={prefs.centre} onChange={(e) => setCockpit({ centre: e.target.value })} data-testid="cockpit-centre">
          {COCKPIT_CENTRES.map((id) => (
            <option key={id} value={id}>
              {WIDGET_BY_ID.get(id)?.label ?? id}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Left of it" hint="Up to three. Grade shows in the map's colours on a journey, with the next kilometre beneath.">
        <Side side="left" ids={left} />
      </Field>
      <Field label="Right of it" hint="Up to three.">
        <Side side="right" ids={right} />
      </Field>
      <Field label="Start rides in" hint="With the view you last used, a ride that follows one in the whole window opens in it too.">
        <Select value={prefs.startIn} onChange={(e) => setCockpit({ startIn: e.target.value as CockpitPrefs['startIn'] })} data-testid="cockpit-start-in">
          <option value="last">The view I last used</option>
          <option value="screen">The ride screen</option>
        </Select>
      </Field>
      <Field label="Road ahead" hint="On a journey: the next 2 km of road and the grade now, top right.">
        <Switch checked={prefs.roadAhead} onChange={(v) => setCockpit({ roadAhead: v })} label={prefs.roadAhead ? 'Shown' : 'Hidden'} />
      </Field>
      <Field label="Interval" hint="On a workout: the interval now, its target and the time left, top centre.">
        <Switch checked={prefs.interval} onChange={(v) => setCockpit({ interval: v })} label={prefs.interval ? 'Shown' : 'Hidden'} />
      </Field>
      <Field label="">
        <Button size="sm" variant="ghost" onClick={() => setCockpit({ centre: 'power3s', left: null, right: null, roadAhead: true, interval: true, startIn: 'last' })}>
          <RotateCcw className="size-3.5" /> Back to the defaults
        </Button>
      </Field>
    </Section>
  )
}
