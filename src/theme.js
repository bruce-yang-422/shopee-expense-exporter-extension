(() => {
  const installed = Symbol.for('purchase-exporter.theme');
  if (globalThis[installed]) return;
  globalThis[installed] = true;
  const key = 'appearanceTheme';
  const themes = {
    light: {label: '淺色模式', paths: ['M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19M19 5l-1.4 1.4M6.4 17.6 5 19', 'M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z']},
    dark: {label: '深色模式', paths: ['M20.8 14.1A8.8 8.8 0 0 1 9.9 3.2a9 9 0 1 0 10.9 10.9Z']},
    system: {label: '隨系統', paths: ['M4 4h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM12 18v4m-4 0h8']}
  };
  let current = 'system';

  function apply(value) {
    current = Object.hasOwn(themes, value) ? value : 'system';
    if (document.documentElement) document.documentElement.dataset.expenseTheme = current;
    for (const button of document.querySelectorAll('[data-expense-theme-choice]')) {
      button.setAttribute('aria-pressed', String(button.dataset.expenseThemeChoice === current));
    }
  }

  function addControls() {
    apply(current);
    const group = document.querySelector('[data-expense-theme-control]');
    if (!group || group.childElementCount) return;
    const svgNamespace = 'http://www.w3.org/2000/svg';
    for (const [value, {label, paths}] of Object.entries(themes)) {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.expenseThemeChoice = value;
      button.title = label;
      button.setAttribute('aria-label', label);
      const svg = document.createElementNS(svgNamespace, 'svg');
      for (const [attribute, setting] of Object.entries({
        viewBox: '0 0 24 24', width: '17', height: '17', fill: 'none', stroke: 'currentColor',
        'stroke-width': '1.8', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true'
      })) svg.setAttribute(attribute, setting);
      for (const d of paths) {
        const path = document.createElementNS(svgNamespace, 'path');
        path.setAttribute('d', d);
        svg.append(path);
      }
      button.append(svg);
      button.addEventListener('click', async () => {
        try {
          await chrome.storage.local.set({[key]: value});
          apply(value);
        } catch (error) {
          console.error('Unable to save theme preference', error);
        }
      });
      group.append(button);
    }
    apply(current);
  }

  chrome.storage.local.get(key).then(values => apply(values[key])).catch(console.error);
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[key]) apply(changes[key].newValue);
  });
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', addControls, {once: true});
  } else {
    addControls();
  }
})();
