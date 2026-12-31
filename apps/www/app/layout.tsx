import type { Metadata, Viewport } from "next";
import { Manrope, JetBrains_Mono } from "next/font/google";
import { PwaRegister } from "@rigby/ui/components/pwa-register";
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
  title: "Rigby",
  description:
    "Rigby is an independent software, privacy, and infrastructure collective behind Kage, sic OS, Rigby Drop, Rigby Mail, Rigby Chess, Rigby Maps, and Rigby Host.",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "Rigby",
  },
  icons: {
    icon: [
      { url: "/favicon.svg", type: "image/svg+xml" },
      { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
    ],
    apple: "/apple-touch-icon.png",
  },
  openGraph: {
    title: "Rigby",
    description:
      "Independent software, privacy, and infrastructure collective behind Kage, sic OS, Rigby Drop, Rigby Mail, Rigby Chess, Rigby Maps, and Rigby Host.",
    url: "https://rigby.lol",
    type: "website",
  },
};

export const viewport: Viewport = {
  themeColor: "#09090b",
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`dark ${manrope.variable} ${jetbrainsMono.variable}`}>
      <body className="font-sans">
        <PwaRegister />
        {children}
      </body>
    </html>
  );
}
