import { planOutput, buildOutput, transitionTask } from '../domain/tasks.js';
/** Browser execution, not a background queue. A workspace writer lock serializes commits. */
export async function runTask(ctx, id) {
  ctx.assertWritable();
  if (ctx.busyTask) {
    throw new Error('已有任务执行中，请等待完成。');
  }
  ctx.busyTask = id;
  try {
    ctx.updateTask(id, t => transitionTask(t, 'running', ctx.now(), '开始本地清单处理。'));
    ctx.render();
    const steps = [
      () => `输入校验：已冻结 ${ctx.getTask(id).input.length} 条轨迹。`,
      () => {
        const plan = planOutput(ctx.getTask(id).input);
        return `筛选完成：保留 ${plan.kept.length} 条，排除 ${plan.excluded.length} 条。`;
      },
      () => {
        const out = buildOutput(ctx.getTask(id));
        return `字段映射已完成：${out.episodes.length} 条。`;
      },
    ];
    for (const [index, execute] of steps.entries()) {
      await new Promise(resolve => setTimeout(resolve, 0));
      const message = execute();
      ctx.updateTask(id, t => ({
        ...t,
        step: index + 1,
        logs: [...t.logs, {
            at: ctx.now(),
            message
        }]
      }));
      ctx.render();
    }
    const output = buildOutput(ctx.getTask(id));
    // Publish output and completed state in one storage write: no partial successful artifact.
    ctx.updateTask(id, t => ({
      ...transitionTask(t, 'completed', ctx.now(), '产出已保存，可以下载。'),
      step: 4,
      output
    }));
    ctx.notify('处理完成。结果、排除原因和来源记录已保存。');
  } catch (error) {
    if (ctx.getTask(id).status === 'running') {
      try {
        ctx.updateTask(id, t => ({
          ...transitionTask(t, 'failed', ctx.now(), error.message),
          error: error.message,
          output: null
        }));
      } catch {
        ctx.storageError = '任务状态无法保存。请导出备份并刷新，重新获取写入权限后恢复。';
      }
    }
    ctx.notify(error.message, true);
  } finally {
    ctx.busyTask = null;
    ctx.render();
  }
}
