import { needsConsent } from './lib/consent'

document.documentElement.toggleAttribute('data-consent-decided', !needsConsent())
