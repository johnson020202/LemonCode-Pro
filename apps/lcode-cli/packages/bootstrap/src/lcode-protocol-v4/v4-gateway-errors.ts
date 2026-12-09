export class ProjectionEventCommitWaitError extends Error {
    constructor(readonly reasonCode: "fault.projectionEventCommit.aborted" | "fault.projectionEventCommit.applyFailed" | "fault.projectionEventCommit.disposed" | "fault.projectionEventCommit.gatewayDisposed" | "fault.projectionEventCommit.rehydrated" | "fault.projectionEventCommit.timeout", message: string, options?: ErrorOptions) {
        super(message, options);
        this.name = "ProjectionEventCommitWaitError";
    }
}
export class V4CommandNotImplementedError extends Error {
    constructor(type: string) {
        super(`v4 command not implemented in M3: ${type}`);
        this.name = "V4CommandNotImplementedError";
    }
}
export class V4CommandNoopError extends Error {
    constructor(readonly reasonCode: string, message?: string) {
        super(message ?? `v4 command is a no-op (${reasonCode})`);
        this.name = "V4CommandNoopError";
    }
}
