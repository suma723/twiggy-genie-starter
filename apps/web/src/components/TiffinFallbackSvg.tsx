"use client";

interface TiffinFallbackSvgProps {
  progress: number;
  label?: string;
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function smooth(value: number, start: number, end: number): number {
  const t = clamp01((value - start) / (end - start));
  return t * t * (3 - 2 * t);
}

/**
 * Illustrated SVG fallback for the 3-tier steel tiffin carrier.
 * Shown immediately while three.js loads and whenever WebGL is unavailable.
 */
export function TiffinFallbackSvg({ progress, label }: TiffinFallbackSvgProps) {
  const lidOpen = smooth(progress, 0.1, 0.34);
  const biryaniLift = smooth(progress, 0.32, 0.58);
  const dosaLift = smooth(progress, 0.56, 0.84);

  const lidY = -lidOpen * 74;
  const lidRotate = -lidOpen * 12;
  const tier1Y = -biryaniLift * 54;
  const tier1X = -biryaniLift * 14;
  const tier2Y = -dosaLift * 36;
  const tier2X = dosaLift * 12;
  const steamOpacity = 0.25 + clamp01(lidOpen) * 0.7;

  return (
    <div className="tiffin-fallback" role="img" aria-label={label ?? "Three-tier steel tiffin carrier opening to reveal biryani, dosa, and rasmalai"}>
      <svg viewBox="0 0 360 440" width="100%" height="100%" fill="none" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <linearGradient id="tfSteel" x1="90" y1="0" x2="270" y2="0" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#9DA6AF" />
            <stop offset="28%" stopColor="#E6EAEE" />
            <stop offset="52%" stopColor="#C9CED3" />
            <stop offset="80%" stopColor="#F4F6F8" />
            <stop offset="100%" stopColor="#8E97A0" />
          </linearGradient>
          <linearGradient id="tfSteelDark" x1="90" y1="0" x2="270" y2="0" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#6E7680" />
            <stop offset="50%" stopColor="#B8C0C8" />
            <stop offset="100%" stopColor="#5D656E" />
          </linearGradient>
          <radialGradient id="tfGround" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#0F4D2E" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#0F4D2E" stopOpacity="0" />
          </radialGradient>
        </defs>

        {/* Ground shadow */}
        <ellipse cx="180" cy="402" rx="112" ry="18" fill="url(#tfGround)" />

        {/* Steam wisps */}
        <g opacity={steamOpacity} className="tiffin-svg-steam">
          <path d="M148 168C144 146 158 134 152 110" stroke="#FFFDF7" strokeWidth="5" strokeLinecap="round" strokeOpacity="0.7" />
          <path d="M182 158C178 130 194 118 186 90" stroke="#F2B705" strokeWidth="4" strokeLinecap="round" strokeOpacity="0.45" />
          <path d="M214 166C210 142 224 132 218 108" stroke="#FFFDF7" strokeWidth="4.5" strokeLinecap="round" strokeOpacity="0.6" />
        </g>

        {/* Side vertical frame bars */}
        <rect x="86" y="138" width="10" height="252" rx="5" fill="url(#tfSteelDark)" />
        <rect x="264" y="138" width="10" height="252" rx="5" fill="url(#tfSteelDark)" />

        {/* Tier 3: Bottom — Rasmalai */}
        <g>
          <path d="M100 326H260V378C260 390 224 398 180 398C136 398 100 390 100 378V326Z" fill="url(#tfSteel)" stroke="#8E97A0" strokeWidth="1.5" />
          <ellipse cx="180" cy="326" rx="80" ry="16" fill="#B6BEC6" stroke="#8E97A0" strokeWidth="1.5" />
          <ellipse cx="180" cy="327" rx="71" ry="12.5" fill="#FBE7A2" />
          {/* Rasmalai discs */}
          <ellipse cx="152" cy="326" rx="18" ry="7.5" fill="#FFFDF7" stroke="#E5CE81" strokeWidth="1" />
          <ellipse cx="186" cy="330" rx="19" ry="7.5" fill="#FFFDF7" stroke="#E5CE81" strokeWidth="1" />
          <ellipse cx="212" cy="323" rx="16" ry="6.5" fill="#FFFDF7" stroke="#E5CE81" strokeWidth="1" />
          {/* Saffron & pistachio specks */}
          <line x1="146" y1="325" x2="154" y2="323" stroke="#C62828" strokeWidth="1.6" strokeLinecap="round" />
          <line x1="184" y1="329" x2="192" y2="327" stroke="#C62828" strokeWidth="1.6" strokeLinecap="round" />
          <circle cx="158" cy="328" r="2.2" fill="#0F4D2E" />
          <circle cx="179" cy="332" r="2.2" fill="#0F4D2E" />
          <circle cx="209" cy="322" r="2.1" fill="#0F4D2E" />
          <rect x="97" y="344" width="166" height="4" rx="2" fill="#F2B705" opacity="0.85" />
        </g>

        {/* Tier 2: Middle — Dosa & chutneys */}
        <g transform={`translate(${tier2X}, ${tier2Y})`}>
          <path d="M100 256H260V306C260 318 224 326 180 326C136 326 100 318 100 306V256Z" fill="url(#tfSteel)" stroke="#8E97A0" strokeWidth="1.5" />
          <ellipse cx="180" cy="256" rx="80" ry="16" fill="#B6BEC6" stroke="#8E97A0" strokeWidth="1.5" />
          <ellipse cx="180" cy="257" rx="71" ry="12.5" fill="#3B2B1F" />
          {/* Rolled golden dosa */}
          <path d="M118 258C124 238 220 232 238 249C226 263 136 268 118 258Z" fill="#D99426" stroke="#A66510" strokeWidth="1.5" />
          <ellipse cx="122" cy="255" rx="8" ry="6" fill="#F2B705" stroke="#A66510" strokeWidth="1" />
          {/* Chutney bowls */}
          <ellipse cx="204" cy="260" rx="14" ry="6" fill="#FFFDF7" stroke="#8E97A0" strokeWidth="1" />
          <ellipse cx="174" cy="262" rx="12" ry="5.5" fill="#2E7D32" stroke="#0F4D2E" strokeWidth="1" />
          <ellipse cx="226" cy="255" rx="10" ry="4.5" fill="#C62828" stroke="#8E1C1C" strokeWidth="1" />
        </g>

        {/* Tier 1: Top — Biryani */}
        <g transform={`translate(${tier1X}, ${tier1Y})`}>
          <path d="M100 188H260V238C260 250 224 258 180 258C136 258 100 250 100 238V188Z" fill="url(#tfSteel)" stroke="#8E97A0" strokeWidth="1.5" />
          <ellipse cx="180" cy="188" rx="80" ry="16" fill="#B6BEC6" stroke="#8E97A0" strokeWidth="1.5" />
          <ellipse cx="180" cy="189" rx="71" ry="12.5" fill="#E8C97E" />
          {/* Mounded saffron rice */}
          <path d="M114 190C122 162 238 162 246 190C228 202 132 202 114 190Z" fill="#FFF6DC" stroke="#D8A73A" strokeWidth="1.2" />
          <path d="M140 180C156 171 196 170 218 181" stroke="#F2B705" strokeWidth="5" strokeLinecap="round" strokeOpacity="0.85" />
          <path d="M132 188C152 183 184 185 204 181" stroke="#C62828" strokeWidth="3" strokeLinecap="round" strokeOpacity="0.65" />
          {/* Mint leaves */}
          <ellipse cx="168" cy="172" rx="9" ry="4" transform="rotate(-18 168 172)" fill="#0F4D2E" />
          <ellipse cx="188" cy="170" rx="8" ry="3.8" transform="rotate(20 188 170)" fill="#1B6E43" />
          <ellipse cx="152" cy="183" rx="6" ry="3" fill="#0F4D2E" />
          <rect x="97" y="206" width="166" height="4" rx="2" fill="#0F4D2E" opacity="0.85" />
        </g>

        {/* Lid & handle */}
        <g transform={`translate(0, ${lidY}) rotate(${lidRotate} 180 180)`}>
          <path d="M98 182C98 166 134 156 180 156C226 156 262 166 262 182V190C262 200 226 208 180 208C134 208 98 200 98 190V182Z" fill="url(#tfSteel)" stroke="#8E97A0" strokeWidth="1.5" />
          <ellipse cx="180" cy="174" rx="76" ry="15" fill="url(#tfSteelDark)" opacity="0.4" />
          {/* Top bail arch */}
          <path d="M114 166C114 124 246 124 246 166" stroke="url(#tfSteelDark)" strokeWidth="8" strokeLinecap="round" />
          <rect x="156" y="128" width="48" height="12" rx="6" fill="#0F4D2E" />
          <rect x="164" y="131" width="32" height="6" rx="3" fill="#F2B705" />
        </g>
      </svg>
    </div>
  );
}
