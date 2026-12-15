import assert from 'node:assert/strict';
import { readFile, mkdir } from 'node:fs/promises';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({headless:true,...(process.env.E2E_BROWSER_PATH ? {executablePath:process.env.E2E_BROWSER_PATH}: {})});
const context = await browser.newContext({acceptDownloads:true,viewport:{width:1440,height:1000}});
const page = await context.newPage(), errors=[];
page.on('pageerror',e=>errors.push(e.message)); page.setDefaultTimeout(10000);
const base=process.env.E2E_BASE_URL || 'http://127.0.0.1:8000/';
const b=name=>page.getByRole('button',{name,exact:true});
const nav=async name=>{await page.getByRole('link',{name,exact:true}).click();await page.getByRole('heading',{name,exact:true}).waitFor();};
async function backup(){const pending=page.waitForEvent('download');await b('导出工作区备份').click();return readFile(await(await pending).path(),'utf8');}
async function uploadButton(name,contents){const [chooser]=await Promise.all([page.waitForEvent('filechooser'),page.getByRole('button',{name}).click()]);await chooser.setFiles({name:'test.json',mimeType:'application/json',buffer:Buffer.from(contents)});}
try {
  await page.goto(base+'#/catalog');await b('保存当前版本').click();await page.getByRole('status').filter({hasText:'已保存 v1'}).waitFor();
  await nav('任务中心');await b('v1').click();await b('名称与备注').click();
  await page.getByRole('textbox',{name:'版本名称',exact:true}).fill('初始抓取版本');
  await page.getByRole('textbox',{name:'版本备注',exact:true}).fill('修改说明前的基线');await b('保存版本说明').click();
  await page.reload();await b('v1').click();await page.getByRole('heading',{name:'v1 · 初始抓取版本'}).waitFor();
  await nav('数据目录');await b('EP-101').click();await b('编辑').click();
  await page.getByRole('textbox',{name:'任务说明',exact:true}).fill('修改后的任务说明');
  await page.getByRole('textbox',{name:'修改依据',exact:true}).fill('回归夹具');await b('保存修改').click();
  await nav('任务中心');await b('保存当前版本').click();await page.getByRole('status').filter({hasText:'已保存 v2'}).waitFor();
  await b('返回版本列表').click();await b('v2').click();
  const selector=page.locator('#version-compare-form select');
  await selector.selectOption({label:'v1 初始抓取版本'});await b('比较版本').click();
  await page.getByText('新增 0 条 · 移除 0 条 · 修改 1 条',{exact:true}).waitFor();
  await b('返回版本列表').click();await b('v1').click();await b('恢复为当前数据').click();
  await page.getByRole('dialog').getByText('新增 0 条 · 移除 0 条 · 修改 1 条',{exact:true}).waitFor();await b('取消').click();
  const saved=await backup();assert.equal(JSON.parse(saved).versions.length,2);
  await b('返回版本列表').click();
  await page.getByRole('row').filter({hasText:'初始抓取版本'}).getByRole('button',{name:'删除',exact:true}).click();await b('取消').click();
  assert.equal(JSON.parse(await backup()).versions.length,2);
  await page.getByRole('row').filter({hasText:'初始抓取版本'}).getByRole('button',{name:'删除',exact:true}).click();await b('确认删除版本').click();
  await page.reload();assert.equal(JSON.parse(await backup()).versions.length,1);
  await b('恢复备份元数据').click();await uploadButton('选择备份并恢复','{"broken":true}');await page.locator('#dialog-error').filter({hasText:/无效|不兼容/}).waitFor();
  await b('取消').click();assert.equal(JSON.parse(await backup()).versions.length,1);
  await b('恢复备份元数据').click();await uploadButton('选择备份并恢复',saved);await page.getByRole('heading',{name:'数据集',exact:true}).waitFor();
  const restored=JSON.parse(await backup());assert.equal(restored.versions.length,2);assert.equal(restored.versions[0].title,'初始抓取版本');
  assert.equal(restored.datasets[0].episodes[0].report,null);
  await b('登记数据集').click();const invalid=JSON.stringify({schemaVersion:1,episodes:[{id:'BAD',duration:1,files:{front:{path:'../bad.mp4'}}}]});
  await uploadButton('导入 JSON 清单',invalid);await page.locator('#dialog-error').filter({hasText:'files.front.path'}).waitFor();
  await page.locator('.dialog-footer').getByRole('button',{name:'关闭',exact:true}).click();assert.equal(JSON.parse(await backup()).datasets.length,1);

  // Use a separate origin context and inject one storage failure, without production test switches.
  const failure=await browser.newContext({acceptDownloads:true});
  await failure.addInitScript(()=>{const original=Storage.prototype.setItem;let failed=false;Storage.prototype.setItem=function(k,v){if(!failed && k==='embodied-workbench:v3' && JSON.parse(v).tasks?.some(t=>t.status==='running' && t.step===1)){failed=true;throw new DOMException('Injected quota failure','QuotaExceededError');}return original.call(this,k,v);};});
  const taskPage=await failure.newPage();await taskPage.goto(base+'#/report');
  const tb=name=>taskPage.getByRole('button',{name,exact:true});
  await tb('选择当前范围并整理').click();await taskPage.getByRole('checkbox').check();await tb('创建任务').click();await tb('开始执行').click();
  await taskPage.getByRole('button',{name:/重试/}).waitFor();
  await taskPage.getByRole('button',{name:/重试/}).click();await tb('下载 JSONL').waitFor();
  const download=taskPage.waitForEvent('download');await tb('下载 JSONL').click();
  const rows=(await readFile(await(await download).path(),'utf8')).trim().split('\n').map(JSON.parse);
  assert.equal(rows.length,8);assert.equal(rows[0].episode_id,'EP-101');
  await failure.close();assert.deepEqual(errors,[]);
  console.log('PASS: annotations, version comparison, restore preview, delete cancellation/persistence, invalid/valid backup restore, import diagnostics, storage failure and retry.');
} catch(error){await mkdir('test-results',{recursive:true});await page.screenshot({path:'test-results/recovery-failure.png',fullPage:true});throw error;}
finally{await context.close();await browser.close();}
