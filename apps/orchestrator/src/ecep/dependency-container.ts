export type DependencyToken<T> = symbol & { readonly __type?: T };

export class DependencyContainer {
  private readonly values = new Map<symbol, unknown>();

  bind<T>(token: DependencyToken<T>, value: T): void {
    if (this.values.has(token)) throw new Error(`Dependency is already registered: ${token.description ?? 'anonymous'}`);
    this.values.set(token, value);
  }

  replace<T>(token: DependencyToken<T>, value: T): void {
    this.values.set(token, value);
  }

  resolve<T>(token: DependencyToken<T>): T {
    if (!this.values.has(token)) {
      throw new Error(`Dependency is not registered: ${token.description ?? 'anonymous'}`);
    }
    return this.values.get(token) as T;
  }

  has(token: symbol): boolean {
    return this.values.has(token);
  }

  clear(): void {
    this.values.clear();
  }
}

export function dependencyToken<T>(description: string): DependencyToken<T> {
  return Symbol(description) as DependencyToken<T>;
}
