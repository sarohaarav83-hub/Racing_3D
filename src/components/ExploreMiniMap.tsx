import type { ExploreMapSnapshot, MapPreset } from '../game/types';

interface ExploreMiniMapProps {
  snapshot: ExploreMapSnapshot;
  mapPreset: MapPreset;
}

/** Lightweight SVG circular compass mini-map for Open-World Explore mode */
export function ExploreMiniMap({ snapshot, mapPreset }: ExploreMiniMapProps) {
  const size = 128;
  const center = size / 2;
  const scale = (center - 10) / snapshot.mapRadius;

  const toMapX = (wx: number) => center + wx * scale;
  const toMapY = (wz: number) => center + wz * scale;

  const px = Math.max(8, Math.min(size - 8, toMapX(snapshot.playerX)));
  const py = Math.max(8, Math.min(size - 8, toMapY(snapshot.playerZ)));
  // heading 0 = North (-Z = up on radar), positive heading turns left (CCW around +Y)
  const deg = (-snapshot.heading * 180) / Math.PI;

  const isJapan = mapPreset === 'japan';

  return (
    <div
      className="pointer-events-none relative h-28 w-28 overflow-hidden rounded-full border-2 border-white/25 bg-[#091018]/86 shadow-xl sm:h-32 sm:w-32"
      aria-label="मैप रडार"
    >
      <svg viewBox={`0 0 ${size} ${size}`} className="h-full w-full">
        {/* Terrain base tint */}
        <circle
          cx={center}
          cy={center}
          r={center - 1}
          fill={isJapan ? '#183226' : '#26384d'}
        />

        {/* Mirror / Glacier Lake */}
        <circle
          cx={toMapX(-50)}
          cy={toMapY(-30)}
          r={22 * scale}
          fill={isJapan ? '#1d6fa5' : '#93c5fd'}
          opacity={0.9}
        />

        {/* East Drift Pad */}
        <circle
          cx={toMapX(118)}
          cy={toMapY(22)}
          r={19 * scale}
          fill="#374151"
        />

        {/* Cross Boulevards */}
        <line
          x1={toMapX(0)}
          y1={toMapY(-145)}
          x2={toMapX(0)}
          y2={toMapY(140)}
          stroke="#475569"
          strokeWidth={5.5}
          strokeLinecap="round"
        />
        <line
          x1={toMapX(-138)}
          y1={toMapY(0)}
          x2={toMapX(138)}
          y2={toMapY(0)}
          stroke="#475569"
          strokeWidth={5.5}
          strokeLinecap="round"
        />

        {/* Ring Road */}
        <circle
          cx={center}
          cy={center}
          r={96 * scale}
          fill="none"
          stroke="#64748b"
          strokeWidth={5.5}
        />

        {/* Central Plaza */}
        <circle cx={center} cy={center} r={20 * scale} fill="#6b7280" />

        {/* Landmark Checkpoint Pins */}
        {snapshot.landmarks.map((pin) => (
          <circle
            key={pin.id}
            cx={toMapX(pin.x)}
            cy={toMapY(pin.z)}
            r={pin.discovered ? 2.6 : 3.8}
            fill={pin.discovered ? '#10b981' : isJapan ? '#f472b6' : '#38bdf8'}
            stroke="#0f172a"
            strokeWidth={1}
          />
        ))}

        {/* Patrolling AI Traffic Cars */}
        {snapshot.aiCars.map((c, idx) => (
          <circle
            key={idx}
            cx={toMapX(c.x)}
            cy={toMapY(c.z)}
            r={2.4}
            fill="#cbd5e1"
          />
        ))}

        {/* Player Directional Arrow */}
        <g transform={`translate(${px}, ${py}) rotate(${deg})`}>
          <polygon
            points="0,-7 4.6,5.5 0,2.8 -4.6,5.5"
            fill="#facc15"
            stroke="#0f172a"
            strokeWidth={1.1}
          />
        </g>

        {/* North Marker */}
        <text
          x={center}
          y={11}
          textAnchor="middle"
          fill="#f8fafc"
          fontSize="9"
          fontWeight="800"
          className="font-racing"
        >
          N
        </text>
      </svg>
    </div>
  );
}
