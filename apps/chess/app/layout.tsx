import type { Metadata, Viewport } from "next";
import { Manrope, JetBrains_Mono } from "next/font/google";
import { PlatformShell } from "@/components/platform-shell";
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
  title: "Rigby Chess",
  description:
    "Free chess platform with zero paywalls: live multiplayer with premoves, calibrated Stockfish 19 bots, unlimited tactical puzzles & Puzzle Rush, Stockfish Game Review with coach explanations, Passkeys, and Rigby FairPlay anti-cheat.",
  icons: {
    icon: [{ url: "/favicon.svg", type: "image/svg+xml" }],
  },
};

export const viewport: Viewport = {
  themeColor: "#09090b",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`dark ${manrope.variable} ${jetbrainsMono.variable}`}>
      <body className="font-sans">
        <PlatformShell>{children}</PlatformShell>
      </body>
    </html>
  );
}
