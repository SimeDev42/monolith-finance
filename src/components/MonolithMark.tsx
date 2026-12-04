interface MonolithMarkProps {
  className?: string;
}

export function MonolithMark({ className = "size-7" }: MonolithMarkProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 32 32"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
    >
      {/* Left architectural pillar */}
      <rect
        x="4"
        y="13"
        width="6"
        height="15"
        rx="1.5"
        className="fill-foreground/75"
      />
      {/* Central chamfered monolith */}
      <path
        d="M12.5 10.2 L19.5 7.4 L19.5 26.5 C19.5 27.328 18.828 28 18 28 L14 28 C13.172 28 12.5 27.328 12.5 26.5 Z"
        className="fill-foreground"
      />
      {/* Emerald beveled apex facet */}
      <path
        d="M12.5 6.8 C12.5 6.18 12.88 5.62 13.46 5.4 L18.46 3.45 C18.98 3.25 19.5 3.63 19.5 4.18 L19.5 6.1 L12.5 8.9 Z"
        fill="var(--accent-emerald)"
      />
      {/* Right architectural pillar */}
      <rect
        x="22"
        y="10"
        width="6"
        height="18"
        rx="1.5"
        className="fill-foreground/85"
      />
    </svg>
  );
}
