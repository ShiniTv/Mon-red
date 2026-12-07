(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];

  const loader = $('#loader');
  const progress = $('.progress > span');
  const tocLinks = $$('.toc a');
  const sections = $$('.section');
  const search = $('#manual-search');
  const nav = $('.nav');
  const backdrop = $('.backdrop');
  const themeBtn = $('#theme-toggle');
  const menuBtn = $('#menu-toggle');
  const lightbox = $('#lightbox');
  const lightboxImg = $('#lightbox img');

  const hideLoader = () => {
    requestAnimationFrame(() => loader?.classList.add('hide'));
    setTimeout(() => loader?.remove(), 800);
  };
  window.addEventListener('load', () => setTimeout(hideLoader, 650));
  setTimeout(hideLoader, 2200);

  const onScroll = () => {
    const max = document.documentElement.scrollHeight - window.innerHeight;
    const pct = max > 0 ? (window.scrollY / max) * 100 : 0;
    if (progress) progress.style.width = `${pct}%`;

    let current = sections[0]?.id;
    for (const sec of sections) {
      if (sec.getBoundingClientRect().top <= 140) current = sec.id;
    }
    tocLinks.forEach((a) => {
      a.classList.toggle('active', a.getAttribute('href') === `#${current}`);
    });
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  const io = new IntersectionObserver(
    (entries) => {
      entries.forEach((e) => {
        if (e.isIntersecting) e.target.classList.add('in');
      });
    },
    { threshold: 0.12, rootMargin: '0px 0px -8% 0px' }
  );
  sections.forEach((s) => io.observe(s));

  tocLinks.forEach((a) => {
    a.addEventListener('click', () => {
      nav?.classList.remove('open');
      backdrop?.classList.remove('show');
      document.body.classList.remove('menu-open');
    });
  });

  menuBtn?.addEventListener('click', () => {
    nav?.classList.toggle('open');
    backdrop?.classList.toggle('show');
    document.body.classList.toggle('menu-open');
  });
  backdrop?.addEventListener('click', () => {
    nav?.classList.remove('open');
    backdrop?.classList.remove('show');
    document.body.classList.remove('menu-open');
  });

  const applyTheme = (mode) => {
    document.documentElement.setAttribute('data-theme', mode);
    localStorage.setItem('monred-manual-theme', mode);
    if (themeBtn) themeBtn.textContent = mode === 'light' ? 'Oscuro' : 'Claro';
  };
  applyTheme(localStorage.getItem('monred-manual-theme') || 'dark');
  themeBtn?.addEventListener('click', () => {
    const next = document.documentElement.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
    applyTheme(next);
  });

  search?.addEventListener('input', () => {
    const q = search.value.trim().toLowerCase();
    sections.forEach((sec) => {
      const hit = !q || sec.textContent.toLowerCase().includes(q);
      sec.classList.toggle('hidden-by-search', !hit);
    });
    tocLinks.forEach((a) => {
      const id = a.getAttribute('href')?.slice(1);
      const sec = id ? document.getElementById(id) : null;
      a.style.display = !sec || sec.classList.contains('hidden-by-search') ? 'none' : '';
    });
  });

  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      search?.focus();
      search?.select();
    }
    if (e.key === '/' && document.activeElement?.tagName !== 'INPUT') {
      e.preventDefault();
      search?.focus();
    }
    if (e.key === 'Escape') closeLightbox();
  });

  $$('.shot').forEach((fig) => {
    fig.addEventListener('click', () => {
      const img = fig.querySelector('img');
      if (!img || !lightbox || !lightboxImg) return;
      lightboxImg.src = img.src;
      lightboxImg.alt = img.alt || '';
      lightbox.classList.add('open');
    });
  });
  const closeLightbox = () => lightbox?.classList.remove('open');
  $('#lightbox-close')?.addEventListener('click', closeLightbox);
  lightbox?.addEventListener('click', (e) => {
    if (e.target === lightbox) closeLightbox();
  });

  $$('[data-copy]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const text = btn.getAttribute('data-copy') || '';
      try {
        await navigator.clipboard.writeText(text);
        const old = btn.textContent;
        btn.textContent = 'Copiado';
        setTimeout(() => (btn.textContent = old), 1200);
      } catch (_) {}
    });
  });
})();
