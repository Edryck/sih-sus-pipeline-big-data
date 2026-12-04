import { mergeInit } from "./util.js";
function resolve(root, path) {
    const base = typeof root === "string" ? new URL(root) : root;
    if (!base.pathname.endsWith("/")) {
        // ensure trailing slash so that base is resolved as _directory_
        base.pathname += "/";
    }
    const resolved = new URL(path.slice(1), base);
    // copy search params to new URL
    resolved.search = base.search;
    return resolved;
}
async function handleResponse(response) {
    if (response.status === 404) {
        return undefined;
    }
    if (response.status === 200 || response.status === 206) {
        return new Uint8Array(await response.arrayBuffer());
    }
    throw new Error(`Unexpected response status ${response.status} ${response.statusText}`);
}
/**
 * Read a 200 response to a range request without buffering the whole file.
 *
 * A 200 is either the whole file, from a server that ignored `Range`, or the
 * exact bytes, from a custom `fetch`. Reading stops just past the requested
 * length, so the first case throws and the second returns the bytes.
 */
async function readRangeFrom200(response, range) {
    let limit = "suffixLength" in range ? range.suffixLength : range.length;
    let declared = parseContentLength(response.headers.get("Content-Length"));
    if (declared !== undefined && declared > limit) {
        await response.body?.cancel();
        throw ignoredRangeError(response);
    }
    if (!response.body) {
        return new Uint8Array(0);
    }
    let reader = response.body.getReader();
    let chunks = [];
    let total = 0;
    while (true) {
        let result = await reader.read();
        if (result.done)
            break;
        total += result.value.length;
        if (total > limit) {
            await reader.cancel();
            throw ignoredRangeError(response);
        }
        chunks.push(result.value);
    }
    let bytes = new Uint8Array(total);
    let offset = 0;
    for (let chunk of chunks) {
        bytes.set(chunk, offset);
        offset += chunk.length;
    }
    return bytes;
}
function ignoredRangeError(response) {
    return new Error(`Server ignored the Range header for ${response.url} and sent the whole file. ` +
        "Range reads need a server that answers with 206 Partial Content.");
}
function parseContentLength(value) {
    if (value === null || !/^\d+$/.test(value.trim())) {
        return undefined;
    }
    let length = Number(value);
    return length > 0 ? length : undefined;
}
/**
 * Readonly store backed by the
 * [Fetch API](https://developer.mozilla.org/en-US/docs/Web/API/Fetch_API).
 *
 * Works anywhere `fetch` is available: browsers, Node.js 18+, Deno, and Bun.
 *
 * ## Response handling
 *
 * The store interprets HTTP responses as follows:
 *
 * | Status | Meaning |
 * | ------ | ------- |
 * | **404** | Missing key — returns `undefined` |
 * | **200 / 206** | Success — body is read as `Uint8Array` |
 * | **Any other** | Throws an error |
 *
 * Range reads (`getRange`) need a server that answers with 206 Partial
 * Content. If a range request gets a 200 with more bytes than requested, the
 * server ignored `Range` and the read throws before downloading the file.
 *
 * If you need to remap status codes (e.g., S3 returns 403 for missing keys
 * on private buckets), provide a custom `fetch` implementation.
 *
 * @example Basic usage
 * ```ts
 * import { FetchStore } from "@zarrita/storage";
 *
 * const store = new FetchStore("http://localhost:8080/data.zarr");
 * ```
 *
 * @example Custom fetch with presigned URLs
 * ```ts
 * import { FetchStore } from "@zarrita/storage";
 *
 * const store = new FetchStore("https://my-bucket.s3.amazonaws.com/data.zarr", {
 *   async fetch(request) {
 *     const newUrl = await presign(request.url);
 *     // Preserves Range headers, abort signal, etc.
 *     return fetch(new Request(newUrl, request));
 *   },
 * });
 * ```
 */
class FetchStore {
    url;
    #fetch;
    #overrides;
    #useSuffixRequest;
    constructor(url, options = {}) {
        this.url = url;
        this.#fetch = options.fetch ?? ((request) => fetch(request));
        this.#overrides = options.overrides ?? {};
        this.#useSuffixRequest = options.useSuffixRequest ?? false;
    }
    #buildRequest(url, init) {
        return new Request(url, mergeInit(this.#overrides, init));
    }
    async get(key, options = {}) {
        let href = resolve(this.url, key).href;
        let request = this.#buildRequest(href, options);
        let response = await this.#fetch(request);
        return handleResponse(response);
    }
    async getRange(key, range, options = {}) {
        let url = resolve(this.url, key);
        let response;
        if ("suffixLength" in range) {
            response = await this.#fetchSuffix(url, range.suffixLength, options);
        }
        else {
            let rangeInit = {
                ...options,
                headers: {
                    ...options.headers,
                    Range: `bytes=${range.offset}-${range.offset + range.length - 1}`,
                },
            };
            let request = this.#buildRequest(url, rangeInit);
            response = await this.#fetch(request);
        }
        if (response.status === 200) {
            return readRangeFrom200(response, range);
        }
        return handleResponse(response);
    }
    async #fetchSuffix(url, suffixLength, options) {
        if (!this.#useSuffixRequest) {
            let headRequest = this.#buildRequest(url, {
                ...options,
                method: "HEAD",
            });
            let response = await this.#fetch(headRequest);
            if (!response.ok) {
                return response;
            }
            let length = parseContentLength(response.headers.get("Content-Length"));
            if (length !== undefined) {
                let offset = Math.max(0, length - suffixLength);
                let rangeInit = {
                    ...options,
                    headers: {
                        ...options.headers,
                        Range: `bytes=${offset}-${length - 1}`,
                    },
                };
                return this.#fetch(this.#buildRequest(url, rangeInit));
            }
            // No usable length (#432), so fall back to a suffix request.
        }
        let init = {
            ...options,
            headers: { ...options.headers, Range: `bytes=-${suffixLength}` },
        };
        return this.#fetch(this.#buildRequest(url, init));
    }
}
export default FetchStore;
//# sourceMappingURL=fetch.js.map