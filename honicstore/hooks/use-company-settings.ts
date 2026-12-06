"use client"

import { useState, useEffect } from "react"

// Default values for company settings
const DEFAULT_COMPANY_SETTINGS = {
  // Company Branding
  companyName: "Honic",
  companyColor: "#3B82F6",
  companyTagline: "technology, innovation",
  companyLogo: "/android-chrome-512x512.png",
  mainHeadline: "The leading B2B ecommerce platform for global trade",
  heroBackgroundImage: "",
  
  // Service Images (Multiple images support)
  serviceRetailImages: [],
  servicePrototypingImages: [],
  servicePcbImages: [],
  serviceAiImages: [],
  serviceStemImages: [],
  serviceHomeImages: [],
  serviceImageRotationTime: 5,
  // Legacy single image support
  serviceRetailImage: "",
  servicePrototypingImage: "",
  servicePcbImage: "",
  serviceAiImage: "",
  serviceStemImage: "",
  
  // Contact Information
  websiteUrl: process.env.NEXT_PUBLIC_WEBSITE_URL || process.env.NEXT_PUBLIC_SITE_URL || process.env.NEXT_PUBLIC_APP_URL || "https://honic-co.com",
  // Must be a NEXT_PUBLIC_ variable: this hook runs on both server and client, and server-only env vars are
  // undefined in the browser — that made the server render one email and the client another (hydration error).
  contactEmail: process.env.NEXT_PUBLIC_CONTACT_EMAIL || "contact@honiccompanystore.com",
  contactPhone: "+255 123 456 789",
  address: "Dar es Salaam, Tanzania",
  socialLinks: {
    facebook: "",
    instagram: "",
    youtube: "",
  },

  // Public API extras (footer, product shell, etc.)
  currency: "TZS",
  timezone: "Africa/Dar_es_Salaam",
  language: "en",
  theme: "light",
  primaryColor: "#3B82F6",
  secondaryColor: "#64748B",
  accentColor: "#F59E0B",
}

const MERGE_KEYS = Object.keys(DEFAULT_COMPANY_SETTINGS) as (keyof typeof DEFAULT_COMPANY_SETTINGS)[]

// One request per page visit, shared by every component that uses the hook. No cache-busting query:
// the API answers with a 5-minute CDN cache, so most visits are served without running the server.
let shared: Promise<Record<string, unknown> | null> | null = null
const loadShared = () => (shared ||= fetch('/api/company/settings').then((r) => (r.ok ? (r.json() as Promise<Record<string, unknown>>) : null)).catch(() => null))

export function useCompanySettings() {
  const [settings, setSettings] = useState(DEFAULT_COMPANY_SETTINGS)
  const [isLoaded, setIsLoaded] = useState(false)

  useEffect(() => {
    let cancelled = false
    const load = async () => {
      try {
        const data = await loadShared()
        if (!data || cancelled) return
        setSettings((prev) => {
          const next = { ...prev }
          for (const key of MERGE_KEYS) {
            if (key in data && data[key] !== undefined) {
              ;(next as Record<string, unknown>)[key] = data[key]
            }
          }
          return next
        })
      } catch {
        // keep defaults
      } finally {
        if (!cancelled) setIsLoaded(true)
      }
    }
    load()
    return () => {
      cancelled = true
    }
  }, [])

  // Update a specific setting (local only, no API)
  const updateSetting = async (key: string, value: any) => {
    setSettings(prev => ({ ...prev, [key]: value }))
    return true
  }

  // Update multiple settings at once (local only, no API)
  const updateSettings = async (updates: Record<string, any>) => {
    setSettings(prev => ({ ...prev, ...updates }))
    return true
  }

  // Reset all settings to defaults
  const resetSettings = async () => {
    setSettings(DEFAULT_COMPANY_SETTINGS)
    return true
  }

  return {
    settings,
    isLoaded,
    updateSetting,
    updateSettings,
    resetSettings,
    // Convenience getters for commonly used settings
    companyName: settings.companyName,
    companyColor: settings.companyColor,
    companyTagline: settings.companyTagline,
    companyLogo: settings.companyLogo,
    mainHeadline: settings.mainHeadline,
    heroBackgroundImage: settings.heroBackgroundImage,
    serviceRetailImages: settings.serviceRetailImages || [],
    servicePrototypingImages: settings.servicePrototypingImages || [],
    servicePcbImages: settings.servicePcbImages || [],
    serviceAiImages: settings.serviceAiImages || [],
    serviceStemImages: settings.serviceStemImages || [],
    serviceHomeImages: settings.serviceHomeImages || [],
    serviceImageRotationTime: settings.serviceImageRotationTime || 5,
    // Legacy single image support
    serviceRetailImage: settings.serviceRetailImage,
    servicePrototypingImage: settings.servicePrototypingImage,
    servicePcbImage: settings.servicePcbImage,
    serviceAiImage: settings.serviceAiImage,
    serviceStemImage: settings.serviceStemImage,
    currency: settings.currency,
    timezone: settings.timezone,
    language: settings.language,
    theme: settings.theme,
    primaryColor: settings.primaryColor,
    secondaryColor: settings.secondaryColor,
    accentColor: settings.accentColor,
    websiteUrl: settings.websiteUrl,
    contactEmail: settings.contactEmail,
    contactPhone: settings.contactPhone,
    address: settings.address,
    socialLinks: settings.socialLinks,
    productsPerRowMobile: 3,
    productCardSpacing: 4,
    productCardRadius: 0.5,
    cartCompactMode: true,
    cartItemSpacing: 0,
    mobileNavHeight: "h-4",
    mobileFontSize: "text-xs",
    mobileCategoryIconsSmall: true,
    mobileFooterColumns: 3,
    footerTheme: "dark",
    footerColumns: 5,
    navTranslucent: true,
    navOpacity: 0.95,
    navTheme: "auto"
  }
}
