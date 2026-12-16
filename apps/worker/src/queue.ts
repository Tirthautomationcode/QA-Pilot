import PQueue from 'p-queue';

/** Abstraction so the in-process queue can later be swapped for BullMQ + Redis. */
export interface JobQueue {
  /** Adds a job. Resolves when the job finishes; rejects are logged by the caller. */
  enqueue(jobId: string, job: () => Promise<void>): Promise<void>;
  has(jobId: string): boolean;
  readonly size: number;
  readonly pending: number;
  onIdle(): Promise<void>;
}

export class InProcessJobQueue implements JobQueue {
  private readonly queue: PQueue;
  private readonly ids = new Set<string>();

  constructor(concurrency: number) {
    this.queue = new PQueue({ concurrency });
  }

  async enqueue(jobId: string, job: () => Promise<void>): Promise<void> {
    if (this.ids.has(jobId)) return;
    this.ids.add(jobId);
    try {
      await this.queue.add(job);
    } finally {
      this.ids.delete(jobId);
    }
  }
  has(jobId: string): boolean {
    return this.ids.has(jobId);
  }
  get size(): number {
    return this.queue.size;
  }
  get pending(): number {
    return this.queue.pending;
  }
  onIdle(): Promise<void> {
    return this.queue.onIdle();
  }
}
