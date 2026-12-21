"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);
var cli_files_exports = {};
__export(cli_files_exports, {
  CRED_STORAGE_VALUES: () => CRED_STORAGE_VALUES,
  getConfigFilePath: () => getConfigFilePath,
  getGlobalPathConfig: () => getGlobalPathConfig,
  getLikelyEffectiveCredStorage: () => getLikelyEffectiveCredStorage,
  readGlobalConfigFile: () => readGlobalConfigFile,
  tryReadAuthConfig: () => tryReadAuthConfig,
  writeAuthConfig: () => writeAuthConfig
});
module.exports = __toCommonJS(cli_files_exports);
var import_node_fs = __toESM(require("node:fs"));
var import_node_path = __toESM(require("node:path"));
const cliConfigPaths = require("@vercel/cli-config/paths");
const CRED_STORAGE_VALUES = [
  "auto",
  "file",
  "keyring"
];
const DEFAULT_CRED_STORAGE = "file";
const TOKEN_STORAGE_ENV = "VERCEL_TOKEN_STORAGE";
function getGlobalPathConfig() {
  return cliConfigPaths.getGlobalPathConfig();
}
function getConfigFilePath(configDir) {
  return cliConfigPaths.getConfigFilePath(configDir);
}
const BYTE_ORDER_MARK = String.fromCharCode(65279);
function readJsonFile(filePath) {
  const content = import_node_fs.default.readFileSync(filePath, "utf8");
  return JSON.parse(
    content.startsWith(BYTE_ORDER_MARK) ? content.slice(1) : content
  );
}
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function isOptionalString(value) {
  return typeof value === "undefined" || typeof value === "string";
}
function hasValidTokenFields(value) {
  return isOptionalString(value.token) && isOptionalString(value.refreshToken) && (typeof value.expiresAt === "undefined" || // JSON can hold a number too large for a double, which reads as Infinity.
  typeof value.expiresAt === "number" && Number.isFinite(value.expiresAt));
}
function isErrnoException(error) {
  return typeof error === "object" && error !== null && "code" in error;
}
function tryReadAuthConfig(configDir) {
  try {
    const value = readJsonFile(cliConfigPaths.getAuthConfigFilePath(configDir));
    return isRecord(value) && hasValidTokenFields(value) ? value : null;
  } catch {
    return null;
  }
}
function writeAuthConfig(configDir, authConfig) {
  if (!hasValidTokenFields({ ...authConfig })) {
    throw new TypeError("The login to save has a field of the wrong type.");
  }
  const content = {
    token: authConfig.token,
    refreshToken: authConfig.refreshToken,
    expiresAt: authConfig.expiresAt
  };
  const filePath = cliConfigPaths.getAuthConfigFilePath(configDir);
  const tempFilePath = import_node_path.default.join(
    configDir,
    `.${import_node_path.default.basename(filePath)}.${process.pid}.${Date.now()}.tmp`
  );
  import_node_fs.default.mkdirSync(configDir, { recursive: true });
  try {
    import_node_fs.default.writeFileSync(tempFilePath, `${JSON.stringify(content, null, 2)}
`, {
      encoding: "utf8",
      mode: 384
    });
    import_node_fs.default.renameSync(tempFilePath, filePath);
  } catch (error) {
    try {
      import_node_fs.default.rmSync(tempFilePath, { force: true });
    } catch {
    }
    throw error;
  }
}
function readGlobalConfigFile(configPath) {
  const value = readJsonFile(configPath);
  if (!isRecord(value)) {
    throw new TypeError("Expected the CLI config file to hold a JSON object.");
  }
  if (typeof value.dpopLogin !== "undefined" && typeof value.dpopLogin !== "boolean") {
    throw new TypeError(
      `Invalid value for \`dpopLogin\`: ${JSON.stringify(value.dpopLogin)}. Expected a boolean.`
    );
  }
  return value;
}
function parseCredStorage(value, source) {
  if (typeof value === "undefined") {
    return void 0;
  }
  if (CRED_STORAGE_VALUES.includes(value)) {
    return value;
  }
  throw new Error(
    `Invalid value for \`${source}\`: ${JSON.stringify(value)}. Expected one of: ${CRED_STORAGE_VALUES.map((storage) => JSON.stringify(storage)).join(", ")}.`
  );
}
function hasUsableTokenData(authConfig) {
  return Boolean(authConfig?.token || authConfig?.refreshToken);
}
function getLikelyEffectiveCredStorage(configDir) {
  let credStorage = parseCredStorage(
    process.env[TOKEN_STORAGE_ENV],
    TOKEN_STORAGE_ENV
  );
  if (typeof process.env[TOKEN_STORAGE_ENV] === "undefined") {
    try {
      credStorage = parseCredStorage(
        readGlobalConfigFile(getConfigFilePath(configDir)).credStorage,
        "credStorage"
      );
    } catch (error) {
      if (!(isErrnoException(error) && error.code === "ENOENT")) {
        throw error;
      }
    }
  }
  if (credStorage === "keyring") {
    return "keyring";
  }
  if (credStorage !== "auto") {
    return DEFAULT_CRED_STORAGE;
  }
  return hasUsableTokenData(tryReadAuthConfig(configDir)) ? "file" : "keyring";
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  CRED_STORAGE_VALUES,
  getConfigFilePath,
  getGlobalPathConfig,
  getLikelyEffectiveCredStorage,
  readGlobalConfigFile,
  tryReadAuthConfig,
  writeAuthConfig
});
