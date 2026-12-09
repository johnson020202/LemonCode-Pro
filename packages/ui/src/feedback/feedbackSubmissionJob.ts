import type { CreateFeedbackTicketInput, FeedbackAttachmentKind } from "@lcode/shared";
import type { FeedbackUploadProgress, IFeedbackService } from "@lcode/services";
import type { FeedbackSubmitDraft } from "@/feedback/feedbackStore.js";
import { getErrorMessage } from "@/lib/errorMessage.js";
import { logger } from "@/logger.js";
export interface FeedbackSubmissionAttachmentDraft { filename: string; contentType: string; dataBase64: string; size: number; }
export interface FeedbackSubmissionProgressState {
    kind?: "working" | "uploading-log" | "paused-log" | "success";
    label: string;
    detail?: string;
    progress?: number;
    uploadedBytes?: number;
    totalBytes?: number;
    indeterminate?: boolean;
}
export interface FeedbackSubmissionCopy {
    connectingLabel: string;
    connectingDetail: string;
    cancelingCreateLabel: string;
    cancelingCreateDetail: string;
    canceledLabel: string;
    canceledDetail: string;
    uploadingScreenshotLabel: string;
    submittedLabel: string;
    submittedDetail: string;
    failedLabel: string;
    networkErrorDetail: string;
    postCreateNetworkErrorDetail: string;
    pausingLogLabel: string;
    pausingLogDetail: string;
    exportingLogLabel: string;
    exportingLogDetail: string;
    uploadingLogLabel: string;
    logUploadSuccessLabel: string;
    logUploadPausedLabel: string;
    logUploadPausedDetail: string;
    preparingUploadDetail: string;
}
export type FeedbackSubmissionJobStatus = "running" | "paused-log" | "success" | "error";
export interface FeedbackSubmissionJobState {
    id: string;
    status: FeedbackSubmissionJobStatus;
    progress: FeedbackSubmissionProgressState;
    ticketId?: string;
    error?: string;
}
export interface FeedbackSubmissionJob {
    readonly id: string;
    readonly formDraft: FeedbackSubmitDraft;
    readonly done: Promise<{ ticketId: string; }>;
    getState: () => FeedbackSubmissionJobState;
    subscribe: (listener: (state: FeedbackSubmissionJobState) => void) => { dispose: () => void; };
    cancelSubmission: () => Promise<void>;
    cancelActiveUpload: () => Promise<void>;
    continueLogUpload: () => void;
}
export interface FeedbackSubmissionJobSnapshot extends FeedbackSubmissionJobState { job: FeedbackSubmissionJob; }
interface StartFeedbackSubmissionJobOptions {
    feedbackService: IFeedbackService;
    ticketInput: CreateFeedbackTicketInput;
    screenshots: FeedbackSubmissionAttachmentDraft[];
    includeLogs: boolean;
    formDraft: FeedbackSubmitDraft;
    copy?: FeedbackSubmissionCopy;
    onTicketCreated?: (ticketId: string) => void;
    onCompleted?: (ticketId: string) => void;
    onError?: (message: string) => void;
}
type LogUploadAction = "continue";
const DEFAULT_SUBMISSION_COPY: FeedbackSubmissionCopy = {
    connectingLabel: "\u6B63\u5728\u8FDE\u63A5\u53CD\u9988\u670D\u52A1",
    connectingDetail: "\u521B\u5EFA\u6210\u529F\u540E\u4F1A\u7EE7\u7EED\u4E0A\u4F20\u622A\u56FE\u548C\u65E5\u5FD7",
    cancelingCreateLabel: "\u6B63\u5728\u53D6\u6D88\u63D0\u4EA4",
    cancelingCreateDetail: "\u5DF2\u6536\u5230\u53D6\u6D88\u8BF7\u6C42\uFF0C\u6B63\u5728\u505C\u6B62\u521B\u5EFA\u53CD\u9988\u3002",
    canceledLabel: "\u53CD\u9988\u63D0\u4EA4\u5DF2\u53D6\u6D88",
    canceledDetail: "\u53CD\u9988\u63D0\u4EA4\u5DF2\u53D6\u6D88",
    uploadingScreenshotLabel: "\u6B63\u5728\u4E0A\u4F20\u622A\u56FE",
    submittedLabel: "\u53CD\u9988\u5DF2\u63D0\u4EA4",
    submittedDetail: "\u6211\u4EEC\u4F1A\u5C3D\u5FEB\u5904\u7406\u3002",
    failedLabel: "\u53CD\u9988\u63D0\u4EA4\u5931\u8D25",
    networkErrorDetail: "\u65E0\u6CD5\u8FDE\u63A5\u53CD\u9988\u670D\u52A1\uFF0C\u8BF7\u68C0\u67E5\u7F51\u7EDC\u3001VPN \u6216\u4EE3\u7406\u8BBE\u7F6E\u540E\u91CD\u8BD5\u3002",
    postCreateNetworkErrorDetail: "\u53CD\u9988\u5DF2\u521B\u5EFA\uFF0C\u4F46\u540E\u7EED\u6750\u6599\u4E0A\u4F20\u5931\u8D25\u3002\u8BF7\u6253\u5F00\u5DF2\u521B\u5EFA\u7684\u53CD\u9988\u8865\u5145\u6750\u6599\uFF0C\u4E0D\u8981\u91CD\u590D\u63D0\u4EA4\u3002",
    pausingLogLabel: "\u6B63\u5728\u6682\u505C\u65E5\u5FD7\u4E0A\u4F20",
    pausingLogDetail: "\u5DF2\u6536\u5230\u53D6\u6D88\u8BF7\u6C42\uFF0C\u7A0D\u7B49\u4E00\u4E0B\u3002",
    exportingLogLabel: "\u6B63\u5728\u5BFC\u51FA\u5B8C\u6574\u65E5\u5FD7",
    exportingLogDetail: "\u4F1A\u6839\u636E\u672C\u673A\u65E5\u5FD7\u5927\u5C0F\u8017\u65F6\u6570\u79D2",
    uploadingLogLabel: "\u6B63\u5728\u4E0A\u4F20\u5B8C\u6574\u65E5\u5FD7",
    logUploadSuccessLabel: "\u65E5\u5FD7\u4E0A\u4F20\u6210\u529F",
    logUploadPausedLabel: "\u5DF2\u6682\u505C\u65E5\u5FD7\u4E0A\u4F20",
    logUploadPausedDetail: "\u65E5\u5FD7\u662F\u5B9A\u4F4D\u95EE\u9898\u7684\u5FC5\u9700\u6750\u6599\uFF0C\u8BF7\u7EE7\u7EED\u4E0A\u4F20\u3002",
    preparingUploadDetail: "\u51C6\u5907\u4E0A\u4F20",
};
let nextJobSeq = 0;
const submissionJobs = new Map<string, FeedbackSubmissionJob>();
const globalListeners = new Set<(jobs: FeedbackSubmissionJobSnapshot[]) => void>();
function getSubmissionJobSnapshots(): FeedbackSubmissionJobSnapshot[] {
    return Array.from(submissionJobs.values()).map((job) => ({ ...job.getState(), job, }));
}
function notifySubmissionJobSnapshots() {
    const snapshot = getSubmissionJobSnapshots();
    for (const listener of globalListeners) {
        listener(snapshot);
    }
}
export function getFeedbackSubmissionJobsSnapshot(): FeedbackSubmissionJobSnapshot[] {
    return getSubmissionJobSnapshots();
}
export function subscribeFeedbackSubmissionJobs(listener: (jobs: FeedbackSubmissionJobSnapshot[]) => void): { dispose: () => void; } {
    globalListeners.add(listener);
    listener(getSubmissionJobSnapshots());
    return { dispose: () => { globalListeners.delete(listener); }, };
}
export function dismissFeedbackSubmissionJob(jobId: string): void {
    const job = submissionJobs.get(jobId);
    if (job?.getState().status === "paused-log") {
        return;
    }
    if (submissionJobs.delete(jobId)) {
        notifySubmissionJobSnapshots();
    }
}
export function getFeedbackSubmissionJob(jobId: string): FeedbackSubmissionJob | null {
    return submissionJobs.get(jobId) ?? null;
}
export async function cancelFeedbackCreateSubmissionJob(job: FeedbackSubmissionJob, options: { onCancelError?: (message: string) => void; } = {}): Promise<boolean> {
    const state = job.getState();
    if (state.status !== "running" || state.ticketId) {
        return false;
    }
    try {
        await job.cancelSubmission();
        dismissFeedbackSubmissionJob(job.id);
        return true;
    }
    catch (error) {
        const message = getErrorMessage(error);
        logger.warn("[FeedbackSubmissionJob] \u53D6\u6D88\u53CD\u9988\u521B\u5EFA\u547D\u4EE4\u5931\u8D25", { jobId: job.id, error: message, });
        options.onCancelError?.(message);
        return false;
    }
}
export function startFeedbackSubmissionJob(options: StartFeedbackSubmissionJobOptions): FeedbackSubmissionJob {
    const copy = options.copy ?? DEFAULT_SUBMISSION_COPY;
    const jobSeq = nextJobSeq++;
    const now = Date.now();
    const jobId = `feedback-submit-${now}-${jobSeq}`;
    const createOperationId = `feedback-create-${now}-${jobSeq}`;
    const formDraft = createFeedbackSubmitDraftSnapshot(options.formDraft);
    const listeners = new Set<(state: FeedbackSubmissionJobState) => void>();
    let state: FeedbackSubmissionJobState = {
        id: jobId,
        status: "running",
        progress: { kind: "working", label: copy.connectingLabel, detail: copy.connectingDetail, indeterminate: true, },
    };
    let activeUploadProgressId: string | null = null;
    let resolveLogUploadAction: ((action: LogUploadAction) => void) | null = null;
    let cancelRequested = false;
    let cancelNotified = false;
    function setState(patch: Partial<FeedbackSubmissionJobState>) {
        state = { ...state, ...patch };
        for (const listener of listeners) {
            listener(state);
        }
        notifySubmissionJobSnapshots();
    }
    function setProgress(progress: FeedbackSubmissionProgressState) {
        setState({ progress });
    }
    function markCreateCanceled() {
        if (cancelNotified)
            return;
        cancelNotified = true;
        setState({
            status: "error",
            error: copy.canceledDetail,
            progress: {
                kind: "working",
                label: copy.canceledLabel,
                detail: copy.canceledDetail,
                indeterminate: false,
            },
        });
        options.onError?.(copy.canceledDetail);
    }
    async function run(): Promise<{ ticketId: string; }> {
        try {
            logger.info("[FeedbackSubmissionJob] \u5F00\u59CB\u540E\u53F0\u63D0\u4EA4\u53CD\u9988", { jobId });
            const ticket = await options.feedbackService.create(options.ticketInput, { operationId: createOperationId, });
            if (cancelRequested) {
                throw new FeedbackSubmissionCanceledError(copy.canceledDetail);
            }
            setState({ status: "running", ticketId: ticket.id, error: undefined });
            options.onTicketCreated?.(ticket.id);
            const failedScreenshots: string[] = [];
            for (const [index, screenshot] of options.screenshots.entries()) {
                try {
                    setProgress({
                        kind: "working",
                        label: copy.uploadingScreenshotLabel,
                        detail: `${index + 1}/${options.screenshots.length} · ${formatBytes(screenshot.size)}`,
                        indeterminate: true,
                    });
                    await options.feedbackService.uploadAttachmentData(ticket.id, "image", {
                        dataBase64: screenshot.dataBase64,
                        filename: screenshot.filename,
                        contentType: screenshot.contentType,
                    });
                }
                catch (screenshotError) {
                    failedScreenshots.push(`${screenshot.filename}: ${getErrorMessage(screenshotError)}`);
                }
            }
            if (failedScreenshots.length > 0) {
                await options.feedbackService
                    .comment(ticket.id, `系统提示：部分截图上传失败：${failedScreenshots.join("\uFF1B")}`)
                    .catch(() => undefined);
            }
            if (options.includeLogs) {
                await uploadLogsUntilComplete(options.feedbackService, ticket.id, copy, {
                    setState,
                    setProgress,
                    getActiveProgressId: () => activeUploadProgressId,
                    setActiveProgressId: (id) => {
                        activeUploadProgressId = id;
                    },
                    waitForLogUploadAction: () => new Promise<LogUploadAction>((resolve) => {
                        resolveLogUploadAction = resolve;
                    }),
                });
            }
            setState({
                status: "success",
                ticketId: ticket.id,
                progress: {
                    kind: "success",
                    label: copy.submittedLabel,
                    detail: copy.submittedDetail,
                    progress: 100,
                },
            });
            options.onCompleted?.(ticket.id);
            logger.info("[FeedbackSubmissionJob] \u540E\u53F0\u53CD\u9988\u63D0\u4EA4\u5B8C\u6210", { jobId, ticketId: ticket.id, });
            return { ticketId: ticket.id };
        }
        catch (error) {
            if (!state.ticketId &&
                (cancelRequested || error instanceof FeedbackSubmissionCanceledError)) {
                markCreateCanceled();
                logger.info("[FeedbackSubmissionJob] \u53CD\u9988\u63D0\u4EA4\u5DF2\u53D6\u6D88", { jobId });
                throw new FeedbackSubmissionCanceledError(copy.canceledDetail);
            }
            const rawMessage = getErrorMessage(error);
            const message = getFeedbackSubmissionErrorMessage(rawMessage, copy, { ticketCreated: Boolean(state.ticketId), });
            setState({
                status: "error",
                error: message,
                progress: {
                    kind: "working",
                    label: copy.failedLabel,
                    detail: message,
                    indeterminate: false,
                },
            });
            options.onError?.(message);
            logger.warn("[FeedbackSubmissionJob] \u540E\u53F0\u53CD\u9988\u63D0\u4EA4\u5931\u8D25", { jobId, error: rawMessage, displayError: message, });
            throw error;
        }
        finally {
            activeUploadProgressId = null;
            resolveLogUploadAction = null;
        }
    }
    const done = run();
    const job: FeedbackSubmissionJob = {
        id: jobId,
        formDraft,
        done,
        getState: () => state,
        subscribe: (listener) => {
            listeners.add(listener);
            listener(state);
            return { dispose: () => { listeners.delete(listener); }, };
        },
        cancelActiveUpload: async () => {
            const progressId = activeUploadProgressId;
            if (!progressId)
                return;
            setProgress({
                kind: "working",
                label: copy.pausingLogLabel,
                detail: copy.pausingLogDetail,
                indeterminate: true,
            });
            await options.feedbackService.cancelUpload(progressId);
        },
        cancelSubmission: async () => {
            if (state.status !== "running" && state.status !== "paused-log")
                return;
            cancelRequested = true;
            if (!state.ticketId) {
                const previousProgress = state.progress;
                setProgress({
                    kind: "working",
                    label: copy.cancelingCreateLabel,
                    detail: copy.cancelingCreateDetail,
                    indeterminate: true,
                });
                try {
                    await options.feedbackService.cancelCreate(createOperationId);
                }
                catch (error) {
                    if (!cancelNotified && !state.ticketId) {
                        setProgress(previousProgress);
                    }
                    throw error;
                }
                markCreateCanceled();
                return;
            }
            await job.cancelActiveUpload();
        },
        continueLogUpload: () => {
            resolveLogUploadAction?.("continue");
            resolveLogUploadAction = null;
        },
    };
    submissionJobs.set(job.id, job);
    notifySubmissionJobSnapshots();
    return job;
}
function createFeedbackSubmitDraftSnapshot(draft: FeedbackSubmitDraft): FeedbackSubmitDraft {
    const screenshots = draft.screenshots
        ? Object.freeze(draft.screenshots.map((screenshot) => Object.freeze({ ...screenshot })))
        : undefined;
    return Object.freeze({ ...draft, ...(screenshots ? { screenshots } : {}), });
}
function getFeedbackSubmissionErrorMessage(rawMessage: string, copy: FeedbackSubmissionCopy, options: { ticketCreated: boolean; }): string {
    if (/^(?:fetch failed|failed to fetch|network request failed)$/i.test(rawMessage) ||
        /^request timed out after \d+ms$/i.test(rawMessage) ||
        /connect timeout error/i.test(rawMessage)) {
        return options.ticketCreated ? copy.postCreateNetworkErrorDetail : copy.networkErrorDetail;
    }
    return rawMessage;
}
class FeedbackSubmissionCanceledError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "FeedbackSubmissionCanceledError";
    }
}
async function uploadLogsUntilComplete(feedbackService: IFeedbackService, ticketId: string, copy: FeedbackSubmissionCopy, callbacks: {
    setState: (patch: Partial<FeedbackSubmissionJobState>) => void;
    setProgress: (progress: FeedbackSubmissionProgressState) => void;
    getActiveProgressId: () => string | null;
    setActiveProgressId: (id: string | null) => void;
    waitForLogUploadAction: () => Promise<LogUploadAction>;
}): Promise<void> {
    let archive: { path: string; size: number; } | null = null;
    const progressId = `feedback-log-${ticketId}-${Date.now()}`;
    const progressSubscription = feedbackService.onDynamicUploadProgress(progressId)((progress) => {
        callbacks.setProgress(formatUploadProgress(progress, copy));
    });
    try {
        callbacks.setActiveProgressId(progressId);
        callbacks.setProgress({
            kind: "working",
            label: copy.exportingLogLabel,
            detail: copy.exportingLogDetail,
            indeterminate: true,
        });
        archive = await feedbackService.prepareCompactLogArchive({ full: true, progressId });
        let shouldRetryLogUpload = true;
        while (shouldRetryLogUpload) {
            try {
                callbacks.setActiveProgressId(progressId);
                callbacks.setProgress({
                    kind: "uploading-log",
                    label: copy.uploadingLogLabel,
                    detail: `0 / ${formatBytes(archive.size)}`,
                    progress: 0,
                    uploadedBytes: 0,
                    totalBytes: archive.size,
                });
                await feedbackService.uploadAttachmentWithProgress(ticketId, "log" satisfies FeedbackAttachmentKind, { path: archive.path, contentType: "application/zip", }, progressId);
                shouldRetryLogUpload = false;
                callbacks.setProgress({
                    kind: "success",
                    label: copy.logUploadSuccessLabel,
                    detail: copy.submittedDetail,
                    progress: 100,
                    uploadedBytes: archive.size,
                    totalBytes: archive.size,
                });
            }
            catch (logUploadError) {
                if (!isUploadCanceledError(logUploadError)) {
                    throw logUploadError;
                }
                callbacks.setActiveProgressId(null);
                callbacks.setState({
                    status: "paused-log",
                    progress: {
                        kind: "paused-log",
                        label: copy.logUploadPausedLabel,
                        detail: copy.logUploadPausedDetail,
                        progress: 0,
                        uploadedBytes: 0,
                        totalBytes: archive.size,
                    },
                });
                await callbacks.waitForLogUploadAction();
                callbacks.setState({ status: "running" });
                shouldRetryLogUpload = true;
            }
            finally {
                callbacks.setActiveProgressId(null);
            }
        }
    }
    catch (logError) {
        const message = getErrorMessage(logError);
        await feedbackService
            .comment(ticketId, `系统提示：完整日志自动上传失败，请必要时让用户手动导出日志。错误：${message}`)
            .catch(() => undefined);
        throw logError;
    }
    finally {
        if (archive) {
            await feedbackService.cleanupPreparedLogArchive(archive.path).catch(() => undefined);
        }
        callbacks.setActiveProgressId(null);
        progressSubscription.dispose();
    }
}
export function formatBytes(size: number) {
    if (size < 1024)
        return `${size} B`;
    if (size < 1024 * 1024)
        return `${(size / 1024).toFixed(1)} KB`;
    return `${(size / 1024 / 1024).toFixed(2)} MB`;
}
function formatUploadProgress(progress: FeedbackUploadProgress, copy: FeedbackSubmissionCopy = DEFAULT_SUBMISSION_COPY): FeedbackSubmissionProgressState {
    const totalBytes = Math.max(progress.totalBytes, 0);
    const uploadedBytes = Math.min(Math.max(progress.uploadedBytes, 0), totalBytes);
    const percent = totalBytes > 0 ? Math.round((uploadedBytes / totalBytes) * 100) : 0;
    if (progress.phase === "preparing") {
        return {
            kind: "working",
            label: copy.exportingLogLabel,
            detail: totalBytes > 0
                ? `${formatBytes(uploadedBytes)} / ${formatBytes(totalBytes)}`
                : copy.exportingLogDetail,
            progress: percent,
            uploadedBytes,
            totalBytes,
        };
    }
    return {
        kind: progress.phase === "complete" ? "success" : "uploading-log",
        label: progress.phase === "complete" ? copy.logUploadSuccessLabel : copy.uploadingLogLabel,
        detail: totalBytes > 0
            ? `${formatBytes(uploadedBytes)} / ${formatBytes(totalBytes)}`
            : copy.preparingUploadDetail,
        progress: percent,
        uploadedBytes,
        totalBytes,
    };
}
function isUploadCanceledError(error: unknown): boolean {
    return error instanceof Error && error.name === "FeedbackUploadCanceledError";
}
