import { useEffect, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { useNow } from '../../ui/useNow'
import { MessageCircle, ThumbsUp, Trash2 } from 'lucide-react'
import { activityWkg, type FeedActivity } from '@core/community/activity'
import { timeAgo, type Rider } from '@core/community/boards'
import { hasBlockedWords } from '@core/community/filter'
import { formatElevation, formatLongDistance, distanceUnit } from '@core/units'
import { COMMENT_REFUSED, type Comment, type Feed, type Kudos } from '@cloud/community'
import { community } from '../../community/client'
import { namesOf } from '../../community/riders'
import { useCommunity } from '../../community/runtime'
import { useSettings } from '../../stores/settings'
import { Button } from '../../ui/Button'
import { Input } from '../../ui/form'
import { formatDurationShort } from '../../ui/format'
import { cn } from '../../ui/cn'
import { ReportCommentButton, SafetyMenu } from './safety'
import { Empty, PowerSpark, RiderFace } from './shared'

const unknown = (userId: string): Rider => ({ userId, name: 'A friend', photo: null, ftpW: null, weightKg: null })

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="eyebrow">{label}</div>
      <div className="font-display text-lg font-bold tabular-nums">{value}</div>
    </div>
  )
}

function ActivityCard({
  a,
  names,
  me,
  kudos,
  comments,
  onKudos,
  onComment,
  onDeleteComment,
  onHide,
}: {
  a: FeedActivity
  names: Map<string, Rider>
  me: string | null
  kudos: Kudos[]
  comments: Comment[]
  onKudos: (on: boolean) => void
  onComment: (body: string) => Promise<void>
  onDeleteComment: (id: string) => void
  /** After a report or a block: take the ride, a comment, or everything of a rider's off the feed. */
  onHide: (what: { activityId?: string; commentId?: string; userId?: string }) => void
}) {
  const units = useSettings((s) => s.units)
  const now = useNow()
  const rider = names.get(a.userId) ?? unknown(a.userId)
  const mine = a.userId === me
  const gave = kudos.some((k) => k.userId === me)
  const [open, setOpen] = useState(comments.length > 0)
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState<string | null>(null)
  const wkg = activityWkg(a)
  const send = async () => {
    if (!draft.trim()) return
    if (hasBlockedWords(draft)) {
      setSaid(COMMENT_REFUSED)
      return
    }
    setBusy(true)
    setSaid(null)
    try {
      await onComment(draft.trim())
      setDraft('')
    } catch (e) {
      setSaid(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  const riderRef = { userId: a.userId, name: rider.name }
  return (
    <article className="rounded-2xl border border-line bg-panel p-4 md:p-5" data-testid="feed-card">
      <header className="flex items-center gap-3">
        <RiderFace rider={rider} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-semibold">{mine ? 'You' : rider.name}</div>
          <div className="text-xs text-ink-faint">{timeAgo(a.startedAt, now)}</div>
        </div>
        {!mine && (
          <SafetyMenu
            rider={riderRef}
            activityId={a.id}
            onReported={(kind) => kind === 'ride' && onHide({ activityId: a.id })}
            onBlocked={() => onHide({ userId: a.userId })}
            className="-mr-1 shrink-0"
          />
        )}
      </header>
      <h3 className="mt-3 font-display text-xl font-bold">
        {mine ? (
          <Link to="/history/$rideId" params={{ rideId: a.rideId }} className="hover:text-accent" data-testid="feed-open">
            {a.name}
          </Link>
        ) : a.hasDetail ? (
          <Link to="/community/ride/$activityId" params={{ activityId: a.id }} className="hover:text-accent" data-testid="feed-open">
            {a.name}
          </Link>
        ) : (
          a.name
        )}
      </h3>
      <div className="mt-2 grid grid-cols-3 gap-3 sm:grid-cols-5">
        <Stat label="Time" value={formatDurationShort(a.movingS)} />
        <Stat label="Distance" value={`${formatLongDistance(a.distanceM, units)} ${distanceUnit(units)}`} />
        <Stat label="Avg power" value={a.avgPower ? `${Math.round(a.avgPower)} W` : '—'} />
        <Stat label="W/kg" value={wkg ? wkg.toFixed(2) : '—'} />
        <Stat label={a.tss !== null ? 'TSS' : 'Climb'} value={a.tss !== null ? String(Math.round(a.tss)) : a.climbM ? formatElevation(a.climbM, units) : '—'} />
      </div>
      {a.powerTrace && a.powerTrace.length > 1 && <PowerSpark trace={a.powerTrace} className="mt-3" />}
      <div className="mt-3 flex items-center gap-1 border-t border-line pt-2">
        <Button size="sm" variant="ghost" disabled={mine} onClick={() => onKudos(!gave)} className={cn(gave && 'text-accent')} aria-pressed={gave} data-testid="kudos">
          <ThumbsUp className={cn('size-3.5', gave && 'fill-current')} /> {kudos.length > 0 ? `${kudos.length} kudos` : 'Kudos'}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setOpen((o) => !o)}>
          <MessageCircle className="size-3.5" /> {comments.length > 0 ? comments.length : 'Comment'}
        </Button>
        {kudos.length > 0 && (
          <span className="ml-auto truncate text-xs text-ink-faint" title={kudos.map((k) => (k.userId === me ? 'You' : (names.get(k.userId)?.name ?? 'A friend'))).join(', ')}>
            from {kudos.map((k) => (k.userId === me ? 'you' : (names.get(k.userId)?.name ?? 'a friend'))).join(', ')}
          </span>
        )}
      </div>
      {open && (
        <div className="mt-2 space-y-2">
          {comments.map((c) => (
            <div key={c.id} className="flex items-start gap-2 text-sm" data-testid="comment">
              <RiderFace rider={names.get(c.userId) ?? unknown(c.userId)} size="sm" />
              <div className="min-w-0 flex-1 rounded-xl bg-panel-2 px-3 py-2">
                <span className="font-semibold">{c.userId === me ? 'You' : (names.get(c.userId)?.name ?? 'A friend')}</span> {c.body}
              </div>
              {c.userId !== me && (
                <ReportCommentButton
                  commentId={c.id}
                  rider={{ userId: c.userId, name: names.get(c.userId)?.name ?? 'A friend' }}
                  onDone={(blocked) => onHide(blocked ? { userId: c.userId } : { commentId: c.id })}
                />
              )}
              {(c.userId === me || mine) && (
                <button type="button" onClick={() => onDeleteComment(c.id)} className="p-1 text-ink-faint hover:text-bad" aria-label="Delete comment">
                  <Trash2 className="size-3.5" />
                </button>
              )}
            </div>
          ))}
          <div className="flex gap-2">
            <Input
              value={draft}
              onChange={(e) => setDraft(e.target.value.slice(0, 500))}
              onKeyDown={(e) => e.key === 'Enter' && void send()}
              placeholder={mine ? 'Add a note' : `Say something to ${rider.name}`}
              aria-label="Comment"
            />
            <Button size="md" disabled={busy || !draft.trim()} onClick={() => void send()}>
              Post
            </Button>
          </div>
          {said && (
            <p className="text-xs text-bad" role="alert" data-testid="comment-refused">
              {said}
            </p>
          )}
        </div>
      )}
    </article>
  )
}

/** Friends' rides and your own, newest first, with kudos and comments. */
export function FeedTab({ onFindFriends }: { onFindFriends: () => void }) {
  const state = useCommunity((s) => s)
  const names = namesOf(state)
  const me = state.profile?.userId ?? null
  const friendCount = state.friends.filter((f) => f.direction === 'friend').length
  const anyFriendRide = (feed: Feed | null) => !!feed?.activities.some((a) => a.userId !== me)
  const [feed, setFeed] = useState<Feed | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [more, setMore] = useState(true)

  const load = async () => {
    try {
      const f = await community.feed(30)
      setFeed(f)
      setMore(f.activities.length === 30)
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }
  useEffect(() => {
    let live = true
    community
      .feed(30)
      .then((f) => {
        if (!live) return
        setFeed(f)
        setMore(f.activities.length === 30)
      })
      .catch((e: unknown) => live && setError(e instanceof Error ? e.message : String(e)))
    return () => {
      live = false
    }
  }, [])

  const loadMore = async () => {
    if (!feed || feed.activities.length === 0) return
    const next = await community.feed(30, feed.activities.at(-1)!.startedAt)
    setMore(next.activities.length === 30)
    setFeed({ activities: [...feed.activities, ...next.activities], kudos: [...feed.kudos, ...next.kudos], comments: [...feed.comments, ...next.comments] })
  }

  const kudos = async (a: FeedActivity, on: boolean) => {
    if (!feed || !me) return
    setFeed({ ...feed, kudos: on ? [...feed.kudos, { activityId: a.id, userId: me }] : feed.kudos.filter((k) => !(k.activityId === a.id && k.userId === me)) })
    await community.kudos(a.id, on).catch(() => void load())
  }
  const comment = async (a: FeedActivity, body: string) => {
    const c = await community.comment(a.id, body)
    setFeed((f) => (f ? { ...f, comments: [...f.comments, c] } : f))
  }
  const deleteComment = async (id: string) => {
    setFeed((f) => (f ? { ...f, comments: f.comments.filter((c) => c.id !== id) } : f))
    await community.deleteComment(id).catch(() => void load())
  }
  // the cloud holds them back now too; this only spares a reload
  const hide = ({ activityId, commentId, userId }: { activityId?: string; commentId?: string; userId?: string }) =>
    setFeed((f) =>
      f
        ? {
            activities: f.activities.filter((x) => x.id !== activityId && x.userId !== userId),
            kudos: f.kudos.filter((k) => k.userId !== userId),
            comments: f.comments.filter((c) => c.id !== commentId && c.userId !== userId),
          }
        : f,
    )

  if (error) return <Empty title="Couldn't load the feed">{error}</Empty>
  if (!feed) return <div className="py-10 text-center text-sm text-ink-dim">Loading the feed…</div>
  return (
    <div className="space-y-4">
      {state.loaded && friendCount === 0 && !anyFriendRide(feed) && (
        <Empty title="Ride with friends">
          Add friends to see their rides here, give kudos and leave comments.{' '}
          <button type="button" className="text-accent underline underline-offset-2" onClick={onFindFriends}>
            Add a friend
          </button>
        </Empty>
      )}
      {feed.activities.length === 0 && friendCount > 0 && <Empty title="No rides yet">Rides from the last five weeks show up here, yours and your friends'.</Empty>}
      {feed.activities.map((a) => (
        <ActivityCard
          key={a.id}
          a={a}
          names={names}
          me={me}
          kudos={feed.kudos.filter((k) => k.activityId === a.id)}
          comments={feed.comments.filter((c) => c.activityId === a.id)}
          onKudos={(on) => void kudos(a, on)}
          onComment={(body) => comment(a, body)}
          onDeleteComment={(id) => void deleteComment(id)}
          onHide={hide}
        />
      ))}
      {more && feed.activities.length > 0 && (
        <div className="text-center">
          <Button size="sm" variant="ghost" onClick={() => void loadMore()}>
            Older rides
          </Button>
        </div>
      )}
    </div>
  )
}
