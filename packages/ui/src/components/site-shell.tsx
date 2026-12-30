import * as React from "react";
import { RigbyLogo } from "./rigby-logo";

export interface SiteHeaderProps {
  productName?: string;
  navItems?: { label: string; href: string }[];
  rightSlot?: React.ReactNode;
}

export function RigbyHeader({ productName, navItems, rightSlot }: SiteHeaderProps) {
  return (
    <header className="sticky top-0 z-50 h-16 w-full border-b border-white/[0.08] bg-[#09090b]/85 backdrop-blur-xl">
      <nav
        aria-label="Main navigation"
        className="mx-auto flex h-full max-w-6xl items-center justify-between gap-4 px-5 sm:px-6"
      >
        <a href="/" className="inline-flex items-center gap-2.5 shrink-0 hover:opacity-90 transition-opacity">
          <RigbyLogo className="h-5 sm:h-6 w-auto" />
          {productName ? (
            <>
              <span className="text-zinc-600 font-light">/</span>
              <span className="text-sm font-semibold text-white">{productName}</span>
            </>
          ) : null}
        </a>

        {navItems?.length ? (
          <div className="hidden md:flex items-center gap-1">
            {navItems.map((item) => (
              <a
                key={item.href}
                href={item.href}
                className="rounded-lg px-3.5 py-2 text-sm font-medium text-zinc-400 transition-colors hover:bg-white/[0.04] hover:text-white"
              >
                {item.label}
              </a>
            ))}
          </div>
        ) : null}

        <div className="flex items-center gap-2.5 shrink-0">{rightSlot}</div>
      </nav>
    </header>
  );
}

export function RigbyMiniFooter({
  service,
  techNote,
  contactsHref = "https://rigby.lol/contacts",
}: {
  service: string;
  techNote: string;
  contactsHref?: string;
}) {
  return (
    <footer className="border-t border-white/[0.08] bg-[#09090b] py-6 px-5 sm:px-6">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 text-xs text-zinc-500">
        <span className="flex items-center gap-2">
          <a href="https://rigby.lol" className="hover:text-white transition-colors">
            Rigby Foundation
          </a>
          <span>·</span>
          <span>{service}</span>
          <span>·</span>
          <a href={contactsHref} className="hover:text-white transition-colors">
            Contacts
          </a>
        </span>
        <span className="font-mono">{techNote}</span>
      </div>
    </footer>
  );
}
