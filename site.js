/*
 * SnapField site interactions.
 * Small, local, and optional: navigation, copy button, header shadow, year.
 * The page works without this script.
 */
(function () {
  'use strict';

  var header = document.querySelector('.site-header');
  var toggle = document.querySelector('.nav-toggle');
  var nav = document.getElementById('primary-nav');

  // Mobile navigation: open and close the menu, and keep ARIA in sync.
  function setMenu(open) {
    if (!toggle || !nav) return;
    nav.classList.toggle('open', open);
    toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    toggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
  }

  if (toggle && nav) {
    toggle.addEventListener('click', function () {
      setMenu(!nav.classList.contains('open'));
    });

    nav.addEventListener('click', function (event) {
      if (event.target.closest('a')) setMenu(false);
    });

    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape') setMenu(false);
    });

    document.addEventListener('click', function (event) {
      if (!nav.classList.contains('open')) return;
      if (nav.contains(event.target) || toggle.contains(event.target)) return;
      setMenu(false);
    });
  }

  // Add a light border and shadow to the header after the page scrolls.
  if (header) {
    var onScroll = function () {
      header.classList.toggle('scrolled', window.scrollY > 8);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
  }

  // Copy the chrome://extensions text for step 2. Falls back to selection.
  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text);
    }
    return new Promise(function (resolve, reject) {
      var area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.top = '-1000px';
      document.body.appendChild(area);
      area.select();
      var ok = false;
      try {
        ok = document.execCommand('copy');
      } catch (error) {
        ok = false;
      }
      document.body.removeChild(area);
      if (ok) resolve();
      else reject(new Error('Copy failed'));
    });
  }

  document.querySelectorAll('.copy-btn').forEach(function (button) {
    var original = button.textContent;
    var timer = null;

    button.addEventListener('click', function () {
      copyText(button.getAttribute('data-copy') || '').then(function () {
        button.textContent = 'Copied';
        button.classList.add('copied');
        window.clearTimeout(timer);
        timer = window.setTimeout(function () {
          button.textContent = original;
          button.classList.remove('copied');
        }, 1800);
      }).catch(function () {
        button.textContent = 'Select and copy';
        window.clearTimeout(timer);
        timer = window.setTimeout(function () {
          button.textContent = original;
        }, 2200);
      });
    });
  });

  // Keep the copyright year current.
  var year = document.getElementById('year');
  if (year) year.textContent = String(new Date().getFullYear());
})();
