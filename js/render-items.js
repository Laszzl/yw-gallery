(function (YW) {
  const state = YW.state.state;
  const { cloneTemplate, queryIn } = YW.render;
  const { findItemById, getItemsByPersonCategory, itemHasPhotos, compareItemsForDisplay } = YW.data;
  const { itemLabel, itemStatus, categoryCounts, shortDate } = YW.formatters;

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

  Object.assign(YW.render, { appendImageItemCard, appendTextItemCard, refreshCategoryCounts, refreshItemCard, removeItemCard });
})(window.YW);
