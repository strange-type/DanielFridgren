/**
 * Opens or closes the mobile menu and locks page scroll while it is open.
 * @param open Whether the menu should be open
 */
export function setMobileMenu(open: boolean): void {
  // Measured before the lock, which removes the scrollbar
  const scrollbarWidth =
    window.innerWidth - document.documentElement.clientWidth;
  document.getElementById("mobile-menu")?.classList.toggle("open", open);
  document.getElementById("menu-toggle")?.classList.toggle("open", open);
  document.body.style.overflow = open ? "hidden" : "auto";
  document.body.style.paddingRight = open ? `${scrollbarWidth}px` : "0";
}

/**
 * Closes the mobile menu when one of its links is clicked.
 */
export function initMobileMenuLinks(): void {
  document.querySelectorAll("#mobile-menu a").forEach((link) => {
    link.addEventListener("click", () => setMobileMenu(false));
  });
}
