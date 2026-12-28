import { useEffect, useState } from 'react'
import type { Locale } from '../lib/LocaleContext'

type Copy = Record<Locale, string>
type Entry = {
  id: string
  name: string
  date: string
  url: string
  headline: Copy
  summary: Copy
}
export type Post = Entry & { handle: string }
export type Episode = Entry & { title: string; target: 'episode' | 'channel'; points: (Copy & { at: string })[] }
export type Digest = { builders: Post[]; podcasts: Episode[] }

function validCopy(value: Copy) {
  return typeof value?.zh === 'string' && typeof value.en === 'string'
}

function validEntry(item: Entry) {
  return typeof item?.id === 'string' && typeof item.name === 'string'
    && Number.isFinite(Date.parse(item.date)) && /^https:\/\/[^/\s]+\//.test(item.url)
    && validCopy(item.headline) && validCopy(item.summary)
}

export function parseDigest(value: Digest): Digest {
  return {
    builders: Array.isArray(value?.builders) ? value.builders.filter(p =>
      validEntry(p) && typeof p.handle === 'string' && /^https:\/\/x\.com\/\w+\/status\/\d+$/.test(p.url)) : [],
    podcasts: Array.isArray(value?.podcasts) ? value.podcasts.filter(p =>
      validEntry(p) && typeof p.title === 'string' && ['episode', 'channel'].includes(p.target)
      && Array.isArray(p.points) && p.points.length >= 3
      && p.points.every(point => validCopy(point) && typeof point.at === 'string')) : [],
  }
}

export function useFollowBuilders() {
  const [digest, setDigest] = useState<Digest | null>(null)
  useEffect(() => {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 8000)
    fetch(`${import.meta.env.BASE_URL}data/follow_builders.json`, { signal: controller.signal })
      .then(response => {
        if (!response.ok) throw new Error(String(response.status))
        return response.json()
      })
      .then(value => { if (!controller.signal.aborted) setDigest(parseDigest(value)) })
      .catch(error => {
        if (!controller.signal.aborted) console.warn('Follow Builders:', error.message)
      })
      .finally(() => clearTimeout(timer))
    return () => { clearTimeout(timer); controller.abort() }
  }, [])
  return digest
}
