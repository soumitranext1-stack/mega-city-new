import { type QualityPreset } from '../game/config';

interface TitleOverlayProps {
  qualityPreset: QualityPreset;
  onStart: () => void;
  onChangeQuality: (preset: QualityPreset) => void;
}

const PRESET_OPTIONS: Array<{ id: QualityPreset; label: string }> = [
  { id: 'auto', label: 'Auto' },
  { id: 'low', label: 'Low' },
  { id: 'balanced', label: 'Balanced' },
  { id: 'high', label: 'High' },
];

export function TitleOverlay({
  qualityPreset,
  onStart,
  onChangeQuality,
}: TitleOverlayProps) {
  return (
    <div
      className="fixed inset-0 z-20 flex flex-col justify-between safe-inset pointer-events-none"
      style={{
        background:
          'linear-gradient(100deg, rgba(14,22,33,0.72) 0%, rgba(14,22,33,0.28) 42%, rgba(14,22,33,0.0) 72%)',
      }}
    >
      {/* Upper-left calm negative-space title lockup */}
      <div className="mt-6 ml-2 sm:ml-6 max-w-md pointer-events-auto">
        <svg
          viewBox="0 0 420 112"
          className="w-[270px] sm:w-[340px] lg:w-[400px] h-auto"
          role="img"
          aria-label="Mega City"
        >
          {/* Architectural skyline monogram bar */}
          <g fill="#CBA65C">
            <rect x="2" y="20" width="8" height="72" />
            <rect x="14" y="38" width="8" height="54" />
            <rect x="26" y="10" width="10" height="82" />
            <rect x="40" y="48" width="7" height="44" />
          </g>
          <line x1="58" y1="14" x2="58" y2="92" stroke="rgba(244,241,234,0.35)" strokeWidth="1.5" />
          <text
            x="72"
            y="63"
            fill="#F6F3ED"
            fontFamily="'Barlow Condensed', sans-serif"
            fontWeight="700"
            fontSize="66"
            letterSpacing="4"
          >
            MEGA CITY
          </text>
          <text
            x="74"
            y="88"
            fill="#D8CFBE"
            fontFamily="'Plus Jakarta Sans', sans-serif"
            fontWeight="500"
            fontSize="14"
            letterSpacing="3.2"
          >
            LIFE &amp; CRAFTSMAN SANDBOX
          </text>
        </svg>

        <div className="mt-6 flex flex-wrap items-center gap-3">
          <button
            type="button"
            data-start="true"
            onClick={onStart}
            className="px-7 py-3 bg-[#C9742A] hover:bg-[#D98338] active:bg-[#B86822] text-[#FBF9F5] font-semibold text-sm tracking-wide uppercase transition-colors cursor-pointer whitespace-nowrap shadow-lg"
            style={{ borderRadius: '4px' }}
          >
            Enter City
          </button>

          <div
            className="flex items-center p-1"
            style={{
              backgroundColor: 'rgba(16, 24, 36, 0.72)',
              border: '1px solid rgba(255,255,255,0.14)',
              borderRadius: '4px',
            }}
            role="group"
            aria-label="Graphics quality"
          >
            {PRESET_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => onChangeQuality(opt.id)}
                className={`px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  qualityPreset === opt.id
                    ? 'bg-[#F4F1EA] text-[#141E2B]'
                    : 'text-[#C8D1DC] hover:text-white'
                }`}
                style={{ borderRadius: '3px' }}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Bottom quiet single-line control hint */}
      <div
        className="mb-1 ml-2 sm:ml-6 self-start px-3 py-1 text-xs text-[#F2EDE2] tracking-wide"
        style={{
          background:
            'linear-gradient(90deg, rgba(14,22,33,0.68) 0%, rgba(14,22,33,0.52) 80%, rgba(14,22,33,0) 100%)',
          textShadow: '0 1px 4px rgba(0,0,0,0.75)',
          borderRadius: '3px',
        }}
      >
        WASD Move · Shift Run · Drag Look · Q/C Rotate · T Lighting · E Interact · Esc Pause
      </div>
    </div>
  );
}
