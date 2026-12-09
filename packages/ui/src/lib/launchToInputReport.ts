import type { LaunchMarks } from "@lcode/shared";
export function shouldReportLaunchToInput(state: { isStartupRenderBlocked: boolean; welcomeScreenOpen: boolean; alreadyReported: boolean; }): boolean {
  return !state.alreadyReported && !state.isStartupRenderBlocked && !state.welcomeScreenOpen;
}
export function readRendererLaunchTimings(): { marks: LaunchMarks | null; rendererStart: number; reactCommit: number; } | null {
  const w = window as Window & { __LCODE_LAUNCH_MARKS__?: LaunchMarks | null; __LCODE_RENDERER_START__?: number; __LCODE_REACT_COMMIT_AT__?: number; };
  const rendererStart = w.__LCODE_RENDERER_START__;
  const reactCommit = w.__LCODE_REACT_COMMIT_AT__;
  if (typeof rendererStart !== "number" || typeof reactCommit !== "number") {
    return null;
  }
  return { marks: w.__LCODE_LAUNCH_MARKS__ ?? null, rendererStart, reactCommit };
}
