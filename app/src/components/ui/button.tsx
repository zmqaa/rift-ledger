import type { ComponentProps } from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { clsx } from "clsx";
import { twMerge } from "tailwind-merge";

const variants = cva(
  "ui-button inline-flex shrink-0 items-center justify-center gap-2 font-semibold disabled:cursor-not-allowed disabled:opacity-45",
  {
    variants: {
      variant: {
        default: "button-primary",
        outline: "button-outline border",
        ghost: "button-ghost",
      },
      size: {
        default: "min-h-11 rounded-xl px-4 text-[15px]",
        sm: "min-h-9 rounded-[10px] px-3 text-sm",
        lg: "min-h-12 rounded-xl px-5 text-base",
        icon: "size-10 rounded-[10px] p-0",
      },
    },
    defaultVariants: { variant: "default", size: "default" },
  },
);

export function Button({ className, variant, size, type = "button", ...props }:
  ComponentProps<"button"> & VariantProps<typeof variants>) {
  return <button type={type} className={twMerge(clsx(variants({ variant, size }), className))} {...props} />;
}
