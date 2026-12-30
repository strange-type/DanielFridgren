declare global {
  interface Window {
    /** Set by GoatCounter's script, which is only on the deployed site */
    goatcounter?: {
      /** Counts the current page, unless counting is turned off in the browser */
      count: (vars?: { referrer?: string }) => void;
    };
  }
}

export {};
