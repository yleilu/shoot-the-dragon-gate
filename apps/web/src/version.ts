import versionFile from '../../../version.json';

/** The version of the console, read from the root `version.json` at build time. */
export const CLIENT_VERSION: string = versionFile.version;
