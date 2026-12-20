(function (YW) {
  function describeWriteError(error) {
    const names = (error.errors || []).map(e => e?.name);
    if (names.includes('QuotaExceededError')) return '浏览器存储空间不足，请换用空间充足的浏览器重试。';
    if (names.includes('SecurityError') || names.includes('NotAllowedError')) {
      return '浏览器限制了本地存储，请允许保存网站数据后重试。';
    }
    return '无法写入浏览器存储，请检查可用空间和存储权限。';
  }

  function exportData() {
    const data = YW.state.serializeState();
    const dateStr = new Date().toISOString().slice(0, 10);
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `yw_backup_${dateStr}.json`;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    URL.revokeObjectURL(url);
  }

  async function importData(file) {
    if (!file) return;
    if (!file.name.endsWith('.json') && file.type !== 'application/json') {
      await YW.modals.showModal('请选择 .json 格式的备份文件');
      return;
    }

    let data;
    try {
      const text = await file.text();
      data = JSON.parse(text);
    } catch (e) {
      await YW.modals.showModal('文件格式错误，无法解析 JSON 数据');
      return;
    }

    return restoreBackup(data);
  }

  async function restoreBackup(data, source = '备份') {
    const validation = YW.state.validateImportedState(data);
    if (!validation.ok) {
      await YW.modals.showModal(validation.message);
      return;
    }

    const confirmed = await YW.modals.showModal(
      `确认导入${source}（${data.people.length} 位体育生、${data.items.length} 条 YW）吗？将替换当前所有数据（${YW.state.state.people.length} 位体育生、${YW.state.state.items.length} 条 YW）。此操作不可撤销。`,
      { showCancel: true }
    );
    if (!confirmed) return;

    YW.state.normalizeState(validation.data);
    const shell = YW.dom?.elements.pageShell;
    if (shell) shell.inert = true;
    try {
      await YW.storage.saveStateStrict(validation.data);
    } catch (error) {
      await YW.modals.showModal('导入未完成，原数据已保留。' + describeWriteError(error));
      return false;
    } finally {
      if (shell) shell.inert = false;
    }
    YW.state.restoreStateFromData(validation.data);
    YW.state.ensureValidViewState();
    YW.render.renderAll();
    await YW.modals.showModal(`数据导入成功！已恢复 ${YW.state.state.people.length} 位体育生、${YW.state.state.items.length} 条 YW`);
    return true;
  }

  YW.backup = { exportData, importData, restoreBackup };
})(window.YW);
