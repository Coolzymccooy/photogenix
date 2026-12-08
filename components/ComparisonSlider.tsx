
import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { GripVertical, Maximize2, Minimize2, Binary, Crosshair, AlertCircle, RefreshCw, Cpu, Loader2, ZoomIn, ZoomOut, RotateCcw, Search } from 'lucide-react';
import { StorageService } from '../services/storageService';

interface ComparisonSliderProps {
  itemId: string;
  beforeImage: string;
  afterImage: string;
  isProcessing?: boolean;
  processingMessage?: string;
  isCoordinateMode?: boolean;
  onCoordinateSelect?: (x: number, y: number) => void;
  spotRadius?: number;
  onRefresh?: () => void;
  showGrid?: boolean;
}

export const ComparisonSlider: React.FC<ComparisonSliderProps> = React.memo(({
  itemId,
  beforeImage,
  afterImage,
  isProcessing = false,
  processingMessage = "Processing…",
  isCoordinateMode = false,
  onCoordinateSelect,
  spotRadius = 15,
  onRefresh,
  showGrid = false,
}) => {
  const [sliderPosition, setSliderPosition] = useState(50);
  const [isExpanded, setIsExpanded] = useState(false);
  const [zoom, setZoom] = useState(1);
  
  const [internalBefore, setInternalBefore] = useState(beforeImage);
  const [internalAfter, setInternalAfter] = useState(afterImage);
  
  const [beforeLoaded, setBeforeLoaded] = useState(false);
  const [afterLoaded, setAfterLoaded] = useState(false);
  const [isHealing, setIsHealing] = useState(false);
  const [computedAspectRatio, setComputedAspectRatio] = useState<string | null>(null);
  
  const [mousePos, setMousePos] = useState({ x: 0, y: 0 });
  const [isHovering, setIsHovering] = useState(false);
  
  const containerRef = useRef<HTMLDivElement>(null);
  const isDragging = useRef(false);
  const prevItemIdRef = useRef(itemId);

  useEffect(() => {
    const itemChanged = prevItemIdRef.current !== itemId;
    prevItemIdRef.current = itemId;

    if (internalBefore !== beforeImage) {
      setInternalBefore(beforeImage);
      setBeforeLoaded(false);
    }
    if (internalAfter !== afterImage) {
      setInternalAfter(afterImage);
      if (itemChanged) {
        setAfterLoaded(false);
        setComputedAspectRatio(null);
      }
    }
  }, [itemId, beforeImage, afterImage, internalBefore, internalAfter]);

  const handleAfterLoad = (e: React.SyntheticEvent<HTMLImageElement>) => {
    const img = e.currentTarget;
    setComputedAspectRatio(`${img.naturalWidth} / ${img.naturalHeight}`);
    setAfterLoaded(true);
  };

  const handleImageError = async (type: 'orig' | 'proc') => {
    if (isProcessing || isHealing) return;
    if (type === 'orig' && !internalBefore) return;
    if (type === 'proc' && !internalAfter) return;
    setIsHealing(true);
    try {
      const rescued = await StorageService.rescueUrl(itemId, type);
      if (rescued) {
        if (type === 'orig') setInternalBefore(rescued);
        else setInternalAfter(rescued);
      }
    } finally {
      setIsHealing(false);
    }
  };

  const handleMove = useCallback((clientX: number) => {
    if (containerRef.current) {
      const rect = containerRef.current.getBoundingClientRect();
      const x = Math.max(0, Math.min(clientX - rect.left, rect.width));
      setSliderPosition((x / rect.width) * 100);
    }
  }, []);

  const handleGlobalMouseMove = useCallback((e: MouseEvent) => {
    if (isDragging.current) {
      handleMove(e.clientX);
    }
    if (containerRef.current) {
      const rect = containerRef.current.getBoundingClientRect();
      setMousePos({ x: e.clientX - rect.left, y: e.clientY - rect.top });
    }
  }, [isDragging, handleMove]);

  useEffect(() => {
    const handleMouseUp = () => (isDragging.current = false);
    window.addEventListener('mouseup', handleMouseUp);
    window.addEventListener('mousemove', handleGlobalMouseMove);
    return () => {
      window.removeEventListener('mouseup', handleMouseUp);
      window.removeEventListener('mousemove', handleGlobalMouseMove);
    };
  }, [handleGlobalMouseMove]);

  const changeZoom = (delta: number) => {
    setZoom(prev => Math.min(3, Math.max(0.5, prev + delta)));
  };

  const handleManualClick = (e: React.MouseEvent) => {
    if (!isCoordinateMode || isProcessing || !onCoordinateSelect || !containerRef.current) return;
    
    const rect = containerRef.current.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * 100;
    const y = ((e.clientY - rect.top) / rect.height) * 100;
    
    if (x >= 0 && x <= 100 && y >= 0 && y <= 100) {
        onCoordinateSelect(x, y);
    }
  };

  return (
    <div className={isExpanded ? "fixed inset-0 z-[100] bg-base flex flex-col items-center justify-center p-8" : "relative w-full h-full flex items-center justify-center overflow-hidden p-6"}>
      <div 
        ref={containerRef}
        className={`relative max-w-full max-h-full select-none overflow-hidden rounded-sm group transform-gpu bg-ground border border-line ${isCoordinateMode ? 'cursor-none border-accent-line' : 'cursor-default'}`}
        style={{ 
          aspectRatio: computedAspectRatio || 'auto',
          width: computedAspectRatio ? 'auto' : '100%',
          height: computedAspectRatio ? 'auto' : '100%',
          contain: 'paint layout',
          backfaceVisibility: 'hidden',
          WebkitBackfaceVisibility: 'hidden',
          transform: `translateZ(0) scale(${zoom})`,
          transition: isDragging.current ? 'none' : 'transform 0.2s ease-out'
        }}
        onMouseEnter={() => setIsHovering(true)}
        onMouseLeave={() => setIsHovering(false)}
        onMouseDown={(e) => {
          if (isCoordinateMode) {
             handleManualClick(e);
             return;
          }
          if (!(e.target as HTMLElement).closest('button')) {
             isDragging.current = true;
             handleMove(e.clientX);
          }
        }}
      >
        {internalAfter ? (
          <img 
            src={internalAfter} 
            onLoad={handleAfterLoad}
            onError={() => handleImageError('proc')}
            alt="" 
            className="w-full h-full object-contain pointer-events-none block"
            style={{ 
              opacity: afterLoaded ? 1 : 0, 
              transition: 'opacity 0.2s ease',
              transform: 'translateZ(0)',
              imageRendering: '-webkit-optimize-contrast'
            }} 
          />
        ) : (
          <div className="w-full h-full bg-ground" />
        )}
        
        <div 
          className="absolute top-0 left-0 h-full overflow-hidden border-r border-white/20 z-10 pointer-events-none" 
          style={{ 
            width: `${sliderPosition}%`, 
            opacity: beforeLoaded ? 1 : 0, 
            transition: 'opacity 0.2s ease',
            transform: 'translateZ(0)'
          }}
        >
          {internalBefore && (
            <img 
              src={internalBefore} 
              onLoad={() => setBeforeLoaded(true)}
              onError={() => handleImageError('orig')}
              alt="" 
              className="absolute top-0 left-0 max-w-none h-full object-contain" 
              style={{ 
                width: containerRef.current?.clientWidth || '100vw',
                height: '100%',
                transform: 'translateZ(0)',
                imageRendering: '-webkit-optimize-contrast'
              }} 
            />
          )}
        </div>

        <div 
          className="absolute top-0 bottom-0 w-px bg-white/40 z-20" 
          style={{ left: `${sliderPosition}%`, transform: 'translateZ(0)' }}
        >
          <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-8 h-8 bg-ground text-pg-text rounded-full border border-line-strong flex items-center justify-center cursor-col-resize z-30">
              <GripVertical size={15} />
          </div>
        </div>

        {isCoordinateMode && isHovering && !isProcessing && (
          <div 
            className="absolute z-[70] pointer-events-none flex items-center justify-center"
            style={{ left: mousePos.x, top: mousePos.y, transform: 'translate(-50%, -50%) translateZ(0)' }}
          >
             <div className="relative">
                <div
                  className="absolute border border-accent-line bg-accent-tint/30 rounded-full"
                  style={{ width: spotRadius * 2, height: spotRadius * 2, left: -spotRadius, top: -spotRadius }}
                ></div>
                <div className="absolute w-2 h-2 border border-white/40 rounded-full"></div>
                <Crosshair size={20} className="text-accent-line relative z-10" />
                <div className="absolute top-full left-1/2 -translate-x-1/2 mt-2 bg-ground border border-accent-line px-2 py-0.5 rounded-sm">
                   <span className="text-[11px] font-medium text-pg-text whitespace-nowrap">Click to heal</span>
                </div>
             </div>
          </div>
        )}

        <div className="absolute bottom-3 left-3 bg-ground/90 text-pg-text text-[11px] font-medium px-2.5 py-1 rounded-sm border border-line z-30">
          Original
        </div>
        <div className="absolute bottom-3 right-3 bg-ground/90 text-pg-text text-[11px] font-medium px-2.5 py-1 rounded-sm border border-accent-line z-30">
          Edited
        </div>

        {showGrid && (
          <div className="absolute inset-0 pointer-events-none z-20" aria-hidden="true">
            <div className="absolute top-1/3 inset-x-0 h-px bg-white/30" />
            <div className="absolute top-2/3 inset-x-0 h-px bg-white/30" />
            <div className="absolute left-1/3 inset-y-0 w-px bg-white/30" />
            <div className="absolute left-2/3 inset-y-0 w-px bg-white/30" />
          </div>
        )}
      </div>

      <div className="absolute top-4 right-4 z-50 flex flex-col gap-2">
        <div className="flex bg-pane border border-line rounded-sm overflow-hidden p-1">
          <button
            type="button"
            onClick={() => setIsExpanded(!isExpanded)}
            className="w-7 h-7 flex items-center justify-center text-pg-text-2 hover:text-pg-text transition-colors"
            aria-label={isExpanded ? "Exit full screen" : "Expand view"}
          >
            {isExpanded ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
          </button>
        </div>

        <div className="flex flex-col bg-pane border border-line rounded-sm overflow-hidden p-1 gap-1">
          <button
            type="button"
            onClick={() => changeZoom(0.25)}
            className="w-7 h-7 flex items-center justify-center text-pg-text-2 hover:text-pg-text transition-colors border-b border-line"
            aria-label="Zoom in"
          >
            <ZoomIn size={15} />
          </button>
          <div className="py-1 text-[11px] font-mono tabular-nums text-pg-text text-center font-medium">
            {Math.round(zoom * 100)}%
          </div>
          <button
            type="button"
            onClick={() => changeZoom(-0.25)}
            className="w-7 h-7 flex items-center justify-center text-pg-text-2 hover:text-pg-text transition-colors border-t border-line"
            aria-label="Zoom out"
          >
            <ZoomOut size={15} />
          </button>
          <button
            type="button"
            onClick={() => setZoom(1)}
            className="w-7 h-7 flex items-center justify-center text-pg-text-3 hover:text-accent-line transition-colors border-t border-line"
            aria-label="Reset zoom"
          >
            <RotateCcw size={13} />
          </button>
        </div>
      </div>

      {isProcessing && (
        <div className="absolute inset-0 z-[80] flex flex-col items-center justify-center bg-ground/85">
            <div className="relative w-56 h-1 bg-sunken rounded-full overflow-hidden mb-4">
                <div className="absolute top-0 left-0 h-full bg-accent-line animate-progressBar w-1/2"></div>
            </div>
            <div className="flex items-center gap-2">
                <Binary size={15} className="text-accent-line" />
                <span className="text-pg-text text-xs font-medium">{processingMessage}</span>
            </div>
        </div>
      )}

      {isHealing && (
          <div className="absolute inset-0 z-[85] flex flex-col items-center justify-center bg-ground/75">
              <Loader2 size={20} className="text-accent-line animate-spin mb-2" />
              <span className="text-pg-text text-xs">Restoring image…</span>
          </div>
      )}

      <style>{`
        @keyframes progressBar {
          0% { transform: translateX(-100%); }
          100% { transform: translateX(200%); }
        }
        .animate-progressBar {
          animation: progressBar 1.5s linear infinite;
        }
      `}</style>
    </div>
  );
});
