import { createContext, useContext, type ReactNode } from "react";
import type { IServiceAccessor } from "@lcode/services";
const ServiceContext = createContext<IServiceAccessor | null>(null);
export function ServiceProvider({ services, children, }: { services: IServiceAccessor; children: ReactNode; }) {
    return <ServiceContext.Provider value={services}>{children}</ServiceContext.Provider>;
}
export function useServices(): IServiceAccessor {
    const ctx = useContext(ServiceContext);
    if (!ctx) {
        throw new Error("useServices \u5FC5\u987B\u5728 ServiceProvider \u5185\u4F7F\u7528");
    }
    return ctx;
}
export function useOptionalServices(): IServiceAccessor | null {
    return useContext(ServiceContext);
}
