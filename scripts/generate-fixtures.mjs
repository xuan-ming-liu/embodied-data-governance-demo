import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
const directory = resolve('tests/fixtures/acceptance');
await mkdir(directory, {
  recursive: true
});
const manifest = {
  schemaVersion: 1,
  id: 'acceptance-fixture',
  name: '验收夹具 · 非机器人采集',
  episodes: []
};
for (let index = 1;index <= 4;index++) {
  const id = `G-00${index}`;
  manifest.episodes.push({
    id,
    taskType: '预览验收',
    robot: '测试设备',
    scene: '可解码媒体测试',
    capturedAt: '2026-12-11T00:00:00Z',
    duration: 2,
    description: index === 2?'': '测试夹具：用于验证媒体预览与治理流程，不是真实机器人记录。',
    tags: ['测试夹具'],
    files: Object.fromEntries(['front', 'wrist', 'state', 'action'].map(key => [key, {
        path: `${id}/${key}.${['front','wrist'].includes(key)?'webm':'json'}`
    }])),
    timestamps: {
      state: index === 4?[0, 1, 0.5]: [0, 1, 2],
      action: [0, 1, 2]
    },
    cameras: {
      front: {
        fps: 10,
        frames: 20
      },
      wrist: {
        fps: 10,
        frames: 20
      }
    },
    joints: [{
        t: 0,
        j1: 0,
        j2: 10
      }, {
        t: 1,
        j1: 10,
        j2: 0
      }, {
        t: 2,
        j1: 0,
        j2: 10
    }]
  });
  await mkdir(resolve(directory, id), {
    recursive: true
  });
  for (const key of ['state', 'action']) {
    await writeFile(resolve(directory, id, `${key}.json`), JSON.stringify({
      note: '测试数据；当前规则使用 manifest 中的采样，不解析此文件。'
    }));
  }
}
await writeFile(resolve(directory, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log('Metadata fixture generated. Media is generated separately by the documented FFmpeg command.');
