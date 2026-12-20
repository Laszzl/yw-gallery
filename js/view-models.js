(function (YW) {
  YW.viewModels = YW.viewModels || {};

  const state = YW.state.state;

  function getCategoryOverview(personId) {
    return YW.data.getOrderedGroupsForPerson(personId).map(group => ({
      group,
      categories: YW.data.getOrderedCategoriesForPersonGroup(personId, group.id),
    }));
  }

  function getPersonDetailViewModel(personId) {
    const itemsByCategory = new Map();
    for (const item of state.items) {
      if (item.personId !== personId) continue;
      if (!itemsByCategory.has(item.categoryId)) itemsByCategory.set(item.categoryId, []);
      itemsByCategory.get(item.categoryId).push(item);
    }

    const groups = [];
    for (const { group, categories: ordered } of getCategoryOverview(personId)) {
      const categories = [];
      for (const category of ordered) {
        const items = (itemsByCategory.get(category.id) || []).sort(YW.data.compareItemsForDisplay);
        if (!items.length) continue;
        categories.push({ category, items, ...YW.data.splitItemsByPhotos(items) });
      }
      if (categories.length) groups.push({ group, categories });
    }
    return { groups };
  }

  Object.assign(YW.viewModels, {
    getCategoryOverview,
    getPersonDetailViewModel,
  });
})(window.YW);
