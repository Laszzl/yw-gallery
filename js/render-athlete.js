(function (YW) {
  const elements = YW.dom.elements;
  const state = YW.state.state;
  const viewState = YW.state.viewState;
  const { findPersonById } = YW.data;
  const { categoryCounts } = YW.formatters;
  const { cloneTemplate, queryIn, bindCollapseToggle, appendImageItemCard, appendTextItemCard } = YW.render;

  function renderAthleteView() {
    const person = findPersonById(viewState.selectedPersonId);
    elements.athleteDetailHero.replaceChildren();
    elements.athleteGallery.replaceChildren();
    elements.athleteGroupedContent.replaceChildren();
    if (!person) {
      YW.render.showHomeView();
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
      bindCollapseToggle(toggle, state.collapsedSubcategories, collapseKey, block);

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

  Object.assign(YW.render, { renderAthleteView, renderGallery });
})(window.YW);
