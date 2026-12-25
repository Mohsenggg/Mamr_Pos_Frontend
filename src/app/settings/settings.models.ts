export const POS_CONFIG_KEYS = {
  REMAINING_AMOUNT_THRESHOLD: 'cashier.payment.remaining_amount_threshold',
  ENABLE_REMAINING_AMOUNT_THRESHOLD: 'cashier.payment.enable_remaining_amount_threshold'
} as const;

export const DEFAULT_POS_SETTINGS: Record<string, string> = {
  [POS_CONFIG_KEYS.REMAINING_AMOUNT_THRESHOLD]: '50.00',
  [POS_CONFIG_KEYS.ENABLE_REMAINING_AMOUNT_THRESHOLD]: 'true'
};

export interface PosSettingItemDto {
  configKey: string;
  configValue: string;
  dataType: 'STRING' | 'DECIMAL' | 'BOOLEAN' | 'INTEGER' | 'JSON';
  description?: string;
  updatedByUserId?: string | null;
  updatedBy?: string;
  updatedAt?: string;
}

export interface PosSettingsResponseDto {
  scopeType: string;
  scopeId: string;
  settings: Record<string, string>;
  details?: Record<string, PosSettingItemDto>;
}

export interface UpdatePosSettingsBatchRequestDto {
  scopeType?: string;
  scopeId?: string;
  settings: Record<string, string>;
}

export interface BranchIdentityResponseDto {
  branchId: string;
  branchCode: string;
  name: string;
  address: string | null;
  phone: string | null;
  updatedAt: string | null;
}

export interface UpdateBranchIdentityRequest {
  branchId?: string | null;
  branchCode: string;
  name: string;
  address?: string | null;
  phone?: string | null;
}
