"use client";

import * as React from "react";
import { RigbyContactsCards } from "@rigby/ui/components/contacts-cards";
import { useChessPlatform } from "./platform-shell";

export function ChessContactsClient() {
  const { lang } = useChessPlatform();

  return (
    <div className="space-y-8 py-4">
      <div className="max-w-2xl">
        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-white">
          {lang === "ru" ? "Контакты" : "Contacts"}
        </h1>
        <p className="mt-2 text-sm text-zinc-400 leading-relaxed">
          {lang === "ru"
            ? "Прямые контакты главного разработчика и поддержки Rigby."
            : "Direct contacts for the main developer and Rigby support."}
        </p>
      </div>

      <RigbyContactsCards lang={lang} />
    </div>
  );
}
