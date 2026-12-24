// src/pages/rss.xml.ts
import { getPosts } from '../utils/content';

const SITE = 'https://fridgren.se';
const SITE_TITLE = 'Daniel Fridgren';
const SITE_DESCRIPTION = 'Senior UX Design for product leaders. Thoughts on design, complex systems and technology.';

export async function GET() {
  const posts = await getPosts();

  const items = posts.map((p) => `
    <item>
      <title><![CDATA[${p.data.title}]]></title>
      <link>${SITE}/blog/${p.id}/</link>
      <pubDate>${new Date(p.data.pubDate).toUTCString()}</pubDate>
      <description><![CDATA[${p.data.description ?? ''}]]></description>
      <author>Daniel Fridgren</author>
      <guid isPermaLink="true">${SITE}/blog/${p.id}/</guid>
    </item>
  `).join('\n');

  const xml = `<?xml version="1.0" encoding="utf-8"?>
  <rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
    <channel>
      <title>${SITE_TITLE}</title>
      <link>${SITE}</link>
      <description>${SITE_DESCRIPTION}</description>
      <language>en-us</language>
      <atom:link href="${SITE}/rss.xml" rel="self" type="application/rss+xml" />
      ${items}
    </channel>
  </rss>`;

  return new Response(xml, {
    status: 200,
    headers: {
      'Content-Type': 'application/rss+xml; charset=utf-8',
    },
  });
};