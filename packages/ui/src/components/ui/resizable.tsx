import { cn } from "@/components/lib/utils.js";
import { Group, Panel, Separator, useDefaultLayout, type GroupProps, type PanelProps, type SeparatorProps } from "react-resizable-panels";
function ResizablePanelGroup({ className, layoutId, panelIds, ...props }: Omit<GroupProps, "defaultLayout" | "onLayoutChange" | "onLayoutChanged"> & { layoutId: string; panelIds?: string[]; }) {
    const { defaultLayout, onLayoutChange } = useDefaultLayout({ id: layoutId, panelIds, });
    return (<Group className={cn("flex h-full w-full", className)} defaultLayout={defaultLayout} onLayoutChange={onLayoutChange} {...props}/>);
}
const ResizablePanel = Panel;
type ResizablePanelProps = PanelProps;
function ResizableHandle({ className, ...props }: SeparatorProps) {
    return (<Separator className={cn("group/handle relative flex shrink-0 items-center justify-center bg-transparent outline-none transition-colors focus:outline-none focus-visible:outline-none focus-visible:bg-border-hover/60 focus-visible:ring-0", "hover:bg-border-hover/60 data-[separator=hover]:bg-border-hover/60 data-[separator=active]:bg-border-hover z-10", "aria-[orientation=vertical]:translate-x-px", "aria-[orientation=vertical]:my-6", "aria-[orientation=vertical]:w-px", "aria-[orientation=vertical]:h-[calc(100%-48px)]", "aria-[orientation=vertical]:[mask-image:linear-gradient(to_bottom,transparent_0%,black_18%,black_82%,transparent_100%)]", "aria-[orientation=vertical]:[-webkit-mask-image:linear-gradient(to_bottom,transparent_0%,black_18%,black_82%,transparent_100%)]", "aria-[orientation=horizontal]:translate-y-px", "aria-[orientation=horizontal]:mx-6", "aria-[orientation=horizontal]:h-px", "aria-[orientation=horizontal]:w-[calc(100%-48px)]", "aria-[orientation=horizontal]:[mask-image:linear-gradient(to_right,transparent_0%,black_18%,black_82%,transparent_100%)]", "aria-[orientation=horizontal]:[-webkit-mask-image:linear-gradient(to_right,transparent_0%,black_18%,black_82%,transparent_100%)]", className)} {...props}>
      
    </Separator>);
}
export { ResizablePanelGroup, ResizablePanel, ResizableHandle, type ResizablePanelProps };
