(function (YW) {
  YW.render = YW.render || {};

  const elements = YW.dom.elements;
  const state = YW.state.state;
  const viewState = YW.state.viewState;
  const {
    findPersonById,
    findItemById,
    getItemsByPersonCategory,
    getOrderedGroupsForPerson,
    getOrderedCategoriesForPersonGroup,
    itemHasPhotos,
    compareItemsForDisplay,
  } = YW.data;
  const {
    itemLabel,
    itemStatus,
    categoryCounts,
    shortDate,
  } = YW.formatters;

  // ═══════════════════════════════════════════════
  // Render
  // ═══════════════════════════════════════════════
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

    if (viewState.currentView === 'home') renderHomeView();
    if (viewState.currentView === 'athlete') renderAthleteView();
    if (viewState.currentView === 'settings') {
      renderCategoryOverview();
      syncGallerySettings();
      YW.storage.describeStorage().then(text => { elements.storageInfo.textContent = text; });
    }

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
  function syncCloud(message, busy) {
    const email = YW.cloud.getEmail();
    elements.cloudForm.hidden = Boolean(email);
    elements.cloudActions.hidden = !email;
    elements.cloudStatus.textContent = [email, message].filter(Boolean).join(' · ');
    for (const node of [elements.cloudForm, elements.cloudActions]) {
      node.querySelectorAll('button').forEach(button => { button.disabled = busy; });
    }
  }

  function showSettingsView() { showView('settings'); }

  function createEmptyText(text) {
    const empty = document.createElement('p');
    empty.className = 'overview-empty';
    empty.textContent = text;
    return empty;
  }

  function cloneTemplate(templateName) {
    return elements.templates[templateName].content.cloneNode(true);
  }

  function queryIn(root, selector) {
    return root.querySelector(selector);
  }

  function setDataset(element, values) {
    for (const [key, value] of Object.entries(values)) {
      element.dataset[key] = value;
    }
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

  function renderHomeView() {
    elements.homeEmptyState.hidden = state.people.length > 0;
    elements.athleteSelectorGrid.hidden = state.people.length === 0;
    elements.athleteSelectorGrid.replaceChildren();

    const count = state.people.length;
    elements.athleteSelectorGrid.classList.toggle('people-count-1', count === 1);
    elements.athleteSelectorGrid.classList.toggle('people-count-2', count === 2);
    elements.athleteSelectorGrid.classList.toggle('people-count-many', count > 2);

    for (const person of state.people) {
      const fragment = cloneTemplate('selectorCard');
      const card = queryIn(fragment, '.selector-card');
      const image = queryIn(fragment, '.selector-image');
      const name = queryIn(fragment, '.selector-name');
      name.textContent = person.name;
      card.addEventListener('click', () => showAthleteView(person.id));
      if (person.homePhotoUrl) {
        image.src = person.homePhotoUrl;
      }
      elements.athleteSelectorGrid.append(fragment);
    }
  }

  function renderAthleteView() {
    const person = findPersonById(viewState.selectedPersonId);
    elements.athleteDetailHero.replaceChildren();
    elements.athleteGallery.replaceChildren();
    elements.athleteGroupedContent.replaceChildren();
    if (!person) {
      viewState.currentView = 'home';
      viewState.selectedPersonId = state.people[0]?.id ?? null;
      renderSwitcher();
      renderCurrentView();
      return;
    }

    const heroFragment = cloneTemplate('detailHero');
    const heroImage = queryIn(heroFragment, '.detail-hero-image');
    const heroName = queryIn(heroFragment, '.detail-hero-name');
    heroName.textContent = person.name;
    if (person.detailPhotoUrl) heroImage.src = person.detailPhotoUrl;
    elements.athleteDetailHero.append(heroFragment);

    renderGallery(person);

    const detailViewModel = YW.viewModels.getPersonDetailViewModel(person.id);
    for (const groupEntry of detailViewModel.groups) {
      elements.athleteGroupedContent.append(renderGroupSection(groupEntry));
    }
    YW.railMask.setupRailMasks();
  }

  function renderCategoryOverview() {
    const personId = viewState.overviewPersonId;
    elements.categoryOverviewList.replaceChildren();
    if (!personId) {
      elements.categoryOverviewList.append(createEmptyText('请先添加体育生'));
      return;
    }

    for (const group of getOrderedGroupsForPerson(personId)) {
      const fragment = cloneTemplate('overviewGroup');
      const card = queryIn(fragment, '.overview-group-card');
      const title = queryIn(fragment, '.overview-group-title');
      const meta = queryIn(fragment, '.overview-group-meta');
      const content = queryIn(fragment, '.overview-group-content');
      const groupToggle = queryIn(fragment, '[data-group-toggle]');
      const remove = queryIn(fragment, '[data-group-delete]');
      setDataset(card, { personId, groupId: group.id });
      const categories = getOrderedCategoriesForPersonGroup(personId, group.id);
      const isCollapsed = Boolean(state.collapsedSettingsGroups[group.id]);

      title.textContent = group.name;
      meta.textContent = categories.length ? `${categories.length} 个小品类` : '暂无小品类';
      if (isCollapsed) card.classList.add('collapsed');
      YW.utils.setExpanded(groupToggle, !isCollapsed);
      YW.drag.attachOverviewGroupDrag(card, group.id);

      groupToggle.addEventListener('click', (event) => {
        event.stopPropagation();
      });
      YW.utils.bindCollapseToggle(groupToggle, state.collapsedSettingsGroups, group.id, card);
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

  function renderGroupSection(groupEntry) {
    const { group, categories } = groupEntry;
    const fragment = cloneTemplate('categorySection');
    const title = queryIn(fragment, '.category-section-title');
    const subSections = queryIn(fragment, '.subcategory-sections');
    title.textContent = group.name;

    for (const categoryEntry of categories) {
      const { category, items: categoryItems, imageItems, textItems } = categoryEntry;
      const subFragment = cloneTemplate('subcategory');
      const block = queryIn(subFragment, '.subcategory-block');
      const titleNode = queryIn(subFragment, '.subcategory-title');
      const countsNode = queryIn(subFragment, '.subcategory-counts');
      const imageRail = queryIn(subFragment, '.image-items-rail');
      const textRail = queryIn(subFragment, '.text-items-rail');
      const toggle = queryIn(subFragment, '[data-subcategory-toggle]');

      const personId = categoryItems[0]?.personId || '';
      const collapseKey = `${personId}:${category.id}`;
      block.dataset.personId = personId;
      block.dataset.categoryId = category.id;
      const isCollapsed = Boolean(state.collapsedSubcategories[collapseKey]);
      if (isCollapsed) block.classList.add('collapsed');
      YW.utils.setExpanded(toggle, !isCollapsed);
      titleNode.textContent = category.name;
      countsNode.textContent = categoryCounts(categoryItems);
      YW.utils.bindCollapseToggle(toggle, state.collapsedSubcategories, collapseKey, block);

      for (const item of imageItems) appendImageItemCard(imageRail, item);
      for (const item of textItems) appendTextItemCard(textRail, item);

      if (!imageRail.childElementCount) imageRail.parentElement.hidden = true;
      if (!textRail.childElementCount) textRail.parentElement.hidden = true;
      subSections.append(subFragment);
    }
    return fragment;
  }

  function renderGallery(person) {
    const savedScrollY = window.scrollY;
    const oldRail = elements.athleteGallery.querySelector('.gallery-rail');
    const savedRailScrollLeft = oldRail ? oldRail.scrollLeft : 0;
    elements.athleteGallery.replaceChildren();

    if (!person.galleryEnabled || !person.galleryPhotos || person.galleryPhotos.length === 0) {
      elements.athleteGallery.hidden = true;
      return;
    }

    elements.athleteGallery.hidden = false;

    const heading = document.createElement('div');
    heading.className = 'gallery-heading';
    const title = document.createElement('h2');
    title.className = 'gallery-title';
    title.textContent = '画廊';
    const counts = document.createElement('p');
    counts.className = 'gallery-counts';
    counts.textContent = `${person.galleryPhotos.length} 张`;
    heading.append(title, counts);
    elements.athleteGallery.append(heading);

    const railBlock = document.createElement('div');
    railBlock.className = 'rail-block';
    const railList = document.createElement('div');
    railList.className = 'rail-list gallery-rail';
    railList.dataset.galleryPersonId = person.id;

    for (let i = 0; i < person.galleryPhotos.length; i++) {
      const photoUrl = person.galleryPhotos[i];
      const frag = cloneTemplate('galleryCard');
      const card = queryIn(frag, '.gallery-card');
      const image = queryIn(frag, '.gallery-card-image');
      image.src = photoUrl;
      card.dataset.galleryIndex = String(i);
      YW.drag.attachGalleryDrag(card, String(i));
      railList.append(frag);
    }

    railBlock.append(railList);
    elements.athleteGallery.append(railBlock);

    if (savedRailScrollLeft > 0) {
      railList.scrollLeft = Math.min(savedRailScrollLeft, railList.scrollWidth - railList.clientWidth);
    }

    requestAnimationFrame(() => {
      window.scrollTo({ top: savedScrollY, behavior: 'instant' });
    });
  }

  function hydrateItemCard(card, item, type, { titleSelector, dateSelector, statusSelector }) {
    const title = card.querySelector(titleSelector);
    const dateEl = card.querySelector(dateSelector);
    const statusEl = card.querySelector(statusSelector);
    const menuToggle = card.querySelector('[data-item-menu-toggle]');

    title.textContent = itemLabel(item);
    if (statusEl) statusEl.textContent = itemStatus(item);
    dateEl.textContent = shortDate(item.date);
    menuToggle.addEventListener('click', () => YW.modals.openItemActionsModal(item.id, type));
    card.dataset.itemId = item.id;
    YW.drag.attachItemDrag(card, item.id);
  }

  function buildImageItemCard(item) {
    const fragment = cloneTemplate('ywCard');
    const card = queryIn(fragment, '.rail-card');
    const image = queryIn(fragment, '.yw-card-image');
    const imageWrap = queryIn(fragment, '.yw-card-image-wrap');

    hydrateItemCard(card, item, 'image', { titleSelector: '.yw-title', dateSelector: '.yw-date', statusSelector: '.yw-status' });

    const urls = item.photoUrls || [];
    if (urls.length > 0) {
      image.src = urls[0];
      image.dataset.photoIndex = '0';
      if (urls.length > 1) {
        imageWrap.classList.add('has-multi-photos');
        const counter = document.createElement('span');
        counter.className = 'photo-counter';
        counter.textContent = `1/${urls.length}`;
        imageWrap.append(counter);
        imageWrap.addEventListener('click', () => {
          let idx = parseInt(image.dataset.photoIndex, 10);
          idx = (idx + 1) % urls.length;
          image.dataset.photoIndex = String(idx);
          image.src = urls[idx];
          counter.textContent = `${idx + 1}/${urls.length}`;
        });
      }
    }
    return card;
  }

  function appendImageItemCard(container, item) {
    container.append(buildImageItemCard(item));
  }

  function buildTextItemCard(item) {
    const fragment = cloneTemplate('textItem');
    const card = queryIn(fragment, '.rail-card');

    hydrateItemCard(card, item, 'text', { titleSelector: '.text-item-title', dateSelector: '.text-item-date', statusSelector: '.text-item-status' });
    return card;
  }

  function appendTextItemCard(container, item) {
    container.append(buildTextItemCard(item));
  }

  function findItemCard(itemId) {
    return Array.from(document.querySelectorAll('.rail-card[data-item-id]')).find((card) => card.dataset.itemId === itemId) || null;
  }

  function getRenderedSubcategoryBlock(personId, categoryId) {
    return Array.from(document.querySelectorAll('.subcategory-block[data-person-id][data-category-id]')).find((block) =>
      block.dataset.personId === personId && block.dataset.categoryId === categoryId
    ) || null;
  }

  function updateRailVisibility(block) {
    const imageRail = block.querySelector('.image-items-rail');
    const textRail = block.querySelector('.text-items-rail');
    if (imageRail?.parentElement) imageRail.parentElement.hidden = imageRail.childElementCount === 0;
    if (textRail?.parentElement) textRail.parentElement.hidden = textRail.childElementCount === 0;
  }

  function refreshCategoryCounts(personId, categoryId) {
    const block = getRenderedSubcategoryBlock(personId, categoryId);
    if (!block) return;
    const categoryItems = getItemsByPersonCategory(personId, categoryId);
    const countsNode = block.querySelector('.subcategory-counts');
    if (!countsNode) return;
    countsNode.textContent = categoryCounts(categoryItems);
  }

  function removeEmptyRenderedSubcategory(personId, categoryId) {
    if (state.items.some((item) => item.personId === personId && item.categoryId === categoryId)) return false;
    const block = getRenderedSubcategoryBlock(personId, categoryId);
    if (!block) return false;
    const section = block.closest('.category-section');
    block.remove();
    if (section && !section.querySelector('.subcategory-block')) section.remove();
    return true;
  }

  function refreshItemCard(itemId) {
    const item = findItemById(itemId);
    if (!item) return;
    const block = getRenderedSubcategoryBlock(item.personId, item.categoryId);
    if (!block) return;

    const targetRail = itemHasPhotos(item)
      ? block.querySelector('.image-items-rail')
      : block.querySelector('.text-items-rail');
    if (!targetRail) return;

    const currentCard = findItemCard(itemId);
    const nextCard = itemHasPhotos(item) ? buildImageItemCard(item) : buildTextItemCard(item);
    if (currentCard) currentCard.replaceWith(nextCard);
    insertCardSorted(targetRail, nextCard, item);

    refreshCategoryCounts(item.personId, item.categoryId);
    updateRailVisibility(block);
    YW.railMask.setupRailMasks();
  }

  function insertCardSorted(rail, card, item) {
    const existingCards = Array.from(rail.querySelectorAll('.rail-card[data-item-id]'));
    const otherCards = existingCards.filter((c) => c.dataset.itemId !== item.id);

    let insertBeforeCard = null;
    for (const otherCard of otherCards) {
      const otherItem = findItemById(otherCard.dataset.itemId);
      if (!otherItem) continue;
      if (compareItemsForDisplay(item, otherItem) < 0) {
        insertBeforeCard = otherCard;
        break;
      }
    }

    if (insertBeforeCard) {
      rail.insertBefore(card, insertBeforeCard);
    } else {
      rail.appendChild(card);
    }
  }

  function removeItemCard(itemId, removedItem) {
    const card = findItemCard(itemId);
    if (card) card.remove();
    if (!removedItem) return;
    if (removeEmptyRenderedSubcategory(removedItem.personId, removedItem.categoryId)) {
      YW.railMask.setupRailMasks();
      return;
    }
    const block = getRenderedSubcategoryBlock(removedItem.personId, removedItem.categoryId);
    if (!block) return;
    refreshCategoryCounts(removedItem.personId, removedItem.categoryId);
    updateRailVisibility(block);
    YW.railMask.setupRailMasks();
  }

  Object.assign(YW.render, {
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
    syncCloud,
    renderGallery,
    refreshCategoryCounts,
    refreshItemCard,
    removeItemCard,
    syncSelectOptions,
    syncFormOptions,
    syncGroupOptions,
    syncCategoryOptions,
    syncGallerySettings,
  });
})(window.YW);
