/** Display-only identity. It never grants authentication or permissions. */
export function defaultProfile() {
  return { displayName: '演示用户', organization: '', email: '' };
}
export function updateProfile(input) {
  const profile = {};
  for (const [key, max] of [['displayName', 40], ['organization', 100], ['email', 120]]) {
    if (typeof input?.[key] !== 'string' || input[key].length > max) {
      throw new Error('个人资料格式无效或超过长度限制。');
    }
    profile[key] = input[key].trim();
  }
  if (!profile.displayName) throw new Error('请填写显示名称。');
  if (profile.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(profile.email)) {
    throw new Error('请填写有效邮箱，或留空。');
  }
  return profile;
}
