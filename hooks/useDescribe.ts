/**
 * Describes photos for plain-language search, two at a time, only when the user presses Describe. Stops on the first
 * failure (usually a missing key or no quota) and says so; photos already described are never sent again.
 */
import React, { useCallback, useRef, useState } from 'react';
import type { ProjectItem } from '../types';
import type { DescribeState } from '../components/studio/r3Bodies';
import { describePhoto } from '../services/review/describe';

const CONCURRENCY = 2;

const describable = (i: ProjectItem) => i.mediaType === 'image' && Boolean(i.processedUrl || i.originalUrl);

export function useDescribe(scope: readonly ProjectItem[], setItems: React.Dispatch<React.SetStateAction<ProjectItem[]>>): DescribeState {
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const stopRef = useRef(false);
  const photos = scope.filter(describable);

  const start = useCallback(() => {
    const queue = photos.filter((i) => !i.aiDescription);
    if (queue.length === 0) return;
    stopRef.current = false;
    setError(null);
    setRunning(true);
    let next = 0;
    const worker = async (): Promise<void> => {
      while (!stopRef.current && next < queue.length) {
        const item = queue[next];
        next += 1;
        try {
          const d = await describePhoto(item.processedUrl || item.originalUrl);
          setItems((prev) => prev.map((p) => (p.id === item.id ? { ...p, aiDescription: d } : p)));
        } catch (err) {
          stopRef.current = true;
          const message = err instanceof Error ? err.message : String(err);
          console.warn('[photogenix-describe] failed on', item.fileName, message);
          setError(message);
        }
      }
    };
    void Promise.all(Array.from({ length: Math.min(CONCURRENCY, queue.length) }, worker)).finally(() => setRunning(false));
  }, [photos, setItems]);

  const stop = useCallback(() => {
    stopRef.current = true;
  }, []);

  return { total: photos.length, described: photos.filter((i) => i.aiDescription).length, running, error, start, stop };
}
