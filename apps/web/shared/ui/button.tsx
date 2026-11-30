import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";
import { cn } from "@shared/lib/utils";

const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-2 rounded-lg text-subheadline font-medium whitespace-nowrap transition-[color,background-color,border-color,transform] duration-150 ease-default active:duration-75 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 active:scale-[0.985] disabled:pointer-events-none aria-invalid:border-error aria-invalid:ring-error/20 motion-reduce:active:scale-100 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default:
          "bg-primary text-on-primary shadow-[var(--shadow-card)] hover:bg-primary-active active:bg-primary-active disabled:bg-surface-active disabled:text-text-muted disabled:shadow-none",
        destructive:
          "border border-error/40 bg-surface-overlay text-error hover:bg-surface-active focus-visible:ring-error/30 disabled:border-border-subtle disabled:bg-surface-subtle disabled:text-text-muted",
        outline:
          "border border-border-default bg-transparent text-text-primary hover:bg-surface-overlay disabled:border-border-subtle disabled:text-text-muted",
        secondary:
          "border border-border-subtle bg-surface-overlay text-text-primary hover:bg-surface-active disabled:border-border-subtle disabled:bg-surface-subtle disabled:text-text-muted",
        dark:
          "border border-border-dark bg-surface-dark-elevated text-on-dark hover:bg-surface-dark-soft disabled:border-border-dark disabled:text-on-dark-soft",
        ghost:
          "bg-transparent text-text-secondary hover:bg-surface-overlay hover:text-text-primary disabled:text-text-muted",
        link:
          "bg-transparent text-accent-strong underline decoration-border-default underline-offset-4 hover:text-text-primary disabled:text-text-muted",
      },
      size: {
        default: "min-h-11 min-w-11 px-4 py-2 has-[>svg]:px-3.5 lg:min-h-10 lg:min-w-10",
        xs: "min-h-11 min-w-11 gap-1 px-2.5 text-caption1 lg:min-h-10 lg:min-w-10 [&_svg:not([class*='size-'])]:size-3.5",
        sm: "min-h-11 min-w-11 gap-1.5 px-3 text-subheadline lg:min-h-10 lg:min-w-10",
        lg: "min-h-11 min-w-11 px-5 text-callout font-semibold",
        icon: "size-11 min-h-11 min-w-11 p-0 lg:size-10 lg:min-h-10 lg:min-w-10",
        "icon-xs": "size-11 min-h-11 min-w-11 p-0 lg:size-10 lg:min-h-10 lg:min-w-10 [&_svg:not([class*='size-'])]:size-3.5",
        "icon-sm": "size-11 min-h-11 min-w-11 p-0 lg:size-10 lg:min-h-10 lg:min-w-10",
        "icon-lg": "size-11 min-h-11 min-w-11 p-0",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

function Button({
  className,
  variant = "default",
  size = "default",
  asChild = false,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean;
  }) {
  const Comp = asChild ? Slot.Root : "button";

  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  );
}

export { Button, buttonVariants };
