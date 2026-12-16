/** Availability uses current access, not a previous session's existence evidence. */
export function cameraAvailability(episode, key, inventory, remote) {
  const file = episode.files[key];
  if (!file?.path) return { title:'未填写文件路径', help:`请在来源清单补充 files.${key}.path 后重新登记。` };
  if (episode.sourceKind === 'sample') return { title:'未提供相机视频', help:'内置示例仅包含元数据与模拟采样' };
  if (remote) return file.exists === false ? { title:'文件缺失', help:'来源服务报告文件不可用。' } : null;
  if (!inventory.size) return { title:'尚未关联视频', help:'当前标签页没有原文件访问。请重新关联目录；历史检查不代表当前可预览。' };
  const actual = inventory.get(file.path);
  if (!actual) return { title:'文件缺失', help:'所选目录中未找到此路径。补齐文件后重新关联，或记录排除原因。' };
  if (!actual.size) return { title:'相机文件为空', help:'此文件为 0 字节，不能播放。请核对原文件后重新关联。' };
  return null;
}

export function mediaErrorText(code) {
  return ({
    1:'视频读取已中止，可重新关联目录后重试。',
    2:'视频读取失败，请检查文件访问是否仍可用，再重新关联目录。',
    3:'视频解码失败，文件可能损坏或编码不兼容，请核对原文件。',
    4:'浏览器无法识别视频格式或编码，文件也可能损坏。请核对原文件或使用支持该编码的浏览器。'
  })[code] || '视频无法读取或解码，请核对原文件和浏览器支持。';
}
