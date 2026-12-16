/**
 * Central thresholds for QA Pilot. Every tunable number lives here.
 * Modules read from this file instead of hard-coding values.
 */
export const qaConfig = {
  crawl: {
    maxPages: 30,
    maxDepth: 3,
    concurrencyPerDomain: 2,
    delayMs: 250,
    userAgent: 'QA-Pilot/1.0 (+authorized QA audit)',
  },
  limits: { maxRunMinutes: 30, pageTimeoutMs: 30_000 },
  ui: {
    aspectRatioTolerance: 0.05,
    minTapTargetPx: 24,
    /** Overlap counts when the intersection covers this share of the smaller element. */
    overlapRatio: 0.2,
    /** Typography: more distinct sizes / families than this is flagged. */
    maxFontSizes: 10,
    maxFontFamilies: 3,
    /** Style outliers: the dominant value must cover this share of a group of at least minGroup. */
    outlierDominance: 0.7,
    outlierMinGroup: 4,
    mobileBodyFontPx: 16,
    /** Cross-browser: relative page-height difference that counts as significant (and its minimum px). */
    heightDiffRatio: 0.15,
    heightDiffMinPx: 150,
  },
  performance: {
    slowRequestMs: 2000,
    veryslowRequestMs: 5000,
    largeImageBytes: 300 * 1024,
    veryLargeImageBytes: 1024 * 1024,
    largePayloadBytes: 1024 * 1024,
    /** Text assets bigger than this and served without compression are flagged. */
    uncompressedMinBytes: 10 * 1024,
    /** Image natural width / displayed width above this (and over 100 KB) = oversized. */
    oversizedImageRatio: 2,
    maxRequests: 100,
    /** Total long-task blocking time (ms) above which the page is flagged. */
    longTaskBlockingMs: 300,
    /** Google "good / needs improvement / poor" bands: [good up to, poor above]. Score is inverted. */
    bands: {
      lcp: [2500, 4000],
      cls: [0.1, 0.25],
      inp: [200, 500],
      fcp: [1800, 3000],
      ttfb: [800, 1800],
      tbt: [200, 600],
      speedIndex: [3400, 5800],
      score: [90, 50],
    },
  },
  /** Per-mode effort limits (spec §4.1 run modes). */
  modes: {
    quick: {
      maxPages: 8,
      interactivePerPage: 8,
      externalLinks: 30,
      negativeSamplePages: 1,
      malformedParamPages: 5,
      rapidClickButtons: 2,
      uiPages: 8,
      responsivePages: 3,
      viewportSample: 3,
      a11yPages: 5,
      a11yMobilePages: 2,
      apiPages: 5,
      apiInteractions: 3,
      perfPages: 3,
      lighthousePages: 1,
      recheckJobs: 25,
      regressionPages: 3,
      regressionShots: 2,
      aiPages: 2,
      journeys: 3,
      uatPages: 3,
    },
    standard: {
      maxPages: 40,
      interactivePerPage: 20,
      externalLinks: 100,
      negativeSamplePages: 3,
      malformedParamPages: 15,
      rapidClickButtons: 3,
      uiPages: 25,
      responsivePages: 8,
      viewportSample: 6,
      a11yPages: 20,
      a11yMobilePages: 5,
      apiPages: 20,
      apiInteractions: 6,
      perfPages: 8,
      lighthousePages: 3,
      recheckJobs: 60,
      regressionPages: 5,
      regressionShots: 3,
      aiPages: 4,
      journeys: 5,
      uatPages: 6,
    },
    deep: {
      maxPages: 300,
      interactivePerPage: 60,
      externalLinks: 300,
      negativeSamplePages: 8,
      malformedParamPages: 40,
      rapidClickButtons: 6,
      uiPages: 100,
      responsivePages: 30,
      viewportSample: 13,
      a11yPages: 100,
      a11yMobilePages: 15,
      apiPages: 100,
      apiInteractions: 12,
      perfPages: 30,
      lighthousePages: 5,
      recheckJobs: 150,
      regressionPages: 10,
      regressionShots: 6,
      aiPages: 8,
      journeys: 8,
      uatPages: 12,
    },
  },
  ai: { minConfidence: 0.75 },
  /** Regression: share of pixels that must differ before a page is reported as visually changed. */
  regression: { visualDiffRatio: 0.003, pixelThreshold: 0.1 },
  validation: {
    /** Hosts whose console/network noise is not the site's own bug (spec §7.4 step 4). */
    thirdPartyNoise:
      'googletagmanager|google-analytics|doubleclick|googlesyndication|facebook\\.(net|com)|hotjar|clarity\\.ms|segment\\.(io|com)|sentry\\.io|intercom|hubspot|tiktok|linkedin\\.com/px|adsystem|adservice',
    /** Cookie / consent widgets: overlapping them is expected on first load. */
    consentWidget: 'cookie|consent|gdpr|onetrust|cookiebot|osano|didomi|trustarc|ccpa',
  },
  score: { weights: { Critical: 15, High: 7, Medium: 3, Low: 1 }, normalizePages: 10 },
} as const;
