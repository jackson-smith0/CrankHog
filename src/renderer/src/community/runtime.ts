// Community for the life of the page: after each cloud sync, the profile and
// recent rides go up (publish.ts) and the friends list is refreshed, so the
// nav can show a request waiting. Nothing runs signed out.
import { createStore, useStore } from 'zustand'
import type { FriendRow, MyProfile, ProfilePush } from '@cloud/community'
import { cleanText } from '@core/community/filter'
import { answerTerms, COMMUNITY_TERMS_VERSION } from '@core/community/safety'
import { currentFtp, currentProfile } from '../db/athlete-repo'
import { db } from '../db/db'
import { readRider } from '../db/rider'
import { afterEachSync, bridgeCloud, cloudStore } from '../cloud/runtime'
import { patchSettings, settingsStore } from '../stores/settings'
import { community } from './client'
import { publishCommunity } from './publish'

export interface CommunityState {
  profile: MyProfile | null
  friends: FriendRow[]
  loaded: boolean
  error: string | null
}

export const communityStore = createStore<CommunityState>(() => ({ profile: null, friends: [], loaded: false, error: null }))
export const useCommunity = <T>(selector: (s: CommunityState) => T): T => useStore(communityStore, selector)

const MAX_PHOTO = 60_000

/** What friends see of this rider. */
export async function myProfile(): Promise<ProfilePush> {
  const [rider, ftp, profile] = await Promise.all([readRider(), currentFtp(), currentProfile()])
  const show = settingsStore.getState().community.share.ftpWeight
  const ftpW = ftp && show ? Math.round(ftp.ftpW) : null
  const weightKg = show ? (profile?.weightKg ?? null) : null
  return {
    displayName: cleanText(rider.name?.trim().slice(0, 40) ?? '') || 'Rider',
    photo: rider.photo && rider.photo.length <= MAX_PHOTO ? rider.photo : null,
    ftpW: ftpW !== null && ftpW >= 30 && ftpW <= 800 ? ftpW : null,
    weightKg: weightKg !== null && weightKg >= 25 && weightKg <= 250 ? Math.round(weightKg * 10) / 10 : null,
    shareRides: settingsStore.getState().community.shareRides,
  }
}

/** Friends and requests, and this rider's own profile (friend code included). */
export async function refreshCommunity(): Promise<void> {
  if (!cloudStore.getState().status.signedIn) return
  try {
    const [profile, friends] = await Promise.all([community.profile(), community.friends()])
    communityStore.setState({ profile, friends, loaded: true, error: null })
  } catch (e) {
    communityStore.setState({ loaded: true, error: e instanceof Error ? e.message : String(e) })
  }
}

const publish = () =>
  publishCommunity({
    db: db(),
    client: community,
    blobs: { put: bridgeCloud.putBlob, remove: bridgeCloud.removeBlobs },
    profile: myProfile,
    prefs: () => settingsStore.getState().community.share,
  })

/** Publishes now, then refreshes: after a change in Settings → Community, say. */
export async function publishNow(): Promise<void> {
  if (!cloudStore.getState().status.signedIn) return
  await publish()
  await refreshCommunity()
}

/**
 * The rider's answer to the Community terms, from the question at launch or the
 * Community page (signing up agrees in Settings → Account). Agreeing is
 * recorded in the cloud too, and friends get any change to sharing at once.
 */
export async function answerCommunityTerms(agree: boolean): Promise<void> {
  await patchSettings({ community: answerTerms(settingsStore.getState().community, agree) })
  // the cloud keeps when each rider agreed; Community works on if it can't be reached just now
  if (agree) await community.agreeToTerms(COMMUNITY_TERMS_VERSION).catch(() => undefined)
  await publishNow().catch(() => undefined)
}

export function startCommunity(): void {
  afterEachSync(async () => {
    await publish()
    await refreshCommunity()
  })
  cloudStore.subscribe((s, prev) => {
    if (prev.status.signedIn && !s.status.signedIn) communityStore.setState({ profile: null, friends: [], loaded: false, error: null })
  })
}
