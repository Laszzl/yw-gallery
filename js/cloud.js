(function (YW) {
  const { SUPABASE_URL, SUPABASE_KEY } = YW.config;
  let session = null;

  async function request(path, body, authenticated = true, method = 'POST') {
    const headers = { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' };
    if (authenticated) {
      if (!session) throw new Error('请先登录云端账号。');
      headers.Authorization = 'Bearer ' + session.token;
    }
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 60000);
    try {
      const response = await fetch(SUPABASE_URL + path, {
        method, headers, body: JSON.stringify(body), signal: controller.signal,
      });
      const result = await response.json().catch(() => null);
      if (response.ok) return result;
      if (result?.message === 'YW_CONFLICT') throw new Error('另一台设备已更新云端，请先检查云端备份。');
      if (response.status === 413) throw new Error('图片数据过大，请先导出本地备份。');
      if (response.status === 429) throw new Error('请求过于频繁，请稍后再试。');
      if (!authenticated) throw new Error('请检查邮箱、密码和邮箱验证状态。');
      if (response.status === 401) {
        session = null;
        throw new Error('登录已过期，请重新登录。');
      }
      throw new Error('云端操作失败，请检查账号权限或稍后再试。');
    } catch (error) {
      if (error instanceof TypeError || error.name === 'AbortError') {
        throw new Error('网络连接中断，无法确认云端状态。请重新检查备份。');
      }
      throw error;
    } finally {
      clearTimeout(timeout);
    }
  }

  async function login(email, password, signup) {
    const path = signup ? '/auth/v1/signup' : '/auth/v1/token?grant_type=password';
    const auth = await request(path, { email, password }, false);
    if (!auth?.access_token) {
      if (!signup || !auth?.id) throw new Error('未能登录，请重试。');
      return '请查收验证邮件，完成验证后登录。已有账号可直接登录。';
    }
    if (!auth.user?.id) throw new Error('无法确认账号，请重新登录。');
    session = { token: auth.access_token, userId: auth.user.id, email };
    return '已登录，尚未传输图库。';
  }

  async function logout() {
    try {
      await request('/auth/v1/logout?scope=local', {});
    } finally {
      session = null;
    }
    return '已退出云端，本机数据仍保留。';
  }

  async function upload() {
    if (!session) throw new Error('请先登录云端账号。');
    const checked = YW.state.validateImportedState(YW.state.serializeState());
    if (!checked.ok) throw new Error(checked.message);
    const data = checked.data;
    YW.state.normalizeState(data);
    if (!YW.storage.getStoredStateWeight(data)) throw new Error('当前图库为空，已停止上传。');
    const rows = await request('/rest/v1/config?select=value&key=eq.' + session.userId + '%3Arevision', undefined, true, 'GET');
    if (!Array.isArray(rows) || rows.length > 1) throw new Error('无法核对云端版本。');
    const revision = rows[0]?.value ?? '';
    const confirmed = await YW.modals.showModal(
      `将本机图库（${data.people.length} 位体育生、${data.items.length} 条 YW，含全部图片）上传到 ${session.email}。` +
      (revision ? '这会替换此账号的云端备份，无法撤销。' : '确认创建云端备份吗？'),
      { showCancel: true, confirmLabel: '上传' }
    );
    if (!confirmed) return '已取消上传。';
    const saved = await request('/rest/v1/rpc/yw_save', { payload: data, expected_revision: revision });
    if (!saved || typeof saved !== 'string') throw new Error('无法确认云端写入结果。');
    return '已上传 ' + data.people.length + ' 位体育生、' + data.items.length + ' 条 YW。';
  }

  async function download() {
    const backup = await request('/rest/v1/rpc/yw_load', {});
    if (!backup?.revision) return '此账号暂无云端备份。';
    const restored = await YW.storage.restoreBackup(backup.data, '云端备份');
    return restored ? '已从云端恢复到本机。' : '未替换本机数据。';
  }

  YW.cloud = { login, logout, upload, download, getEmail: () => session?.email };
})(window.YW);
