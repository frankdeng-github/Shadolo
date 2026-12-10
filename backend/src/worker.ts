import { createBackendApp, runTrialReminderJob } from './index';
import type { WorkerEnv } from './types';

const app = createBackendApp();

export default {
  fetch(request: Request, env: WorkerEnv, ctx: ExecutionContext) {
    return app.fetch(request, env, ctx);
  },
  async scheduled(_controller: ScheduledController, env: WorkerEnv, ctx: ExecutionContext) {
    ctx.waitUntil(runTrialReminderJob(env));
  },
};
