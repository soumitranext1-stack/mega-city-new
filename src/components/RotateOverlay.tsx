import { RotateCw } from 'lucide-react';

export function RotateOverlay() {
  return (
    <div
      className="fixed inset-0 z-50 flex flex-col items-center justify-center px-8 text-center"
      style={{ backgroundColor: '#101824' }}
      role="alert"
    >
      <div className="w-16 h-16 flex items-center justify-center border border-[#CBA65C]/60 text-[#CBA65C] mb-6" style={{ borderRadius: '8px' }}>
        <RotateCw className="w-8 h-8" aria-hidden="true" />
      </div>
      <h2 className="font-display text-3xl font-bold tracking-wider uppercase text-[#F4F1EA]">
        Rotate to Landscape
      </h2>
      <p className="mt-3 max-w-xs text-sm text-[#B8C4D2] leading-relaxed">
        Mega City is designed for horizontal 16:9 gameplay with dual-thumb controls. Turn your device sideways to continue.
      </p>
    </div>
  );
}
