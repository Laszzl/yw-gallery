(function (YW) {
  const elements = YW.dom.elements;
  const state = YW.state.state;
  const viewState = YW.state.viewState;
  const { findPersonById } = YW.data;
  const { cloneTemplate, queryIn, bindCollapseToggle } = YW.render;

  function renderSettingsView() {
    renderCategoryOverview();
    syncGallerySettings();
    YW.storage.describeStorage().then(text => { elements.storageInfo.textContent = text; });
  }

  function syncCloud(message, busy) {
    const email = YW.cloud.getEmail();
    elements.cloudForm.hidden = Boolean(email);
    elements.cloudActions.hidden = !email;
    elements.cloudStatus.textContent = [email, message].filter(Boolean).join(' · ');
    for (const node of [elements.cloudForm, elements.cloudActions]) {
      node.querySelectorAll('button').forEach(button => { button.disabled = busy; });
    }
  }

  function createEmptyText(text) {
    const empty = document.createElement('p');
    empty.className = 'overview-empty';
    empty.textContent = text;
    return empty;
  }

  function setDataset(element, values) {
    for (const [key, value] of Object.entries(values)) {
      element.dataset[key] = value;
    }
  }

  function syncGallerySettings() {
    if (viewState.currentView !== 'settings') return;
    const personId = viewState.settingsActivePersonId;
    const person = findPersonById(personId);

    if (!person) {
      elements.gallerySettingsBlock.hidden = true;
      return;
    }

    elements.gallerySettingsBlock.hidden = false;

    const enabled = person.galleryEnabled === true;
    YW.utils.setSwitchState(elements.galleryToggleBtn, enabled);

    const count = (person.galleryPhotos || []).length;
    elements.galleryPhotoCount.textContent = count > 0 ? `${count} 张图片` : '暂无图片';
  }

  function renderCategoryOverview() {
    const personId = viewState.overviewPersonId;
    elements.categoryOverviewList.replaceChildren();
    if (!personId) {
      elements.categoryOverviewList.append(createEmptyText('请先添加体育生'));
      return;
    }

    for (const { group, categories } of YW.viewModels.getCategoryOverview(personId)) {
      const fragment = cloneTemplate('overviewGroup');
      const card = queryIn(fragment, '.overview-group-card');
      const title = queryIn(fragment, '.overview-group-title');
      const meta = queryIn(fragment, '.overview-group-meta');
      const content = queryIn(fragment, '.overview-group-content');
      const groupToggle = queryIn(fragment, '[data-group-toggle]');
      const remove = queryIn(fragment, '[data-group-delete]');
      setDataset(card, { personId, groupId: group.id });
      const isCollapsed = Boolean(state.collapsedSettingsGroups[group.id]);

      title.textContent = group.name;
      meta.textContent = categories.length ? `${categories.length} 个小品类` : '暂无小品类';
      if (isCollapsed) card.classList.add('collapsed');
      YW.utils.setExpanded(groupToggle, !isCollapsed);
      YW.drag.attachOverviewGroupDrag(card, group.id);

      groupToggle.addEventListener('click', (event) => {
        event.stopPropagation();
      });
      bindCollapseToggle(groupToggle, state.collapsedSettingsGroups, group.id, card);
      remove.addEventListener('click', (event) => {
        event.stopPropagation();
        YW.events.handleDeleteGroup(group.id);
      });

      if (!categories.length) {
        content.append(createEmptyText('暂无小品类'));
      }
      for (const category of categories) {
        const catFragment = cloneTemplate('overviewCategory');
        const row = queryIn(catFragment, '.overview-category-row');
        const name = queryIn(catFragment, '.manager-row-title');
        const catDelete = queryIn(catFragment, '[data-category-delete]');
        setDataset(row, { personId, groupId: group.id, categoryId: category.id });
        name.textContent = category.name;
        YW.drag.attachOverviewCategoryDrag(row, category.id);
        catDelete.addEventListener('click', () => YW.events.handleDeleteCategory(category.id));
        content.appendChild(row);
      }
      elements.categoryOverviewList.append(fragment);
    }
  }

  Object.assign(YW.render, { renderSettingsView, syncCloud, syncGallerySettings });
})(window.YW);
