/** The fields of the CLI's `auth.json` that this package reads and writes. */
export interface AuthConfig {
    token?: string;
    refreshToken?: string;
    expiresAt?: number;
}
export type CredStorage = 'auto' | 'file' | 'keyring';
/** The values of `CRED_STORAGE_CONFIG_VALUES` in `@vercel/cli-config`. */
export declare const CRED_STORAGE_VALUES: readonly CredStorage[];
/** The folder that holds the CLI's `auth.json` and `config.json`. */
export declare function getGlobalPathConfig(): string;
export declare function getConfigFilePath(configDir: string): string;
/**
 * Reads the CLI's `auth.json`. Returns `null` when the file is missing, is
 * not JSON, or has a token field of the wrong type.
 */
export declare function tryReadAuthConfig(configDir: string): AuthConfig | null;
/**
 * Replaces the CLI's `auth.json` with the token fields of `authConfig`. The
 * write is atomic and the file is readable by its owner only, as the CLI
 * writes it. Throws when a field has a type that the CLI does not accept.
 */
export declare function writeAuthConfig(configDir: string, authConfig: AuthConfig): void;
/**
 * Reads the CLI's `config.json`. Throws when the file is missing (`ENOENT`),
 * is not JSON, is not a JSON object, or has a `dpopLogin` that is not a
 * boolean. `getLikelyEffectiveCredStorage` checks `credStorage`.
 */
export declare function readGlobalConfigFile(configPath: string): Record<string, unknown>;
/**
 * Where the CLI most likely keeps its login: `auth.json` (`file`) or the OS
 * keyring. It follows the CLI's rules: `VERCEL_TOKEN_STORAGE` first, then
 * `credStorage` in `config.json`. With `auto`, a login in `auth.json` means
 * `file`.
 */
export declare function getLikelyEffectiveCredStorage(configDir: string): CredStorage;
