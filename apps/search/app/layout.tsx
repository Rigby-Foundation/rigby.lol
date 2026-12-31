import type { Metadata, Viewport } from "next";
import { Manrope, JetBrains_Mono } from "next/font/google";
import { SearchShell } from "@/components/search-shell";
import "./globals.css";

const manrope = Manrope({
  subsets: ["latin", "cyrillic"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-manrope",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin", "cyrillic"],
  weight: ["400", "500"],
  variable: "--font-jetbrains-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "RigbySearch — Independent Web Search Engine",
  description:
    "From-scratch web search engine built by Rigby Foundation with its own crawler, BM25F + PageRank index, and 3-tier RAM/SSD/HDD storage.",
  icons: { icon: [{ url: "/favicon.svg", type: "image/svg+xml" }] },
};

export const viewport: Viewport = {
  themeColor: "#09090b",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`dark ${manrope.variable} ${jetbrainsMono.variable}`}>
      <head>
        <link
          rel="search"
          type="application/opensearchdescription+xml"
          title="RigbySearch"
          href="/opensearch.xml"
        />
      </head>
      <body className="font-sans">
        <SearchShell>{children}</SearchShell>
      </body>
    </html>
  );
}
