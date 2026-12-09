import type { OffPeakCodingPlanSupport, OffPeakTaskCreateResult, OffPeakTakeNumberAvailability, LCodeOffPeakTask, LCodeOffPeakTaskCreateParams, ModelSelection } from "@lcode/shared";
import { ServiceChannels } from "@lcode/shared";
import { createServiceDescriptor } from "../descriptors.js";
export interface OffPeakUpdateTaskParams { title?: string; prompt?: string; permissionMode?: string; modelSelection?: ModelSelection | null; }
export interface IOffPeakTaskService {
    getCodingPlanSupport(): Promise<OffPeakCodingPlanSupport>;
    getTakeNumberAvailability(): Promise<OffPeakTakeNumberAvailability>;
    createTask(params: LCodeOffPeakTaskCreateParams): Promise<OffPeakTaskCreateResult>;
    cancelTask(offPeakTaskId: string): Promise<LCodeOffPeakTask | null>;
    pauseTask(offPeakTaskId: string): Promise<LCodeOffPeakTask | null>;
    continueTask(offPeakTaskId: string): Promise<LCodeOffPeakTask | null>;
    deleteTask(offPeakTaskId: string): Promise<void>;
    deleteHistory(offPeakTaskId: string): Promise<LCodeOffPeakTask | null>;
    updateTask(offPeakTaskId: string, params: OffPeakUpdateTaskParams): Promise<LCodeOffPeakTask | null>;
    list(): Promise<LCodeOffPeakTask[]>;
    get(offPeakTaskId: string): Promise<LCodeOffPeakTask | null>;
}
export const IOffPeakTaskService = createServiceDescriptor<IOffPeakTaskService>(ServiceChannels.OffPeakTask);
