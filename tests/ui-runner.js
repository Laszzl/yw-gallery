(async function () {
  const frame = document.querySelector('iframe');
  const output = document.querySelector('#results');
  const key = 'yw_test_' + crypto.randomUUID();
  const tick = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  function check(name, value) {
    if (!value) throw new Error(name);
    output.textContent += 'PASS ' + name + '\n';
  }

  try {
    // 在加载存储模块前改用随机库和独立 key，绝不启动原页面的 app.js。
    const response = await fetch('../index.html');
    const page = new DOMParser().parseFromString(await response.text(), 'text/html');
    const base = page.createElement('base');
    base.href = new URL('../', location.href).href;
    page.head.prepend(base);
    const entry = page.querySelector('script[src="./app.js"]');
    const storage = page.querySelector('script[src="./js/storage.js"]');
    entry.remove();
    const setup = page.createElement('script');
    setup.textContent = 'YW.config.DB_NAME = YW.config.STORAGE_KEY = ' + JSON.stringify(key);
    storage.before(setup);
    const loaded = new Promise(resolve => { frame.onload = resolve; });
    frame.srcdoc = '<!doctype html>' + page.documentElement.outerHTML;
    await loaded;
    const w = frame.contentWindow;
    const app = w.YW;
    const doc = w.document;
    check('隔离存储', app.config.DB_NAME === key && app.config.STORAGE_KEY === key);
    check('所有样式模块已加载', Array.from(doc.styleSheets[0].cssRules)
      .filter(rule => rule.type === w.CSSRule.IMPORT_RULE)
      .every(rule => rule.styleSheet?.cssRules.length > 0));
    await app.events.initApp();
    const el = app.dom.elements;
    const canvas = doc.createElement('canvas');
    const photo = canvas.toDataURL();
    const people = Array.from({ length: 5 }, (_, i) => ({
      id: 'p' + i, name: '体育生' + i, homePhotoUrl: photo, galleryEnabled: true, galleryPhotos: [photo, photo],
    }));
    const items = Array.from({ length: 8 }, (_, i) => ({
      id: 'i' + i, personId: 'p0', categoryId: 'c', label: '图片' + i, quantity: 1,
      unit: '个', date: '2026-06-01', photoUrls: [photo], order: i,
    }));
    app.state.restoreStateFromData({ people, items, groups: [{ id: 'g', name: '大品类' }],
      categories: [{ id: 'c', name: '小品类', groupId: 'g' }] });
    check('IndexedDB 写入', (await app.storage.saveStateStrict()).storage === 'indexedDB');
    app.state.restoreStateFromData(app.state.createEmptyState());
    await app.storage.loadState();
    check('IndexedDB 读取', app.state.state.items.length === 8);
    for (const width of [1440, 1366, 1024, 768, 390, 320]) {
      frame.width = width;
      for (const view of ['Home', 'Settings', 'Add', 'Athlete']) {
        app.render['show' + view + 'View']('p0');
        await tick();
        check(width + ' ' + view + ' 无横向溢出', doc.documentElement.scrollWidth <= width + 1);
        if (view === 'Settings') {
          const buttons = el.cloudForm.querySelectorAll('button');
          check(width + ' 仅提供登录', el.cloudForm.offsetWidth > 0 && buttons.length === 1 &&
            buttons[0].textContent.trim() === '登录' && el.cloudActions.hidden);
        }
      }
      if (width <= 768) {
        const chips = el.switcherScrollArea.children;
        check(width + ' 三个切换按钮', chips.length === 5 &&
          Math.abs(chips[2].getBoundingClientRect().right - el.switcherScrollArea.getBoundingClientRect().right) < 5);
      }
    }
    for (let i = 0; i < 10; i++) {
      app.render.showSettingsView();
      app.render.showAthleteView('p0');
    }
    check('重复切换后卡片数量稳定', doc.querySelectorAll('.rail-card[data-item-id]').length === items.length);
    const toggle = doc.querySelector('[data-subcategory-toggle]');
    toggle.click();
    check('详情折叠只触发一次', app.state.state.collapsedSubcategories['p0:c'] && toggle.getAttribute('aria-expanded') === 'false');
    toggle.click();
    app.render.refreshItemCard('i0');
    check('局部刷新保留排序', doc.querySelector('[data-item-id]').dataset.itemId === 'i0');
    const cards = doc.querySelectorAll('.rail-card[data-item-id]');
    check('按输入设备启用拖拽', cards[0].draggable === app.config.isMacDevice);
    if (app.config.isMacDevice) {
      const dataTransfer = new w.DataTransfer();
      cards[0].dispatchEvent(new w.DragEvent('dragstart', { dataTransfer }));
      cards[1].dispatchEvent(new w.DragEvent('drop', { dataTransfer }));
      check('拖拽排序', app.data.findItemById(cards[0].dataset.itemId).order === 1);
    }
    el.addButton.click();
    el.itemDateDisplay.click();
    check('日期选择器打开', !el.datePickerModal.hidden);
    el.datePickerCancelBtn.click();
    check('取消日期选择', el.datePickerModal.hidden);
    app.photoManager.openGalleryManageModal('p0');
    check('图片管理缩略图', el.photoThumbGrid.children.length === 2);
    app.modals.closePhotoManageModal();
    const blob = await new Promise(resolve => canvas.toBlob(resolve));
    frame.scrollIntoView();
    const cropped = app.crop.showCropModal(blob, 0.8);
    await new Promise((resolve, reject) => {
      el.cropImage.addEventListener('load', resolve, { once: true });
      el.cropImage.addEventListener('error', reject, { once: true });
    });
    // WebKit 会暂停屏幕外 iframe 的动画帧，父页完成布局不代表裁剪框已就绪。
    await new Promise(resolve => w.requestAnimationFrame(() => w.requestAnimationFrame(resolve)));
    check('裁剪框就绪', parseFloat(el.cropRect.style.width) > 0);
    el.cropConfirmBtn.click();
    const result = await cropped;
    check('裁剪输出 JPEG', result.file?.type === 'image/jpeg');
    output.textContent += '全部界面测试通过。';
  } catch (error) {
    output.textContent += 'FAIL ' + error.message;
    throw error;
  } finally {
    frame.remove();
    localStorage.removeItem(key);
    indexedDB.deleteDatabase(key);
  }
})();
