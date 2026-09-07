(() => {
  const select = document.querySelector('#profile-club');
  const customField = document.querySelector('#custom-club-field');
  const customInput = document.querySelector('#profile-club-other');
  const form = document.querySelector('#profile-form');
  if (!select || !customField || !customInput || !form) return;

  select.addEventListener('change', () => {
    const isOther = select.value === 'other';
    customField.hidden = !isOther;
    if (!isOther) customInput.value = '';
  });

  // The app serializes the select's value. Before its submit handler runs,
  // replace “Other” with the student’s supplied club name.
  form.addEventListener('submit', () => {
    if (select.value !== 'other') return;
    const customName = customInput.value.trim();
    if (!customName) {
      customInput.setCustomValidity('Enter your club or committee name.');
      customInput.reportValidity();
      return;
    }
    customInput.setCustomValidity('');
    let option = [...select.options].find((item) => item.value === customName);
    if (!option) {
      option = new Option(customName, customName, true, true);
      select.add(option);
    }
    select.value = customName;
  }, true);
})();
