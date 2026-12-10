import { describe, it, expect, beforeEach } from 'vitest';
import {
  clearAiAuditLog,
  getAiAuditLog,
  registerLikenessChecker,
  runAiTask,
} from '../services/aiBroker';

describe('services/aiBroker.ts', () => {
  beforeEach(() => {
    clearAiAuditLog();
    registerLikenessChecker(null);
  });

  it('records model, prompt, credits, duration, and likeness result for every AI task', async () => {
    registerLikenessChecker(async () => ({
      checked: true,
      passed: true,
      similarityScore: 0.985,
    }));

    const result = await runAiTask(
      {
        task: 'transform_image',
        prompt: 'Remove exit sign',
        estimatedCredits: 1,
        inputUrl: 'blob://before',
      },
      async () => ({
        data: 'data:image/png;base64,XYZ',
        model: 'gemini-2.5-flash-image',
        outputUrl: 'data:image/png;base64,XYZ',
      })
    );

    expect(result.data).toBe('data:image/png;base64,XYZ');
    expect(result.record.status).toBe('ok');
    expect(result.record.model).toBe('gemini-2.5-flash-image');
    expect(result.record.prompt).toBe('Remove exit sign');
    expect(result.record.estimatedCredits).toBe(1);
    expect(result.record.likeness).toEqual({
      checked: true,
      passed: true,
      similarityScore: 0.985,
    });
    expect(getAiAuditLog()).toHaveLength(1);
  });

  it('logs failed AI tasks with zero charged credits and rethrows cleanly', async () => {
    await expect(
      runAiTask(
        { task: 'super_process', prompt: 'Super enhance', estimatedCredits: 1 },
        async () => {
          throw new Error('SUPER_PROCESS_FAILED');
        }
      )
    ).rejects.toThrow('SUPER_PROCESS_FAILED');

    const log = getAiAuditLog();
    expect(log).toHaveLength(1);
    expect(log[0].status).toBe('error');
    expect(log[0].estimatedCredits).toBe(0);
    expect(log[0].errorCode).toBe('SUPER_PROCESS_FAILED');
  });
});
