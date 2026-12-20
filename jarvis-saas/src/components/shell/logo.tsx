import { cn } from "@/lib/utils";

/**
 * Jarvis's mark: a miniature of the orb (a rim-lit pink sphere with orbit
 * rings on a dark disc). The same artwork is the favicon (app/icon.svg).
 */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true" className={cn("size-7 shrink-0", className)}>
      <defs>
      <radialGradient id="jv-logo-bg" cx="50%" cy="50%" r="50%">
      <stop offset="0" stopColor="#2a1520"/>
      <stop offset="0.62" stopColor="#161214"/>
      <stop offset="1" stopColor="#0e0e0f"/>
      </radialGradient>
      <radialGradient id="jv-logo-halo" cx="50%" cy="50%" r="50%">
      <stop offset="0.35" stopColor="#ee5c9c" stopOpacity="0.55"/>
      <stop offset="1" stopColor="#ee5c9c" stopOpacity="0"/>
      </radialGradient>
      <radialGradient id="jv-logo-sphere" cx="46%" cy="44%" r="52%">
      <stop offset="0" stopColor="#2b0a1c"/>
      <stop offset="0.5" stopColor="#3d0f29"/>
      <stop offset="0.74" stopColor="#8d2a62"/>
      <stop offset="0.9" stopColor="#ef6aa9"/>
      <stop offset="1" stopColor="#ffc2dd"/>
      </radialGradient>
      <clipPath id="jv-logo-clip"><circle cx="32" cy="32" r="13"/></clipPath>
      </defs>
      <circle cx="32" cy="32" r="32" fill="url(#jv-logo-bg)"/>
      <circle cx="32" cy="32" r="31.5" fill="none" stroke="#ffffff" strokeOpacity="0.14" strokeWidth="1"/>
      <g fill="#ffffff">
      <circle cx="12" cy="20" r="0.7" opacity="0.45"/>
      <circle cx="50" cy="14" r="0.6" opacity="0.35"/>
      <circle cx="54" cy="40" r="0.7" opacity="0.4"/>
      <circle cx="17" cy="47" r="0.6" opacity="0.35"/>
      <circle cx="40" cy="55" r="0.6" opacity="0.3"/>
      <circle cx="24" cy="9" r="0.5" opacity="0.3"/>
      </g>
      <circle cx="32" cy="32" r="24" fill="url(#jv-logo-halo)"/>
      <circle cx="32" cy="32" r="13" fill="url(#jv-logo-sphere)"/>
      <g clipPath="url(#jv-logo-clip)" fill="none" stroke="#d24a8d" strokeOpacity="0.55" strokeWidth="0.8" strokeLinecap="round">
      <path d="M22 27c3-2 5 1 8-1s4-4 7-2 4 1 6 0"/>
      <path d="M21 34c2 1 4-2 7-1s3 3 6 2 5-3 9-1"/>
      <path d="M25 40c2-1 4 1 6 0s3-3 6-2"/>
      <path d="M27 21c1 3 4 3 5 6"/>
      </g>
      <g fill="none" stroke="#f5aecd" strokeWidth="1.25" strokeOpacity="0.85">
      <ellipse cx="32" cy="32" rx="24" ry="8.5" transform="rotate(-24 32 32)"/>
      <ellipse cx="32" cy="32" rx="21" ry="6.5" transform="rotate(38 32 32)"/>
      </g>
      <ellipse cx="32" cy="32" rx="27" ry="1.6" transform="rotate(-52 32 32)" fill="none" stroke="#fbd0e3" strokeOpacity="0.75" strokeWidth="0.9"/>
    </svg>
  );
}

export function Logo({ name = "Jarvis", className }: { name?: string; className?: string }) {
  return (
    <span className={cn("flex items-center gap-2.5", className)}>
      <LogoMark />
      <span className="text-[15px] font-semibold tracking-tight">{name}</span>
    </span>
  );
}
