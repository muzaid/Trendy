// Metro config for the monorepo: lets the app import the shared @vybe/domain package (validation schemas & rules).
const { getDefaultConfig } = require("expo/metro-config");
const path = require("path");

const projectRoot = __dirname;
const repoRoot = path.resolve(projectRoot, "../..");
const config = getDefaultConfig(projectRoot);
config.watchFolders = [path.join(repoRoot, "packages/domain")];
config.resolver.nodeModulesPaths = [path.join(projectRoot, "node_modules")];
module.exports = config;
