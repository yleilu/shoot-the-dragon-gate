import versionFile from '../../../version.json';

/** The version of the console, read from the root `version.json` at build time. */
export const CLIENT_VERSION: string = versionFile.version;

/** The MAJOR.MINOR of a version, for example `0.1` of `0.1.7` (`versioning.md` *Checks of the web client*). */
export const majorMinor = (version: string): string => version.split('.').slice(0, 2).join('.');
