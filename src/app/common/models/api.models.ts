export interface ApiError {
  timestamp?: string;
  status: number;
  error?: string;
  code?: string;
  message?: string;
  fieldErrors?: Record<string, string>;
  path?: string;
}

export interface PageResponseDto<T> {
  content: T[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
  first?: boolean;
  last?: boolean;
}
