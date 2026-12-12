/**
 * Parts of the product structured data (schema.org) that Google reads for merchant listings.
 * Built from the same numbers the shop uses: lib/policies.ts and the delivery fee calculator.
 */
import type { FreightSettings } from '@/lib/import-freight'
import { RETURN_DAYS } from '@/lib/policies'
import { calculateShippingFee } from '@/lib/shipping-pricing'
import { DAR_ES_SALAAM_TIERS, DAR_ES_SALAAM_WARD_TIER, DELIVERY_ZONES, UNKNOWN_REGION_ZONE, type ShippingSize } from '@/lib/shipping-pricing-config'

/** Google accepts product names up to 150 characters. */
export const jsonLdName = (name: string) => {
  const n = name.replace(/\s+/g, ' ').trim()
  return n.length <= 150 ? n : `${n.slice(0, 149).replace(/\s+\S*$/, '')}…`
}

/** Returns: within RETURN_DAYS days, to the store or by bus/courier; the customer pays the transport on a change of mind. */
export const returnPolicy = (site: string) => ({
  '@type': 'MerchantReturnPolicy',
  applicableCountry: 'TZ',
  returnPolicyCategory: 'https://schema.org/MerchantReturnFiniteReturnWindow',
  merchantReturnDays: RETURN_DAYS,
  returnMethod: ['https://schema.org/ReturnInStore', 'https://schema.org/ReturnByMail'],
  returnFees: 'https://schema.org/ReturnFeesCustomerResponsibility',
  merchantReturnLink: `${site}/support/returns-refunds`,
})

/**
 * Buy from China: the day an item ordered now should be in Dar es Salaam by air (the longest time in the
 * shipping settings). The page shows this date and Google gets the same one (both must match).
 */
export function chinaArrival(settings: FreightSettings | null, now = Date.now()) {
  if (!settings) return null
  const day = new Date(now + 3 * 3600_000 + settings.air.daysMax * 86_400_000) // Tanzania is UTC+3
  return {
    iso: `${day.toISOString().slice(0, 10)}T00:00+03:00`,
    label: day.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }),
  }
}

/** Delivery anywhere in Tanzania: the fee, or the most this product can have, as checkout would charge it. */
export function shippingDetails(p: { price: number; freeDelivery?: boolean | null; shippingSize?: string | null }, site: string) {
  const size = (['small', 'medium', 'large'].includes(p.shippingSize || '') ? p.shippingSize : 'small') as ShippingSize
  const quote = (region: string, district?: string, ward?: string) =>
    calculateShippingFee({ deliveryOption: 'delivery', region, district, ward, subtotal: p.price, allProductsHaveFreeDelivery: !!p.freeDelivery, size }).shippingFee
  const fees = [
    // one ward of each Dar es Salaam price tier
    ...Object.keys(DAR_ES_SALAAM_TIERS).flatMap((t) => { const w = Object.keys(DAR_ES_SALAAM_WARD_TIER).find((k) => DAR_ES_SALAAM_WARD_TIER[k] === t); return w ? [quote('dar es salaam', undefined, w)] : [] }),
    ...[...DELIVERY_ZONES, UNKNOWN_REGION_ZONE].flatMap((z) => [quote(z.regions[0] || 'other'), quote(z.regions[0] || 'other', 'outside the regional town')]),
    quote('pwani', 'mafia'),
    quote('mwanza', 'ukerewe'),
  ]
  const cheapest = Math.min(...fees)
  const dearest = Math.max(...fees)
  return {
    '@type': 'OfferShippingDetails',
    shippingRate: cheapest === dearest
      ? { '@type': 'MonetaryAmount', value: cheapest, currency: 'TZS' }
      : { '@type': 'MonetaryAmount', maxValue: dearest, currency: 'TZS' }, // Google takes "up to"; the exact fee is shown at checkout
    shippingDestination: { '@type': 'DefinedRegion', addressCountry: 'TZ' },
    deliveryTime: {
      '@type': 'ShippingDeliveryTime',
      handlingTime: { '@type': 'QuantitativeValue', minValue: 0, maxValue: 1, unitCode: 'DAY' },
      transitTime: { '@type': 'QuantitativeValue', minValue: 1, maxValue: 5, unitCode: 'DAY' },
    },
    shippingSettingsLink: `${site}/support/shipping-info`,
  }
}
