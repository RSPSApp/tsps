/**
 * Runtime error filter for the webpack-dev-server overlay.
 *
 * webpack-dev-server serializes this function with its source text into the browser client, so
 * it must stay self-contained: no imports or module-scope references.
 *
 * @param {unknown} error
 * @returns {boolean}
 */
function shouldShowRuntimeError(error) {
    if (error instanceof DOMException && error.name === "AbortError") {
        return false;
    }
    // Browser-injected scripts on mobile (autofill/password managers and translate helpers in
    // iOS browsers) can throw from their own focus handlers while our focus() call is on the
    // stack. WebKit masks those as an opaque "Script error." with no source, and our own
    // scripts are same-origin, so this is never our exception.
    var message = error && typeof error === "object" ? error.message : undefined;
    if (typeof message === "string" && /^Script error\.?$/.test(message.trim())) {
        return false;
    }
    return true;
}

module.exports = { shouldShowRuntimeError };
