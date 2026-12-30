import * as React from "react";
import { cn } from "../lib/utils";

export function Textarea({
  className,
  ...props
}: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        "flex min-h-[140px] w-full rounded-lg border border-white/[0.14] bg-[#09090b] px-3 py-2.5 text-sm text-white placeholder:text-zinc-500 outline-none transition-colors focus:border-white/40 disabled:cursor-not-allowed disabled:opacity-50",
        className
      )}
      {...props}
    />
  );
}
