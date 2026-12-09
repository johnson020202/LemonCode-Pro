import type { ProviderProvisioningEnvelope, ProviderProvisioningResult } from "@lcode/shared";
import { ServiceChannels } from "@lcode/shared";
import { createServiceDescriptor } from "../descriptors.js";
export interface IProviderProvisioningTargetService { apply(envelope: ProviderProvisioningEnvelope): Promise<ProviderProvisioningResult>; }
export const IProviderProvisioningTargetService = createServiceDescriptor<IProviderProvisioningTargetService>(ServiceChannels.ProviderProvisioningTarget);
