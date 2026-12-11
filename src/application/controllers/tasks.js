import { outputJSONL, transitionTask } from '../../domain/tasks.js';
import { download } from '../../services/files.js';
import { runTask } from '../task-runner.js';

export function taskActions(ctx) {
  return {
    tasks: () => ctx.navigate('tasks'),
    task: id => {
      ctx.ui.taskTab = 'result';
      ctx.ui.resultLimit = 40;
      ctx.navigate('tasks', id);
    },
    'task-tab': id => {
      ctx.ui.taskTab = id;
      ctx.render();
    },
    'more-results': () => {
      ctx.ui.resultLimit += 40;
      ctx.render();
    },
    'run-task': id => runTask(ctx, id),
    'retry-task': id => {
      if (ctx.busyTask) {
        throw new Error('已有任务执行中。');
      }
      ctx.updateTask(id, t => transitionTask(t, 'queued', ctx.now(), '按原快照重试。'));
      return runTask(ctx, id);
    },
    'confirm-clear-tasks': () => {
      ctx.commitWorkspace({
        ...ctx.data,
        tasks: ctx.data.tasks.filter(t => t.status !== 'completed')
      });
      ctx.closeModal(true);
    },
    'download-output': id => download('episodes.jsonl', outputJSONL(ctx.getTask(id)), 'application/x-ndjson'),
    'download-exclusions': id => {
      const t = ctx.getTask(id);
      outputJSONL(t);
      download('exclusions.json', JSON.stringify({
        task_id: t.id,
        version: t.output.version,
        exclusions: t.output.excluded
      }, null, 2));
    },
    'download-provenance': id => {
      const t = ctx.getTask(id);
      outputJSONL(t);
      download('provenance.json', JSON.stringify({
        task_id: t.id,
        version: t.output.version,
        dataset: t.dataset,
        config: t.config,
        created_at: t.createdAt,
        mapping: t.output.mapping,
        input: t.input.map(e => ({
          id: e.id,
          revision: e.revision,
          files: e.files,
          sourceKind: e.sourceKind
        }))
      }, null, 2));
    },
  };
}
