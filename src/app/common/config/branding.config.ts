export interface AppBrandingConfig {
  /** Primary business brand displayed across application pages */
  readonly primaryNameAr: string;
  readonly primaryNameEn: string;
  /** Secondary platform brand (MAMR MATAJER) */
  readonly platformParentAr: string;
  readonly platformProductAr: string;
  readonly platformNameAr: string;
  readonly platformParentEn: string;
  readonly platformProductEn: string;
  readonly platformNameEn: string;
  /** Application role and Central Portal naming */
  readonly appRoleAr: string;
  readonly appRoleEn: string;
  readonly portalNameAr: string;
  readonly portalNameEn: string;
  /** Browser tab / document title */
  readonly documentTitle: string;
  /** Combined primary + secondary accessible label */
  readonly appBrandLabelAr: string;
  /** Login page accessible brand lockup label */
  readonly loginLockupAriaLabel: string;
  /** Footer copyright text */
  readonly copyrightAr: string;
  readonly copyrightEn: string;
}

export const APP_BRANDING: AppBrandingConfig = {
  primaryNameAr: 'البركة للمنظفات',
  primaryNameEn: 'Al-Baraka Detergents',
  platformParentAr: 'ممر',
  platformProductAr: 'متاجر',
  platformNameAr: 'ممر متاجر',
  platformParentEn: 'MAMR',
  platformProductEn: 'MATAJER',
  platformNameEn: 'MAMR MATAJER',
  appRoleAr: 'نقطة البيع',
  appRoleEn: 'Local POS',
  portalNameAr: 'منصة إدارة الفروع',
  portalNameEn: 'Branch Management Platform',
  documentTitle: 'البركة للمنظفات — نقطة البيع | ممر متاجر',
  appBrandLabelAr: 'البركة للمنظفات — ممر متاجر',
  loginLockupAriaLabel: 'ممر متاجر — MAMR MATAJER',
  copyrightAr: 'ممر متاجر — جميع الحقوق محفوظة',
  copyrightEn: 'MAMR MATAJER — All rights reserved'
} as const;
