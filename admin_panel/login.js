document.addEventListener('DOMContentLoaded', () => {
    const loginLink = document.querySelector('[data-login-link]');
    if (!loginLink) return;

    loginLink.addEventListener('click', (event) => {
        if (loginLink.dataset.loading === 'true') {
            event.preventDefault();
            return;
        }
        loginLink.dataset.loading = 'true';
        loginLink.classList.add('is-loading');
        loginLink.setAttribute('aria-busy', 'true');
        loginLink.innerHTML = '<span>Connecting to Discord…</span><span class="login-arrow" aria-hidden="true">→</span>';
    });
});
