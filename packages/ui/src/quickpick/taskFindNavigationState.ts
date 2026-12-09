interface TaskFindNavigationState { activeIndex: number; navigationRequestId: number; query: string; }
export function createTaskFindNavigationState(): TaskFindNavigationState {
    return { activeIndex: -1, navigationRequestId: 0, query: "", };
}
export function changeTaskFindSelection(state: TaskFindNavigationState, query: string, activeIndex: number): TaskFindNavigationState {
    if (state.query === query && state.activeIndex === activeIndex)
        return state;
    return { activeIndex, navigationRequestId: state.navigationRequestId, query, };
}
export function navigateTaskFindSelection(state: TaskFindNavigationState, query: string, activeIndex: number): TaskFindNavigationState {
    return { activeIndex, navigationRequestId: state.navigationRequestId + 1, query, };
}
