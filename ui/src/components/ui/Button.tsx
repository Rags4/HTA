import type { ButtonHTMLAttributes, ReactNode } from "react";
import { Link } from "react-router-dom";
import { Icon, type IconName } from "@/components/ui/Icon";

type Variant = "primary" | "secondary" | "ghost" | "quiet" | "inverse";
type Size = "sm" | "md" | "lg";

const base =
  "inline-flex items-center justify-center gap-2 rounded-full font-medium transition-all duration-300 ease-heritage " +
  "disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none select-none";

const variants: Record<Variant, string> = {
  primary:
    "bg-maroon text-ivory shadow-[0_10px_26px_-12px_rgb(94_31_39/0.9)] hover:bg-terracotta-deep hover:shadow-[0_16px_34px_-14px_rgb(94_31_39/0.95)] active:translate-y-px",
  secondary:
    "border border-bronze/45 bg-ivory/70 text-maroon hover:border-bronze hover:bg-white active:translate-y-px",
  ghost: "text-maroon hover:bg-sandstone/70",
  quiet: "bg-sandstone/70 text-ink hover:bg-sandstone",
  inverse:
    "bg-ivory text-maroon shadow-[0_10px_26px_-14px_rgb(0_0_0/0.6)] hover:bg-white active:translate-y-px",
};

const sizes: Record<Size, string> = {
  sm: "h-9 px-4 text-[0.8125rem]",
  md: "h-11 px-5 text-sm",
  lg: "h-12 px-7 text-[0.9375rem]",
};

interface CommonProps {
  variant?: Variant;
  size?: Size;
  iconLeft?: IconName;
  iconRight?: IconName;
  children: ReactNode;
  className?: string;
  fullWidth?: boolean;
}

export function Button({
  variant = "primary",
  size = "md",
  iconLeft,
  iconRight,
  children,
  className = "",
  fullWidth,
  ...rest
}: CommonProps & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      className={`${base} ${variants[variant]} ${sizes[size]} ${fullWidth ? "w-full" : ""} ${className}`}
      {...rest}
    >
      {iconLeft && <Icon name={iconLeft} size={size === "sm" ? 15 : 17} />}
      {children}
      {iconRight && <Icon name={iconRight} size={size === "sm" ? 15 : 17} />}
    </button>
  );
}

export function ButtonLink({
  to,
  href,
  variant = "primary",
  size = "md",
  iconLeft,
  iconRight,
  children,
  className = "",
  fullWidth,
  ariaLabel,
}: CommonProps & { to?: string; href?: string; ariaLabel?: string }) {
  const cls = `${base} ${variants[variant]} ${sizes[size]} ${fullWidth ? "w-full" : ""} ${className}`;
  const inner = (
    <>
      {iconLeft && <Icon name={iconLeft} size={size === "sm" ? 15 : 17} />}
      {children}
      {iconRight && <Icon name={iconRight} size={size === "sm" ? 15 : 17} />}
    </>
  );

  if (to) {
    return (
      <Link to={to} className={cls} aria-label={ariaLabel}>
        {inner}
      </Link>
    );
  }
  return (
    <a href={href} className={cls} target="_blank" rel="noreferrer noopener" aria-label={ariaLabel}>
      {inner}
    </a>
  );
}
