// Long bulk jobs over one request (16 Dec 2026).
//
// A bulk reassign of 200 leads used to send nothing until the last lead was
// written. Past the proxy's read timeout nginx answered with its own HTML error
// page, and the screen showed "Unexpected token '<'" although the server was
// still working. Here the response is newline-delimited JSON: one line per lead
// done, then the ordinary JSON answer as the last line. Bytes keep flowing, so
// the job can take as long as it needs.
//
//   {"progress":{"done":40,"total":200}}
//   {"result":{"success":true,"data":{…}}}
//
// The job is NOT stopped when the browser goes away: half the leads moved and
// nobody notified is worse than finishing.

export type JobAnswer<T> = { success: boolean; data?: T; error?: { message?: string } };
export type ProgressLine<T> = { progress?: { done: number; total: number }; result?: JobAnswer<T> };
export type OnProgress = (done: number, total: number) => void;

/** Server: run `job`, streaming its progress; the job's JSON Response becomes the last line. */
export function progressStreamResponse(job: (onProgress: OnProgress) => Promise<Response>): Response {
    const encoder = new TextEncoder();
    let open = true;
    const stream = new ReadableStream<Uint8Array>({
        start(controller) {
            const send = (line: ProgressLine<unknown>) => {
                if (!open) return;
                try {
                    controller.enqueue(encoder.encode(`${JSON.stringify(line)}\n`));
                } catch {
                    open = false;
                }
            };
            // Not awaited: `start` returning lets the first bytes out at once.
            void (async () => {
                send({ progress: { done: 0, total: 0 } });
                try {
                    const res = await job((done, total) => send({ progress: { done, total } }));
                    send({ result: (await res.json()) as JobAnswer<unknown> });
                } catch (e) {
                    console.error("[progress-stream] job failed", e);
                    send({ result: { success: false, error: { message: "Something went wrong. Please try again." } } });
                }
                if (open) {
                    open = false;
                    controller.close();
                }
            })();
        },
        cancel() {
            open = false;
        },
    });
    return new Response(stream, {
        headers: {
            "Content-Type": "application/x-ndjson; charset=utf-8",
            // no-transform: no gzip buffering; X-Accel-Buffering: nginx passes lines on as they come.
            "Cache-Control": "no-store, no-transform",
            "X-Accel-Buffering": "no",
        },
    });
}

/**
 * Browser: read a progressStreamResponse to its final answer. Also takes a
 * plain JSON answer (a refusal before the job started) and turns a non-JSON
 * page or a dropped connection into a sentence. Throws on any failure.
 */
export async function readProgressStream<T>(res: Response, onProgress?: OnProgress): Promise<T> {
    let result: JobAnswer<T> | undefined;
    let done = 0;
    let total = 0;

    if (!(res.headers.get("content-type") ?? "").includes("ndjson")) {
        result = (await res.json().catch(() => undefined)) as JobAnswer<T> | undefined;
        if (!result) {
            throw new Error(`The server did not answer properly (${res.status}). Refresh the list to see what was saved, then try again.`);
        }
    } else if (res.body) {
        const take = (line: string) => {
            if (!line.trim()) return;
            const msg = JSON.parse(line) as ProgressLine<T>;
            if (msg.progress) {
                ({ done, total } = msg.progress);
                onProgress?.(done, total);
            }
            if (msg.result) result = msg.result;
        };
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        try {
            for (;;) {
                const chunk = await reader.read();
                if (chunk.done) break;
                buffer += decoder.decode(chunk.value, { stream: true });
                const lines = buffer.split("\n");
                buffer = lines.pop() ?? "";
                lines.forEach(take);
            }
            take(buffer);
        } catch {
            /* connection dropped — reported below, unless the answer already came */
        }
    }
    if (!result) {
        throw new Error(
            `Connection lost after ${done} of ${total} leads. Leads already done are saved. Refresh the list, then run the rest again.`,
        );
    }
    if (!result.success || result.data === undefined) {
        throw new Error(result.error?.message ?? "Bulk action failed");
    }
    return result.data;
}
