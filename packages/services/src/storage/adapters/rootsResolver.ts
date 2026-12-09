import { join, resolve } from "node:path";
import type { RootsResolverPort } from "../app/ports.js";
import type { StorageRootSpec } from "@lcode/shared";
const LCODE_DATA_DIR_NAME = ".lcode";
export function resolveStorageRoots(params: { homeDir: string; dataBaseDir: string; }): StorageRootSpec[] {
    const home = resolve(params.homeDir);
    const dataBase = resolve(params.dataBaseDir);
    const hasCustomDataBaseDir = dataBase !== home;
    const roots: StorageRootSpec[] = [ { id: "home", path: join(home, LCODE_DATA_DIR_NAME), hasCustomDataBaseDir }, ];
    if (hasCustomDataBaseDir) {
        roots.push({ id: "dataBaseDir", path: join(dataBase, LCODE_DATA_DIR_NAME), hasCustomDataBaseDir, });
    }
    return roots;
}
export function createStorageRootsResolver(params: { getHomeDir: () => string; getDataBaseDir: () => string; }): RootsResolverPort {
    return { resolveRoots: async () => resolveStorageRoots({ homeDir: params.getHomeDir(), dataBaseDir: params.getDataBaseDir() }), };
}
