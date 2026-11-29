import type { ComponentProps } from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { clsx } from "clsx";
import { twMerge } from "tailwind-merge";

const variants = cva(
  "ui-button inline-flex min-h-9 items-center justify-center gap-2 rounded-lg px-3 text-sm font-semibold disabled:pointer-events-none disabled:opacity-45",
  { variants: { variant: {
    default: "button-primary text-white",
    outline: "button-outline border border-line bg-panel text-ink hover:bg-raised",
    ghost: "text-muted hover:bg-raised hover:text-ink",
  } }, defaultVariants: { variant: "default" } },
);

export function Button({ className, variant, type = "button", ...props }:
  ComponentProps<"button"> & VariantProps<typeof variants>) {
  return <button type={type} className={twMerge(clsx(variants({ variant }), className))} {...props} />;
}
