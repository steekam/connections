import { join } from 'node:path'
import type { APIRoute } from 'astro'
import { loadGuides } from '../lib/guides'

export const GET: APIRoute = ({ site }) => {
  const guides = loadGuides(join(process.cwd(), 'src/guides'))
  const paths = ['/', '/help/', ...guides.map((guide) => `/help/${guide.slug}/`)]
  const urls = paths.map((path) => `  <url><loc>${new URL(path, site).href}</loc></url>`)
  return new Response(
    [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
      ...urls,
      '</urlset>',
      '',
    ].join('\n'),
    { headers: { 'Content-Type': 'application/xml' } },
  )
}
