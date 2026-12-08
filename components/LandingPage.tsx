import React from 'react';
import { Button } from './ui/Button';
import { Aperture, ArrowRight, Sliders, Layers, Download, Sparkles } from 'lucide-react';

interface LandingPageProps {
  onGetStarted: () => void;
  isAuthenticated?: boolean;
  onReturnToApp?: () => void;
}

export const LandingPage: React.FC<LandingPageProps> = ({
  onGetStarted,
  isAuthenticated = false,
  onReturnToApp,
}) => {
  const handleEnter = () => {
    if (onReturnToApp) {
      onReturnToApp();
    } else {
      onGetStarted();
    }
  };

  return (
    <div className="min-h-screen bg-ground text-pg-text flex flex-col">
      <header className="h-12 px-6 border-b border-line bg-pane flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2.5">
          <Aperture size={18} className="text-accent-line" />
          <span className="text-sm font-semibold tracking-tight text-pg-text">PhotoGenix</span>
          <span className="text-[11px] font-mono text-pg-text-3">v2.6 · Rust engine</span>
        </div>
        <div className="flex items-center gap-2">
          {!isAuthenticated && (
            <Button variant="ghost" size="sm" onClick={onGetStarted}>
              Sign in
            </Button>
          )}
          <Button variant="primary" size="sm" onClick={handleEnter}>
            Open studio
          </Button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center p-8">
        <div className="w-full max-w-4xl space-y-8">
          <div className="space-y-3 max-w-2xl">
            <span className="text-[11px] font-mono text-accent-line">
              16-bit linear · Non-destructive · Local-first
            </span>
            <h1 className="text-3xl font-semibold tracking-tight text-pg-text leading-tight">
              Colour-accurate RAW development and local studio finishing.
            </h1>
            <p className="text-sm text-pg-text-2 leading-relaxed">
              Edit in a neutral darkroom built on a shared Rust and WebAssembly 16-bit linear colour engine.
              Every slider change is non-destructive, deterministic, and runs locally at zero credit cost.
            </p>
            <div className="pt-2 flex items-center gap-3">
              <Button variant="primary" size="md" onClick={handleEnter} icon={<ArrowRight size={15} />}>
                Open studio
              </Button>
              {!isAuthenticated && (
                <Button variant="secondary" size="md" onClick={onGetStarted}>
                  Sign in for cloud AI tools
                </Button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            {[
              {
                icon: Sliders,
                title: '16-bit Develop',
                desc: 'Exposure, HDR, white balance, colour, detail, and geometry in linear light.',
              },
              {
                icon: Layers,
                title: 'Variants & recipes',
                desc: 'Compare versions side by side, copy adjustments across shoots, undo freely.',
              },
              {
                icon: Sparkles,
                title: 'Prompt edit & AI',
                desc: 'Translate natural-language requests into checkable sliders, plus cloud AI tools.',
              },
              {
                icon: Download,
                title: 'Export recipes',
                desc: 'Batch-export full-resolution JPEG and 16-bit TIFF with filename tokens.',
              },
            ].map((card) => (
              <div key={card.title} className="p-4 bg-pane border border-line rounded-md space-y-2">
                <card.icon size={16} className="text-accent-line" />
                <h2 className="text-xs font-semibold text-pg-text">{card.title}</h2>
                <p className="text-xs text-pg-text-3 leading-relaxed">{card.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </main>
    </div>
  );
};
