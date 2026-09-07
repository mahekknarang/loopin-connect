(() => {
  const email = document.querySelector('#signup-email');
  const field = document.querySelector('#staff-role-field');
  const select = document.querySelector('#signup-role');
  const hint = document.querySelector('#role-hint');
  if (!email || !field || !select || !hint) return;
  email.addEventListener('input', () => {
    const local = email.value.trim().toLowerCase().replace(/@sxca\.edu\.in$/, '');
    const student = /^\d{2}[a-z]{2,}\d+$/i.test(local);
    const staff = /^[a-z]+(?:[._][a-z]+)+$/i.test(local);
    field.hidden = !staff; select.disabled = !staff;
    if (!staff) select.value = '';
    hint.textContent = student ? 'Student role detected from your roll-number email.' : staff ? 'Choose the staff role you want shown on LoopIn.' : 'Use your @sxca.edu.in email. Roll-number emails are tagged as Student.';
  });
})();
