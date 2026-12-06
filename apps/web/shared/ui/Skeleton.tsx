import { type HTMLAttributes } from "react";
import { cn } from "@shared/lib/utils";

interface SkeletonProps extends HTMLAttributes<HTMLDivElement> {
  variant?: "text" | "circular" | "rectangular";
  width?: string | number;
  height?: string | number;
}

/**
 * Loading placeholder.
 *
 * The variant owns the corner so a skeleton never invents a fifth radius tier:
 * a text line and a circle are capsules, a block is 12px. A call site that
 * stands in for a real container passes that container's own radius
 * (`rounded-2xl` for a panel), and `cn()` lets it win over the variant default
 * instead of leaving two radius classes to fight over stylesheet order.
 */
export function Skeleton({
  variant = "text",
  width,
  height,
  className = "",
  ...props
}: SkeletonProps) {
  const variantClasses = {
    text: "h-4 w-full rounded-full",
    circular: "rounded-full",
    rectangular: "rounded-lg",
  };

  const style: React.CSSProperties = {};
  if (width !== undefined) style.width = typeof width === "number" ? `${width}px` : width;
  if (height !== undefined) style.height = typeof height === "number" ? `${height}px` : height;

  return (
    <div
      aria-hidden="true"
      className={cn("skeleton-shimmer", variantClasses[variant], className)}
      style={style}
      {...props}
    />
  );
}
