import { useState } from 'react'
import { ArrowUpRight, AudioLines, ChevronDown, UsersRound } from 'lucide-react'
import type { Post, Episode, Digest } from '../hooks/useFollowBuilders'
import type { Locale } from '../lib/LocaleContext'

const selectStyle = 'min-w-0 max-w-[52%] rounded-lg border border-border-default bg-bg-card px-2 py-1.5 text-xs text-text-secondary'
const linkStyle = 'inline-flex items-center gap-1 text-sm font-medium text-accent hover:underline'

function dateLabel(value: string, locale: Locale) {
  return new Date(value).toLocaleDateString(locale === 'zh' ? 'zh-CN' : 'en-US', {
    timeZone: 'Asia/Shanghai', month: 'short', day: 'numeric', year: 'numeric',
  })
}

function People({ posts, locale }: { posts: Post[]; locale: Locale }) {
  const zh = locale === 'zh'
  const [person, setPerson] = useState('')
  const [limit, setLimit] = useState(3)
  const names = new Map(posts.map(p => [p.handle, p.name]))
  const rows = posts.filter(p => !person || p.handle === person)
  return (
    <section id="builders" className="scroll-mt-24 space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-lg font-semibold"><UsersRound className="text-accent" size={21} />{zh ? '人物动态' : 'Builders'}</h2>
        <select className={selectStyle} aria-label={zh ? '按人物筛选' : 'Filter by person'} value={person}
          onChange={e => { setPerson(e.target.value); setLimit(3) }}>
          <option value="">{zh ? '全部人物' : 'All builders'}</option>
          {[...names].map(([handle, name]) => <option key={handle} value={handle}>{name}</option>)}
        </select>
      </div>
      <div className="grid gap-4 md:grid-cols-3">
        {rows.slice(0, limit).map(post => (
          <article key={post.id} className="flex flex-col rounded-2xl border border-border-default bg-bg-card p-5">
            <div className="flex items-center gap-3">
              <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-full bg-accent-muted font-semibold text-accent">
                {post.name.split(/\s+/).slice(0, 2).map(word => word[0]).join('')}
              </span>
              <div className="min-w-0"><div className="truncate font-semibold">{post.name}</div>
                <div className="truncate text-xs text-text-secondary">@{post.handle}</div>
              </div>
            </div>
            <h3 className="mt-4 font-semibold leading-relaxed">{post.headline[locale]}</h3>
            <p className="mt-2 flex-1 text-sm leading-6 text-text-secondary">{post.summary[locale]}</p>
            <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-border-muted pt-3">
              <time dateTime={post.date} className="text-xs text-text-secondary">{dateLabel(post.date, locale)}</time>
              <a className={linkStyle} href={post.url} target="_blank" rel="noopener noreferrer">{zh ? '查看原帖' : 'View post'} <ArrowUpRight size={15} /></a>
            </div>
          </article>
        ))}
      </div>
      {rows.length > 3 && <button className={linkStyle} onClick={() => setLimit(limit >= rows.length ? 3 : limit + 3)}>
        {limit >= rows.length ? (zh ? '收起' : 'Show less') : (zh ? '更多动态' : 'More posts')}
      </button>}
    </section>
  )
}

function Podcasts({ episodes, locale }: { episodes: Episode[]; locale: Locale }) {
  const [selected, setSelected] = useState('')
  const current = episodes.find(e => e.id === selected) ?? episodes[0]
  const zh = locale === 'zh'
  const link = current.target === 'episode' ? (zh ? '收听本期' : 'Listen to episode') : (zh ? '节目频道' : 'Show channel')
  return (
    <section id="podcasts" className="scroll-mt-24 space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-lg font-semibold"><AudioLines size={22} className="text-accent" />{zh ? '播客精读' : 'Podcast notes'}</h2>
        {episodes.length > 1 && <select className={selectStyle} aria-label={zh ? '切换节目' : 'Select episode'}
          value={current.id} onChange={e => setSelected(e.target.value)}>
          {episodes.map(e => <option value={e.id} key={e.id}>{e.headline[locale]}</option>)}
        </select>}
      </div>
      <article key={current.id} className="overflow-hidden rounded-2xl border border-border-default bg-bg-card">
        <div className="bg-gradient-to-r from-accent-muted to-transparent p-5 sm:p-7">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            <span className="font-semibold text-accent">{current.name}</span>
            <time className="text-text-secondary" dateTime={current.date}>{dateLabel(current.date, locale)}</time>
          </div>
          <h3 className="mt-3 text-xl font-semibold">{current.headline[locale]}</h3>
          <p className="mt-1 text-sm text-text-secondary">{current.title}</p>
          <p className="mt-4 max-w-4xl text-[15px] leading-7">{current.summary[locale]}</p>
          <a className={linkStyle + ' mt-4'} href={current.url} target="_blank" rel="noopener noreferrer">{link}<ArrowUpRight size={16} /></a>
        </div>
        <details className="group border-t border-border-default">
          <summary className="flex cursor-pointer list-none items-center justify-between p-5 text-sm font-semibold sm:px-7">
            {zh ? `精读笔记 · ${current.points.length} 个要点` : `Reading notes · ${current.points.length} insights`}
            <ChevronDown size={18} className="transition-transform group-open:rotate-180" />
          </summary>
          <ol className="space-y-5 px-5 pb-6 sm:px-7">
            {current.points.map((point, i) => (
              <li key={i} className="flex flex-col gap-1 text-sm leading-6 sm:flex-row sm:gap-5">
                <span className="w-16 shrink-0 font-mono text-accent">{point.at || String(i + 1).padStart(2, '0')}</span>
                <span className="max-w-4xl text-text-secondary">{point[locale]}</span>
              </li>
            ))}
          </ol>
        </details>
      </article>
    </section>
  )
}

export function FollowBuilders({ digest, locale }: { digest: Digest | null; locale: Locale }) {
  if (!digest || (!digest.builders.length && !digest.podcasts.length)) return null
  return (
    <div className="flow-root space-y-7 text-text-primary">
      {digest.builders.length > 0 && <People posts={digest.builders} locale={locale} />}
      {digest.podcasts.length > 0 && <Podcasts episodes={digest.podcasts} locale={locale} />}
      <p className="text-right text-xs text-text-secondary">
        {locale === 'zh' ? 'AI 整理 · 素材来自 ' : 'AI summaries · Sources via '}
        <a className="underline underline-offset-2" href="https://github.com/zarazhangrui/follow-builders" target="_blank" rel="noopener noreferrer">Follow Builders</a>
      </p>
    </div>
  )
}
