import { useId } from "react";

/* Monograma "M" da Manuhbarbers: só o M, sem moldura, em dourado.
   Mesmo desenho do favicon (public/favicon.svg) e da imagem de compartilhamento (public/og.jpg). */
export function Monogram({ className = "h-9 w-9", title }: { className?: string; title?: string }) {
  const id = useId().replace(/:/g, "");
  return (
    <svg
      viewBox="12 12 40 40"
      className={className}
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title}
      fill="none"
    >
      <defs>
        <linearGradient
          id={`mg-${id}`}
          x1="0"
          y1="0"
          x2="64"
          y2="64"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0" stopColor="#8e6f38" />
          <stop offset="0.38" stopColor="#f0dcaa" />
          <stop offset="0.58" stopColor="#b38b47" />
          <stop offset="0.82" stopColor="#f3e2b8" />
          <stop offset="1" stopColor="#9c7a3e" />
        </linearGradient>
      </defs>
      <path
        d="M17 47V17l15 21 15-21v30"
        stroke={`url(#mg-${id})`}
        strokeWidth="4.5"
        strokeLinecap="square"
        strokeLinejoin="miter"
      />
    </svg>
  );
}

/** Monograma + nome, usado no topo do site e na central. */
export function BrandLockup({
  name,
  className = "",
  size = "h-9 w-9",
}: {
  name: string;
  className?: string;
  size?: string;
}) {
  return (
    <span className={`inline-flex min-w-0 items-center gap-3 ${className}`}>
      <Monogram className={`${size} shrink-0`} />
      <span className="min-w-0 truncate">{name}</span>
    </span>
  );
}
