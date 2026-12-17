import { useMemo } from "react";
import type { HeritageClass } from "@/types/heritage";

/**
 * Generated fallback artwork.
 *
 * Used when a heritage record has no photograph, or when a remote image fails
 * to load. Several motifs per heritage class keep a grid of cards from looking
 * like one repeated tile, and a category palette keeps the three classes
 * legible without ever showing a broken image or a wrong photograph.
 */

interface ArtProps {
  category: HeritageClass;
  subtype?: string;
  seed: string;
  className?: string;
}

function hash(seed: string): number {
  let h = 0;
  for (let i = 0; i < seed.length; i += 1) {
    h = (h << 5) - h + seed.charCodeAt(i);
    h |= 0;
  }
  return Math.abs(h);
}

const palettes: Record<HeritageClass, { from: string; to: string; ink: string }> = {
  tangible: { from: "#F4E6D2", to: "#DFBE9B", ink: "#7B4A2F" },
  intangible: { from: "#F8EDD3", to: "#E8CB96", ink: "#7A5A12" },
  natural: { from: "#E6EFE4", to: "#BFD4C2", ink: "#2C5346" },
};

const O = 0.9; // opacity multiplier helper

function TempleTower() {
  return (
    <g>
      <circle cx="244" cy="54" r="21" fill="currentColor" opacity={0.13 * O} />
      <path d="M120 200V98h60v102Z" fill="currentColor" opacity={0.22 * O} />
      <path d="M128 98 150 44l22 54Z" fill="currentColor" opacity={0.34 * O} />
      <path d="M139 98l11-30 11 30Z" fill="currentColor" opacity={0.5 * O} />
      <path d="M0 200v-46h42v46Zm42 0v-70h34v70Zm186 0v-58h38v58Zm38 0v-34h30v34Z" fill="currentColor" opacity={0.18 * O} />
      <path d="M120 118h60M120 140h60M120 162h60" stroke="currentColor" strokeWidth="1.2" opacity={0.26 * O} />
      <path d="M0 200h300" stroke="currentColor" strokeWidth="2.5" opacity={0.32 * O} />
    </g>
  );
}

function FortWall() {
  return (
    <g>
      <circle cx="62" cy="52" r="18" fill="currentColor" opacity={0.14 * O} />
      <path
        d="M40 200v-84h26v-14h20v14h22v-14h20v14h26v-14h20v14h26v-14h20v14h20v84Z"
        fill="currentColor"
        opacity={0.24 * O}
      />
      <path d="M96 200v-40h26v40Zm52 0v-40h26v40Z" fill="currentColor" opacity={0.42 * O} />
      <path d="M40 126h214" stroke="currentColor" strokeWidth="2" opacity={0.3 * O} />
      <path d="M0 200h300" stroke="currentColor" strokeWidth="2.5" opacity={0.32 * O} />
    </g>
  );
}

function PalaceArches() {
  return (
    <g>
      <path d="M30 200V96h240v104Z" fill="currentColor" opacity={0.16 * O} />
      <path d="M30 96 150 40l120 56Z" fill="currentColor" opacity={0.26 * O} />
      {[64, 118, 172, 226].map((x) => (
        <path
          key={x}
          d={`M${x} 200v-46a18 18 0 0 1 36 0v46Z`}
          fill="currentColor"
          opacity={0.38 * O}
        />
      ))}
      <path d="M30 96h240" stroke="currentColor" strokeWidth="2" opacity={0.3 * O} />
      <path d="M0 200h300" stroke="currentColor" strokeWidth="2.5" opacity={0.32 * O} />
    </g>
  );
}

function RuinsPillars() {
  return (
    <g>
      <circle cx="240" cy="50" r="20" fill="currentColor" opacity={0.13 * O} />
      {[64, 118, 172].map((x, index) => (
        <g key={x} opacity={0.3 * O}>
          <rect x={x} y={70 + index * 12} width="22" height={130 - index * 12} fill="currentColor" opacity={0.55} />
          <rect x={x - 6} y={62 + index * 12} width="34" height="10" fill="currentColor" opacity={0.75} />
        </g>
      ))}
      <path d="M200 128h52v72h-52Z" fill="currentColor" opacity={0.2 * O} />
      <path d="M0 200h300" stroke="currentColor" strokeWidth="2.5" opacity={0.32 * O} />
    </g>
  );
}

function Hills() {
  return (
    <g>
      <circle cx="150" cy="60" r="25" fill="currentColor" opacity={0.16 * O} />
      <path d="M0 168 58 108l38 34 44-46 56 60 44-38 60 52Z" fill="currentColor" opacity={0.22 * O} />
      <path d="M0 185l66-47 46 28 50-38 54 44 50-26 34 32v22H0Z" fill="currentColor" opacity={0.3 * O} />
    </g>
  );
}

function Coastline() {
  return (
    <g>
      <circle cx="228" cy="56" r="24" fill="currentColor" opacity={0.18 * O} />
      <path d="M0 150c40-18 70 10 110-6s70-26 110-8 50 20 80 8v66H0Z" fill="currentColor" opacity={0.2 * O} />
      <path d="M0 172c46-14 76 12 118-2s66-20 106-6 46 16 76 6v40H0Z" fill="currentColor" opacity={0.28 * O} />
      <path d="M18 136l30-34 26 24M20 136h76" stroke="currentColor" strokeWidth="4" opacity={0.3 * O} fill="none" />
    </g>
  );
}

function Wetland() {
  return (
    <g>
      <circle cx="86" cy="58" r="22" fill="currentColor" opacity={0.14 * O} />
      <path d="M0 160h300v40H0Z" fill="currentColor" opacity={0.2 * O} />
      <path d="M0 168c30 8 50-8 80 0s50-8 80 0 50-8 80 0 40-6 60-2" stroke="currentColor" strokeWidth="2.4" fill="none" opacity={0.34 * O} />
      {[150, 190, 226].map((x, i) => (
        <path
          key={x}
          d={`M${x} 152v-26l-8-8m8 8 8-8`}
          stroke="currentColor"
          strokeWidth="2.6"
          fill="none"
          opacity={(0.4 - i * 0.06) * O}
        />
      ))}
      <path d="M40 146c0-8 6-14 14-14s14 6 14 14Z" fill="currentColor" opacity={0.26 * O} />
    </g>
  );
}

function Dancer() {
  return (
    <g opacity={0.9 * O}>
      <circle cx="150" cy="50" r="13" fill="currentColor" opacity={0.45} />
      <path
        d="M150 66c-9 0-16 7-16 16v26l-17 26M150 66c9 0 16 7 16 16v26l19 24M150 146v38M133 184l-17 13M167 184l17 13"
        stroke="currentColor"
        strokeWidth="6"
        strokeLinecap="round"
        fill="none"
        opacity={0.45}
      />
      <path d="M110 110c14-10 26-14 40-14s27 6 39 16" stroke="currentColor" strokeWidth="4" strokeLinecap="round" fill="none" opacity={0.24} />
      <circle cx="150" cy="126" r="62" stroke="currentColor" strokeWidth="1.5" fill="none" opacity={0.18} />
    </g>
  );
}

function Drums() {
  return (
    <g>
      {[96, 150, 204].map((cx, index) => (
        <g key={cx} opacity={(0.34 - index * 0.06) * O}>
          <ellipse cx={cx} cy={104 - index * 10} rx="26" ry="9" fill="currentColor" />
          <path d={`M${cx - 26} ${104 - index * 10}q26 22 52 0`} fill="currentColor" opacity="0.6" />
          <path d={`M${cx - 18} ${104 - index * 10}v34M${cx + 18} ${104 - index * 10}v34`} stroke="currentColor" strokeWidth="2.5" />
        </g>
      ))}
      <path d="M40 176h220" stroke="currentColor" strokeWidth="3" opacity={0.28 * O} />
      <path d="M64 56c14 10 26 10 40 0s26-10 40 0" stroke="currentColor" strokeWidth="2.5" fill="none" opacity={0.2 * O} />
    </g>
  );
}

function CraftVessel() {
  return (
    <g>
      <path d="M112 76h76c0 26-10 34-10 54 0 26 14 30 14 46 0 14-12 24-42 24s-42-10-42-24c0-16 14-20 14-46 0-20-10-28-10-54Z" fill="currentColor" opacity={0.3 * O} />
      <ellipse cx="150" cy="76" rx="38" ry="9" fill="currentColor" opacity={0.45 * O} />
      <path d="M124 116c14 8 38 8 52 0M120 148c16 10 44 10 60 0" stroke="currentColor" strokeWidth="2.2" fill="none" opacity={0.4 * O} />
      <circle cx="232" cy="66" r="18" fill="currentColor" opacity={0.14 * O} />
      <path d="M0 200h300" stroke="currentColor" strokeWidth="2.5" opacity={0.26 * O} />
    </g>
  );
}

function pickMotif(category: HeritageClass, subtype: string, seed: string) {
  const s = subtype.toLowerCase();
  const variant = hash(seed) % 3;

  if (category === "natural") {
    if (/coast|marine|island|shore|beach|spit/.test(s)) return <Coastline />;
    if (/wetland|sanctuary|marsh|bird/.test(s)) return <Wetland />;
    return variant === 0 ? <Hills /> : variant === 1 ? <Wetland /> : <Coastline />;
  }

  if (category === "intangible") {
    if (/dance|theatre|performance/.test(s)) return <Dancer />;
    if (/music|percussion|drum/.test(s)) return <Drums />;
    if (/craft|weav|paint|bronze|textile/.test(s)) return <CraftVessel />;
    return variant === 0 ? <Dancer /> : variant === 1 ? <CraftVessel /> : <Drums />;
  }

  if (/fort/.test(s)) return <FortWall />;
  if (/palace|library/.test(s)) return <PalaceArches />;
  if (/archaeo|excavat|ruin/.test(s)) return <RuinsPillars />;
  if (/temple|monument|monastic|cave/.test(s)) return variant === 2 ? <PalaceArches /> : <TempleTower />;
  return variant === 0 ? <TempleTower /> : variant === 1 ? <FortWall /> : <PalaceArches />;
}

export function HeritageArt({ category, subtype = "", seed, className = "" }: ArtProps) {
  const { from, to, ink } = palettes[category];
  const rotate = useMemo(() => hash(seed) % 60, [seed]);
  const motif = useMemo(() => pickMotif(category, subtype, seed), [category, subtype, seed]);

  return (
    <svg
      viewBox="0 0 300 200"
      preserveAspectRatio="xMidYMid slice"
      className={className}
      role="img"
      aria-label="Decorative heritage illustration"
    >
      <defs>
        <linearGradient id={`g-${seed}`} x1="0" y1="0" x2="1" y2="1" gradientTransform={`rotate(${rotate} .5 .5)`}>
          <stop offset="0%" stopColor={from} />
          <stop offset="100%" stopColor={to} />
        </linearGradient>
        <pattern id={`p-${seed}`} width="14" height="14" patternUnits="userSpaceOnUse">
          <circle cx="1.5" cy="1.5" r="1" fill={ink} opacity="0.12" />
        </pattern>
      </defs>
      <rect width="300" height="200" fill={`url(#g-${seed})`} />
      <rect width="300" height="200" fill={`url(#p-${seed})`} />
      <g color={ink}>{motif}</g>
    </svg>
  );
}
