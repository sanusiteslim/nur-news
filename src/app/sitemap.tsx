import { MetadataRoute } from 'next'
import { client, allAuthorSlugsQuery, allTopicSlugsQuery } from '@/lib/sanity'
import { validCategories } from '@/lib/taxonomy'
import { getSiteUrl } from '@/lib/site'

// Rebuilt hourly (and on publish via /api/revalidate). Without this export
// Next.js generated the sitemap once at build time and never again.
export const revalidate = 3600

// Only published articles, and only fields we actually need to build a URL
const SITEMAP_QUERY = `*[_type == "article" && status == "published" && defined(slug.current)] {
  "slug": slug.current,
  category,
  tags,
  "noindex": seo.noindex,
  _updatedAt
}`

interface SanityArticle {
  slug: string
  category: string
  _updatedAt: string
  tags?: string[]
  noindex?: boolean
}

// Matches MIN_INDEXABLE in app/tag/[tag]/page.tsx: smaller tag pages are noindex.
const MIN_TAG_ARTICLES = 3

// Static pages that aren't category or article routes. `/search` is
// deliberately excluded — its own metadata sets robots:noindex, so listing it
// here would send Google mixed signals.
const STATIC_PAGES = [
  'about',
  'careers',
  'contact',
  'advertise',
  'terms',
  'privacy',
  'cookies',
  'tip',
  'live',
  'author',
  'tag',
  'topics',
  'newsletters',
  'brief',
  'most-read',
  'editorial-standards',
  'corrections',
]

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const baseUrl = getSiteUrl()

  // Fetch the dynamic sets in parallel. Each is independently guarded:
  // a Sanity hiccup on tags shouldn't blank out the article URLs, which are
  // the part that actually matters for indexing.
  const [articles, authorSlugs, topics] = await Promise.all([
    client.fetch<SanityArticle[]>(SITEMAP_QUERY).catch((err) => {
      console.error('sitemap: article fetch failed:', err)
      return [] as SanityArticle[]
    }),
    client.fetch<string[]>(allAuthorSlugsQuery).catch((err) => {
      console.error('sitemap: author fetch failed:', err)
      return [] as string[]
    }),
    client.fetch<{ slug: string; _updatedAt: string }[]>(allTopicSlugsQuery).catch(() => []),
  ])

  const articleRoutes: MetadataRoute.Sitemap = (articles || [])
    .filter((article) => article.category && article.slug && !article.noindex)
    .map((article) => ({
      // Real route shape is /{category}/{slug}
      url: `${baseUrl}/${article.category}/${article.slug}`,
      // Sanity's exact timestamp, so Google knows when a story was updated
      lastModified: new Date(article._updatedAt),
      changeFrequency: 'weekly',
      priority: 0.8,
    }))

  const homeRoute: MetadataRoute.Sitemap = [
    {
      url: baseUrl,
      lastModified: new Date(),
      changeFrequency: 'hourly',
      priority: 1.0,
    },
  ]

  // Sourced from lib/taxonomy so this can't drift out of sync with the
  // categories the site actually serves.
  const categoryRoutes: MetadataRoute.Sitemap = validCategories.map((category) => ({
    url: `${baseUrl}/${category}`,
    lastModified: new Date(),
    changeFrequency: 'hourly',
    priority: 0.7,
  }))

  // Tags are matched case-insensitively. Count articles per tag so that thin
  // (noindex) tag pages are left out.
  const tagCounts = new Map<string, number>()
  for (const article of articles || []) {
    const own = new Set((article.tags || []).filter(Boolean).map((t) => t.toLowerCase()))
    own.forEach((t) => tagCounts.set(t, (tagCounts.get(t) || 0) + 1))
  }
  const uniqueTags = Array.from(tagCounts.keys()).filter((t) => tagCounts.get(t)! >= MIN_TAG_ARTICLES)
  const tagRoutes: MetadataRoute.Sitemap = uniqueTags.map((tag) => ({
    url: `${baseUrl}/tag/${tag}`,
    lastModified: new Date(),
    changeFrequency: 'daily',
    priority: 0.6,
  }))

  const authorRoutes: MetadataRoute.Sitemap = (authorSlugs || []).map((slug) => ({
    url: `${baseUrl}/author/${slug}`,
    lastModified: new Date(),
    changeFrequency: 'weekly',
    priority: 0.5,
  }))

  const topicRoutes: MetadataRoute.Sitemap = (topics || []).map((t) => ({
    url: `${baseUrl}/topics/${t.slug}`,
    lastModified: new Date(t._updatedAt),
    changeFrequency: 'daily',
    priority: 0.7,
  }))

  const staticRoutes: MetadataRoute.Sitemap = STATIC_PAGES.map((page) => ({
    url: `${baseUrl}/${page}`,
    lastModified: new Date(),
    changeFrequency: 'monthly',
    priority: 0.3,
  }))

  return [
    ...homeRoute,
    ...categoryRoutes,
    ...articleRoutes,
    ...topicRoutes,
    ...tagRoutes,
    ...authorRoutes,
    ...staticRoutes,
  ]
}
