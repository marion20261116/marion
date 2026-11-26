import './styles/base.css';
import './styles/header.css';
import './styles/banner.css';
import './styles/hero.css';
import './styles/products.css';
import './styles/drawer.css';
import './styles/popup.css';
import './styles/floating.css';
import './styles/footer.css';
import './styles/homepage.css';
import './styles/brand.css';

import { loadComponents } from './js/components.js';
import { initDrawer } from './js/drawer.js';
import { initBanner } from './js/banner.js';
import { initHero } from './js/hero.js';
import { initPopup } from './js/popup.js';
import { initFooter } from './js/footer.js';
import { initHomepage } from './js/homepage.js';
import { initFloating } from './js/floating.js';
import { initBrandPage } from './js/brand.js';

async function initApp() {
    try {
        await loadComponents();

        // DOM-dependent behavior starts only after component markup exists.
        initDrawer();
        initBanner();
        initHero();
        initPopup();
        initFloating();

        if (document.body.classList.contains('page-brand')) {
            initBrandPage();
        }

        await Promise.all([
            initHomepage(),
            initFooter()
        ]);
    } catch (error) {
        console.error('AIFANG KIDS 頁面初始化失敗：', error);
    }
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initApp, { once: true });
} else {
    initApp();
}
