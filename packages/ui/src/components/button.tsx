import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "../lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg text-sm font-medium transition-colors disabled:pointer-events-none disabled:opacity-45 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-ring",
  {
    variants: {
      variant: {
        default: "bg-white text-[#09090b] hover:bg-zinc-200",
        brand: "bg-[var(--brand,#FF5A1F)] text-[var(--brand-foreground,#ffffff)] hover:opacity-90",
        outline:
          "border border-white/15 bg-transparent text-zinc-200 hover:bg-white/[0.05] hover:text-white",
        secondary:
          "border border-white/[0.08] bg-[#141418] text-zinc-200 hover:bg-zinc-800 hover:text-white",
        ghost: "text-zinc-400 hover:bg-white/[0.05] hover:text-white",
        destructive:
          "border border-red-500/25 bg-transparent text-red-400 hover:bg-red-500/10 hover:text-red-300",
      },
      size: {
        default: "h-10 px-4 py-2",
        sm: "h-8 px-3 text-xs",
        lg: "h-11 px-5 text-sm sm:text-base",
        icon: "h-9 w-9",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

export function Button({
  className,
  variant,
  size,
  asChild = false,
  ...props
}: ButtonProps) {
  const Comp = asChild ? Slot : "button";
  return (
    <Comp
      data-slot="button"
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  );
}

export { buttonVariants };
