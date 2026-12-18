import type { CacheLoaderFactory } from "./CacheLoaderFactory";

/** Keep consumers' loader references valid when optional visual assets change. */
export class LiveCacheLoaderFactory {
    private current: CacheLoaderFactory;
    private readonly loaders = new Map<PropertyKey, object>();
    private readonly delegates = new Map<PropertyKey, unknown>();
    private readonly getters = new Map<PropertyKey, (...args: unknown[]) => unknown>();
    private readonly loaderMethods = new Set<Map<PropertyKey, (...args: unknown[]) => unknown>>();
    readonly factory: CacheLoaderFactory;

    constructor(initial: CacheLoaderFactory) {
        this.current = initial;
        this.factory = new Proxy({} as CacheLoaderFactory, {
            get: (_target, key) => {
                const cached = this.getters.get(key);
                if (cached) return cached;
                const value = Reflect.get(this.current, key);
                if (typeof value !== "function") return value;
                const isLoader = String(key).endsWith("Loader");
                const getter = (...args: unknown[]) => {
                    if (!isLoader) return Reflect.apply(Reflect.get(this.current, key), this.current, args);
                    const result = this.delegate(key);
                    if (!result || typeof result !== "object") return result;
                    let loader = this.loaders.get(key);
                    if (!loader) {
                        loader = this.forward(() => this.delegate(key) as object, result);
                        this.loaders.set(key, loader);
                    }
                    return loader;
                };
                this.getters.set(key, getter);
                return getter;
            },
        });
    }

    replace(factory: CacheLoaderFactory): void {
        this.current = factory;
        this.delegates.clear();
        // An optional loader hook can disappear when its visual provider is disabled.
        for (const methods of this.loaderMethods) methods.clear();
    }

    private delegate(key: PropertyKey): unknown {
        if (!this.delegates.has(key)) {
            this.delegates.set(key, Reflect.apply(Reflect.get(this.current, key), this.current, []));
        }
        return this.delegates.get(key);
    }

    private forward(resolve: () => object, initial: object): object {
        const methods = new Map<PropertyKey, (...args: unknown[]) => unknown>();
        this.loaderMethods.add(methods);
        return new Proxy(Object.create(Object.getPrototypeOf(initial)), {
            get: (_target, key) => {
                const cached = methods.get(key);
                if (cached) return cached;
                const current = resolve();
                const value = Reflect.get(current, key, current);
                if (typeof value !== "function") return value;
                let method = methods.get(key);
                if (!method) {
                    method = (...args) => {
                        const latest = resolve();
                        return Reflect.apply(Reflect.get(latest, key, latest), latest, args);
                    };
                    methods.set(key, method);
                }
                return method;
            },
            set: (_target, key, value) => Reflect.set(resolve(), key, value),
            has: (_target, key) => Reflect.has(resolve(), key),
        });
    }
}
