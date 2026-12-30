import type { Metadata } from "next";
import { Card, CardContent } from "@rigby/ui/components/card";

export const metadata: Metadata = {
  title: "RigbyBot Crawler Policy — RigbySearch",
};

export default function BotPage() {
  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-white">
          RigbyBot/1.0 Crawler Policy
        </h1>
        <p className="mt-2 text-sm text-zinc-400 leading-relaxed">
          RigbySearch is an independent open-source search engine operated by Rigby Foundation. We
          crawl public HTML pages directly without using any third-party search APIs.
        </p>
      </div>

      <Card>
        <CardContent className="p-6 space-y-5 text-sm text-zinc-300 leading-relaxed">
          <div className="space-y-1.5">
            <h2 className="text-base font-semibold text-white">User-Agent</h2>
            <pre className="rounded-lg border border-white/[0.08] bg-[#09090b] p-3 font-mono text-xs text-zinc-200 overflow-x-auto">
              RigbyBot/1.0 (+https://search.rigby.lol/bot)
            </pre>
          </div>

          <div className="space-y-1.5">
            <h2 className="text-base font-semibold text-white">Politeness &amp; Crawl Directives</h2>
            <ul className="list-disc pl-5 space-y-1 text-zinc-400">
              <li>Strictly obeys RFC 9309 <code className="text-zinc-200">robots.txt</code> rules (<code className="text-zinc-200">Allow</code>, <code className="text-zinc-200">Disallow</code>, <code className="text-zinc-200">*</code>/<code className="text-zinc-200">$</code> wildcards, <code className="text-zinc-200">Crawl-delay</code>, and <code className="text-zinc-200">Sitemap:</code> auto-discovery).</li>
              <li>Enforces a minimum 1.5 second delay between consecutive requests to the same host.</li>
              <li>Honors <code className="text-zinc-200">&lt;meta name=&quot;robots&quot;&gt;</code>, <code className="text-zinc-200">&lt;meta name=&quot;rigbybot&quot;&gt;</code>, and HTTP <code className="text-zinc-200">X-Robots-Tag</code> (<code className="text-zinc-200">noindex</code>, <code className="text-zinc-200">nofollow</code>, <code className="text-zinc-200">nosnippet</code>, <code className="text-zinc-200">none</code>).</li>
              <li>Respects <code className="text-zinc-200">rel=&quot;nofollow&quot;</code>, <code className="text-zinc-200">rel=&quot;ugc&quot;</code>, and <code className="text-zinc-200">rel=&quot;sponsored&quot;</code> on outbound links.</li>
              <li>Skips binary assets, media files, archives, and tracking query parameters (<code className="text-zinc-200">utm_*</code>, <code className="text-zinc-200">fbclid</code>, <code className="text-zinc-200">gclid</code>).</li>
            </ul>
          </div>

          <div className="space-y-1.5">
            <h2 className="text-base font-semibold text-white">Supported Technical SEO Standards</h2>
            <ul className="list-disc pl-5 space-y-1 text-zinc-400">
              <li><strong className="text-zinc-200">XML Sitemaps</strong>: <code className="text-zinc-200">&lt;urlset&gt;</code>, <code className="text-zinc-200">&lt;sitemapindex&gt;</code>, and gzipped <code className="text-zinc-200">.xml.gz</code> sitemaps (auto-discovered via <code className="text-zinc-200">robots.txt</code> or submitted on <code className="text-zinc-200">/submit</code>).</li>
              <li><strong className="text-zinc-200">Canonical URLs</strong>: <code className="text-zinc-200">&lt;link rel=&quot;canonical&quot;&gt;</code> across same host and subdomains.</li>
              <li><strong className="text-zinc-200">Schema.org JSON-LD</strong>: <code className="text-zinc-200">BreadcrumbList</code>, <code className="text-zinc-200">Article</code>/<code className="text-zinc-200">BlogPosting</code>, <code className="text-zinc-200">SoftwareApplication</code>, <code className="text-zinc-200">Product</code> ratings &amp; offers, <code className="text-zinc-200">FAQPage</code>, <code className="text-zinc-200">WebSite</code>, and <code className="text-zinc-200">Organization</code>.</li>
              <li><strong className="text-zinc-200">OpenGraph &amp; Twitter Cards</strong>: <code className="text-zinc-200">og:site_name</code>, <code className="text-zinc-200">og:description</code>, <code className="text-zinc-200">twitter:description</code>, <code className="text-zinc-200">article:published_time</code>, and <code className="text-zinc-200">&lt;link rel=&quot;icon&quot;&gt;</code> favicons.</li>
              <li><strong className="text-zinc-200">Internationalization</strong>: <code className="text-zinc-200">&lt;html lang&gt;</code> and <code className="text-zinc-200">&lt;link rel=&quot;alternate&quot; hreflang=&quot;...&quot;&gt;</code>.</li>
            </ul>
          </div>

          <div className="space-y-1.5">
            <h2 className="text-base font-semibold text-white">Opting Out</h2>
            <p className="text-xs text-zinc-400">
              To exclude your site or a specific path from RigbySearch, add the following to your{" "}
              <code className="text-zinc-200">/robots.txt</code>:
            </p>
            <pre className="rounded-lg border border-white/[0.08] bg-[#09090b] p-3 font-mono text-xs text-zinc-200">
{`User-agent: RigbyBot
Disallow: /`}
            </pre>
            <p className="text-xs text-zinc-500 pt-1">
              For urgent takedown or domain block requests, contact{" "}
              <a href="mailto:support@rigbyhost.com" className="text-zinc-300 underline underline-offset-4">
                support@rigbyhost.com
              </a>{" "}
              or visit{" "}
              <a href="https://rigby.lol/contacts" className="text-zinc-300 underline underline-offset-4">
                rigby.lol/contacts
              </a>
              .
            </p>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
