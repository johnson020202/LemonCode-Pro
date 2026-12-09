type WebAuthLocale = "zh-CN" | "en-US";
interface WebAuthPageCopy {
    brand: string;
    loginTitle: string;
    loginDescription: string;
    loginAction: string;
    callbackTitle: string;
    callbackDescription: string;
    callbackErrorTitle: string;
    callbackErrorDescription: string;
    retryAction: string;
    waitingTitle: string;
    waitingDescription: string;
    signedInAs: string;
    logoutAction: string;
}
const WEB_AUTH_COPY = {
    "zh-CN": {
        brand: "LCode",
        loginTitle: "\u767B\u5F55\u540E\u7EE7\u7EED\u4F7F\u7528 Web \u8FDC\u7A0B\u63A7\u5236",
        loginDescription: "\u4F7F\u7528\u4E0E\u684C\u9762\u7AEF\u4E00\u81F4\u7684 Z.AI \u8D26\u53F7\u8EAB\u4EFD\u8BBF\u95EE\u5F53\u524D\u8FDC\u63A7\u5165\u53E3\u3002",
        loginAction: "\u7528 Z.AI \u767B\u5F55",
        callbackTitle: "\u6B63\u5728\u5B8C\u6210\u767B\u5F55",
        callbackDescription: "\u8BF7\u7A0D\u5019\uFF0C\u6B63\u5728\u6821\u9A8C\u8D26\u53F7\u8EAB\u4EFD\u3002",
        callbackErrorTitle: "\u767B\u5F55\u5931\u8D25",
        callbackErrorDescription: "\u6388\u6743\u6D41\u7A0B\u672A\u5B8C\u6210\uFF0C\u8BF7\u91CD\u65B0\u767B\u5F55\u3002",
        retryAction: "\u91CD\u65B0\u767B\u5F55",
        waitingTitle: "\u5DF2\u767B\u5F55",
        waitingDescription: "\u8BBE\u5907\u5217\u8868\u80FD\u529B\u5373\u5C06\u63A5\u5165\uFF0C\u5F53\u524D\u8D26\u53F7\u6682\u672A\u9009\u62E9\u8FDC\u63A7\u76EE\u6807\u3002",
        signedInAs: "\u5F53\u524D\u8D26\u53F7",
        logoutAction: "\u65AD\u5F00\u8FDE\u63A5",
    },
    "en-US": {
        brand: "LCode",
        loginTitle: "Sign In To Continue",
        loginDescription: "Use the same Z.AI account identity as desktop for Web remote control.",
        loginAction: "Sign in with Z.AI",
        callbackTitle: "Finishing Sign-In",
        callbackDescription: "Verifying your account identity.",
        callbackErrorTitle: "Sign-In Failed",
        callbackErrorDescription: "The authorization flow did not complete. Sign in again.",
        retryAction: "Sign In Again",
        waitingTitle: "Signed In",
        waitingDescription: "Device selection is coming next. No remote target is selected for this account yet.",
        signedInAs: "Signed in as",
        logoutAction: "Disconnect",
    },
} satisfies Record<WebAuthLocale, WebAuthPageCopy>;
function resolveWebAuthLocale(language?: string): WebAuthLocale {
    const candidate = language ??
        document.documentElement.lang ??
        navigator.language ??
        navigator.languages?.[0] ??
        "";
    return candidate.toLowerCase().startsWith("zh") ? "zh-CN" : "en-US";
}
export function getWebAuthCopy(locale: WebAuthLocale = resolveWebAuthLocale()): WebAuthPageCopy {
    return WEB_AUTH_COPY[locale];
}
