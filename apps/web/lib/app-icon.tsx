import { ImageResponse } from "next/og";

/** The VYBE mark as a square PNG. Maskable icons get extra padding so launchers can crop them to any shape. */
export function appIcon(size: number, { maskable = false, rounded = false } = {}) {
  const pad = maskable ? 8 : 0;
  return new ImageResponse(
    (
      <div style={{ display: "flex", width: "100%", height: "100%", background: "#C8FF3C", borderRadius: rounded ? size * 0.22 : 0 }}>
        <svg width={size} height={size} viewBox={`${-pad} ${-pad} ${40 + pad * 2} ${40 + pad * 2}`}>
          <path d="M10 12.5 17.6 28a1.6 1.6 0 0 0 2.9 0L22 25" stroke="#080915" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" fill="none" />
          <path d="M24.5 19.5 30 11.5" stroke="#080915" strokeWidth="4" strokeLinecap="round" fill="none" />
          <circle cx="30.5" cy="27.5" r="2.6" fill="#080915" />
        </svg>
      </div>
    ),
    { width: size, height: size },
  );
}
