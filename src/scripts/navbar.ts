import { setMobileMenu } from "./mobile-menu";

/**
 * Initialize navbar behavior: mobile menu toggle and shy navbar on scroll
 */

// Store event handlers so we can remove them
let menuToggleHandler: (() => void) | null = null;
let scrollHandler: (() => void) | null = null;

/** Distance in px from the top of the viewport to the lower edge of the logo and links */
const NAV_TEXT_BOTTOM = 64;

export function cleanupNavbar() {
    const menuToggle = document.getElementById("menu-toggle");

    if (menuToggleHandler) {
        menuToggle?.removeEventListener("click", menuToggleHandler);
    }
    if (scrollHandler) {
        window.removeEventListener("scroll", scrollHandler);
    }
}

/**
 * Draw the navbar in plain light text while it sits over a darkened hero image
 * (`[data-dark-hero]`), where the difference blend would turn it mid-grey.
 */
function updateOverDarkHero(navbar: Element | null) {
    const hero = document.querySelector("[data-dark-hero]");
    const heroBottom = hero?.getBoundingClientRect().bottom ?? 0;
    navbar?.classList.toggle("over-dark-hero", heroBottom > NAV_TEXT_BOTTOM);
}

export function initNavbar() {
    // Clean up existing listeners first
    cleanupNavbar();

    const menuToggle = document.getElementById("menu-toggle");
    const mobileMenu = document.getElementById("mobile-menu");
    const navbar = document.querySelector(".navbar");
    const navScrim = document.querySelector(".nav-scrim");

    updateOverDarkHero(navbar);

    // Fade in navbar (and its scrim) only on first load
    if (!sessionStorage.getItem('navbarFaded')) {
        if (window.gsap) {
            window.gsap.fromTo([navbar, navScrim],
                { opacity: 0 },
                { opacity: 1, duration: 0.5, delay: 0.2 }
            );
            sessionStorage.setItem('navbarFaded', 'true');
        }
    } else {
        // Already faded in before, make sure it's visible
        if (navbar instanceof HTMLElement) {
            navbar.style.opacity = '1';
        }
        if (navScrim instanceof HTMLElement) {
            navScrim.style.opacity = '1';
        }
    }

    // Mobile menu toggle
    menuToggleHandler = () =>
        setMobileMenu(!mobileMenu?.classList.contains("open"));

    menuToggle?.addEventListener("click", menuToggleHandler);

    // Shy navbar behavior
    let lastScrollTop = 0;
    let ticking = false;

    scrollHandler = () => {
        if (!ticking) {
            window.requestAnimationFrame(() => {
                handleScroll();
                ticking = false;
            });
            ticking = true;
        }
    };

    const handleScroll = () => {
        updateOverDarkHero(navbar);

        const scrollTop =
            window.pageYOffset || document.documentElement.scrollTop;

        // Don't hide navbar at the very top of the page
        if (scrollTop <= 100) {
            navbar?.classList.remove("navbar-hidden");
            navScrim?.classList.remove("navbar-hidden");
            lastScrollTop = scrollTop;
            return;
        }

        // Scrolling down
        if (scrollTop > lastScrollTop && scrollTop > 100) {
            navbar?.classList.add("navbar-hidden");
            navScrim?.classList.add("navbar-hidden");
        }
        // Scrolling up
        else if (scrollTop < lastScrollTop) {
            navbar?.classList.remove("navbar-hidden");
            navScrim?.classList.remove("navbar-hidden");
        }

        lastScrollTop = scrollTop;
    };

    window.addEventListener("scroll", scrollHandler);
}
