import { getErrorMessage } from "./errorMessage.js";
export function getCheckoutOperationErrorMessage(error: unknown, directoryBusyMessage: string): string {
    const message = getErrorMessage(error);
    const code = error && typeof error === "object" && "code" in error ? error.code : undefined;
    return code === "LCODE_CHECKOUT_BUSY" ||
        message === "Checkout is busy; wait for its current writer to finish"
        ? directoryBusyMessage
        : message;
}
