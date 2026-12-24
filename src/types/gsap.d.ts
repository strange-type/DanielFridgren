/**
 * Global GSAP type declarations
 * Layout.astro bundles GSAP and puts it on window
 */

import type gsap from "gsap";
import type { ScrollTrigger } from "gsap/ScrollTrigger";

declare global {
    interface Window {
        gsap: typeof gsap;
        ScrollTrigger: typeof ScrollTrigger;
    }
}

export { };
