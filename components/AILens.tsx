import React, { useEffect, useState } from 'react';
import { analyzeImage, ImageAnalysis } from '../services/geminiService';
import { Scan, X, Aperture, Palette, Lightbulb, Loader2 } from 'lucide-react';

interface AILensProps {
  imageUrl: string;
  isOpen: boolean;
  onClose: () => void;
}

export const AILens: React.FC<AILensProps> = ({ imageUrl, isOpen, onClose }) => {
  const [analysis, setAnalysis] = useState<ImageAnalysis | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (isOpen && imageUrl) {
      setLoading(true);
      setErrorMsg(null);
      analyzeImage(imageUrl)
        .then((data) => {
          if (!cancelled) {
            setAnalysis(data);
            setLoading(false);
          }
        })
        .catch((err) => {
          if (!cancelled) {
            setAnalysis(null);
            setErrorMsg(err instanceof Error ? err.message : 'Could not reach AI analysis service.');
            setLoading(false);
          }
        });
    } else {
      setAnalysis(null);
      setErrorMsg(null);
    }
    return () => {
      cancelled = true;
    };
  }, [isOpen, imageUrl]);

  if (!isOpen) return null;

  return (
    <div
      className="absolute top-4 right-4 z-40 w-80 bg-pane border border-line-strong rounded-md overflow-hidden"
      role="region"
      aria-label="AI lens inspection"
    >
      <div className="flex items-center justify-between px-3 py-2.5 border-b border-line bg-ground">
        <div className="flex items-center gap-2 text-pg-text">
          <Scan size={14} className="text-accent-line" />
          <span className="text-xs font-semibold">AI lens</span>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close AI lens"
          className="w-6 h-6 flex items-center justify-center rounded-sm text-pg-text-2 hover:bg-elevated hover:text-pg-text"
        >
          <X size={14} />
        </button>
      </div>

      <div className="p-3.5 min-h-[240px]">
        {loading ? (
          <div className="flex flex-col items-center justify-center h-52 gap-3">
            <Loader2 size={20} className="text-accent-line animate-spin" />
            <p className="text-xs text-pg-text-2">Inspecting lighting, focus & palette…</p>
          </div>
        ) : analysis ? (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-2.5">
              <div className="bg-sunken p-2.5 rounded-sm border border-line">
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-[11px] text-pg-text-2">Lighting</span>
                  <span className="text-xs font-mono tabular-nums text-pg-text">{analysis.lightingScore}%</span>
                </div>
                <div className="h-1 bg-ground rounded-full overflow-hidden">
                  <div className="h-full bg-accent-line" style={{ width: `${analysis.lightingScore}%` }} />
                </div>
              </div>
              <div className="bg-sunken p-2.5 rounded-sm border border-line">
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-[11px] text-pg-text-2">Focus</span>
                  <span className="text-xs font-mono tabular-nums text-pg-text">{analysis.sharpnessScore}%</span>
                </div>
                <div className="h-1 bg-ground rounded-full overflow-hidden">
                  <div className="h-full bg-ok" style={{ width: `${analysis.sharpnessScore}%` }} />
                </div>
              </div>
            </div>

            <div className="space-y-1">
              <div className="flex items-center gap-1.5 text-[11px] text-pg-text-2">
                <Aperture size={12} />
                <span>Composition</span>
              </div>
              <div className="text-xs text-pg-text border-l-2 border-accent-line pl-2">
                {analysis.composition}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5 text-[11px] text-pg-text-2">
                <Palette size={12} />
                <span>Dominant palette</span>
              </div>
              <div className="flex gap-1.5">
                {analysis.colors.map((c, i) => (
                  <div
                    key={i}
                    className="w-7 h-7 rounded-sm border border-line"
                    style={{ backgroundColor: c }}
                    title={c}
                  />
                ))}
              </div>
            </div>

            <div className="bg-sunken p-2.5 rounded-sm border border-line space-y-1">
              <div className="flex items-center gap-1.5 text-[11px] text-accent-line font-medium">
                <Lightbulb size={12} />
                <span>Critique</span>
              </div>
              <p className="text-xs text-pg-text leading-relaxed">{analysis.critique}</p>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {analysis.tags.map((tag) => (
                <span
                  key={tag}
                  className="px-2 py-0.5 bg-sunken text-[11px] text-pg-text-2 rounded-sm border border-line"
                >
                  {tag}
                </span>
              ))}
            </div>
          </div>
        ) : (
          <div className="py-10 text-center space-y-1.5">
            <p className="text-xs text-danger-text font-medium">Analysis unavailable</p>
            <p className="text-[11px] text-pg-text-3">{errorMsg || 'Check your backend connection.'}</p>
          </div>
        )}
      </div>
    </div>
  );
};
