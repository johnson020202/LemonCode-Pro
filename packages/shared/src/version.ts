declare const __LCODE_VERSION__: string;
declare const __LCODE_COMMIT__: string;
declare const __LCODE_BUILD_TIME__: string;
export const LCODE_VERSION: string = typeof __LCODE_VERSION__ !== "undefined" ? __LCODE_VERSION__ : "0.0.0-dev";
export const LCODE_COMMIT: string = typeof __LCODE_COMMIT__ !== "undefined" ? __LCODE_COMMIT__ : "unknown";
export const LCODE_BUILD_TIME: string = typeof __LCODE_BUILD_TIME__ !== "undefined" ? __LCODE_BUILD_TIME__ : "unknown";
