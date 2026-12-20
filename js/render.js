(function (YW) {
  YW.render = YW.render || {};

  const elements = YW.dom.elements;
  const state = YW.state.state;
  const viewState = YW.state.viewState;
  const { getOrderedGroupsForPerson, getOrderedCategoriesForPersonGroup } = YW.data;

  let navMetricsObserver = null;

  function syncNavMetrics() {
    const fallback = state.people.length > 0
      ? YW.config.NAV_HEIGHT_WITH_ATHLETES
      : YW.config.NAV_HEIGHT_NO_ATHLETES;
    const topbarHeight = elements.topbar?.getBoundingClientRect().height || 0;
    document.body.style.setProperty('--ios-nav-height', topbarHeight > 0 ? `${Math.ceil(topbarHeight)}px` : fallback);
  }

  function observeNavMetrics() {
    if (navMetricsObserver || !elements.topbar || typeof ResizeObserver === 'undefined') {
      syncNavMetrics();
      return;
    }
    navMetricsObserver = new ResizeObserver(() => syncNavMetrics());
    navMetricsObserver.observe(elements.topbar);
    syncNavMetrics();
    requestAnimationFrame(syncNavMetrics);
  }

  function updateNavHeight() {
    syncNavMetrics();
  }

  function renderShell() {
    YW.state.ensureValidViewState();
    syncFormOptions();
    renderSwitcher();
    syncNavMetrics();
    requestAnimationFrame(syncNavMetrics);
  }

  function renderAll({ closeModals = true } = {}) {
    if (closeModals) YW.modals.closeTransientModals();
    renderShell();
    renderCurrentView();
  }

  function renderCurrentView() {
    elements.homeView.hidden = viewState.currentView !== 'home';
    elements.athleteView.hidden = viewState.currentView !== 'athlete';
    elements.addView.hidden = viewState.currentView !== 'add';
    elements.settingsView.hidden = viewState.currentView !== 'settings';

    if (viewState.currentView === 'home') YW.render.renderHomeView();
    if (viewState.currentView === 'athlete') YW.render.renderAthleteView();
    if (viewState.currentView === 'settings') YW.render.renderSettingsView();
  }

  function showView(view, selectedPersonId) {
    viewState.currentView = view;
    if (selectedPersonId !== undefined) {
      viewState.selectedPersonId = selectedPersonId;
    } else if (view !== 'athlete') {
      viewState.selectedPersonId = null;
    }
    renderAll();
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  function showHomeView() { showView('home'); }
  function showAddView() { showView('add'); }
  function showAthleteView(personId) { showView('athlete', personId); }
  function showSettingsView() { showView('settings'); }

  function bindCollapseToggle(button, storageObj, key, collapsibleEl) {
    button.addEventListener('click', () => {
      YW.data.toggleCollapsedState(key, storageObj);
      collapsibleEl.classList.toggle('collapsed');
      YW.utils.setExpanded(button, !collapsibleEl.classList.contains('collapsed'));
    });
  }

  function cloneTemplate(templateName) {
    return elements.templates[templateName].content.cloneNode(true);
  }

  function queryIn(root, selector) {
    return root.querySelector(selector);
  }

  function renderSwitcher() {
    elements.switcherScrollArea.replaceChildren();
    const overflow = state.people.length > 3;
    elements.athleteSwitcher.classList.toggle('scrollable', overflow);
    for (const person of state.people) {
      const fragment = cloneTemplate('switcherChip');
      const button = queryIn(fragment, '.switcher-chip');
      button.textContent = person.name;
      button.setAttribute('aria-label', `查看${person.name}的图库`);
      const active = person.id === viewState.selectedPersonId;
      button.classList.toggle('active', active);
      if (active) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
      button.addEventListener('click', () => showAthleteView(person.id));
      elements.switcherScrollArea.append(fragment);
    }
  }

  function syncSelectOptions(select, records, emptyLabel, preferredValue = select.value) {
    const hasRecords = records.length > 0;
    select.replaceChildren();
    if (hasRecords) {
      for (const record of records) {
        select.append(YW.utils.createOption(record.id, record.name));
      }
    } else {
      select.append(YW.utils.createOption('', emptyLabel));
    }
    select.disabled = !hasRecords;
    if (!hasRecords) return null;

    const selectedValue = records.some((record) => record.id === preferredValue) ? preferredValue : records[0].id;
    select.value = selectedValue;
    return selectedValue;
  }

  function syncFormOptions() {
    syncSelectOptions(elements.itemPersonSelect, state.people, '请先添加体育生');

    syncGroupOptions();

    viewState.settingsActivePersonId = syncSelectOptions(
      elements.settingsPersonSelect,
      state.people,
      '请先添加体育生',
      viewState.settingsActivePersonId
    );
    elements.settingsDeletePersonBtn.hidden = state.people.length === 0;

    viewState.overviewPersonId = syncSelectOptions(
      elements.overviewPersonSelect,
      state.people,
      '请先添加体育生',
      viewState.overviewPersonId
    );
  }

  function syncGroupOptions() {
    const activePersonForGroups = elements.itemPersonSelect.value || state.people[0]?.id || null;
    const nextGroups = getOrderedGroupsForPerson(activePersonForGroups);

    syncSelectOptions(elements.categoryGroupSelect, nextGroups, '请先添加大品类');
    const itemGroupId = syncSelectOptions(elements.itemGroupSelect, nextGroups, '请先添加大品类');
    syncCategoryOptions(itemGroupId);
  }

  function syncCategoryOptions(groupId) {
    const personId = elements.itemPersonSelect.value || state.people[0]?.id || null;
    const categories = getOrderedCategoriesForPersonGroup(personId, groupId);
    syncSelectOptions(elements.itemCategorySelect, categories, '当前大品类暂无小品类');
  }

  Object.assign(YW.render, {
    cloneTemplate,
    queryIn,
    bindCollapseToggle,
    updateNavHeight,
    syncNavMetrics,
    observeNavMetrics,
    renderShell,
    renderAll,
    renderCurrentView,
    showHomeView,
    showAddView,
    showAthleteView,
    showSettingsView,
    syncSelectOptions,
    syncFormOptions,
    syncGroupOptions,
    syncCategoryOptions,
  });
})(window.YW);
