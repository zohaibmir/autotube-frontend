/**
 * Single source of truth for the public identity of the site.
 *
 * Legal pages render without API calls. The support-address test checks the
 * backend fallback, not deployed settings or mailbox delivery.
 * The public site and app share plotfinch.com. The build supplies the canonical
 * origin and indexing policy so previews stay out of search results.
 */

export const SITE_NAME = 'Plotfinch'

/** Canonical public domain. Used for canonical tags, OG URLs and sitemap entries. */
export const SITE_URL = __MARKETING_ORIGIN__
export const SITE_INDEXABLE = __SITE_INDEXABLE__

/** Where support, refund and GDPR-rights mail is read. See A1 in MANUAL_ACTIONS.md. */
export const SUPPORT_EMAIL = 'support@plotfinch.com'

/** Ready-made href for the support address. */
export const SUPPORT_MAILTO = `mailto:${SUPPORT_EMAIL}`

/**
 * Sales / plan-enquiry address, used by the Enterprise and Agency CTAs on the
 * billing page. Kept separate from `SUPPORT_EMAIL` because it is a different
 * conversation -- but it sits on the same domain, so it fails for exactly the
 * same reason if that domain has no MX records. See A1 in MANUAL_ACTIONS.md.
 */
export const SALES_EMAIL = 'hello@plotfinch.com'

/** Ready-made href for the sales address, mirroring SUPPORT_MAILTO. */
export const SALES_MAILTO = `mailto:${SALES_EMAIL}`

/**
 * Trader identity. Swedish/EU e-commerce law requires the trader's name,
 * registration number and registered office to be easily accessible before
 * purchase, which is why these appear in the footer as well as the legal pages.
 */
export const LEGAL_ENTITY = 'Rihla AB'
export const LEGAL_ENTITY_ORG_NR = '559589-5656'
export const LEGAL_ENTITY_FULL =
  `${LEGAL_ENTITY}, org.nr ${LEGAL_ENTITY_ORG_NR}, Sollentuna, Sweden`
