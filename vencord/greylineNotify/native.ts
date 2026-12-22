import { IpcMainInvokeEvent } from "electron";

let chain = Promise.resolve();

export function notify(_: IpcMainInvokeEvent, payload: string) {
    chain = chain.then(async () => {
        try {
            await fetch("http://127.0.0.1:47321/notify", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: payload,
                signal: AbortSignal.timeout(5000),
            });
        } catch { }
    });
}

export async function poll(): Promise<string | null> {
    try {
        const r = await fetch("http://127.0.0.1:47321/actions", { signal: AbortSignal.timeout(30000) });
        if (r.status === 204) return "";
        return r.ok ? await r.text() : null;
    } catch {
        return null;
    }
}
