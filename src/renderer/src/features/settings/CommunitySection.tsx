import { useState } from 'react'
import type { SharePrefs } from '@core/community/share'
import { publishNow } from '../../community/runtime'
import { useCloud } from '../../cloud/runtime'
import { patchSettings, useSettings } from '../../stores/settings'
import { Field, Section, Switch } from '../../ui/form'

const OPTIONS: { key: keyof SharePrefs; label: string; hint: string }[] = [
  { key: 'details', label: 'The whole ride', hint: 'Friends can open a ride and see what you see in History: every number, the laps, time in zones and the power curve. Off: just the card in their feed.' },
  { key: 'charts', label: 'Charts', hint: 'Power, cadence, heart rate and speed through the ride, second by second.' },
  { key: 'heartRate', label: 'Heart rate', hint: 'Average and max, time in heart-rate zones, and the heart-rate chart.' },
  { key: 'ftpWeight', label: 'FTP and weight', hint: 'Your FTP and weight on your profile and on each ride, and the W/kg and intensity worked out from them. Off also takes you off the W/kg leaderboard.' },
  { key: 'notes', label: 'Notes and debrief', hint: 'Your effort rating, your notes, and the coach’s debrief.' },
]

/** What friends get of your rides. Everything starts on. */
export function CommunitySection() {
  const signedIn = useCloud((s) => s.status.signedIn)
  const prefs = useSettings((s) => s.community)
  const [msg, setMsg] = useState<string | null>(null)

  const save = async (patch: Partial<typeof prefs>) => {
    await patchSettings({ community: { ...prefs, ...patch } })
    if (!signedIn) return
    setMsg('Updating what your friends see…')
    try {
      await publishNow()
      setMsg('Your friends see your rides this way now.')
    } catch {
      setMsg('Saved. Your friends see the change after the next sync.')
    }
  }

  return (
    <Section
      title="Sharing with friends"
      description="What your friends see of your rides on the Community page. Only friends, only rides from the last five weeks, and never simulated rides or where you rode. Changes reach your rides already shared within a minute."
    >
      <Field label="Share my rides with friends" hint="Off: friends don’t see your rides at all, and you drop off their time, distance and challenge boards.">
        <Switch checked={prefs.shareRides} onChange={(v) => void save({ shareRides: v })} label={prefs.shareRides ? 'On' : 'Off'} />
      </Field>
      {OPTIONS.map((o) => (
        <Field key={o.key} label={o.label} hint={o.hint}>
          <Switch
            checked={prefs.share[o.key]}
            disabled={!prefs.shareRides}
            onChange={(v) => void save({ share: { ...prefs.share, [o.key]: v } })}
            label={prefs.share[o.key] ? 'On' : 'Off'}
          />
        </Field>
      ))}
      {msg && (
        <div className="py-2 text-sm text-ink-dim" role="status">
          {msg}
        </div>
      )}
    </Section>
  )
}
