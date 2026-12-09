import { useEffect, useState } from "react";
import { toDataURL } from "qrcode";
import { useLCodeIntl } from "@/i18n/IntlProvider.js";
interface RemotePairingQrCodeProps { url: string; size?: number; }
export function RemotePairingQrCode({ url, size = 208 }: RemotePairingQrCodeProps) {
    const { intl } = useLCodeIntl();
    const [dataUrl, setDataUrl] = useState<string | null>(null);
    const [failed, setFailed] = useState(false);
    useEffect(() => {
        let cancelled = false;
        setDataUrl(null);
        setFailed(false);
        toDataURL(url, { width: size * 2, margin: 1, errorCorrectionLevel: "M", color: { dark: "#000000", light: "#ffffff" }, })
            .then((next) => {
            if (!cancelled)
                setDataUrl(next);
        })
            .catch(() => {
            if (!cancelled)
                setFailed(true);
        });
        return () => {
            cancelled = true;
        };
    }, [size, url]);
    if (failed) {
        return (<div className="flex items-center justify-center rounded-lg border border-border bg-surface text-ui-sm text-foreground-subtle" style={{ width: size, height: size }}>
        {intl.formatMessage({ id: "settings.remoteControl.pairing.qrFailed" })}
      </div>);
    }
    return (<div className="flex items-center justify-center rounded-lg bg-white p-2" style={{ width: size + 16, height: size + 16 }}>
      {dataUrl ? (<img src={dataUrl} width={size} height={size} alt={intl.formatMessage({ id: "settings.remoteControl.pairing.qrAlt" })} className="block"/>) : (<div className="animate-pulse rounded bg-surface" style={{ width: size, height: size }}/>)}
    </div>);
}
