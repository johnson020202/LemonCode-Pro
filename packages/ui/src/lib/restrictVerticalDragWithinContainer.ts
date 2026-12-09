import type { Modifier } from "@dnd-kit/core";
export const restrictVerticalDragWithinContainer: Modifier = ({ transform, draggingNodeRect, activeNodeRect, containerNodeRect, windowRect, }) => {
    const nodeRect = draggingNodeRect ?? activeNodeRect;
    const boundaryRect = containerNodeRect ?? windowRect;
    if (!nodeRect || !boundaryRect) {
        return { ...transform, x: 0, };
    }
    const minY = boundaryRect.top - nodeRect.top;
    const maxY = boundaryRect.bottom - nodeRect.bottom;
    const clampedY = Math.min(Math.max(transform.y, minY), maxY);
    return { ...transform, x: 0, y: clampedY, };
};
