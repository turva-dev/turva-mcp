// The execution context the tests hand to worker.fetch. The Worker reads nothing from it, so every member is a no-op.
// The span class exists only so that the object satisfies ExecutionContext of @cloudflare/workers-types 5 without a cast.
// This file is not in test/, because node --test runs every file there as a test of its own.
class NoSpan {
  get isTraced() { return false; }
  spanContext() { return { traceId: "", spanId: "", traceFlags: 0 }; }
  setAttribute() { return this; }
  setAttributes() { return this; }
  recordException() {}
  updateName() { return this; }
  setStatus() { return this; }
  end() {}
  addLink() { return this; }
  addLinks() { return this; }
}

export const ctx: ExecutionContext = {
  waitUntil() {},
  passThroughOnException() {},
  mapVirtualHost: () => "",
  abort() {},
  exports: {},
  props: undefined,
  tracing: {
    enterSpan: (_name, callback, ...args) => callback(new NoSpan(), ...args),
    startActiveSpan: (_name, callback, ...args) => callback(new NoSpan(), ...args),
    startSpan: () => new NoSpan(),
    getActiveSpan: () => undefined,
    withActiveSpan: (_span, callback, ...args) => callback(...args),
    Span: NoSpan,
  },
};
