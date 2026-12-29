(() => {
  // Stock pickers rewrite the title without navigating to another page.
  const prefix = 'وَصْل | ';
  const brandTitle = () => {
    if (!document.title.startsWith(prefix)) document.title = prefix + document.title;
  };
  brandTitle();
  new MutationObserver(brandTitle).observe(document.querySelector('title'), {childList:true, characterData:true, subtree:true});
  const active = document.querySelector('.market-options [aria-current]');
  const link = document.querySelector('[data-switch-market]');
  if (!active || !link) return;
  const target = new URL(link.href);
  function sync() {
    try {
      localStorage.setItem('portalnode-markets-last', active.dataset.market);
      if (target.pathname.endsWith('/sa/banks.html')) {
        const sector = localStorage.getItem('saudi-sectors-results-page');
        if (sector && /^[a-z-]+$/.test(sector) && sectors.includes(sector)) {
          link.href = new URL(sector + '.html', target).href;
        }
      }
    } catch { /* The original links work even without browser storage. */ }
    if (target.pathname.endsWith('/technical-analysis.html')) {
      const view = document.querySelector('[data-tab-button][aria-selected="true"]')?.dataset.tabButton;
      link.hash = ['chart','watch','scanner'].includes(view) ? view : '';
    }
  }
  const sectors = SECTOR_PAGES;
  sync();
  window.addEventListener('pageshow', sync);
  window.addEventListener('hashchange', sync);
  const tabs = document.querySelector('.sc-tabs');
  if (tabs) new MutationObserver(sync).observe(tabs, {subtree:true, attributes:true, attributeFilter:['aria-selected']});
})();
