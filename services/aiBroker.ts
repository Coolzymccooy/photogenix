/**
 * Central AI Broker interface (Release 1 skeleton).
 * Every AI call passes through `runAiTask` so model choice, prompt logging,
 * credit metering, Content Credentials (C2PA), and likeness checks plug in cleanly.
 */

export type AiTaskKind =
  | 'transform_image'
  | 'combine_images'
  | 'apply_watermark'
  | 'super_process'
  | 'heal_spot'
  | 'analyze_image'
  | 'raw_develop';

export interface LikenessCheckResult {
  checked: boolean;
  passed: boolean;
  similarityScore: number | null;
  reason?: string;
}

export type LikenessChecker = (ctx: {
  task: AiTaskKind;
  inputUrl?: string;
  outputUrl?: string;
}) => Promise<LikenessCheckResult>;

export interface AiTaskRequest {
  task: AiTaskKind;
  prompt: string;
  preferredModel?: string;
  estimatedCredits: number;
  inputUrl?: string;
}

export interface AiAuditRecord {
  readonly id: string;
  readonly task: AiTaskKind;
  readonly model: string;
  readonly prompt: string;
  readonly estimatedCredits: number;
  readonly durationMs: number;
  readonly timestamp: number;
  readonly status: 'ok' | 'error';
  readonly errorCode?: string;
  readonly likeness?: LikenessCheckResult;
}

export interface AiBrokerResult<T> {
  readonly data: T;
  readonly record: AiAuditRecord;
}

let auditLog: readonly AiAuditRecord[] = [];
let likenessChecker: LikenessChecker | null = null;
let sequence = 0;

function nextRecordId(): string {
  sequence += 1;
  return `ai_${Date.now()}_${sequence}`;
}

export function registerLikenessChecker(checker: LikenessChecker | null): void {
  likenessChecker = checker;
}

export function getAiAuditLog(): readonly AiAuditRecord[] {
  return auditLog;
}

export function clearAiAuditLog(): void {
  auditLog = [];
}

/**
 * Runs an AI task through the central broker, recording model, prompt,
 * estimated credit cost, latency, and optional likeness check outcome.
 */
export async function runAiTask<T>(
  request: AiTaskRequest,
  executor: () => Promise<{ data: T; model?: string; outputUrl?: string }>
): Promise<AiBrokerResult<T>> {
  const started = Date.now();
  const id = nextRecordId();

  try {
    const execResult = await executor();
    const model = execResult.model || request.preferredModel || 'server-managed';

    let likeness: LikenessCheckResult | undefined;
    if (likenessChecker && execResult.outputUrl) {
      likeness = await likenessChecker({
        task: request.task,
        inputUrl: request.inputUrl,
        outputUrl: execResult.outputUrl,
      });
    }

    const record: AiAuditRecord = Object.freeze({
      id,
      task: request.task,
      model,
      prompt: request.prompt,
      estimatedCredits: request.estimatedCredits,
      durationMs: Math.max(0, Date.now() - started),
      timestamp: started,
      status: 'ok',
      likeness,
    });
    auditLog = [...auditLog, record];
    return { data: execResult.data, record };
  } catch (err) {
    const errorCode = err instanceof Error ? err.message : 'AI_TASK_FAILED';
    const record: AiAuditRecord = Object.freeze({
      id,
      task: request.task,
      model: request.preferredModel || 'server-managed',
      prompt: request.prompt,
      estimatedCredits: 0,
      durationMs: Math.max(0, Date.now() - started),
      timestamp: started,
      status: 'error',
      errorCode,
    });
    auditLog = [...auditLog, record];
    throw err;
  }
}
