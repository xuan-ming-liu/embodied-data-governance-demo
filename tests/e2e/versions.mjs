import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, cp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const base = process.env.E2E_BASE_URL || 'http://127.0.0.1:8000/';
const browser = await chromium.launch({ headless: true, ...(process.env.E2E_BROWSER_PATH ? { executablePath: process.env.E2E_BROWSER_PATH } : {}) });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true });
const page = await context.newPage(), errors = [], root = await mkdtemp(join(tmpdir(), 'edg-version-e2e-'));
const button = name => page.getByRole('button', { name, exact: true });
page.setDefaultTimeout(10000);
page.on('pageerror', error => errors.push(error.message));
async function nav(name) {
  await page.getByRole('link', { name, exact: true }).click();
  await page.getByRole('heading', { name, exact: true }).waitFor();
}
async function download(name) {
  const pending = page.waitForEvent('download'); await button(name).click();
  return (await pending).path();
}
try {
  await page.goto(base + '#/user');
  await page.getByLabel('显示名称', { exact: true }).fill('版本验收用户');
  await page.getByLabel('所属团队', { exact: true }).fill('测试团队');
  await button('保存资料').click();
  await page.reload();
  assert.equal(await page.getByLabel('显示名称', { exact: true }).inputValue(), '版本验收用户');
  await nav('数据目录');
  await page.locator('select[name="robot"]').selectOption('UR5e');
  await button('查询').click();
  await button('保存当前版本').click();
  await page.getByRole('status').filter({ hasText: '已保存 v1' }).waitFor();
  await nav('任务中心');
  await button('v1').click();
  await page.getByText('16 条轨迹', { exact: true }).waitFor();
  const first = JSON.parse(await readFile(await download('仅下载版本清单'), 'utf8'));
  assert.equal(first.episodes.length, 16);
  assert.equal(first.episodes[0].description, '抓取工作台上的红色方块，放入右侧料盒。');
  await nav('数据目录'); await button('EP-101').click(); await button('编辑').click();
  await page.getByRole('textbox', { name: '任务说明', exact: true }).fill('后续修改，恢复前必须保留');
  await page.getByRole('textbox', { name: '修改依据', exact: true }).fill('独立版本回归');
  await button('保存修改').click();
  await nav('任务中心');
  await button('恢复为当前数据').click(); await button('保存当前状态并恢复').click();
  await page.getByRole('status').filter({ hasText: '已恢复历史元数据' }).waitFor();
  await button('v2').click();
  await page.getByRole('row').filter({ hasText: 'EP-101' }).filter({ hasText: '后续修改，恢复前必须保留' }).waitFor();
  await nav('数据目录'); await button('EP-101').click();
  await page.getByText('抓取工作台上的红色方块，放入右侧料盒。', { exact: true }).waitFor();
  await nav('用户中心');
  await page.screenshot({ path: 'test-results/user-center.png', fullPage: true });

  const fixture = join(root, 'complete'); await mkdir(fixture);
  const manifest = JSON.parse(await readFile('tests/fixtures/acceptance/manifest.json', 'utf8'));
  manifest.id = 'version-package-fixture'; manifest.name = '版本下载验收';
  manifest.episodes = manifest.episodes.filter(e => e.id === 'G-001');
  await cp('tests/fixtures/acceptance/G-001', join(fixture, 'G-001'), { recursive: true });
  await writeFile(join(fixture, 'manifest.json'), JSON.stringify(manifest));
  await nav('数据集'); await button('登记数据集').click();
  let chooser = page.waitForEvent('filechooser'); await page.getByRole('button', { name: /^选择本地目录/ }).click(); await (await chooser).setFiles(fixture);
  await button('确认导入并检查').click();
  await page.getByRole('heading', { name: '数据目录', exact: true }).waitFor();
  await button('保存当前版本').click();
  await page.getByRole('status').filter({ hasText: '已保存 v1' }).waitFor();
  await nav('任务中心'); await button('v1').click();
  const zip = await download('下载数据集 ZIP');
  const script = `import sys,zipfile,json,pathlib
z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None
m=json.loads(z.read('manifest.json')); v=json.loads(z.read('version.json'))
assert len(m['episodes'])==1 and m['episodes'][0]['id']=='G-001'
assert v['sourceDatasetId']=='version-package-fixture' and v['number']==1
for f in m['episodes'][0]['files'].values():
 p=f['path']; assert z.read(p)==(pathlib.Path(sys.argv[2])/p.removeprefix('files/')).read_bytes()
print('Browser ZIP content verified')`;
  console.log(execFileSync('python3', ['-c', script, zip, fixture], { encoding: 'utf8' }).trim());
  await page.reload(); await button('v1').click();
  await button('下载数据集 ZIP').click();
  await page.getByRole('status').filter({ hasText: '需要关联' }).waitFor();
  chooser = page.waitForEvent('filechooser'); await button('关联此版本原目录').click(); await (await chooser).setFiles(fixture);
  await page.getByRole('status').filter({ hasText: '原目录内容与此版本一致' }).waitFor();
  await download('下载数据集 ZIP');
  await button('返回版本列表').click();
  await page.screenshot({ path: 'test-results/task-center.png', fullPage: true });
  await button('处理记录').click();
  await page.getByText('还没有整理任务', { exact: true }).waitFor();
  await nav('用户中心');
  await button('查看数据集版本').click();
  await page.getByRole('heading', { name: '版本历史', exact: false }).waitFor();
  const readonly = await context.newPage(); await readonly.goto(base + '#/tasks');
  await readonly.getByText('只读模式', { exact: true }).waitFor();
  assert.equal(await readonly.getByRole('button', { name: '保存当前版本', exact: true }).isEnabled(), false);
  await readonly.close();
  assert.deepEqual(errors, []);
  console.log('PASS: profile persistence, full-scope save, scoped numbering, restore checkpoint, ZIP bytes, reattach, read-only guard, history tab.');
} catch (error) {
  await page.screenshot({ path: 'test-results/versions-failure.png', fullPage: true }); throw error;
} finally {
  await context.close(); await browser.close(); await rm(root, { recursive: true, force: true });
}
