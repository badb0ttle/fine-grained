import { useEffect, useState, useCallback } from 'react'
import type { LatestData, Stats, TrendingData, ClusterData, Top5Data, LeaderboardData, Article, AgentToolsData, EventsData } from '../types'

// ── Mode configuration ──
const API_MODE: boolean = import.meta.env.VITE_API_MODE === 'true'
const API_BASE: string = import.meta.env.VITE_API_BASE || 'https://api.hjhai.xyz'
const DATA_BASE = import.meta.env.BASE_URL

// ── Unified fetcher ──
async function fetchJSON<T>(path: string, options?: RequestInit): Promise<T> {
  const url = API_MODE ? `${API_BASE}${path}` : `${DATA_BASE}data/${path}`
  const res = await fetch(url, options)
  if (!res.ok) throw new Error(`${res.status}`)
  return res.json()
}

async function fetchAPI<T>(endpoint: string): Promise<T> {
  const res = await fetch(`${API_BASE}${endpoint}`)
  if (!res.ok) throw new Error(`${res.status}`)
  return res.json()
}

// Pages refreshes independently of the other API-backed features. A self-hosted
// deployment can explicitly select its own /latest endpoint.
const PUBLISHED_FEED = import.meta.env.VITE_ARTICLE_SOURCE !== 'api'
const STALE_AFTER = 3 * 60 * 60 * 1000

function validateLatest(value: LatestData, published: boolean) {
  if (!Array.isArray(value?.articles) || value.articles.some(a =>
    !a || typeof a.title !== 'string' || typeof a.link !== 'string' ||
    !/^https?:[/][/]/i.test(a.link) || typeof a.category !== 'string' ||
    typeof a.source !== 'string' || typeof a.published !== 'string' ||
    [a.title_cn, a.summary, a.summary_cn, a.why_it_matters].some(v => v != null && typeof v !== 'string')
  )) throw new Error('Invalid article feed')
  if (published && (!value.articles.length || !Number.isFinite(Date.parse(value.scanned_at)) ||
    Date.parse(value.scanned_at) > Date.now() + 300000)) throw new Error('Invalid published edition')
  return value
}

// ── Data hooks ──

export function useLatest() {
  const [data, setData] = useState<LatestData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [usingSnapshot, setUsingSnapshot] = useState(false)

  useEffect(() => {
    let active = true
    let pending = false
    let lastScan = 0

    async function read(url: string, published: boolean) {
      const response = await fetch(url, { cache: 'no-cache', signal: AbortSignal.timeout(5000) })
      if (!response.ok) throw new Error(String(response.status))
      return validateLatest(await response.json(), published)
    }

    async function loadLatest() {
      if (pending) return
      pending = true
      try {
        let edition: LatestData
        let fallback = false
        const local = `${DATA_BASE}data/latest.json`
        if (PUBLISHED_FEED) {
          edition = await read(local, true)
          if (Date.parse(edition.scanned_at) < lastScan) throw new Error('Older edition')
          lastScan = Date.parse(edition.scanned_at)
          const newest = Math.max(...edition.articles.map(a => Date.parse(a.published)).filter(Number.isFinite))
          fallback = Date.now() - lastScan > STALE_AFTER || Date.now() - newest > 72 * 60 * 60 * 1000
        } else if (API_MODE) {
          try {
            edition = await read(`${API_BASE}/latest`, false)
          } catch (cause) {
            console.warn('Latest API unavailable, trying the published feed.', cause)
            edition = await read(local, true)
            fallback = true
          }
        } else {
          edition = await read(local, false)
        }
        if (!active) return
        setData(edition)
        setUsingSnapshot(fallback)
        setError(null)
      } catch (cause) {
        if (!active) return
        // A refresh failure must not remove the articles already being read.
        if (lastScan) setUsingSnapshot(true)
        else setError(cause && typeof cause === 'object' && 'message' in cause ? String(cause.message) : String(cause))
      } finally {
        pending = false
        if (active) setLoading(false)
      }
    }

    void loadLatest()
    const refresh = () => { if (!document.hidden) void loadLatest() }
    const timer = PUBLISHED_FEED ? window.setInterval(refresh, 5 * 60 * 1000) : undefined
    if (PUBLISHED_FEED) document.addEventListener('visibilitychange', refresh)
    return () => {
      active = false
      if (timer !== undefined) window.clearInterval(timer)
      if (PUBLISHED_FEED) document.removeEventListener('visibilitychange', refresh)
    }
  }, [])

  return { data, loading, error, usingSnapshot }
}

export function useStats() {
  const [data, setData] = useState<Stats | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    // Canonical stats are hosted on this site in both API and static modes.
    fetch(`${DATA_BASE}data/stats.json`)
      .then((res): Promise<Stats> => {
        if (!res.ok) throw new Error(`${res.status}`)
        return res.json()
      })
      .then(setData)
      .catch(e => setError(e.message))
      .finally(() => setLoading(false))
  }, [])

  return { data, loading, error }
}

export function useTrending() {
  const [data, setData] = useState<TrendingData | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const path = API_MODE ? '/trending' : 'trending.json'
    fetchJSON<TrendingData>(path)
      .then(setData)
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [])

  return { data, loading }
}

export function useClusters() {
  const [data, setData] = useState<ClusterData | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const path = API_MODE ? '/clusters' : 'clusters.json'
    fetchJSON<ClusterData>(path)
      .then(setData)
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [])

  return { data, loading }
}

export function useTop5() {
  const [data, setData] = useState<Top5Data | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    // Canonical Top5 data is hosted on this site in both API and static modes.
    // Use a new cache key for the daily schema so cached lifetime data cannot hide it.
    fetch(`${DATA_BASE}data/github_top5.json?metric=trending-daily`)
      .then((res): Promise<Top5Data> => {
        if (!res.ok) throw new Error(`${res.status}`)
        return res.json()
      })
      .then(raw => {
        // Never label the old lifetime-stars snapshot as daily Trending.
        if (raw?.source !== 'github_trending_daily' || !Array.isArray(raw.repos)) return
        setData({
          ...raw,
          repos: raw.repos
            .filter(repo => Number.isSafeInteger(repo?.stars_today) && repo.stars_today > 0)
            .sort((a, b) => b.stars_today - a.stars_today)
            .slice(0, 5),
        })
      })
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [])

  return { data, loading }
}

export function useLeaderboard() {
  const [data, setData] = useState<LeaderboardData | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    // Canonical leaderboard is hosted on this site in both API and static modes.
    fetch(`${DATA_BASE}data/model_leaderboard.json`)
      .then((res): Promise<LeaderboardData> => {
        if (!res.ok) throw new Error(`${res.status}`)
        return res.json()
      })
      .then(setData)
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [])

  return { data, loading }
}

// ── API-only hooks ──

export function useSearch() {
  const [results, setResults] = useState<Article[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const search = useCallback(async (query: string, limit = 20) => {
    if (!query.trim()) {
      setResults([])
      setTotal(0)
      return
    }
    setLoading(true)
    setError(null)
    try {
      const data = await fetchAPI<{ articles: Article[]; total: number }>(
        `/search?q=${encodeURIComponent(query)}&limit=${limit}`
      )
      setResults(data.articles)
      setTotal(data.total)
    } catch (e: any) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }, [])

  return { results, total, loading, error, search }
}

export function useWeekly() {
  const [weeks, setWeeks] = useState<string[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    fetchAPI<{ weeks: string[] }>('/weekly')
      .then(data => setWeeks(data.weeks || []))
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [])

  return { weeks, loading }
}

export function useAgentTools() {
  const [data, setData] = useState<AgentToolsData | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const path = API_MODE ? '/agent-tools' : 'agent_tools.json'
    fetchJSON<AgentToolsData>(path)
      .then(setData)
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [])

  return { data, loading }
}

export function useEvents() {
  const [data, setData] = useState<EventsData | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const path = API_MODE ? '/events' : 'events.json'
    fetchJSON<EventsData>(path)
      .then(setData)
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [])

  return { data, loading }
}
