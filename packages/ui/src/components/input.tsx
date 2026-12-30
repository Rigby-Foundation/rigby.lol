import * as React from "react";
import { cn } from "../lib/utils";

export function Input({
  className,
  type,
  ...props
}: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        "flex h-10 w-full rounded-lg border border-white/[0.14] bg-[#09090b] px-3 py-2 text-sm text-white placeholder:text-zinc-500 outline-none transition-colors focus:border-white/40 disabled:cursor-not-allowed disabled:opacity-50",
        className
      )}
      {...props}
    />
  );
}
