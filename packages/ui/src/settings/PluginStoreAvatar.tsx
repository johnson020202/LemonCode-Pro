import type { ReactNode } from "react";
import { PluginIcon } from "@/components/PluginIcon.js";
import type { StorePluginItem } from "@/settings/pluginStoreListing.js";
export function PluginStoreAvatar({ item, className, iconClassName, fallbackIcon, }: {
    item: Pick<StorePluginItem, "name" | "listing"> & Partial<Pick<StorePluginItem, "id">>;
    className?: string;
    iconClassName?: string;
    fallbackIcon?: ReactNode;
}) {
    return (<PluginIcon src={item.listing?.icon} pluginId={item.id} className={className} iconClassName={iconClassName} fallbackIcon={fallbackIcon}/>);
}
