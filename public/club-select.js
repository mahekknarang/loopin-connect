(() => {
  const select = document.querySelector('#profile-club');
  const customField = document.querySelector('#custom-club-field');
  const customInput = document.querySelector('#profile-club-other');
  const add = document.querySelector('#add-club');
  const chips = document.querySelector('#selected-clubs');
  const form = document.querySelector('#profile-form');
  const dialog = document.querySelector('#profile-dialog');
  if (!select || !customField || !customInput || !add || !chips || !form || !dialog) return;
  let clubs = [];
  const clean = (values) => [...new Set(values.map((item) => item.trim()).filter(Boolean))];
  const render = () => {
    chips.innerHTML = clubs.map((club, index) => `<span class="club-chip">${club}<button type="button" data-index="${index}" aria-label="Remove ${club}">×</button></span>`).join('');
    chips.querySelectorAll('[data-index]').forEach((button) => button.addEventListener('click', () => { clubs.splice(Number(button.dataset.index), 1); render(); }));
  };
  const addClub = () => {
    const value = select.value === 'other' ? customInput.value.trim() : select.value;
    if (!value) return;
    clubs = clean([...clubs, value]);
    select.value = ''; customInput.value = ''; customField.hidden = true; render();
  };
  select.addEventListener('change', () => { customField.hidden = select.value !== 'other'; if (select.value && select.value !== 'other') addClub(); });
  add.addEventListener('click', addClub);
  customInput.addEventListener('keydown', (event) => { if (event.key === 'Enter') { event.preventDefault(); addClub(); } });
  new MutationObserver(() => {
    if (!dialog.open) return;
    clubs = clean((select.value || '').split(/[,;]/));
    select.value = ''; customInput.value = ''; customField.hidden = true; render();
  }).observe(dialog, { attributes: true, attributeFilter: ['open'] });
  form.addEventListener('submit', () => {
    addClub();
    const saved = clubs.join(', ');
    let option = [...select.options].find((item) => item.value === saved);
    if (!option) { option = new Option(saved, saved); select.add(option); }
    select.value = saved;
  }, true);
})();
