(function (YW) {
  const elements = YW.dom.elements;
  const state = YW.state.state;
  const { cloneTemplate, queryIn, showAthleteView } = YW.render;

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

  Object.assign(YW.render, { renderHomeView });
})(window.YW);
