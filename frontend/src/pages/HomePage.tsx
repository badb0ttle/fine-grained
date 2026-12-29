/**
 * HomePage - 首页组件
 * 
 * 页面功能：AllOfAI 首页，展示精选文章列表（按分类分组）、搜索栏、统计卡片、
 *          GitHub Top 5 开源项目、Agent & MCP 工具周榜、多源事件聚合、
 *          模型排行榜预览、GitHub Trending 仓库
 * 
 * 路由路径：/
 * 
 * 依赖数据：
 *   - useLatest()    → 获取最新精选文章列表（data/latest.json）
 *   - useTrending()  → 获取 GitHub Trending 仓库（data/trending.json）
 *   - useTop5()      → 获取 GitHub Top 5 开源项目（data/github_top5.json）
 *   - useAgentTools()→ 获取 Agent & MCP 工具周榜（data/agent_tools.json）
 *   - useEvents()    → 获取多源事件聚合（data/events.json）
 *   - search_index.json → 前端搜索索引
 * 
 * 使用 Context：LocaleContext（中英双语）、useJsonLd（SEO schema）
 */

import { useState, useEffect, useMemo } from 'react'
import { Link } from 'react-router-dom'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { useFollowBuilders } from '../hooks/useFollowBuilders'
import { FollowBuilders } from '../components/FollowBuilders'
import { useLatest, useTrending, useTop5, useAgentTools, useEvents } from '../hooks/useData'
import type { Article, LatestData, TrendingData, CategoryKey, Top5Data, AgentToolsData, EventsData } from '../types'
import { CATEGORY_ICONS, DEFAULT_CATEGORY_ICON, ICON } from '../lib/icons'
import { ScrollReveal, StaggerContainer, FadeIn } from '../components/Animations'
import { HomePageSkeleton } from '../components/Skeleton'
import { ModelLeaderboardPreview } from '../components/ModelLeaderboard'
import { useLocale, type Locale } from '../lib/LocaleContext'
import { useJsonLd } from '../lib/useJsonLd'

// ── i18n dictionaries（中英双语文案映射）──
const T = {
  categoryMeta: {
    'AI Lab':    { zh: '热点文章',    en: 'Hot Articles' },
    'Paper':     { zh: '学术论文',     en: 'Papers' },
    '中文媒体':   { zh: '中文媒体',     en: 'Chinese Media' },
    'Blog':      { zh: '技术博客',     en: 'Tech Blogs' },
    'Community': { zh: '社区动态',     en: 'Community' },
    'Discussion':{ zh: '技术讨论',     en: 'Discussion' },
  } as Record<string, { zh: string; en: string }>,
  defaultCategory: { zh: '其他', en: 'Other' },
  searchPlaceholder: { zh: '搜索文章...', en: 'Search articles...' },
  noResults: { zh: '未找到相关文章', en: 'No results found' },
  sources: { zh: '源', en: 'sources' },
  curated: { zh: '精选文章', en: 'Curated articles' },
  sourceGroups: { zh: '信源分类', en: 'Source categories' },
  heroDesc: {
    zh: '每半小时扫描 AI 实验室、学术论文和技术媒体，按时效、来源、内容深度与相关性精选文章。',
    en: 'AI research, papers and technology news scanned twice an hour and ranked by recency, source, depth and relevance.',
  },
  sourceTags: [
    'OpenAI / Google / Apple',
    { zh: 'arXiv 论文',       en: 'arXiv Papers' },
    'Hugging Face / PyTorch',
    'GitHub Trending',
    { zh: '中文 AI 媒体',     en: 'Chinese AI Media' },
  ],
  githubTop5:        { zh: 'GitHub AI 开源项目 · Top 5', en: 'GitHub AI Open Source · Top 5' },
  sortedByDailyStars: { zh: '按今日新增 Star 排序', en: 'Ranked by stars today' },
  top5Scope:         { zh: '仅从 GitHub Trending 日榜筛选 AI 相关项目；非全站排名。', en: 'AI-related projects filtered from GitHub Trending daily, not a site-wide ranking.' },
  top5Snapshot:      { zh: '快照时间：', en: 'Snapshot: ' },
  top5TotalStars:    { zh: '总 Star', en: 'Total stars' },
  viewOnGithub:      { zh: '在 GitHub 上查看', en: 'View on GitHub' },
  agentTools:        { zh: 'Agent & MCP 工具周榜', en: 'Agent & MCP Tools Weekly' },
  agentTypeMCP:      { zh: 'MCP 服务器', en: 'MCP Server' },
  agentTypeTool:     { zh: 'Agent 工具', en: 'Agent Tool' },
  agentTypeSkill:    { zh: 'Agent 技能', en: 'Agent Skill' },
  eventsTitle:       { zh: '多源事件聚合', en: 'Cross-source Events' },
  eventsSubtitle:    { zh: '按事件聚合', en: 'Grouped by event' },
  eventsArticles:    { zh: '篇报道', en: 'articles' },
  paperTag:          { zh: '论文',    en: 'Paper' },
  continueReading:   { zh: '继续阅读', en: 'Continue Reading' },
  noData:            { zh: '暂无数据，等待首次扫描完成...', en: 'No data yet. Waiting for the first scan...' },
  loadError:         { zh: '文章加载失败，请稍后刷新重试。', en: 'Unable to load articles. Please refresh and try again.' },
  snapshot:          { zh: '精选文章暂时无法实时更新，当前展示历史快照，扫描时间：', en: 'Live articles are unavailable. Showing a saved snapshot scanned at ' },
}

/** i18n 翻译辅助函数：根据当前 locale 返回对应语言的文案 */
function t(obj: { zh: string; en: string } | string, locale: Locale): string {
  if (typeof obj === 'string') return obj
  return obj[locale]
}

// ── SearchBar（顶部搜索栏组件）──

/**
 * SearchBar - 文章搜索栏
 * 
 * 功能：支持模糊搜索文章（标题、摘要、来源），下拉展示搜索结果
 * Props：
 *   - query / setQuery / results / clear：由 useSearch() hook 提供的搜索状态
 *   - locale：当前语言
 */
function SearchBar({ query, setQuery, results, clear, locale }: ReturnType<typeof useSearch> & { locale: Locale }) {
  /** focused：聚焦状态，用于控制下拉面板的显示/隐藏 */
  const [focused, setFocused] = useState(false)

  return (
    <div className="relative" onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setFocused(false) }}>
      {/* 搜索输入框 */}
      <div className="relative">
        <FontAwesomeIcon icon={ICON.search} className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted text-sm" />
        <input
          type="text"
          value={query}
          onChange={e => setQuery(e.target.value)}
          onFocus={() => setFocused(true)}
          placeholder={t(T.searchPlaceholder, locale)}
          aria-label={t(T.searchPlaceholder, locale)}
          className="w-full h-11 bg-bg-secondary/90 border border-border-default rounded-xl pl-9 pr-3 text-base sm:text-sm text-text-primary placeholder:text-text-muted focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent/20 transition-colors"
        />
      </div>
      {/* 搜索结果下拉面板：输入 ≥2 个字符时显示 */}
      {focused && query.length >= 2 && (
        <div className="absolute top-full mt-2 left-0 w-full max-h-[45vh] overflow-y-auto bg-bg-card border border-border-default rounded-xl shadow-2xl z-50">
          {results.length === 0 ? (
            <div className="p-4 text-text-muted text-sm text-center">{t(T.noResults, locale)}</div>
          ) : (
            results.map((a, i) => (
              <a
                key={i}
                href={a.link}
                target="_blank"
                rel="noopener noreferrer"
                onClick={clear}
                className="block px-4 py-3 hover:bg-bg-hover transition-colors border-b border-border-muted last:border-0"
              >
                <div className="text-sm font-medium text-text-primary truncate">
                  {highlightText(a.title_cn || a.title || '', query)}
                </div>
                <div className="text-xs text-text-muted mt-1 flex items-center gap-2">
                  <span>{a.source}</span>
                  <span>·</span>
                  <span>{(a.published || '').slice(0, 10)}</span>
                  {a.category && <span className="bg-bg-secondary px-1.5 py-0.5 rounded text-[10px]">{a.category}</span>}
                  {a.is_paper && (
                    <span className="text-accent/70"><FontAwesomeIcon icon={ICON.fileLines} /></span>
                  )}
                </div>
              </a>
            ))
          )}
        </div>
      )}
    </div>
  )
}

/** 高亮搜索关键词（不区分大小写） */
function highlightText(text: string, query: string) {
  if (!query || query.length < 2) return text
  const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const parts = text.split(new RegExp(`(${escaped})`, 'gi'))
  return parts.map((part, i) =>
    part.toLowerCase() === query.toLowerCase()
      ? <mark key={i} className="bg-accent/30 text-accent rounded-sm px-0.5">{part}</mark>
      : part
  )
}

/**
 * useSearch - 前端搜索 Hook
 * 
 * 数据来源：data/search_index.json（部署时生成的搜索索引）
 * 搜索逻辑：按标题(+10)、标题前缀(+5)、摘要(+3)、来源(+2) 加权打分
 * 返回前 12 个结果
 */
function useSearch(latest?: Article[]) {
  /** query：搜索输入字符串 */
  const [query, setQuery] = useState('')
  /** index：从 search_index.json 加载的文章索引数组 */
  const [index, setIndex] = useState<Article[]>([])

  // 组件挂载时加载搜索索引 JSON
  useEffect(() => {
    fetch(`${import.meta.env.BASE_URL}data/search_index.json`)
      .then(r => r.json())
      .then(setIndex)
      .catch(() => {})
  }, [])

  /** results：根据 query 计算加权的搜索结果（useMemo 缓存） */
  const results = useMemo(() => {
    if (query.length < 2) return []
    const q = query.toLowerCase()
    const links = new Set(latest?.map(a => a.link))
    return [...(latest ?? []), ...index.filter(a => !links.has(a.link))]
      .map(a => {
        let score = 0
        const t = (a.title_cn || a.title || '').toLowerCase()
        const s = (a.summary_cn || a.summary || '').toLowerCase()
        const src = (a.source || '').toLowerCase()
        if (t.includes(q)) score += 10
        if (t.startsWith(q)) score += 5
        if (s.includes(q)) score += 3
        if (src.includes(q)) score += 2
        return { ...a, _score: score }
      })
      .filter(a => a._score > 0)
      .sort((a, b) => b._score - a._score)
      .slice(0, 12)
  }, [query, index, latest])

  return { query, setQuery, results, clear: () => setQuery('') }
}

// ── ArticleCard（文章卡片组件）──

/** 清理 arXiv boilerplate 文本，如 "arXiv:XXXXvX Announce Type: new \nAbstract: " */
function cleanSummary(raw: string): string {
  // Strip arXiv boilerplate: "arXiv:XXXXvX Announce Type: new \nAbstract: "
  return raw
    .replace(/^arXiv:[\d.]+v?\d*\s*(Announce Type:\s*\w+\s*)?\n?Abstract:\s*/i, '')
    .slice(0, 280)
}

/**
 * ArticleCard - 单篇文章卡片
 * 
 * Props：
 *   - article：文章数据
 *   - index：在列表中的索引（用于滚动动画延迟）
 *   - lang：'zh' | 'en'，控制显示中/英文内容
 * 
 * 点击后记录到 localStorage 的 ai_read 历史中（最多 50 条）
 */
function ArticleCard({ article, index = 0, lang = 'zh' }: { article: Article; index?: number; lang?: string }) {
  const isEn = lang === 'en'
  const title = isEn ? (article.title || article.title_cn) : (article.title_cn || article.title)
  // EN: 使用清理后的英文原文摘要；ZH: 使用 AI 生成的中文摘要
  const summary = isEn
    ? (article.summary ? cleanSummary(article.summary) : (article.summary_cn ? article.summary_cn.slice(0, 280) : ''))
    : (article.summary_cn || (article.summary ? cleanSummary(article.summary) : ''))
  // EN: 隐藏 why_it_matters（pipeline 只生成中文版）；ZH: 显示
  const why = !isEn && article.why_it_matters ? article.why_it_matters : null

  /** 点击文章后，将链接保存到 localStorage 的 ai_read 阅读历史 */
  const handleClick = () => {
    try {
      const h = JSON.parse(localStorage.getItem('ai_read') || '[]')
      const filtered = h.filter((x: { link: string }) => x.link !== article.link)
      filtered.unshift({ link: article.link, title: (title || '').slice(0, 80), ts: Date.now() })
      localStorage.setItem('ai_read', JSON.stringify(filtered.slice(0, 50)))
    } catch {}
  }

  const catIcon = CATEGORY_ICONS[article.category] || DEFAULT_CATEGORY_ICON

  return (
    <ScrollReveal index={index}>
      <div className="article-item bg-bg-card border border-border-muted rounded-xl p-4 hover:border-accent/20 hover:bg-bg-elevated hover:shadow-[0_0_20px_-8px_rgba(108,92,231,0.1)] transition-all duration-300 group">
        {/* 标题行：带论文图标 + 外链 */}
        <div className="flex items-start gap-2">
          <a
            href={article.link}
            target="_blank"
            rel="noopener noreferrer"
            onClick={handleClick}
            className="text-[15px] font-medium text-text-primary group-hover:text-accent transition-colors leading-snug flex-1"
          >
            {article.is_paper && (
              <FontAwesomeIcon icon={ICON.fileLines} className="mr-1.5 text-accent/60 text-xs" />
            )}
            {title}
          </a>
        </div>
        {/* 元数据行：分类图标、来源、发布日期 */}
        <div className="flex items-center gap-2 mt-1.5 text-xs text-text-muted">
          {article.category && (
            <FontAwesomeIcon icon={catIcon} className="mr-1 text-text-muted/60" />
          )}
          <span className="text-text-secondary">{article.source}</span>
          <span>·</span>
          <span>{article.published}</span>
        </div>
        {/* 摘要文本：最多 2 行（line-clamp-2） */}
        {summary && (
          <p className="mt-2 text-sm text-text-secondary leading-relaxed line-clamp-2">
            {summary.slice(0, 280)}
          </p>
        )}
        {/* "为什么重要"解读：仅在中文模式下显示，琥珀色高亮 */}
        {why && (
          <div className="mt-2 text-xs text-amber/80 bg-amber/5 border border-amber/10 rounded-lg px-3 py-1.5 flex items-start gap-1.5">
            <FontAwesomeIcon icon={ICON.lightbulb} className="mt-0.5 flex-shrink-0" />
            {why}
          </div>
        )}
      </div>
    </ScrollReveal>
  )
}

// ── Agent & MCP Tools Weekly（Agent/MCP 工具周榜区域）──

/**
 * AgentTools - Agent & MCP 工具周榜组件
 * 
 * 数据来源：useAgentTools() → data/agent_tools.json
 * 功能：展示本周最热 Agent 工具 / MCP 服务器 / Agent 技能，带展开/折叠详情
 */
function AgentTools({ data, locale }: { data: AgentToolsData; locale: Locale }) {
  /** expanded：当前展开的条目索引（null = 全部折叠） */
  const [expanded, setExpanded] = useState<number | null>(null)

  /** 根据工具类型返回对应的徽章样式 */
  const typeBadge = (type: string) => {
    switch (type) {
      case 'mcp-server': return { label: t(T.agentTypeMCP, locale), className: 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400' }
      case 'agent-tool': return { label: t(T.agentTypeTool, locale), className: 'bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-400' }
      case 'agent-skill': return { label: t(T.agentTypeSkill, locale), className: 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400' }
      default: return { label: type, className: 'bg-bg-secondary text-text-muted' }
    }
  }

  return (
    <FadeIn delay={0.09}>
      <section>
        {/* 区域标题 + 统计徽章 */}
        <div className="flex items-center gap-2 mb-3">
          <FontAwesomeIcon icon={ICON.robot} className="text-accent" />
          <h2 className="text-lg font-semibold text-text-primary">
            {t(T.agentTools, locale)}
          </h2>
          {data.stats && (
            <div className="flex items-center gap-1.5 ml-auto">
              <span className="text-[11px] px-1.5 py-0.5 rounded bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400">
                MCP {data.stats.total_mcp}
              </span>
              <span className="text-[11px] px-1.5 py-0.5 rounded bg-purple-100 dark:bg-purple-900/30 text-purple-700 dark:text-purple-400">
                Agent {data.stats.total_agent}
              </span>
              <span className="text-[11px] px-1.5 py-0.5 rounded bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-400">
                Skill {data.stats.total_skill}
              </span>
            </div>
          )}
        </div>
        {/* 工具列表：每条可展开/折叠 */}
        <div className="space-y-2">
          {data.tools.map((tool, i) => {
            const isOpen = expanded === i
            const badge = typeBadge(tool.type)
            return (
              <ScrollReveal key={tool.full_name} index={i}>
                <div className="bg-bg-card border border-border-muted rounded-xl overflow-hidden hover:border-accent/20 transition-all duration-300">
                  {/* 点击展开/折叠 */}
                  <button
                    onClick={() => setExpanded(isOpen ? null : i)}
                    className="w-full text-left p-4 flex items-start gap-3"
                  >
                    <span className="flex-shrink-0 w-7 h-7 rounded-lg bg-accent-muted flex items-center justify-center text-sm font-bold text-accent tabular-nums">
                      {i + 1}
                    </span>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-medium text-[15px] text-text-primary">
                          <span className="text-text-muted font-normal">{tool.owner}/</span>
                          {tool.name}
                        </span>
                        <span className={`text-[11px] px-1.5 py-0.5 rounded ${badge.className}`}>
                          {badge.label}
                        </span>
                      </div>
                      <p className="mt-1 text-sm text-text-secondary line-clamp-1">{tool.description}</p>
                      <div className="mt-1.5 flex items-center gap-3 text-xs text-text-muted">
                        <span className="flex items-center gap-1">
                          <FontAwesomeIcon icon={ICON.star} className="text-amber text-[10px]" />
                          {tool.stars_formatted}
                        </span>
                        <span>Fork {(tool.forks ?? 0).toLocaleString()}</span>
                      </div>
                    </div>
                    <FontAwesomeIcon
                      icon={ICON.chevronDown}
                      className={`flex-shrink-0 mt-1 text-text-muted transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`}
                    />
                  </button>
                  {/* 展开区域：LLM 生成的摘要 + GitHub 链接 */}
                  <div className={`overflow-hidden transition-all duration-300 ${isOpen ? 'max-h-48 opacity-100' : 'max-h-0 opacity-0'}`}>
                    <div className="px-4 pb-4 pl-14">
                      <div className="text-xs text-accent/80 bg-accent-muted border border-accent/10 rounded-lg px-3 py-2.5 leading-relaxed">
                        <FontAwesomeIcon icon={ICON.robot} className="mr-1.5 text-accent/60" />
                        {tool.summary}
                      </div>
                      <a
                        href={tool.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 mt-2 text-xs text-accent hover:text-accent-hover transition-colors"
                      >
                        {t(T.viewOnGithub, locale)}
                        <FontAwesomeIcon icon={ICON.arrowRight} className="text-[10px]" />
                      </a>
                    </div>
                  </div>
                </div>
              </ScrollReveal>
            )
          })}
        </div>
      </section>
    </FadeIn>
  )
}

// ── GithubTop5（GitHub Top 5 项目区域）──

/**
 * GithubTop5 - GitHub AI 开源项目 Top 5 组件
 * 
 * 数据来源：useTop5() → data/github_top5.json
 * 功能：展示 Trending 日榜中按新增 Star 排序的 AI 项目，带展开/折叠详情
 */
function GithubTop5({ data, locale }: { data: Top5Data; locale: Locale }) {
  /** expanded：当前展开的条目索引 */
  const [expanded, setExpanded] = useState<number | null>(null)
  const formatLocale = locale === 'zh' ? 'zh-CN' : 'en-US'
  const snapshotDate = new Date(data.generated_at)

  return (
    <FadeIn delay={0.08}>
      <section id="github-top5" className="scroll-mt-24">
        <div className="flex flex-wrap items-center gap-2 mb-1">
          <FontAwesomeIcon icon={ICON.star} className="text-amber" />
          <h2 className="text-lg font-semibold text-text-primary">
            {t(T.githubTop5, locale)}
          </h2>
          <span className="text-xs text-text-muted bg-bg-secondary px-2 py-0.5 rounded-full">
            {t(T.sortedByDailyStars, locale)}
          </span>
        </div>
        <p className="mb-3 flex flex-wrap gap-x-2 text-xs text-text-muted">
          <span>{t(T.top5Scope, locale)}</span>
          <a href={data.source_url} target="_blank" rel="noopener noreferrer" className="underline">
            GitHub Trending · Daily
          </a>
          {Number.isFinite(snapshotDate.getTime()) && (
            <span>{t(T.top5Snapshot, locale)}<time dateTime={data.generated_at}>
              {snapshotDate.toLocaleString(formatLocale, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' })} UTC
            </time></span>
          )}
        </p>
        {/* 项目列表 */}
        <div className="space-y-2">
          {data.repos.map((repo, i) => {
            const isOpen = expanded === i
            return (
              <ScrollReveal key={repo.full_name} index={i}>
                <div className="bg-bg-card border border-border-muted rounded-xl overflow-hidden hover:border-accent/20 transition-all duration-300">
                  <button
                    onClick={() => setExpanded(isOpen ? null : i)}
                    className="w-full text-left p-4 flex items-start gap-3"
                  >
                    <span className="flex-shrink-0 w-7 h-7 rounded-lg bg-accent-muted flex items-center justify-center text-sm font-bold text-accent tabular-nums">
                      {i + 1}
                    </span>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-medium text-[15px] text-text-primary">
                          <span className="text-text-muted font-normal">{repo.owner}/</span>
                          {repo.name}
                        </span>
                        {repo.language && (
                          <span className="text-xs px-1.5 py-0.5 rounded bg-bg-secondary text-text-muted">{repo.language}</span>
                        )}
                      </div>
                      <p className="mt-1 text-sm text-text-secondary line-clamp-1">{repo.description}</p>
                      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-text-muted tabular-nums">
                        <span className="flex items-center gap-1 font-semibold text-accent">
                          <FontAwesomeIcon icon={ICON.star} className="text-amber text-[10px]" />
                          {locale === 'zh'
                            ? `今日 +${repo.stars_today.toLocaleString(formatLocale)} Star`
                            : `Today +${repo.stars_today.toLocaleString(formatLocale)} ${repo.stars_today === 1 ? 'star' : 'stars'}`}
                        </span>
                        {typeof repo.stars === 'number' && <span>{`${t(T.top5TotalStars, locale)} ${repo.stars.toLocaleString(formatLocale)}`}</span>}
                        {typeof repo.forks === 'number' && <span>{`Forks ${repo.forks.toLocaleString(formatLocale)}`}</span>}
                      </div>
                    </div>
                    <FontAwesomeIcon
                      icon={ICON.chevronDown}
                      className={`flex-shrink-0 mt-1 text-text-muted transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`}
                    />
                  </button>
                  {/* 展开区域 */}
                  <div className={`overflow-hidden transition-all duration-300 ${isOpen ? 'max-h-48 opacity-100' : 'max-h-0 opacity-0'}`}>
                    <div className="px-4 pb-4 pl-14">
                      <div className="text-xs text-accent/80 bg-accent-muted border border-accent/10 rounded-lg px-3 py-2.5 leading-relaxed">
                        <FontAwesomeIcon icon={ICON.robot} className="mr-1.5 text-accent/60" />
                        {repo.summary}
                      </div>
                      <a
                        href={repo.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 mt-2 text-xs text-accent hover:text-accent-hover transition-colors"
                      >
                        {t(T.viewOnGithub, locale)}
                        <FontAwesomeIcon icon={ICON.arrowRight} className="text-[10px]" />
                      </a>
                    </div>
                  </div>
                </div>
              </ScrollReveal>
            )
          })}
        </div>
      </section>
    </FadeIn>
  )
}

// ── Cross-source Events（多源事件聚合区域）──

/**
 * Events - 多源事件聚合组件
 * 
 * 数据来源：useEvents() → data/events.json
 * 功能：将多个来源的同类文章按事件分组展示，点击展开可查看文章列表
 */
function Events({ data, locale }: { data: EventsData; locale: Locale }) {
  /** expanded：当前展开的事件 ID（null = 全部折叠） */
  const [expanded, setExpanded] = useState<string | null>(null)

  return (
    <FadeIn delay={0.10}>
      <section>
        <div className="flex items-center gap-2 mb-3">
          <FontAwesomeIcon icon={ICON.globe} className="text-accent" />
          <h2 className="text-lg font-semibold text-text-primary">
            {t(T.eventsTitle, locale)}
          </h2>
          <span className="text-xs text-text-muted bg-bg-secondary px-2 py-0.5 rounded-full">
            {t(T.eventsSubtitle, locale)}
          </span>
          <span className="text-xs text-text-muted ml-auto">
            {data.events.length} clusters · {data.source_articles} {t(T.eventsArticles, locale)}
          </span>
        </div>
        {/* 事件列表 */}
        <div className="space-y-2">
          {data.events.map((event) => {
            const isOpen = expanded === event.id
            return (
              <ScrollReveal key={event.id} index={data.events.indexOf(event)}>
                <div className="bg-bg-card border border-border-muted rounded-xl overflow-hidden hover:border-accent/20 transition-all duration-300">
                  <button
                    onClick={() => setExpanded(isOpen ? null : event.id)}
                    className="w-full text-left p-4 flex items-start gap-3"
                  >
                    <span className="flex-shrink-0 w-7 h-7 rounded-lg bg-accent-muted flex items-center justify-center text-sm font-bold text-accent">
                      {event.article_count}
                    </span>
                    <div className="flex-1 min-w-0">
                      <span className="font-medium text-[15px] text-text-primary">{event.title}</span>
                      <div className="mt-1.5 flex items-center gap-3 text-xs text-text-muted">
                        <span>{event.time_range.start} → {event.time_range.end}</span>
                        <span className="flex items-center gap-1 flex-wrap">
                          {event.categories.map((c, j) => (
                            <span key={j} className="bg-bg-secondary px-1.5 py-0.5 rounded text-[10px]">{c}</span>
                          ))}
                        </span>
                      </div>
                    </div>
                    <FontAwesomeIcon
                      icon={ICON.chevronDown}
                      className={`flex-shrink-0 mt-1 text-text-muted transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`}
                    />
                  </button>
                  {/* 展开区域：来源标签 + 前5篇文章链接 */}
                  <div className={`overflow-hidden transition-all duration-300 ${isOpen ? 'max-h-80 opacity-100' : 'max-h-0 opacity-0'}`}>
                    <div className="px-4 pb-4 pl-14 space-y-2">
                      {event.sources.length > 0 && (
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {event.sources.map((s, j) => (
                            <span key={j} className="text-[11px] bg-accent-muted text-accent px-2 py-0.5 rounded">{s}</span>
                          ))}
                        </div>
                      )}
                      {event.articles.slice(0, 5).map((a: any) => (
                        <a
                          key={a.id}
                          href={a.link}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="block text-xs text-text-secondary hover:text-accent transition-colors border-l-2 border-border-muted hover:border-accent/50 pl-3 py-1"
                        >
                          [{a.source}] {a.title}
                        </a>
                      ))}
                    </div>
                  </div>
                </div>
              </ScrollReveal>
            )
          })}
        </div>
      </section>
    </FadeIn>
  )
}

// ── ContinueReading（继续阅读区域）──

/**
 * ContinueReading - 继续阅读组件
 * 
 * 数据来源：localStorage 中的 ai_read 阅读历史
 * 功能：展示用户最近点击过的文章（最多 5 条），点击跳转到原文章链接
 */
function ContinueReading({ locale }: { locale: Locale }) {
  /** items：从 localStorage 读取的阅读历史 */
  const [items, setItems] = useState<{ link: string; title: string }[]>([])

  /** 组件挂载时从 localStorage 读取阅读历史（ai_read），取最近 5 条 */
  useEffect(() => {
    try {
      const h = JSON.parse(localStorage.getItem('ai_read') || '[]')
      setItems(h.slice(0, 5))
    } catch {}
  }, [])

  if (!items.length) return null

  return (
    <FadeIn delay={0.2}>
      <section>
        <h2 className="text-lg font-semibold text-text-primary mb-3 flex items-center gap-2">
          <FontAwesomeIcon icon={ICON.bookOpen} className="text-accent" />
          {t(T.continueReading, locale)}
        </h2>
        <div className="space-y-1">
          {items.map((item, i) => (
            <a
              key={i}
              href={item.link}
              target="_blank"
              rel="noopener noreferrer"
              className="block text-sm text-text-secondary hover:text-accent transition-colors py-1"
            >
              {item.title}
            </a>
          ))}
        </div>
      </section>
    </FadeIn>
  )
}

// ── HomePage（首页主体组件）──

function HomeDirectory({ data, top5, trending, locale, digest }: { digest: ReturnType<typeof useFollowBuilders>; data: LatestData; top5: Top5Data | null; trending: TrendingData | null; locale: Locale }) {
  const counts = data.articles.reduce((m: Record<string, number>, a: Article) => { const k = a.category || 'Other'; m[k] = (m[k] || 0) + 1; return m }, {})
  const items = [
    digest?.builders.length ? ['builders', locale === 'zh' ? '人物动态' : 'Builders'] : null,
    digest?.podcasts.length ? ['podcasts', locale === 'zh' ? '播客精读' : 'Podcast notes'] : null,
    top5?.repos?.length ? ['github-top5', t(T.githubTop5, locale)] : null,
    ['model-leaderboard', locale === 'zh' ? '最新模型' : 'Latest Models'],
    data.articles.length ? ['curated-articles', t(T.curated, locale)] : null,
    ...Object.entries(counts).map(([cat, n]) => [`category-${encodeURIComponent(cat)}`, `${t(T.categoryMeta[cat] || T.defaultCategory, locale)} ${n}`]),
    trending?.repos?.length ? ['github-trending', 'GitHub Trending'] : null,
  ].filter(Boolean) as string[][]
  return <nav aria-label={locale === 'zh' ? '页面目录' : 'Contents'} className="hidden xl:block float-right w-52 ml-6 mb-4 min-[1650px]:sticky min-[1650px]:top-20 min-[1650px]:-mr-60 bg-bg-card/90 border border-border-muted rounded-xl p-3"><div className="text-xs font-semibold text-text-primary mb-2">{locale === 'zh' ? '页面目录' : 'Contents'}</div><div className="space-y-1">{items.map(([id, label]) => <a key={id} href={`#${id}`} className="block text-xs text-text-muted hover:text-accent truncate py-1">{label}</a>)}</div></nav>
}

// ── HomePage（首页主体组件）──

/** 分类展示顺序：按此顺序渲染各分类的文章区域 */
const CAT_ORDER: CategoryKey[] = ['AI Lab', 'Paper', '中文媒体', 'Blog', 'Community', 'Discussion']

/**
 * HomePage - 首页主体
 * 
 * 路由：/
 * 
 * 页面结构：
 *   1. Hero 区域（标题、描述、统计数据、信源标签、搜索栏）
 *   2. GitHub Top 5 开源项目
 *   3. Agent & MCP 工具周榜
 *   4. 多源事件聚合
 *   5. 模型排行榜预览
 *   6. 按分类展示文章列表
 *   7. GitHub Trending
 *   8. 继续阅读
 * 
 * 数据依赖（5 个并行 Hook）：
 *   - useLatest()    → data/latest.json
 *   - useTrending()  → data/trending.json
 *   - useTop5()      → data/github_top5.json
 *   - useAgentTools()→ data/agent_tools.json
 *   - useEvents()    → data/events.json
 */
export function HomePage() {
  const { data, loading, error, usingSnapshot } = useLatest()
  const { data: trending } = useTrending()
  const { data: top5 } = useTop5()
  const { data: agentTools } = useAgentTools()
  const { data: events } = useEvents()
  const digest = useFollowBuilders()
  const [sourcesOpen, setSourcesOpen] = useState(false)
  const articleCount = data?.articles.length ?? 0
  // The feed arrives after the native fragment lookup, including on a cold visit.
  useEffect(() => {
    const id = window.location.hash.slice(1)
    if ((!loading && id === 'curated-articles') || (digest && (id === 'builders' || id === 'podcasts'))) {
      document.getElementById(id)?.scrollIntoView({ behavior: 'instant' })
    }
  }, [digest, loading])

  const search = useSearch(data?.articles)
  const { locale } = useLocale()

  // 构建 ItemList 结构化数据（SEO），前 20 篇文章
  const itemListSchema = useMemo(() => {
    if (!data?.articles?.length) return null
    return {
      '@context': 'https://schema.org',
      '@type': 'ItemList',
      itemListElement: data.articles.slice(0, 20).map((a, i) => ({
        '@type': 'ListItem',
        position: i + 1,
        item: {
          '@type': 'Article',
          url: a.link,
          name: a.title_cn || a.title,
          description: a.summary_cn || a.summary || '',
          datePublished: a.published,
        },
      })),
    }
  }, [data])
  useJsonLd(itemListSchema)

  // 加载中状态 → 骨架屏
  const insights = <FollowBuilders key="follow-builders" digest={digest} locale={locale} />
  if (loading) return <div className="space-y-8">{insights}<HomePageSkeleton /></div>

  /** 按分类将文章分组 */
  const byCat: Record<string, Article[]> = {}
  for (const a of data?.articles ?? []) {
    const cat = a.category || 'Other'
    if (!byCat[cat]) byCat[cat] = []
    byCat[cat].push(a)
  }

  return (
    <div className="relative space-y-8">
      {usingSnapshot && data && (
        <p role="status" className="text-center text-sm text-amber bg-amber/5 border border-amber/20 rounded-lg px-4 py-3">
          {t(T.snapshot, locale)}{data.scanned_at || '—'}
        </p>
      )}
      {data && <HomeDirectory digest={digest} data={data} top5={top5} trending={trending} locale={locale} />}
      <FadeIn>
        <div className="relative z-10 text-center py-8 xl:mr-58 min-[1650px]:mr-0">
          <h1 className="text-3xl sm:text-4xl md:text-5xl font-bold text-text-primary tracking-tight">
            AllOfAI
          </h1>
          <p className="mt-3 text-sm sm:text-base md:text-lg text-text-secondary max-w-2xl mx-auto leading-relaxed">
            {t(T.heroDesc, locale)}
          </p>
          {data && (
            <>
              <div className="mt-1 flex flex-wrap items-center justify-center gap-x-4 text-[13px] text-text-secondary">
                {data.scanned_at && (
                  <span className="flex items-center gap-1.5">
                    <FontAwesomeIcon icon={ICON.timeline} />
                    <time dateTime={data.scanned_at}>{data.scanned_at.slice(0, 16).replace('T', ' ')} UTC</time>
                  </span>
                )}
                <button
                  type="button"
                  aria-expanded={sourcesOpen}
                  aria-controls="source-tags"
                  onClick={() => setSourcesOpen(open => !open)}
                  className="flex min-h-11 items-center gap-1.5 rounded-lg font-medium cursor-pointer hover:text-accent focus-visible:outline-2 focus-visible:outline-accent"
                >
                  <FontAwesomeIcon icon={ICON.satelliteDish} />
                  {Number.isFinite(data.successful_sources) && Number.isFinite(data.total_sources)
                    ? `${data.successful_sources}/${data.total_sources} ${t(T.sources, locale)}`
                    : t(T.sourceGroups, locale)}
                  <FontAwesomeIcon icon={ICON.chevronDown} className={`text-xs motion-safe:transition-transform ${sourcesOpen ? 'rotate-180' : ''}`} />
                </button>
              </div>
              <div id="source-tags" hidden={!sourcesOpen} className="flex flex-wrap justify-center gap-2 py-2 text-xs text-text-secondary">
                {T.sourceTags.map(tag => (
                  <span key={t(tag, locale)} className="bg-bg-secondary px-2.5 py-1 rounded-full">{t(tag, locale)}</span>
                ))}
              </div>
            </>
          )}
          <div className="mx-auto mt-2.5 w-full max-w-[314px] sm:max-w-sm space-y-3">
            {articleCount > 0 && (
              <a
                href="#curated-articles"
                className="flex min-h-12 items-center justify-center gap-2.5 rounded-[13px] bg-linear-to-r from-[#6754eb] to-[#5146d5] px-3 text-base font-semibold text-white shadow-lg shadow-indigo-600/15 transition-colors hover:from-[#5b49dc] hover:to-[#473bc3] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent"
              >
                <FontAwesomeIcon icon={ICON.bookOpen} />
                {locale === 'zh' ? `查看 ${articleCount} 篇精选` : `View ${articleCount} curated article${articleCount === 1 ? '' : 's'}`}
                <FontAwesomeIcon icon={ICON.arrowRight} className="rotate-90" />
              </a>
            )}
            <SearchBar {...search} locale={locale} />
          </div>
        </div>
      </FadeIn>

      {insights}

      {/* ========== GitHub AI Top 5 ========== */}
      {top5 && top5.repos && top5.repos.length > 0 && (
        <GithubTop5 data={top5} locale={locale} />
      )}

      {/* ========== Agent & MCP 工具周榜 ========== */}
      {agentTools && agentTools.tools && agentTools.tools.length > 0 && (
        <AgentTools data={agentTools} locale={locale} />
      )}

      {/* ========== 多源事件聚合 ========== */}
      {events && events.events && events.events.length > 0 && (
        <Events data={events} locale={locale} />
      )}

      {/* ========== 模型排行榜预览 ========== */}
      <section id="model-leaderboard" className="scroll-mt-24">
        <ModelLeaderboardPreview locale={locale} />
      </section>

      {/* ========== 按分类展示文章 ========== */}
      <StaggerContainer className="space-y-8">
        {articleCount > 0 ? (
          <h2 id="curated-articles" tabIndex={-1} className="scroll-mt-20 flex items-center gap-2.5 text-2xl font-bold text-text-primary">
            {t(T.curated, locale)}
            <span className="rounded-full bg-accent-muted px-2.5 py-1 text-sm font-semibold text-text-secondary">
              {locale === 'zh' ? `${articleCount} 篇` : articleCount}
            </span>
          </h2>
        ) : (
          <p role="status" className="text-center py-12 text-text-secondary">
            {t(error ? T.loadError : T.noData, locale)}
          </p>
        )}
        {[...CAT_ORDER, ...Object.keys(byCat).filter(c => !CAT_ORDER.includes(c as CategoryKey))]
          .filter(cat => byCat[cat])
          .map(cat => {
            const meta = T.categoryMeta[cat] || T.defaultCategory
            const catIcon = CATEGORY_ICONS[cat as CategoryKey] || DEFAULT_CATEGORY_ICON
            const items = byCat[cat]
            return (
              <section id={`category-${encodeURIComponent(cat)}`} className="scroll-mt-24" key={cat}>
                {/* 分类标题 + 文章数量 */}
                <FadeIn delay={0.05}>
                  <div className="flex items-center gap-2 mb-3">
                    <FontAwesomeIcon icon={catIcon} className="text-accent" />
                    <h2 className="text-lg font-semibold text-text-primary">{t(meta, locale)}</h2>
                    <span className="text-sm text-text-muted bg-bg-secondary px-2 py-0.5 rounded-full">{items.length}</span>
                  </div>
                </FadeIn>
                {/* 前 5 篇文章卡片 */}
                <div className="space-y-2">
                  {items.slice(0, 5).map((a, i) => (
                    <ArticleCard key={a.link} article={a} index={i} lang={locale} />
                  ))}
                  {/* "查看全部"链接 */}
                  {items.length > 5 && (
                    <Link
                      to={`${locale === 'en' ? '/en' : ''}/category/${encodeURIComponent(cat)}`}
                      className="flex items-center justify-center gap-1.5 py-2.5 text-sm text-accent hover:text-accent-hover bg-bg-secondary/50 hover:bg-bg-secondary rounded-lg transition-all duration-200"
                    >
                      {locale === 'en' ? `View all ${items.length} articles` : `查看全部 ${items.length} 篇`}
                      <FontAwesomeIcon icon={ICON.arrowRight} className="text-xs" />
                    </Link>
                  )}
                </div>
              </section>
            )
          })}
      </StaggerContainer>

      {trending && trending.repos && trending.repos.length > 0 && (
        <section id="github-trending" className="scroll-mt-24">
          <FadeIn delay={0.1}>
            <div className="flex items-center gap-2 mb-3">
              <FontAwesomeIcon icon={ICON.fire} className="text-amber" />
              <h2 className="text-lg font-semibold text-text-primary">GitHub Trending · AI/ML</h2>
              {trending.snapshot_at && (
                <span className="text-sm text-text-muted flex items-center gap-1">
                  <FontAwesomeIcon icon={ICON.timeline} />
                  {trending.snapshot_at.slice(0, 10)}
                </span>
              )}
            </div>
          </FadeIn>
          {/* Trending 仓库网格：响应式 1/2/3 列，最多 12 个 */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {trending.repos.slice(0, 12).map((repo, i) => (
              <ScrollReveal key={i} index={i}>
                <a
                  href={repo.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block bg-bg-card border border-border-muted rounded-xl p-4 hover:border-accent/20 hover:bg-bg-elevated hover:shadow-[0_0_20px_-8px_rgba(108,92,231,0.1)] transition-all duration-300"
                >
                  <div className="font-medium text-sm text-text-primary truncate">
                    <span className="text-text-muted">{repo.repo_full.split('/')[0]}/</span>
                    <strong>{repo.repo_full.split('/')[1]}</strong>
                  </div>
                  <p className="mt-1.5 text-xs text-text-secondary line-clamp-2">{repo.description?.slice(0, 120)}</p>
                  <div className="mt-2 flex items-center gap-3 text-xs text-text-muted">
                    <span className="flex items-center gap-1"><FontAwesomeIcon icon={ICON.star} className="text-amber text-[10px]" /> {repo.stars_today} today</span>
                    <span>{(repo.total_stars ?? 0).toLocaleString()} total</span>
                    {repo.language && <span>{repo.language}</span>}
                    {repo.paper_linked && (
                      <span className="text-accent/70 flex items-center gap-0.5">
                        <FontAwesomeIcon icon={ICON.fileLines} />
                        {t(T.paperTag, locale)}
                      </span>
                    )}
                  </div>
                </a>
              </ScrollReveal>
            ))}
          </div>
        </section>
      )}

      {/* ========== 继续阅读 ========== */}
      <ContinueReading locale={locale} />
    </div>
  )
}
