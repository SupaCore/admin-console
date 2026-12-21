/**
 * Public surface of `src/api/` — the only import path page code uses.
 * Import from `../api`, never from a file inside this directory.
 */
export { request, requestEnvelope, get, getArray, getList, post, patch, put, del, loginNavigator, beginLoginRedirect, clearLoginRedirectGuard, DEFAULT_TIMEOUT_MS } from './client'
export type { HttpMethod, RequestOptions } from './client'
export { ApiError, isApiError, errorFromResponse, errorFromFetchFailure, humanErrorMessage } from './errors'
export type { ApiErrorKind } from './errors'
export { getSession, invalidateSession, logout, loginUrl } from './session'
export type { SessionUser } from './session'
export { newUuid, isUuid, newRequestId, newCorrelationId, newIdempotencyKey } from './ids'
export {
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  clampPageSize,
  clampPage,
  buildListQuery,
  parsePageInfo,
} from './pagination'
export { ADMIN_ENDPOINTS, PROXIED_ENDPOINTS_NOT_FOR_DIRECT_USE } from './endpoints'
export type { AdminEndpoint, EndpointStatus } from './endpoints'
export * from './admin'
export * from './a2a3'
export * from './oncall'
export * from './operations'
export * from './wave4'
export * from './developerApprover'
export type {
  MoneyMinor,
  PageParams,
  PageInfo,
  EnvelopeMeta,
  ApiEnvelope,
  ListPage,
  ListSummary,
  ApiErrorBody,
} from './types'
