(() => {
  const dialog = document.querySelector('#person-dialog');
  if (!dialog) return;

  document.querySelectorAll('[data-person-close]').forEach((button) => {
    button.addEventListener('click', () => dialog.close());
  });

  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close();
  });
})();
