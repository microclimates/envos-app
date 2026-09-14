/**
 * envos-app: build Node.js apps for EnvOS.
 *
 * Start with {@link EnvosClient.fromConfig}, then use `client.site(name)`.
 * Test helpers live in `@microclimates/envos-app/testing`; developer-portal bindings in `@microclimates/envos-app/portal`.
 */
export { VERSION } from "./version.js";

// Client
export { EnvosClient, type EnvosClientOptions, type FromConfigOptions } from "./client/EnvosClient.js";
export {
  EnvosSite,
  type CardChangeHandler,
  type CardChangeInfo,
  type CardChangeOptions,
  type ConnectionState,
  type EnvosSiteOptions,
  type LiveCards,
} from "./client/EnvosSite.js";
export type { CardsApi, GetCardOptions, ListCardsOptions } from "./client/resources/cards.js";
export type { SchemasApi } from "./client/resources/schemas.js";
export type { HistoryApi } from "./client/resources/history.js";
export type { EventsApi } from "./client/resources/events.js";
export type { WiresApi } from "./client/resources/wires.js";
export type { RequestOptions } from "./client/resources/shared.js";
export { matchesSelector, type CardSelector } from "./client/selector.js";
export { resolveSiteEndpoints, type SiteEndpoints } from "./client/url.js";
export { ComponentCache, isFullComponent } from "./client/store/component-cache.js";
export { CardStore, type StoreDiff } from "./client/store/card-store.js";

// Errors
export {
  AuthError,
  BadRequestError,
  ConfigError,
  EnvosError,
  EnvosHttpError,
  NetworkError,
  NotConnectedError,
  NotFoundError,
  ServerError,
  WriteDeniedError,
  type EnvosErrorCode,
  type WriteDeniedReason,
} from "./client/errors.js";

// Data model
export type * from "./model/types.js";
export { PERIODS } from "./model/types.js";
export {
  AUTH_LEVELS,
  WRITE_REQUIREMENTS,
  authAllows,
  canWrite,
  isAuthLevel,
  type AuthLevel,
  type WriteOp,
} from "./model/auth.js";

// Config
export {
  CONFIG_FILE,
  defaultTokenEnv,
  isValidSiteName,
  loadConfig,
  resolveToken,
  validateConfig,
  type EnvosConfig,
  type LoadConfigOptions,
  type LoadedConfig,
  type SiteConfig,
} from "./config/index.js";

// Apps
export {
  defineApp,
  onCardChange,
  onHealthChange,
  onThreshold,
  runApp,
  type AppContext,
  type AppDefinition,
  type EnvosApp,
  type HandlerContext,
  type HealthEvent,
  type RunAppOptions,
  type RunningApp,
  type ThresholdEvent,
  type ThresholdOptions,
  type Trigger,
  type TriggerOptions,
} from "./app/index.js";

// Safety
export {
  jsonlAuditSink,
  loggerAuditSink,
  type AuditEntry,
  type AuditSink,
  type DeviceWritePolicy,
  type WriteResult,
} from "./safety/index.js";

// Logging and helpers
export { createConsoleLogger, silentLogger, type LogFields, type Logger, type LogLevel } from "./logging/index.js";
export { getPath } from "./util/object.js";
